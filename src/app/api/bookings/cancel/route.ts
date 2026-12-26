import { BookingStatus, MatchRequestStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { getCurrentSessionUser, isAdminRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  evaluateSuddenCancellation,
  SUDDEN_BOOKING_CANCEL_PENALTY,
} from "@/lib/recovery-tools";
import { cancelBookingSchema } from "@/schemas/cancellation.schema";

class CancelBookingError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "CancelBookingError";
    this.statusCode = statusCode;
  }
}

/**
 * POST /api/bookings/cancel
 * Hủy một lượt đặt sân (Booking) trong Transaction:
 * - Chuyển trạng thái Booking -> CANCELLED (kèm cancelReason, cancelledAt).
 * - Nếu có MatchRequest đi kèm -> chuyển sang CANCELLED.
 * - Nếu hủy đột xuất (< 6 tiếng trước giờ chơi hoặc bật simulateSudden để demo) -> trừ 10 điểm uy tín.
 */
export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu gửi lên không phải định dạng JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = cancelBookingSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Thông tin hủy đặt sân chưa hợp lệ.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const { bookingId, userId, cancelReason, simulateSudden } = parsed.data;
  const sessionUser = await getCurrentSessionUser();
  const effectiveUserId =
    sessionUser && !isAdminRole(sessionUser.role) ? sessionUser.id : userId;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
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
              district: true,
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
        throw new CancelBookingError("Không tìm thấy lượt đặt sân này.", 404);
      }

      if (booking.userId !== effectiveUserId) {
        throw new CancelBookingError(
          "Bạn không phải người đặt lượt sân này nên không có quyền hủy.",
          403,
        );
      }

      if (
        booking.status !== BookingStatus.CONFIRMED &&
        booking.status !== BookingStatus.PENDING
      ) {
        throw new CancelBookingError(
          "Lượt đặt sân này đã bị hủy hoặc đã hoàn thành trước đó.",
          409,
        );
      }

      const wasPending = booking.status === BookingStatus.PENDING;
      const bookingDateStr = booking.bookingDate.toISOString().slice(0, 10);
      const { isSuddenByClock, hoursUntilStart } = evaluateSuddenCancellation(
        bookingDateStr,
        booking.startTime,
      );
      // Hủy đơn đang chờ duyệt (PENDING) không tính là hủy kèo đột xuất làm giảm điểm uy tín
      const isSuddenCancellation = !wasPending && (isSuddenByClock || Boolean(simulateSudden));
      const now = new Date();

      await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: BookingStatus.CANCELLED,
          holdExpiresAt: null,
          cancelReason,
          cancelledAt: now,
        },
      });

      let cancelledMatchRequestId: string | null = null;
      if (
        booking.matchRequest &&
        (booking.matchRequest.status === MatchRequestStatus.OPEN ||
          booking.matchRequest.status === MatchRequestStatus.MATCHED)
      ) {
        await tx.matchRequest.update({
          where: { id: booking.matchRequest.id },
          data: { status: MatchRequestStatus.CANCELLED },
        });
        cancelledMatchRequestId = booking.matchRequest.id;
      }

      let newReliabilityScore = booking.user.reliabilityScore;
      let reliabilityDelta = 0;

      if (isSuddenCancellation) {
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

      return {
        bookingId: booking.id,
        wasPending,
        cancelledMatchRequestId,
        courtName: booking.court.name,
        sportType: booking.court.sportType,
        bookingDate: bookingDateStr,
        startTime: booking.startTime,
        endTime: booking.endTime,
        totalPrice: booking.totalPrice,
        isSuddenCancellation,
        hoursUntilStart,
        reliabilityDelta,
        newReliabilityScore,
        message: wasPending
          ? `Đã hủy giữ chỗ ${booking.court.name} (${booking.startTime}–${booking.endTime}) và nhả lại khung giờ trống. Không ảnh hưởng điểm uy tín.`
          : isSuddenCancellation
            ? `Đã hủy ${booking.court.name} (${booking.startTime}–${booking.endTime}). Do hủy sát giờ, điểm uy tín giảm ${Math.abs(reliabilityDelta)} điểm (còn ${newReliabilityScore}/100) và hệ thống sẵn sàng chạy AI điều phối lấp trống sân.`
            : `Đã hủy ${booking.court.name} (${booking.startTime}–${booking.endTime}) thành công. Không bị trừ điểm uy tín do hủy sớm.`,
      };
    });

    return NextResponse.json({ success: true, ...result }, { status: 200 });
  } catch (error: unknown) {
    if (error instanceof CancelBookingError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.statusCode },
      );
    }

    console.error("[POST /api/bookings/cancel] Lỗi hủy đặt sân:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Không thể hủy lượt đặt sân lúc này. Vui lòng thử lại sau.",
      },
      { status: 500 },
    );
  }
}
