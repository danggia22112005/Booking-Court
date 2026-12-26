import { MatchRequestStatus, NotificationType } from "@prisma/client";
import { NextResponse } from "next/server";
import { getCurrentSessionUser, isAdminRole } from "@/lib/auth";
import { createUserNotification } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import {
  evaluateSuddenCancellation,
  SUDDEN_MATCH_WITHDRAW_PENALTY,
} from "@/lib/recovery-tools";
import { withdrawMatchSchema } from "@/schemas/cancellation.schema";

class WithdrawMatchError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "WithdrawMatchError";
    this.statusCode = statusCode;
  }
}

/**
 * POST /api/matches/withdraw
 * Người chơi vãng lai rút khỏi một kèo đã đăng ký (xóa bản ghi MatchParticipant, giảm currentPlayers,
 * mở lại kèo về OPEN nếu trước đó đang MATCHED, trừ 8 điểm uy tín nếu rút đột xuất sát giờ).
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

  const parsed = withdrawMatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Thông tin rút khỏi kèo vãng lai chưa hợp lệ.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const { matchRequestId, userId, cancelReason, simulateSudden } = parsed.data;
  const sessionUser = await getCurrentSessionUser();
  const effectiveUserId =
    sessionUser && !isAdminRole(sessionUser.role) ? sessionUser.id : userId;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const matchRequest = await tx.matchRequest.findUnique({
        where: { id: matchRequestId },
        include: {
          booking: {
            select: {
              court: {
                select: { name: true },
              },
            },
          },
        },
      });

      if (!matchRequest) {
        throw new WithdrawMatchError("Không tìm thấy kèo vãng lai này.", 404);
      }

      if (matchRequest.creatorId === effectiveUserId) {
        throw new WithdrawMatchError(
          "Bạn là chủ kèo. Vui lòng hủy trực tiếp lượt đặt sân trong mục 'Sân tôi đã đặt'.",
          409,
        );
      }

      const participant = await tx.matchParticipant.findUnique({
        where: {
          matchRequestId_userId: {
            matchRequestId,
            userId: effectiveUserId,
          },
        },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              reliabilityScore: true,
            },
          },
        },
      });

      if (!participant) {
        throw new WithdrawMatchError(
          "Bạn không nằm trong danh sách đăng ký của kèo vãng lai này.",
          404,
        );
      }

      const preferredDateStr = matchRequest.preferredDate.toISOString().slice(0, 10);
      const { isSuddenByClock, hoursUntilStart } = evaluateSuddenCancellation(
        preferredDateStr,
        matchRequest.startTime,
      );
      const isSuddenCancellation = isSuddenByClock || Boolean(simulateSudden);

      // 1. Xóa đăng ký vãng lai khỏi bảng MatchParticipant
      await tx.matchParticipant.delete({
        where: { id: participant.id },
      });

      // 2. Giảm currentPlayers và mở lại trạng thái OPEN nếu trước đó đang MATCHED
      const nextPlayersCount = Math.max(1, matchRequest.currentPlayers - 1);
      const nextStatus =
        matchRequest.status === MatchRequestStatus.MATCHED
          ? MatchRequestStatus.OPEN
          : matchRequest.status;

      await tx.matchRequest.update({
        where: { id: matchRequest.id },
        data: {
          currentPlayers: nextPlayersCount,
          status: nextStatus,
        },
      });

      // 3. Nếu rút sát giờ -> trừ 8 điểm uy tín
      let newReliabilityScore = participant.user.reliabilityScore;
      let reliabilityDelta = 0;

      if (isSuddenCancellation) {
        newReliabilityScore = Math.max(
          0,
          participant.user.reliabilityScore - SUDDEN_MATCH_WITHDRAW_PENALTY,
        );
        reliabilityDelta = newReliabilityScore - participant.user.reliabilityScore;

        await tx.user.update({
          where: { id: participant.user.id },
          data: { reliabilityScore: newReliabilityScore },
        });
      }

      // 4. Thông báo ngay cho chủ kèo biết có thành viên vãng lai vừa rút
      await createUserNotification(tx, {
        userId: matchRequest.creatorId,
        type: NotificationType.SYSTEM,
        title: `${participant.user.fullName} vừa rút khỏi kèo ${matchRequest.booking.court.name}`,
        message: `Kèo khung ${matchRequest.startTime}–${matchRequest.endTime} hiện còn ${nextPlayersCount}/${matchRequest.maxPlayers} người (trạng thái ${nextStatus}). Lý do: ${cancelReason}`,
        linkUrl: "/my-bookings",
      });

      return {
        matchRequestId: matchRequest.id,
        courtName: matchRequest.booking.court.name,
        preferredDate: preferredDateStr,
        startTime: matchRequest.startTime,
        endTime: matchRequest.endTime,
        currentPlayers: nextPlayersCount,
        maxPlayers: matchRequest.maxPlayers,
        status: nextStatus,
        cancelReason,
        isSuddenCancellation,
        hoursUntilStart,
        reliabilityDelta,
        newReliabilityScore,
        message: isSuddenCancellation
          ? `Đã rút khỏi kèo tại ${matchRequest.booking.court.name} (${matchRequest.startTime}–${matchRequest.endTime}). Do rút sát giờ, điểm uy tín giảm ${Math.abs(reliabilityDelta)} điểm (còn ${newReliabilityScore}/100) và AI đang tìm người thế chỗ.`
          : `Đã rút khỏi kèo tại ${matchRequest.booking.court.name} (${matchRequest.startTime}–${matchRequest.endTime}) thành công. Sĩ số kèo hiện còn ${nextPlayersCount}/${matchRequest.maxPlayers}.`,
      };
    });

    return NextResponse.json({ success: true, ...result }, { status: 200 });
  } catch (error: unknown) {
    if (error instanceof WithdrawMatchError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.statusCode },
      );
    }

    console.error("[POST /api/matches/withdraw] Lỗi rút khỏi kèo:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Không thể rút khỏi kèo vãng lai lúc này. Vui lòng thử lại sau.",
      },
      { status: 500 },
    );
  }
}
