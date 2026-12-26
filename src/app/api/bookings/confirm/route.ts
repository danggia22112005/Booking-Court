import {
  BookingStatus,
  BookingType,
  CourtStatus,
  MatchRequestStatus,
  NotificationType,
  Prisma,
} from "@prisma/client";
import { NextResponse } from "next/server";
import { getCurrentSessionUser, isAdminRole } from "@/lib/auth";
import {
  ACTIVE_OCCUPYING_STATUSES,
  getVietnamNowInfo,
  releaseExpiredPendingBookings,
} from "@/lib/booking-holds";
import { createUserNotification } from "@/lib/notifications";
import { calculateDynamicCourtPrice, isPastSlotForDate } from "@/lib/pricing";
import { prisma } from "@/lib/prisma";
import { confirmBookingSchema } from "@/schemas/matchmaking.schema";

class BookingConfirmError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "BookingConfirmError";
    this.statusCode = statusCode;
  }
}

/**
 * POST /api/bookings/confirm
 * Điểm ghi dữ liệu chính thức theo nguyên tắc Human-in-the-loop từ trang Tìm vãng lai AI:
 * - JOIN_MATCH: Đăng ký người chơi vào bảng MatchParticipant (unique matchRequestId + userId chống trùng)
 *   của kèo tuyển vãng lai gắn trên Booking, đồng thời tăng currentPlayers và cập nhật status MATCHED khi đủ người.
 * - CREATE_BOOKING_AND_MATCH: Đặt sân mới (chống trùng lịch) và mở kèo tuyển vãng lai + đăng ký chủ kèo.
 */
