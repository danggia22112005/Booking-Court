import { CourtStatus } from "@prisma/client";
import { connection, NextResponse } from "next/server";
import {
  ACTIVE_OCCUPYING_STATUSES,
  releaseExpiredPendingBookings,
} from "@/lib/booking-holds";
import { getTodayVietnamDateString } from "@/lib/gemini-tools";
import { resolveCourtPricing } from "@/lib/pricing";
import { prisma } from "@/lib/prisma";
import {
  type AvailabilityApiResponse,
  availabilityQuerySchema,
  type CourtAvailabilityDto,
} from "@/schemas/booking.schema";

/**
 * GET /api/courts/availability?date=YYYY-MM-DD
 * Trả về danh sách toàn bộ các sân đang hoạt động (8 sân Cầu lông & Pickleball) và các khung giờ đang chiếm chỗ trong ngày.
 */
export async function GET(request: Request): Promise<NextResponse> {
  // Đảm bảo route luôn trả dữ liệu lịch trống mới nhất theo từng request trên Next.js 16
  await connection();

  const { searchParams } = new URL(request.url);
  const rawDate = searchParams.get("date") ?? undefined;

  const parsedQuery = availabilityQuerySchema.safeParse({ date: rawDate });
  if (!parsedQuery.success) {
    return NextResponse.json(
      {
        error: "Tham số ngày (date) không hợp lệ. Vui lòng dùng định dạng YYYY-MM-DD.",
        fieldErrors: parsedQuery.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const dateStr = parsedQuery.data.date ?? getTodayVietnamDateString();
  const targetDate = new Date(`${dateStr}T00:00:00.000Z`);

  try {
    await releaseExpiredPendingBookings();

    const courtsRaw = await prisma.court.findMany({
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
    });

    const courts: CourtAvailabilityDto[] = courtsRaw.map((court) => {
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

    const responsePayload: AvailabilityApiResponse = {
      date: dateStr,
      courts,
    };

    return NextResponse.json(responsePayload, { status: 200 });
  } catch (error: unknown) {
    console.error("[Courts Availability] Lỗi truy vấn lịch trống trên Neon:", error);
    return NextResponse.json(
      { error: "Không thể tải sơ đồ lịch sân từ cơ sở dữ liệu. Vui lòng thử lại sau." },
      { status: 500 },
    );
  }
}
