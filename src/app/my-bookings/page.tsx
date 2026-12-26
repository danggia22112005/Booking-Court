import { UserRole } from "@prisma/client";
import { connection } from "next/server";
import { Suspense } from "react";
import {
  type MyBookingsPlayerOption,
  MyBookingsWorkspace,
} from "@/components/my-bookings-workspace";
import { getCurrentSessionUser } from "@/lib/auth";
import { releaseExpiredPendingBookings } from "@/lib/booking-holds";
import { prisma } from "@/lib/prisma";
import type {
  MyBookingItemDto,
  MyBookingsResponseDto,
  MyJoinedMatchItemDto,
} from "@/schemas/cancellation.schema";

/**
 * Server Component tải danh sách người chơi cùng toàn bộ lịch sân & kèo vãng lai từ Neon.
 */
async function MyBookingsLoader() {
  await connection();
  await releaseExpiredPendingBookings();

  const [sessionUser, playersRaw] = await Promise.all([
    getCurrentSessionUser(),
    prisma.user.findMany({
    where: { role: UserRole.PLAYER },
    orderBy: [{ fullName: "asc" }],
    select: {
      id: true,
      fullName: true,
      skillLevel: true,
      reliabilityScore: true,
      preferredDistrict: true,
      preferredSport: true,
      _count: {
        select: {
          bookings: true,
        },
      },
      matchParticipants: {
        where: {
          matchRequest: {
            status: { in: ["OPEN", "MATCHED"] },
          },
        },
        select: {
          matchRequest: {
            select: { creatorId: true },
          },
        },
      },
    },
  }),
  ]);

  const players: MyBookingsPlayerOption[] = playersRaw.map((p) => {
    const joinedGuestCount = p.matchParticipants.filter(
      (mp) => mp.matchRequest.creatorId !== p.id,
    ).length;

    return {
      id: p.id,
      fullName: p.fullName,
      skillLevel: Number(p.skillLevel),
      reliabilityScore: p.reliabilityScore,
      bookedCount: p._count.bookings,
      joinedCount: joinedGuestCount,
    };
  });

  // Ưu tiên chọn tài khoản Khách hàng đang đăng nhập thật; nếu là khách xem chưa đăng nhập thì chọn tài khoản demo có dữ liệu
  const loggedInPlayerOption =
    sessionUser?.role === "PLAYER"
      ? players.find((p) => p.id === sessionUser.id)
      : undefined;

  const defaultPlayerMeta =
    loggedInPlayerOption ??
    players.find((p) => p.bookedCount > 0 && p.joinedCount > 0) ??
    players.find((p) => p.bookedCount > 0) ??
    players[0];

  if (!defaultPlayerMeta) {
    return (
      <div className="mx-auto max-w-4xl p-8 text-center text-sm text-slate-600">
        Chưa có dữ liệu người chơi trong cơ sở dữ liệu Neon.
      </div>
    );
  }

  const [user, bookingsRaw, participantsRaw] = await Promise.all([
    prisma.user.findUnique({
      where: { id: defaultPlayerMeta.id },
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
      where: { userId: defaultPlayerMeta.id },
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
                user: { select: { fullName: true } },
              },
            },
          },
        },
      },
    }),
    prisma.matchParticipant.findMany({
      where: {
        userId: defaultPlayerMeta.id,
        matchRequest: {
          creatorId: { not: defaultPlayerMeta.id },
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
              select: { fullName: true, skillLevel: true },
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
    return (
      <div className="mx-auto max-w-4xl p-8 text-center text-sm text-slate-600">
        Không tải được thông tin người dùng.
      </div>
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

  const initialData: MyBookingsResponseDto = {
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

  return (
    <MyBookingsWorkspace
      players={players}
      initialData={initialData}
      lockedToLoggedInCustomer={Boolean(loggedInPlayerOption)}
    />
  );
}

export default function MyBookingsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[70vh] items-center justify-center p-6">
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-4 text-sm font-medium text-slate-700 shadow-sm">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
            Đang tải lịch sân và kèo vãng lai từ Neon...
          </div>
        </div>
      }
    >
      <MyBookingsLoader />
    </Suspense>
  );
}
