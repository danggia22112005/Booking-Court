import { CourtStatus, UserRole } from "@prisma/client";
import { connection } from "next/server";
import { Suspense } from "react";
import { BookingGridWorkspace } from "@/components/booking-grid-workspace";
import type { DemoPlayerOption } from "@/components/matchmaking-workspace";
import { getCurrentSessionUser } from "@/lib/auth";
import {
  ACTIVE_OCCUPYING_STATUSES,
  getVietnamNowInfo,
  releaseExpiredPendingBookings,
} from "@/lib/booking-holds";
import { resolveCourtPricing } from "@/lib/pricing";
import { prisma } from "@/lib/prisma";
import type { CourtAvailabilityDto } from "@/schemas/booking.schema";

/**
 * Server Component tải sơ đồ toàn bộ sân đang hoạt động (8 sân: 4 Cầu lông + 4 Pickleball)
 * cùng thông tin phiên đăng nhập Khách hàng và mốc giờ Việt Nam hiện tại từ Neon.
 */
async function BookingGridLoader({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; sport?: string }>;
}) {
  await connection();
  await releaseExpiredPendingBookings();
  const { mode, sport } = await searchParams;

  const vnNow = getVietnamNowInfo();
  const todayStr = vnNow.todayStr;
  const targetDate = new Date(`${todayStr}T00:00:00.000Z`);

  const [sessionUser, courtsRaw, playersRaw] = await Promise.all([
    getCurrentSessionUser(),
    prisma.court.findMany({
      where: { status: CourtStatus.ACTIVE },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        sportType: true,
        address: true,
        district: true,
        pricePerHour: true,
        peakPricePerHour: true,
        weekendPricePerHour: true,
        peakStartTime: true,
        openTime: true,
        closeTime: true,
        isIndoor: true,
        bookings: {
          where: {
            bookingDate: targetDate,
            status: { in: ACTIVE_OCCUPYING_STATUSES },
          },
          orderBy: { startTime: "asc" },
          select: {
            id: true,
            bookingType: true,
            recurringGroupId: true,
            status: true,
            paymentStatus: true,
            paymentMethod: true,
            holdExpiresAt: true,
            startTime: true,
            endTime: true,
            user: {
              select: {
                fullName: true,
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
              },
            },
          },
        },
      },
    }),
    prisma.user.findMany({
      where: { role: UserRole.PLAYER },
      orderBy: [{ skillLevel: "asc" }, { fullName: "asc" }],
      select: {
        id: true,
        fullName: true,
        preferredSport: true,
        skillLevel: true,
        preferredDistrict: true,
        reliabilityScore: true,
      },
    }),
  ]);

  const initialCourts: CourtAvailabilityDto[] = courtsRaw.map((court) => {
    const pricing = resolveCourtPricing(court);
    return {
      id: court.id,
      name: court.name,
      sportType: court.sportType,
      address: court.address,
      district: court.district,
      pricePerHour: pricing.normalPricePerHour,
      peakPricePerHour: pricing.peakPricePerHour,
      weekendPricePerHour: pricing.weekendPricePerHour,
      peakStartTime: pricing.peakStartTime,
      openTime: court.openTime,
      closeTime: court.closeTime,
      isIndoor: court.isIndoor,
      bookings: court.bookings.map((booking) => ({
        bookingId: booking.id,
        bookingType: booking.bookingType,
        recurringGroupId: booking.recurringGroupId,
        status: booking.status,
        paymentStatus: booking.paymentStatus,
        paymentMethod: booking.paymentMethod,
        holdExpiresAt: booking.holdExpiresAt ? booking.holdExpiresAt.toISOString() : null,
        startTime: booking.startTime,
        endTime: booking.endTime,
        bookedByName: booking.user.fullName,
        matchRequest: booking.matchRequest
          ? {
              id: booking.matchRequest.id,
              status: booking.matchRequest.status,
              currentPlayers: booking.matchRequest.currentPlayers,
              maxPlayers: booking.matchRequest.maxPlayers,
              feePerPlayer: booking.matchRequest.feePerPlayer,
              levelMin: Number(booking.matchRequest.levelMin),
              levelMax: Number(booking.matchRequest.levelMax),
            }
          : null,
      })),
    };
  });

  const players: DemoPlayerOption[] = playersRaw.map((player) => ({
    id: player.id,
    fullName: player.fullName,
    preferredSport: player.preferredSport,
    skillLevel: Number(player.skillLevel),
    preferredDistrict: player.preferredDistrict,
    reliabilityScore: player.reliabilityScore,
  }));

  const initialMode = mode === "monthly" ? "MONTHLY" : "DAILY_GRID";
  const initialSportFilter =
    sport === "BADMINTON" || sport === "PICKLEBALL" ? sport : "ALL";

  return (
    <BookingGridWorkspace
      portalMode="CUSTOMER"
      currentUser={sessionUser}
      initialDate={todayStr}
      currentVietnamMinutes={vnNow.currentMinutes}
      initialMode={initialMode}
      initialSportFilter={initialSportFilter}
      initialCourts={initialCourts}
      players={players}
    />
  );
}

export default function BookingPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; sport?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[70vh] items-center justify-center p-6">
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-4 text-sm font-medium text-slate-700 shadow-sm">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
            Đang tải sơ đồ 8 sân từ Neon...
          </div>
        </div>
      }
    >
      <BookingGridLoader searchParams={searchParams} />
    </Suspense>
  );
}
