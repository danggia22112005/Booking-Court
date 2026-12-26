import { connection, NextResponse } from "next/server";
import { releaseExpiredPendingBookings } from "@/lib/booking-holds";
import { prisma } from "@/lib/prisma";
import {
  type MyBookingItemDto,
  type MyBookingsResponseDto,
  myBookingsQuerySchema,
  type MyJoinedMatchItemDto,
} from "@/schemas/cancellation.schema";

/**
 * GET /api/my-bookings?userId=<uuid>
 * Trả về hồ sơ điểm uy tín, danh sách sân đã đặt và các kèo vãng lai người chơi đã đăng ký trên Neon.
 */
export async function GET(request: Request): Promise<NextResponse> {
  await connection();

  const { searchParams } = new URL(request.url);
  const parsed = myBookingsQuerySchema.safeParse({
    userId: searchParams.get("userId"),
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Thiếu hoặc sai định dạng mã người chơi (userId).",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const { userId } = parsed.data;

  try {
    await releaseExpiredPendingBookings();

    const [user, bookingsRaw, participantsRaw] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          fullName: true,
          skillLevel: true,
          reliabilityScore: true,
          preferredDistrict: true,
          preferredSport: true,
        },
      }),
      prisma.booking.findMany({
        where: { userId },
        orderBy: [{ status: "asc" }, { bookingDate: "asc" }, { startTime: "asc" }],
        select: {
          id: true,
          bookingType: true,
          recurringGroupId: true,
          bookingDate: true,
          startTime: true,
          endTime: true,
          totalPrice: true,
          serviceTotal: true,
          paymentMethod: true,
          paymentStatus: true,
          depositAmount: true,
          paidAmount: true,
          holdExpiresAt: true,
          status: true,
          cancelReason: true,
          cancelledAt: true,
          review: {
            select: { id: true },
          },
          court: {
            select: {
              id: true,
              name: true,
              sportType: true,
              district: true,
              address: true,
              pricePerHour: true,
              isIndoor: true,
            },
          },
          matchRequest: {
            select: {
              id: true,
              status: true,
              currentPlayers: true,
              maxPlayers: true,
              feePerPlayer: true,
              levelMin: true,
              levelMax: true,
              participants: {
                select: {
                  user: {
                    select: { fullName: true },
                  },
                },
              },
            },
          },
        },
      }),
      prisma.matchParticipant.findMany({
        where: {
          userId,
          // Chỉ lấy kèo do người khác mở để tránh trùng với mục "Sân tôi đã đặt"
          matchRequest: {
            creatorId: { not: userId },
          },
        },
        orderBy: { joinedAt: "desc" },
        select: {
          id: true,
          joinedAt: true,
          matchRequest: {
            select: {
              id: true,
              sportType: true,
              preferredDate: true,
              startTime: true,
              endTime: true,
              district: true,
              currentPlayers: true,
              maxPlayers: true,
              feePerPlayer: true,
              levelMin: true,
              levelMax: true,
              status: true,
              note: true,
              creator: {
                select: {
                  fullName: true,
                  skillLevel: true,
                },
              },
              booking: {
                select: {
                  court: {
                    select: {
                      id: true,
                      name: true,
                      address: true,
                      isIndoor: true,
                    },
                  },
                },
              },
            },
          },
        },
      }),
    ]);

    if (!user) {
      return NextResponse.json(
        { error: "Không tìm thấy người chơi trong cơ sở dữ liệu." },
        { status: 404 },
      );
    }

    const myBookedCourts: MyBookingItemDto[] = bookingsRaw.map((b) => ({
      id: b.id,
      bookingType: b.bookingType,
      recurringGroupId: b.recurringGroupId,
      bookingDate: b.bookingDate.toISOString().slice(0, 10),
      startTime: b.startTime,
      endTime: b.endTime,
      totalPrice: b.totalPrice,
      serviceTotal: b.serviceTotal,
      paymentMethod: b.paymentMethod,
      paymentStatus: b.paymentStatus,
      depositAmount: b.depositAmount,
      paidAmount: b.paidAmount,
      holdExpiresAt: b.holdExpiresAt ? b.holdExpiresAt.toISOString() : null,
      hasReview: Boolean(b.review),
      status: b.status,
      cancelReason: b.cancelReason,
      cancelledAt: b.cancelledAt ? b.cancelledAt.toISOString() : null,
      court: b.court,
      matchRequest: b.matchRequest
        ? {
            id: b.matchRequest.id,
            status: b.matchRequest.status,
            currentPlayers: b.matchRequest.currentPlayers,
            maxPlayers: b.matchRequest.maxPlayers,
            feePerPlayer: b.matchRequest.feePerPlayer,
            levelMin: Number(b.matchRequest.levelMin),
            levelMax: Number(b.matchRequest.levelMax),
            participantNames: b.matchRequest.participants.map(
              (p) => p.user.fullName,
            ),
          }
        : null,
    }));

    const myJoinedMatches: MyJoinedMatchItemDto[] = participantsRaw.map((p) => ({
      participantId: p.id,
      joinedAt: p.joinedAt.toISOString(),
      matchRequestId: p.matchRequest.id,
      sportType: p.matchRequest.sportType,
      preferredDate: p.matchRequest.preferredDate.toISOString().slice(0, 10),
      startTime: p.matchRequest.startTime,
      endTime: p.matchRequest.endTime,
      district: p.matchRequest.district,
      currentPlayers: p.matchRequest.currentPlayers,
      maxPlayers: p.matchRequest.maxPlayers,
      feePerPlayer: p.matchRequest.feePerPlayer,
      levelMin: Number(p.matchRequest.levelMin),
      levelMax: Number(p.matchRequest.levelMax),
      status: p.matchRequest.status,
      note: p.matchRequest.note,
      creatorName: p.matchRequest.creator.fullName,
      creatorSkill: Number(p.matchRequest.creator.skillLevel),
      court: p.matchRequest.booking.court,
    }));

    const response: MyBookingsResponseDto = {
      user: {
        id: user.id,
        fullName: user.fullName,
        skillLevel: Number(user.skillLevel),
        reliabilityScore: user.reliabilityScore,
        preferredDistrict: user.preferredDistrict,
        preferredSport: user.preferredSport,
      },
      myBookedCourts,
      myJoinedMatches,
    };

    return NextResponse.json(response, { status: 200 });
  } catch (error: unknown) {
    console.error("[GET /api/my-bookings] Lỗi truy vấn Neon:", error);
    return NextResponse.json(
      { error: "Không thể tải danh sách lịch đặt của bạn. Vui lòng thử lại sau." },
      { status: 500 },
    );
  }
}
