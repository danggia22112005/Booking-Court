import { BookingStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { adminCheckInSchema } from "@/schemas/notification-crm.schema";

const bookingIdSchema = z.string().uuid("Mã lượt đặt sân không hợp lệ");

/**
 * PATCH /api/admin/bookings/[id]/checkin
 * Thao tác lễ tân tại quầy: Check-in nhận sân (CHECK_IN), Hoàn tất buổi chơi (COMPLETE), hoặc hủy Check-in nhầm.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const auth = await requireAdminUser();
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  const { id } = await context.params;
  const parsedId = bookingIdSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Mã đơn không đúng định dạng UUID." }, { status: 400 });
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

  const parsed = adminCheckInSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Hành động check-in không hợp lệ." },
      { status: 400 },
    );
  }

  try {
    const existing = await prisma.booking.findUnique({
      where: { id: parsedId.data },
      select: {
        id: true,
        status: true,
        checkedInAt: true,
        user: { select: { fullName: true } },
        court: { select: { name: true } },
      },
    });

    if (!existing) {
      return NextResponse.json({ error: "Không tìm thấy lượt đặt sân này." }, { status: 404 });
    }

    if (existing.status === BookingStatus.CANCELLED) {
      return NextResponse.json(
        { error: "Không thể check-in cho lượt sân đã bị hủy." },
        { status: 409 },
      );
    }

    if (existing.status === BookingStatus.PENDING) {
      return NextResponse.json(
        { error: "Vui lòng duyệt chốt đơn trước khi bấm Check-in nhận sân." },
        { status: 409 },
      );
    }

    const { action } = parsed.data;
    const now = new Date();

    const updated = await prisma.booking.update({
      where: { id: existing.id },
      data:
        action === "CHECK_IN"
          ? { checkedInAt: now, status: BookingStatus.CONFIRMED }
          : action === "COMPLETE"
            ? {
                status: BookingStatus.COMPLETED,
                checkedInAt: existing.checkedInAt ?? now,
              }
            : { checkedInAt: null, status: BookingStatus.CONFIRMED },
      select: {
        id: true,
        status: true,
        checkedInAt: true,
      },
    });

    const msgMap = {
      CHECK_IN: `Đã Check-in nhận sân cho ${existing.user.fullName} tại ${existing.court.name}!`,
      COMPLETE: `Đã hoàn tất buổi chơi cho ${existing.user.fullName} tại ${existing.court.name}.`,
      UNDO_CHECK_IN: `Đã hủy trạng thái Check-in cho ${existing.user.fullName}.`,
    } as const;

    return NextResponse.json(
      {
        success: true,
        message: msgMap[action],
        status: updated.status,
        checkedInAt: updated.checkedInAt ? updated.checkedInAt.toISOString() : null,
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    console.error("[PATCH /api/admin/bookings/[id]/checkin] Lỗi:", error);
    return NextResponse.json(
      { error: "Không thể cập nhật trạng thái check-in lúc này." },
      { status: 500 },
    );
  }
}
