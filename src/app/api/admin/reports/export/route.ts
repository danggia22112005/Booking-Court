import { BookingStatus, Prisma } from "@prisma/client";
import { connection, NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import { PAYMENT_METHOD_LABELS } from "@/lib/booking-holds";
import { prisma } from "@/lib/prisma";
import { dateStringSchema } from "@/schemas/matchmaking.schema";

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (str.includes(",") || str.includes("\"") || str.includes("\n")) {
    return `"${str.replace(/"/g, "\"\"")}"`;
  }
  return str;
}

const BOOKING_STATUS_VI: Record<BookingStatus, string> = {
  PENDING: "Chờ duyệt",
  CONFIRMED: "Đã chốt sân",
  COMPLETED: "Hoàn thành",
  CANCELLED: "Đã hủy",
};

/**
 * GET /api/admin/reports/export?fromDate=YYYY-MM-DD&toDate=YYYY-MM-DD
 * Xuất báo cáo Doanh thu Excel (.csv kèm UTF-8 BOM để mở tiếng Việt chuẩn trên Microsoft Excel).
 */
export async function GET(request: Request): Promise<NextResponse> {
  await connection();
  const auth = await requireAdminUser();
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  const { searchParams } = new URL(request.url);
  const fromParam = searchParams.get("fromDate") ?? undefined;
  const toParam = searchParams.get("toDate") ?? undefined;

  if (fromParam && !dateStringSchema.safeParse(fromParam).success) {
    return NextResponse.json({ error: "Ngày bắt đầu (fromDate) không hợp lệ." }, { status: 400 });
  }
  if (toParam && !dateStringSchema.safeParse(toParam).success) {
    return NextResponse.json({ error: "Ngày kết thúc (toDate) không hợp lệ." }, { status: 400 });
  }

  try {
    const where: Prisma.BookingWhereInput = {};
    if (fromParam || toParam) {
      where.bookingDate = {
        ...(fromParam ? { gte: new Date(`${fromParam}T00:00:00.000Z`) } : {}),
        ...(toParam ? { lte: new Date(`${toParam}T00:00:00.000Z`) } : {}),
      };
    }

    const bookings = await prisma.booking.findMany({
      where,
      orderBy: [{ bookingDate: "desc" }, { startTime: "asc" }],
      take: 1000,
      select: {
        id: true,
        bookingDate: true,
        startTime: true,
        endTime: true,
        bookingType: true,
        status: true,
        paymentMethod: true,
        paymentStatus: true,
        totalPrice: true,
        serviceTotal: true,
        paidAmount: true,
        user: { select: { fullName: true, phone: true } },
        court: { select: { name: true, sportType: true } },
        serviceItems: {
          select: {
            quantity: true,
            serviceItem: { select: { name: true } },
          },
        },
      },
    });

    const headers = [
      "Mã Hóa Đơn",
      "Ngày Chơi",
      "Khung Giờ",
      "Sân",
      "Môn Thể Thao",
      "Khách Hàng",
      "Số Điện Thoại",
      "Loại Đặt",
      "Trạng Thái Sân",
      "Hình Thức Thanh Toán",
      "Trạng Thái Thanh Toán",
      "Tiền Sân (VNĐ)",
      "Tiền Cầu/Nước (VNĐ)",
      "Tổng Bill (VNĐ)",
      "Đã Thu (VNĐ)",
      "Chi Tiết Dịch Vụ",
    ];

    const lines: string[] = [headers.map(escapeCsvCell).join(",")];

    let sumCourt = 0;
    let sumService = 0;
    let sumGrand = 0;
    let sumPaid = 0;

    for (const b of bookings) {
      const grand = b.totalPrice + b.serviceTotal;
      const effectivePaid = b.paymentStatus === "PAID" ? grand : b.paidAmount;
      if (b.status === BookingStatus.CONFIRMED || b.status === BookingStatus.COMPLETED) {
        sumCourt += b.totalPrice;
        sumService += b.serviceTotal;
        sumGrand += grand;
        sumPaid += effectivePaid;
      }

      const posDetail = b.serviceItems
        .map((s) => `${s.quantity}x ${s.serviceItem.name}`)
        .join("; ");

      lines.push(
        [
          `HD-${b.id.slice(0, 8).toUpperCase()}`,
          b.bookingDate.toISOString().slice(0, 10),
          `${b.startTime}-${b.endTime}`,
          b.court.name,
          b.court.sportType === "PICKLEBALL" ? "Pickleball" : "Cầu lông",
          b.user.fullName,
          b.user.phone ?? "",
          b.bookingType === "RECURRING" ? "Lịch cố định" : "Ngày lẻ",
          BOOKING_STATUS_VI[b.status],
          PAYMENT_METHOD_LABELS[b.paymentMethod],
          b.paymentStatus,
          b.totalPrice,
          b.serviceTotal,
          grand,
          effectivePaid,
          posDetail,
        ]
          .map(escapeCsvCell)
          .join(","),
      );
    }

    lines.push(
      [
        "TỔNG CỘNG (ĐƠN ĐÃ CHỐT)",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        sumCourt,
        sumService,
        sumGrand,
        sumPaid,
        "",
      ]
        .map(escapeCsvCell)
        .join(","),
    );

    // UTF-8 BOM để Microsoft Excel tự nhận diện dấu tiếng Việt hoàn hảo
    const csvWithBom = `\uFEFF${lines.join("\r\n")}`;
    const filename = `bao-cao-doanh-thu-smartcourt-${fromParam ?? "all"}-${toParam ?? "latest"}.csv`;

    return new NextResponse(csvWithBom, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (error: unknown) {
    console.error("[GET /api/admin/reports/export] Lỗi xuất báo cáo CSV:", error);
    return NextResponse.json(
      { error: "Không thể xuất file báo cáo doanh thu lúc này." },
      { status: 500 },
    );
  }
}
