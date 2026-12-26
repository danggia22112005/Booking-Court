import {
  BookingStatus,
  MatchRequestStatus,
  NotificationType,
} from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/auth";
import { createUserNotification } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import {
  evaluateSuddenCancellation,
  SUDDEN_BOOKING_CANCEL_PENALTY,
} from "@/lib/recovery-tools";

const bookingIdSchema = z.string().uuid("Mã lượt đặt sân không hợp lệ");

const adminCancelBookingSchema = z.object({
  cancelReason: z
    .string()
    .trim()
    .min(3, "Vui lòng nhập lý do hủy sân (ít nhất 3 ký tự)")
    .max(300, "Lý do hủy tối đa 300 ký tự"),
  refundPolicy: z.enum(["FORFEIT_DEPOSIT", "REFUND_CUSTOMER", "NO_CHARGE"], {
    error: "Chính sách xử lý tiền cọc không hợp lệ",
  }),
  deductReliability: z.boolean().optional().default(true),
});

const REFUND_POLICY_LABELS: Record<
  z.infer<typeof adminCancelBookingSchema>["refundPolicy"],
  string
> = {
  FORFEIT_DEPOSIT: "Giữ cọc do hủy sát giờ",
  REFUND_CUSTOMER: "Hoàn tiền / Bảo lưu cọc cho khách",
  NO_CHARGE: "Hủy miễn phí (chưa thu tiền)",
};

class AdminCancelError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "AdminCancelError";
    this.statusCode = statusCode;
  }
}

/**
 * POST /api/admin/bookings/[id]/cancel
 * Chủ sân / Lễ tân hủy trực tiếp lượt đặt sân (VD: khách đặt 17:00 đã cọc nhưng 16:30 gọi điện báo hủy):
 * - Chuyển Booking -> CANCELLED, nhả ngay khung giờ trống trên sơ đồ 8 sân.
 * - Hỗ trợ 3 chính sách xử lý tiền cọc: Giữ cọc (FORFEIT_DEPOSIT), Hoàn/Bảo lưu cọc (REFUND_CUSTOMER), Miễn phí (NO_CHARGE).
 * - Hủy kèm MatchRequest (nếu có), trừ điểm uy tín nếu chủ sân chọn phạt hủy sát giờ, và bắn Notification cho khách.
 */
export async function POST(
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
    return NextResponse.json(
      { error: "Mã lượt đặt sân cần hủy không hợp lệ." },
      { status: 400 },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu hủy sân không phải JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = adminCancelBookingSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Thông tin hủy sân chưa hợp lệ.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const { cancelReason, refundPolicy, deductReliability } = parsed.data;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: parsedId.data },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              reliabilityScore: true,
            },
          },
          court: {
            select: {
              id: true,
              name: true,
              sportType: true,
            },
          },
          matchRequest: {
            select: {
              id: true,
              status: true,
            },
          },
        },
      });

      if (!booking) {
        throw new AdminCancelError("Không tìm thấy lượt đặt sân này.", 404);
      }

      if (
        booking.status !== BookingStatus.CONFIRMED &&
        booking.status !== BookingStatus.PENDING
      ) {
        throw new AdminCancelError(
          "Lượt đặt sân này đã bị hủy hoặc đã hoàn tất trước đó.",
          409,
        );
      }

      const wasConfirmed = booking.status === BookingStatus.CONFIRMED;
      const bookingDateStr = booking.bookingDate.toISOString().slice(0, 10);
      const { isSuddenByClock, hoursUntilStart } = evaluateSuddenCancellation(
        bookingDateStr,
        booking.startTime,
      );

      const policyLabel = REFUND_POLICY_LABELS[refundPolicy];
      const fullReason = `[${policyLabel}] ${cancelReason} (Lễ tân ${auth.user.fullName} xử lý)`;
      const now = new Date();

      await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: BookingStatus.CANCELLED,
          holdExpiresAt: null,
          cancelReason: fullReason,
          cancelledAt: now,
          ...(refundPolicy === "REFUND_CUSTOMER" ? { paidAmount: 0 } : {}),
        },
      });

      // Hủy kèo tuyển vãng lai đi kèm nếu đang mở
      if (
        booking.matchRequest &&
        (booking.matchRequest.status === MatchRequestStatus.OPEN ||
          booking.matchRequest.status === MatchRequestStatus.MATCHED)
      ) {
        await tx.matchRequest.update({
          where: { id: booking.matchRequest.id },
          data: { status: MatchRequestStatus.CANCELLED },
        });
      }

      // Trừ điểm uy tín nếu chủ sân bật trừ điểm cho đơn đã chốt bị hủy sát giờ
      let newReliabilityScore = booking.user.reliabilityScore;
      let reliabilityDelta = 0;

      if (wasConfirmed && deductReliability) {
        newReliabilityScore = Math.max(
          0,
          booking.user.reliabilityScore - SUDDEN_BOOKING_CANCEL_PENALTY,
        );
        reliabilityDelta = newReliabilityScore - booking.user.reliabilityScore;

        await tx.user.update({
          where: { id: booking.user.id },
          data: { reliabilityScore: newReliabilityScore },
        });
      }

      // Bắn thông báo ngay tới tài khoản khách hàng
      await createUserNotification(tx, {
        userId: booking.user.id,
        type: NotificationType.BOOKING_REJECTED,
        title: `Lễ tân đã hủy lịch ${booking.court.name} (${booking.startTime}–${booking.endTime})`,
        message: `${policyLabel}. Lý do: ${cancelReason}${
          reliabilityDelta < 0
            ? ` (Điểm uy tín giảm ${Math.abs(reliabilityDelta)} điểm, còn ${newReliabilityScore}/100).`
            : "."
        }`,
        linkUrl: "/my-bookings",
      });

      return {
        bookingId: booking.id,
        wasConfirmed,
        customerId: booking.user.id,
        customerName: booking.user.fullName,
        courtName: booking.court.name,
        bookingDate: bookingDateStr,
        startTime: booking.startTime,
        endTime: booking.endTime,
        refundPolicy,
        policyLabel,
        isSuddenCancellation: wasConfirmed && (isSuddenByClock || deductReliability),
        hoursUntilStart,
        reliabilityDelta,
        newReliabilityScore,
        message: `Đã hủy ${booking.court.name} (${booking.startTime}–${booking.endTime}) của ${booking.user.fullName} — ${policyLabel}. Khung giờ đã được nhả trống!`,
      };
    });

    return NextResponse.json({ success: true, ...result }, { status: 200 });
  } catch (error: unknown) {
    if (error instanceof AdminCancelError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.statusCode },
      );
    }

    console.error("[POST /api/admin/bookings/[id]/cancel] Lỗi hủy sân tại quầy:", error);
    return NextResponse.json(
      { success: false, error: "Không thể hủy lượt đặt sân lúc này. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}
