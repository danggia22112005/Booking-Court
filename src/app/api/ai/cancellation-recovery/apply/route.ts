import {
  BookingStatus,
  BookingType,
  CourtStatus,
  MatchRequestStatus,
  NotificationType,
  Prisma,
} from "@prisma/client";
import { NextResponse } from "next/server";
import {
  ACTIVE_OCCUPYING_STATUSES,
  releaseExpiredPendingBookings,
} from "@/lib/booking-holds";
import { createUserNotification } from "@/lib/notifications";
import { calculateDynamicCourtPrice } from "@/lib/pricing";
import { prisma } from "@/lib/prisma";
import { applyRecoverySchema } from "@/schemas/cancellation.schema";

class ApplyRecoveryError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "ApplyRecoveryError";
    this.statusCode = statusCode;
  }
}

/**
 * POST /api/ai/cancellation-recovery/apply
 * Bước Human-in-the-loop chính thức của Luồng AI #2:
 * Chỉ ghi dữ liệu vào Neon khi người dùng/chủ sân trực tiếp bấm "Xác nhận điều phối" trên thẻ đề xuất AI.
 */
export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu xác nhận điều phối không phải JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = applyRecoverySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Thông tin xác nhận điều phối chưa hợp lệ.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const data = parsed.data;

  try {
    await releaseExpiredPendingBookings();

    const result = await prisma.$transaction(async (tx) => {
      const candidate = await tx.user.findUnique({
        where: { id: data.candidateUserId },
        select: {
          id: true,
          fullName: true,
          isBlocked: true,
        },
      });

      if (!candidate) {
        throw new ApplyRecoveryError("Không tìm thấy ứng viên được chọn.", 404);
      }

      if (candidate.isBlocked) {
        throw new ApplyRecoveryError(
          `Tài khoản ${candidate.fullName} đang bị khóa quyền đặt sân, không thể điều phối.`,
          403,
        );
      }

      // Tình huống A: Chuyển suất sân vừa hủy cho ứng viên nhận lại (tạo Booking mới CONFIRMED)
      if (data.recoveryAction === "REBOOK_SLOT_FOR_PLAYER" && data.bookingId) {
        const cancelledBooking = await tx.booking.findUnique({
          where: { id: data.bookingId },
          include: {
            court: {
              select: {
                id: true,
                name: true,
                pricePerHour: true,
                peakPricePerHour: true,
                weekendPricePerHour: true,
                peakStartTime: true,
                status: true,
              },
            },
          },
        });

        if (!cancelledBooking) {
          throw new ApplyRecoveryError(
            "Không tìm thấy lượt đặt sân gốc để lấp trống.",
            404,
          );
        }

        if (cancelledBooking.court.status !== CourtStatus.ACTIVE) {
          throw new ApplyRecoveryError(
            `${cancelledBooking.court.name} hiện đang bảo trì.`,
            409,
          );
        }

        // Verify-on-Commit: kiểm tra lại khung giờ đó vẫn chưa bị ai khác đặt/giữ chỗ mất
        const overlap = await tx.booking.findFirst({
          where: {
            courtId: cancelledBooking.courtId,
            bookingDate: cancelledBooking.bookingDate,
            status: { in: ACTIVE_OCCUPYING_STATUSES },
            startTime: { lt: cancelledBooking.endTime },
            endTime: { gt: cancelledBooking.startTime },
          },
          select: { id: true, startTime: true, endTime: true },
        });

        if (overlap) {
          throw new ApplyRecoveryError(
            `Khung giờ ${overlap.startTime}–${overlap.endTime} tại ${cancelledBooking.court.name} vừa có người khác lấp trống trước đó!`,
            409,
          );
        }

        const bookingDateStr = cancelledBooking.bookingDate.toISOString().slice(0, 10);
        const basePrice = calculateDynamicCourtPrice(
          bookingDateStr,
          cancelledBooking.startTime,
          cancelledBooking.endTime,
          cancelledBooking.court,
        ).totalPriceVnd;
        const discount = data.discountPercent ?? 0;
        const finalPrice = Math.round((basePrice * (100 - discount)) / 100);

        const newBooking = await tx.booking.create({
          data: {
            courtId: cancelledBooking.courtId,
            userId: candidate.id,
            bookingType: BookingType.SINGLE,
            bookingDate: cancelledBooking.bookingDate,
            startTime: cancelledBooking.startTime,
            endTime: cancelledBooking.endTime,
            totalPrice: finalPrice,
            status: BookingStatus.CONFIRMED,
          },
          select: {
            id: true,
            bookingDate: true,
            startTime: true,
            endTime: true,
            totalPrice: true,
            status: true,
          },
        });

        await createUserNotification(tx, {
          userId: candidate.id,
          type: NotificationType.BOOKING_CREATED,
          title: `Bạn được điều phối suất giờ chót tại ${cancelledBooking.court.name}`,
          message: `Khung ${newBooking.startTime}–${newBooking.endTime} ngày ${bookingDateStr}${
            discount > 0 ? ` (ưu đãi giờ chót -${discount}%)` : ""
          } đã được giữ cho bạn.`,
          linkUrl: `/invoice/${newBooking.id}`,
        });

        return {
          recoveryAction: data.recoveryAction,
          newBookingId: newBooking.id,
          candidateName: candidate.fullName,
          finalPriceVnd: finalPrice,
          discountPercent: discount,
          message:
            discount > 0
              ? `Đã điều phối lấp trống ${cancelledBooking.court.name} (${newBooking.startTime}–${newBooking.endTime}) cho ${candidate.fullName} với ưu đãi giờ chót -${discount}%!`
              : `Đã điều phối lấp trống ${cancelledBooking.court.name} (${newBooking.startTime}–${newBooking.endTime}) cho ${candidate.fullName} thành công!`,
        };
      }

      // Tình huống B: Ghi danh ứng viên thế chỗ vào bảng MatchParticipant của kèo thiếu người
      if (
        data.recoveryAction === "ASSIGN_REPLACEMENT_PARTICIPANT" &&
        data.matchRequestId
      ) {
        const matchRequest = await tx.matchRequest.findUnique({
          where: { id: data.matchRequestId },
          include: {
            booking: {
              select: {
                status: true,
                court: { select: { name: true } },
              },
            },
          },
        });

        if (!matchRequest) {
          throw new ApplyRecoveryError("Không tìm thấy kèo vãng lai cần thế chỗ.", 404);
        }

        if (matchRequest.booking.status !== BookingStatus.CONFIRMED) {
          throw new ApplyRecoveryError("Lịch sân của kèo này đã bị hủy.", 409);
        }

        if (
          matchRequest.status !== MatchRequestStatus.OPEN ||
          matchRequest.currentPlayers >= matchRequest.maxPlayers
        ) {
          throw new ApplyRecoveryError(
            "Kèo vãng lai này đã đủ người trước khi xác nhận.",
            409,
          );
        }

        if (matchRequest.creatorId === candidate.id) {
          throw new ApplyRecoveryError("Ứng viên này chính là chủ kèo.", 409);
        }

        const existing = await tx.matchParticipant.findUnique({
          where: {
            matchRequestId_userId: {
              matchRequestId: matchRequest.id,
              userId: candidate.id,
            },
          },
          select: { id: true },
        });

        if (existing) {
          throw new ApplyRecoveryError(
            `${candidate.fullName} đã nằm trong danh sách kèo này rồi!`,
            409,
          );
        }

        const participant = await tx.matchParticipant.create({
          data: {
            matchRequestId: matchRequest.id,
            userId: candidate.id,
          },
          select: { id: true },
        });

        const nextPlayersCount = matchRequest.currentPlayers + 1;
        const nextStatus =
          nextPlayersCount >= matchRequest.maxPlayers
            ? MatchRequestStatus.MATCHED
            : MatchRequestStatus.OPEN;

        await tx.matchRequest.update({
          where: { id: matchRequest.id },
          data: {
            currentPlayers: nextPlayersCount,
            status: nextStatus,
          },
        });

        await Promise.all([
          createUserNotification(tx, {
            userId: candidate.id,
            type: NotificationType.MATCH_JOINED,
            title: `Bạn đã được ghi danh thế chỗ kèo ${matchRequest.booking.court.name}`,
            message: `Kèo khung ${matchRequest.startTime}–${matchRequest.endTime} hiện có ${nextPlayersCount}/${matchRequest.maxPlayers} người.`,
            linkUrl: "/my-bookings",
          }),
          createUserNotification(tx, {
            userId: matchRequest.creatorId,
            type: NotificationType.MATCH_JOINED,
            title: `${candidate.fullName} vừa thế chỗ kèo ${matchRequest.booking.court.name}!`,
            message: `AI đã điều phối thành công ứng viên thay thế (${nextPlayersCount}/${matchRequest.maxPlayers} người).`,
            linkUrl: "/my-bookings",
          }),
        ]);

        return {
          recoveryAction: data.recoveryAction,
          participantId: participant.id,
          candidateName: candidate.fullName,
          currentPlayers: nextPlayersCount,
          maxPlayers: matchRequest.maxPlayers,
          matchStatus: nextStatus,
          message: `Đã ghi danh thế chỗ thành công cho ${candidate.fullName} vào kèo ${matchRequest.booking.court.name} (${nextPlayersCount}/${matchRequest.maxPlayers}, trạng thái ${nextStatus})!`,
        };
      }

      throw new ApplyRecoveryError("Loại thao tác điều phối không hợp lệ.", 400);
    });

    return NextResponse.json({ success: true, ...result }, { status: 201 });
  } catch (error: unknown) {
    if (error instanceof ApplyRecoveryError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.statusCode },
      );
    }

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { success: false, error: "Ứng viên này đã đăng ký tham gia kèo này rồi!" },
        { status: 409 },
      );
    }

    console.error("[POST /api/ai/cancellation-recovery/apply] Lỗi giao dịch:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Không thể hoàn tất xác nhận điều phối trên Neon. Vui lòng thử lại.",
      },
      { status: 500 },
    );
  }
}
