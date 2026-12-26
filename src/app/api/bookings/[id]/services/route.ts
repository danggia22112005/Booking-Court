import { BookingStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { upsertBookingServiceSchema } from "@/schemas/pos-admin.schema";

const bookingIdParamSchema = z.string().uuid("Mã lượt đặt sân không hợp lệ");

class PosServiceError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "PosServiceError";
    this.statusCode = statusCode;
  }
}

/**
 * POST /api/bookings/[id]/services
 * Nhập / cập nhật số lượng / xóa món dịch vụ (Cầu, Nước, Thuê vợt...) trực tiếp vào 1 lượt sân (Booking).
 * Tự động tính lại Booking.serviceTotal và trả về danh sách món + tổng tiền hóa đơn mới nhất.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const auth = await requireAdminUser();
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  const { id: rawBookingId } = await context.params;
  const parsedBookingId = bookingIdParamSchema.safeParse(rawBookingId);
  if (!parsedBookingId.success) {
    return NextResponse.json(
      { error: "Mã lượt đặt sân không đúng định dạng UUID." },
      { status: 400 },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu gửi lên không phải JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsedBody = upsertBookingServiceSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return NextResponse.json(
      {
        error: "Dữ liệu dịch vụ gắn vào sân chưa hợp lệ.",
        fieldErrors: parsedBody.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const bookingId = parsedBookingId.data;
  const { serviceItemId, quantity } = parsedBody.data;

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const [booking, serviceItem] = await Promise.all([
        tx.booking.findUnique({
          where: { id: bookingId },
          select: {
            id: true,
            status: true,
            totalPrice: true,
          },
        }),
        tx.serviceItem.findUnique({
          where: { id: serviceItemId },
          select: {
            id: true,
            name: true,
            unitPrice: true,
            isActive: true,
          },
        }),
      ]);

      if (!booking) {
        throw new PosServiceError("Không tìm thấy lượt đặt sân này.", 404);
      }

      if (booking.status === BookingStatus.CANCELLED) {
        throw new PosServiceError(
          "Không thể thêm dịch vụ vào lượt đặt sân đã bị hủy.",
          409,
        );
      }

      if (!serviceItem || !serviceItem.isActive) {
        throw new PosServiceError(
          "Mặt hàng dịch vụ không tồn tại hoặc đã ngừng bán.",
          404,
        );
      }

      if (quantity === 0) {
        await tx.bookingServiceItem.deleteMany({
          where: { bookingId, serviceItemId },
        });
      } else {
        const lineTotal = quantity * serviceItem.unitPrice;
        await tx.bookingServiceItem.upsert({
          where: {
            bookingId_serviceItemId: {
              bookingId,
              serviceItemId,
            },
          },
          update: {
            quantity,
            unitPrice: serviceItem.unitPrice,
            lineTotal,
          },
          create: {
            bookingId,
            serviceItemId,
            quantity,
            unitPrice: serviceItem.unitPrice,
            lineTotal,
          },
        });
      }

      // Tính lại tổng tiền dịch vụ (serviceTotal) chính xác từ toàn bộ chi tiết trên Neon
      const allLines = await tx.bookingServiceItem.findMany({
        where: { bookingId },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          serviceItemId: true,
          quantity: true,
          unitPrice: true,
          lineTotal: true,
          serviceItem: {
            select: {
              name: true,
              category: true,
              unit: true,
            },
          },
        },
      });

      const nextServiceTotal = allLines.reduce((sum, item) => sum + item.lineTotal, 0);

      await tx.booking.update({
        where: { id: bookingId },
        data: { serviceTotal: nextServiceTotal },
      });

      return {
        bookingId,
        courtTotalVnd: booking.totalPrice,
        serviceTotalVnd: nextServiceTotal,
        grandTotalVnd: booking.totalPrice + nextServiceTotal,
        serviceItems: allLines.map((line) => ({
          id: line.id,
          serviceItemId: line.serviceItemId,
          serviceName: line.serviceItem.name,
          category: line.serviceItem.category,
          unit: line.serviceItem.unit,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          lineTotal: line.lineTotal,
        })),
      };
    });

    return NextResponse.json({ success: true, ...updated }, { status: 200 });
  } catch (error: unknown) {
    if (error instanceof PosServiceError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.statusCode },
      );
    }

    console.error("[POST /api/bookings/[id]/services] Lỗi POS dịch vụ:", error);
    return NextResponse.json(
      { success: false, error: "Không thể cập nhật dịch vụ cho sân lúc này." },
      { status: 500 },
    );
  }
}