export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu xác nhận không phải định dạng JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = confirmBookingSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Thông tin xác nhận chốt kèo chưa hợp lệ.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const data = parsed.data;
  const sessionUser = await getCurrentSessionUser();
  // Nếu khách đã đăng nhập với vai trò PLAYER thì luôn dùng đúng tài khoản phiên đó
  const effectiveUserId =
    sessionUser && !isAdminRole(sessionUser.role) ? sessionUser.id : data.userId;
  const targetDate = new Date(`${data.bookingDate}T00:00:00.000Z`);

  try {
    // Nhả các đơn giữ chỗ quá hạn 15 phút trước khi kiểm tra sân trống
    await releaseExpiredPendingBookings();

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: effectiveUserId },
        select: {
          id: true,
          fullName: true,
          skillLevel: true,
          isBlocked: true,
        },
      });

      if (!user) {
        throw new BookingConfirmError(
          "Không tìm thấy tài khoản người chơi trong hệ thống.",
          404,
        );
      }

      if (user.isBlocked) {
        throw new BookingConfirmError(
          "Tài khoản của bạn đang bị tạm khóa quyền đặt sân và tham gia kèo. Vui lòng liên hệ quầy lễ tân.",
          403,
        );
      }

      // Trường hợp A (Chính): Đăng ký người chơi vào MatchParticipant của kèo vãng lai có sẵn
      if (data.actionType === "JOIN_MATCH") {
        if (!data.matchRequestId) {
          throw new BookingConfirmError("Thiếu mã kèo vãng lai cần đăng ký.", 400);
        }

        const matchRequest = await tx.matchRequest.findUnique({
          where: { id: data.matchRequestId },
          include: {
            booking: {
              select: {
                id: true,
                bookingDate: true,
                startTime: true,
                endTime: true,
                totalPrice: true,
                status: true,
                court: {
                  select: {
                    id: true,
                    name: true,
                    district: true,
                    address: true,
                  },
                },
              },
            },
          },
        });

        if (!matchRequest) {
          throw new BookingConfirmError("Không tìm thấy kèo tuyển vãng lai này.", 404);
        }

        if (matchRequest.booking.status !== BookingStatus.CONFIRMED) {
          throw new BookingConfirmError(
            "Lịch đặt sân gắn với kèo này đã bị hủy, không thể đăng ký tham gia.",
            409,
          );
        }

        if (matchRequest.status !== MatchRequestStatus.OPEN) {
          throw new BookingConfirmError(
            "Kèo vãng lai này đã đủ người hoặc không còn nhận thêm đăng ký.",
            409,
          );
        }

        if (matchRequest.currentPlayers >= matchRequest.maxPlayers) {
          throw new BookingConfirmError("Kèo vãng lai này đã đủ sĩ số tối đa.", 409);
        }

        if (matchRequest.creatorId === user.id) {
          throw new BookingConfirmError(
            "Bạn chính là chủ kèo này rồi, không cần đăng ký vãng lai thêm.",
            409,
          );
        }

        // Kiểm tra chống đăng ký trùng trong bảng MatchParticipant
        const existingParticipant = await tx.matchParticipant.findUnique({
          where: {
            matchRequestId_userId: {
              matchRequestId: matchRequest.id,
              userId: user.id,
            },
          },
          select: { id: true },
        });

        if (existingParticipant) {
          throw new BookingConfirmError(
            "Bạn đã đăng ký tham gia kèo vãng lai này trước đó rồi!",
            409,
          );
        }

        // 1. Tạo bản ghi đăng ký chính thức trong MatchParticipant
        const participant = await tx.matchParticipant.create({
          data: {
            matchRequestId: matchRequest.id,
            userId: user.id,
          },
          select: {
            id: true,
            joinedAt: true,
          },
        });

        // 2. Cập nhật số người tham gia và trạng thái MatchRequest
        const nextPlayersCount = matchRequest.currentPlayers + 1;
        const nextStatus =
          nextPlayersCount >= matchRequest.maxPlayers
            ? MatchRequestStatus.MATCHED
            : MatchRequestStatus.OPEN;

        const updatedMatch = await tx.matchRequest.update({
          where: { id: matchRequest.id },
          data: {
            currentPlayers: nextPlayersCount,
            status: nextStatus,
          },
          select: {
            id: true,
            status: true,
            currentPlayers: true,
            maxPlayers: true,
            feePerPlayer: true,
            preferredDate: true,
            startTime: true,
            endTime: true,
            district: true,
          },
        });

        // Gửi thông báo cho chủ kèo biết có người chơi vãng lai vừa tham gia
        await createUserNotification(tx, {
          userId: matchRequest.creatorId,
          type: NotificationType.MATCH_JOINED,
          title: `${user.fullName} vừa tham gia kèo ${matchRequest.booking.court.name}!`,
          message: `Kèo ${matchRequest.startTime}–${matchRequest.endTime} hiện có ${nextPlayersCount}/${matchRequest.maxPlayers} người${
            nextStatus === MatchRequestStatus.MATCHED ? " (đã đủ đội hình!)" : "."
          }`,
          linkUrl: "/my-bookings",
        });

        return {
          actionType: data.actionType,
          participantId: participant.id,
          joinedAt: participant.joinedAt.toISOString(),
          message:
            nextStatus === MatchRequestStatus.MATCHED
              ? `Chốt kèo vãng lai thành công cho ${user.fullName}! Kèo đã đủ ${nextPlayersCount}/${matchRequest.maxPlayers} người và chuyển sang trạng thái MATCHED.`
              : `Đăng ký vãng lai thành công cho ${user.fullName}! Sĩ số hiện tại: ${nextPlayersCount}/${matchRequest.maxPlayers} người.`,
          booking: {
            id: matchRequest.booking.id,
            bookingDate: matchRequest.booking.bookingDate.toISOString().slice(0, 10),
            startTime: matchRequest.booking.startTime,
            endTime: matchRequest.booking.endTime,
            totalPrice: matchRequest.booking.totalPrice,
            status: matchRequest.booking.status,
            court: matchRequest.booking.court,
          },
          matchRequest: {
            id: updatedMatch.id,
            status: updatedMatch.status,
            currentPlayers: updatedMatch.currentPlayers,
            maxPlayers: updatedMatch.maxPlayers,
            feePerPlayer: updatedMatch.feePerPlayer,
            preferredDate: updatedMatch.preferredDate.toISOString().slice(0, 10),
            startTime: updatedMatch.startTime,
            endTime: updatedMatch.endTime,
            district: updatedMatch.district,
          },
        };
      }

      // Trường hợp B: Đặt sân trống mới + Mở kèo tuyển vãng lai mới + Ghi chủ kèo vào MatchParticipant
      if (!data.courtId) {
        throw new BookingConfirmError("Thiếu mã sân cần đặt.", 400);
      }

      const court = await tx.court.findUnique({
        where: { id: data.courtId },
        select: {
          id: true,
          name: true,
          address: true,
          district: true,
          pricePerHour: true,
          peakPricePerHour: true,
          weekendPricePerHour: true,
          peakStartTime: true,
          openTime: true,
          closeTime: true,
          status: true,
        },
      });

      if (!court) {
        throw new BookingConfirmError("Không tìm thấy sân được chọn.", 404);
      }

      if (court.status !== CourtStatus.ACTIVE) {
        throw new BookingConfirmError(
          `Sân "${court.name}" hiện đang bảo trì, không thể đặt lịch.`,
          409,
        );
      }

      if (data.startTime < court.openTime || data.endTime > court.closeTime) {
        throw new BookingConfirmError(
          `Khung giờ ${data.startTime}–${data.endTime} nằm ngoài giờ mở cửa (${court.openTime}–${court.closeTime}) của ${court.name}.`,
          400,
        );
      }

      const vnNow = getVietnamNowInfo();
      if (
        isPastSlotForDate(
          data.bookingDate,
          data.startTime,
          vnNow.todayStr,
          vnNow.currentMinutes,
        )
      ) {
        throw new BookingConfirmError(
          `Khung giờ ${data.startTime}–${data.endTime} ngày ${data.bookingDate} đã trôi qua, không thể mở kèo.`,
          400,
        );
      }

      const overlappingBooking = await tx.booking.findFirst({
        where: {
          courtId: court.id,
          bookingDate: targetDate,
          status: { in: ACTIVE_OCCUPYING_STATUSES },
          startTime: { lt: data.endTime },
          endTime: { gt: data.startTime },
        },
        select: { id: true, startTime: true, endTime: true },
      });

      if (overlappingBooking) {
        throw new BookingConfirmError(
          `Rất tiếc, ${court.name} khung ${overlappingBooking.startTime}–${overlappingBooking.endTime} vừa có người đặt trước!`,
          409,
        );
      }

      const totalPrice = calculateDynamicCourtPrice(
        data.bookingDate,
        data.startTime,
        data.endTime,
        court,
      ).totalPriceVnd;

      const createdBooking = await tx.booking.create({
        data: {
          courtId: court.id,
          userId: user.id,
          bookingType: BookingType.SINGLE,
          bookingDate: targetDate,
          startTime: data.startTime,
          endTime: data.endTime,
          totalPrice,
          status: BookingStatus.CONFIRMED,
        },
        select: {
          id: true,
          bookingDate: true,
          startTime: true,
          endTime: true,
          totalPrice: true,
          status: true,
          court: {
            select: {
              id: true,
              name: true,
              district: true,
              address: true,
            },
          },
        },
      });

      const userSkillNumber = Number(user.skillLevel);
      const minSkill =
        data.levelMin ?? Math.max(1.0, Number((userSkillNumber - 0.5).toFixed(1)));
      const maxSkill =
        data.levelMax ?? Math.min(5.0, Number((userSkillNumber + 0.5).toFixed(1)));
      const feePerPlayer = data.feePerPlayer ?? Math.round(totalPrice / 4);

      const createdMatch = await tx.matchRequest.create({
        data: {
          creatorId: user.id,
          bookingId: createdBooking.id,
          sportType: data.sportType,
          preferredDate: targetDate,
          startTime: data.startTime,
          endTime: data.endTime,
          district: createdBooking.court.district,
          currentPlayers: 1,
          maxPlayers: 4,
          feePerPlayer,
          levelMin: Math.min(minSkill, maxSkill),
          levelMax: Math.max(minSkill, maxSkill),
          note:
            data.note ??
            `Đã đặt sẵn ${createdBooking.court.name}, mở tuyển vãng lai qua SmartCourt AI.`,
          status: MatchRequestStatus.OPEN,
        },
        select: {
          id: true,
          status: true,
          currentPlayers: true,
          maxPlayers: true,
          feePerPlayer: true,
          preferredDate: true,
          startTime: true,
          endTime: true,
          district: true,
        },
      });

      const participant = await tx.matchParticipant.create({
        data: {
          matchRequestId: createdMatch.id,
          userId: user.id,
        },
        select: {
          id: true,
          joinedAt: true,
        },
      });

      return {
        actionType: data.actionType,
        participantId: participant.id,
        joinedAt: participant.joinedAt.toISOString(),
        message: `Đặt ${createdBooking.court.name} và mở kèo tuyển vãng lai thành công!`,
        booking: {
          id: createdBooking.id,
          bookingDate: createdBooking.bookingDate.toISOString().slice(0, 10),
          startTime: createdBooking.startTime,
          endTime: createdBooking.endTime,
          totalPrice: createdBooking.totalPrice,
          status: createdBooking.status,
          court: createdBooking.court,
        },
        matchRequest: {
          id: createdMatch.id,
          status: createdMatch.status,
          currentPlayers: createdMatch.currentPlayers,
          maxPlayers: createdMatch.maxPlayers,
          feePerPlayer: createdMatch.feePerPlayer,
          preferredDate: createdMatch.preferredDate.toISOString().slice(0, 10),
          startTime: createdMatch.startTime,
          endTime: createdMatch.endTime,
          district: createdMatch.district,
        },
      };
    });

    return NextResponse.json(
      { success: true, ...result },
      { status: data.actionType === "CREATE_BOOKING_AND_MATCH" ? 201 : 200 },
    );
  } catch (error: unknown) {
    if (error instanceof BookingConfirmError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.statusCode },
      );
    }

    // Bắt thêm lỗi ràng buộc unique (matchRequestId, userId) ở tầng PostgreSQL phòng race condition
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Bạn đã đăng ký tham gia kèo vãng lai này rồi!",
        },
        { status: 409 },
      );
    }

    console.error("[Bookings Confirm] Lỗi giao dịch DB:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Không thể hoàn tất xác nhận chốt kèo. Vui lòng thử lại sau.",
      },
      { status: 500 },
    );
  }
}
