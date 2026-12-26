import { CourtStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import {
  ACTIVE_OCCUPYING_STATUSES,
  releaseExpiredPendingBookings,
} from "@/lib/booking-holds";
import { calculateDynamicCourtPrice, resolveCourtPricing } from "@/lib/pricing";
import { prisma } from "@/lib/prisma";
import {
  computeDurationHours,
  expandDatesByDaysOfWeek,
  monthlyAvailabilitySchema,
  type MonthlyAvailabilityResponseDto,
  type MonthlyCourtConflictDto,
  type MonthlyCourtOptionDto,
  type SmartComboPlanDto,
  type SmartComboSessionDto,
} from "@/schemas/monthly-booking.schema";

/**
 * POST /api/courts/monthly-availability
 * Quét toàn bộ 4 sân trong 1 khoảng thời gian (VD: cả tháng theo các Thứ đã chọn & khung giờ),
 * trả về từng sân trống 100% / trống từng ngày / kín lịch + thuật toán Ghép sân thông minh (Smart Swap)
 * giúp giữ trọn 100% buổi cố định nếu sân chính bị kẹt 1-2 ngày.
 */
export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu kiểm tra lịch tháng không phải JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = monthlyAvailabilitySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Thông tin tra cứu lịch sân tháng chưa hợp lệ.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const { fromDate, toDate, daysOfWeek, startTime, endTime, sportType } = parsed.data;
  const matchedDates = expandDatesByDaysOfWeek(fromDate, toDate, daysOfWeek);

  if (matchedDates.length === 0) {
    return NextResponse.json(
      {
        error:
          "Không có ngày nào khớp với các Thứ đã chọn trong khoảng từ ngày – đến ngày này.",
      },
      { status: 400 },
    );
  }

  if (matchedDates.length > 60) {
    return NextResponse.json(
      {
        error:
          "Số buổi vượt quá giới hạn 60 buổi/lượt. Vui lòng rút ngắn khoảng ngày hoặc giảm bớt Thứ.",
      },
      { status: 400 },
    );
  }

  const dateObjects = matchedDates.map((d) => new Date(`${d}T00:00:00.000Z`));
  const durationHours = computeDurationHours(startTime, endTime);

  try {
    await releaseExpiredPendingBookings();

    const courtsRaw = await prisma.court.findMany({
      where: {
        status: CourtStatus.ACTIVE,
        openTime: { lte: startTime },
        closeTime: { gte: endTime },
        ...(sportType ? { sportType } : {}),
      },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        sportType: true,
        district: true,
        pricePerHour: true,
        peakPricePerHour: true,
        weekendPricePerHour: true,
        peakStartTime: true,
        isIndoor: true,
        bookings: {
          where: {
            bookingDate: { in: dateObjects },
            status: { in: ACTIVE_OCCUPYING_STATUSES },
            startTime: { lt: endTime },
            endTime: { gt: startTime },
          },
          select: {
            bookingDate: true,
            startTime: true,
            endTime: true,
            user: {
              select: { fullName: true },
            },
          },
        },
      },
    });

    const courtOptions: MonthlyCourtOptionDto[] = courtsRaw.map((court) => {
      const conflictByDate = new Map<string, MonthlyCourtConflictDto>();
      for (const b of court.bookings) {
        const dStr = b.bookingDate.toISOString().slice(0, 10);
        if (!conflictByDate.has(dStr)) {
          conflictByDate.set(dStr, {
            date: dStr,
            conflictRange: `${b.startTime}–${b.endTime}`,
            bookedByName: b.user.fullName,
          });
        }
      }

      const freeDates: string[] = [];
      const conflicts: MonthlyCourtConflictDto[] = [];

      for (const dateStr of matchedDates) {
        const conflict = conflictByDate.get(dateStr);
        if (conflict) {
          conflicts.push(conflict);
        } else {
          freeDates.push(dateStr);
        }
      }

      const availabilityStatus: MonthlyCourtOptionDto["availabilityStatus"] =
        conflicts.length === 0
          ? "FULL_AVAILABLE"
          : freeDates.length > 0
            ? "PARTIAL"
            : "UNAVAILABLE";

      const resolvedPricing = resolveCourtPricing(court);
      const freeSessionPricesByDate: Record<string, number> = {};
      let totalFreeSessionsPriceVnd = 0;

      for (const d of freeDates) {
        const sessionPrice = calculateDynamicCourtPrice(
          d,
          startTime,
          endTime,
          court,
        ).totalPriceVnd;
        freeSessionPricesByDate[d] = sessionPrice;
        totalFreeSessionsPriceVnd += sessionPrice;
      }

      // Giá tham khảo mỗi buổi (trung bình nếu gói gồm cả ngày thường lẫn cuối tuần)
      const fallbackReferenceDate = matchedDates[0] ?? fromDate;
      const pricePerSessionVnd =
        freeDates.length > 0
          ? Math.round(totalFreeSessionsPriceVnd / freeDates.length)
          : calculateDynamicCourtPrice(
              fallbackReferenceDate,
              startTime,
              endTime,
              court,
            ).totalPriceVnd;

      return {
        courtId: court.id,
        courtName: court.name,
        sportType: court.sportType,
        district: court.district,
        pricePerHour: resolvedPricing.normalPricePerHour,
        peakPricePerHour: resolvedPricing.peakPricePerHour,
        weekendPricePerHour: resolvedPricing.weekendPricePerHour,
        peakStartTime: resolvedPricing.peakStartTime,
        isIndoor: court.isIndoor,
        totalRequestedSessions: matchedDates.length,
        freeDates,
        freeSessionPricesByDate,
        conflicts,
        availabilityStatus,
        pricePerSessionVnd,
        totalFreeSessionsPriceVnd,
      };
    });

    // Thuật toán Ghép sân thông minh (Smart Swap):
    // Nếu 1 môn có sân bị kẹt 1 vài ngày nhưng tổng hợp các sân cùng môn vẫn phủ đủ 100% các buổi -> tạo phương án ghép sân!
    const smartComboPlans: SmartComboPlanDto[] = [];
    const sportTypesPresent = Array.from(new Set(courtOptions.map((c) => c.sportType)));

    for (const sp of sportTypesPresent) {
      const sameSportCourts = courtOptions
        .filter((c) => c.sportType === sp)
        .sort((a, b) => b.freeDates.length - a.freeDates.length);

      const primary = sameSportCourts[0];
      if (!primary) continue;

      // Chỉ cần đề xuất ghép sân nếu sân tốt nhất bị thiếu buổi (không trống 100%)
      if (primary.availabilityStatus === "FULL_AVAILABLE" || sameSportCourts.length < 2) {
        continue;
      }

      const primaryFreeSet = new Set(primary.freeDates);
      const comboSessions: SmartComboSessionDto[] = [];
      let canCoverAll = true;
      let swappedCount = 0;

      for (const dateStr of matchedDates) {
        if (primaryFreeSet.has(dateStr)) {
          comboSessions.push({
            date: dateStr,
            courtId: primary.courtId,
            courtName: primary.courtName,
            priceVnd:
              primary.freeSessionPricesByDate[dateStr] ?? primary.pricePerSessionVnd,
            isSwapped: false,
          });
        } else {
          const backupCourt = sameSportCourts.find(
            (c) => c.courtId !== primary.courtId && c.freeDates.includes(dateStr),
          );
          if (!backupCourt) {
            canCoverAll = false;
            break;
          }
          swappedCount += 1;
          comboSessions.push({
            date: dateStr,
            courtId: backupCourt.courtId,
            courtName: backupCourt.courtName,
            priceVnd:
              backupCourt.freeSessionPricesByDate[dateStr] ??
              backupCourt.pricePerSessionVnd,
            isSwapped: true,
          });
        }
      }

      if (canCoverAll && swappedCount > 0) {
        const totalPriceVnd = comboSessions.reduce((sum, s) => sum + s.priceVnd, 0);
        smartComboPlans.push({
          sportType: sp,
          primaryCourtId: primary.courtId,
          primaryCourtName: primary.courtName,
          totalSessions: comboSessions.length,
          swappedSessionsCount: swappedCount,
          totalPriceVnd,
          summary: `Giữ trọn ${comboSessions.length}/${comboSessions.length} buổi: ${
            comboSessions.length - swappedCount
          } buổi đánh ${primary.courtName}, tự chuyển sang sân cùng môn còn trống cho ${swappedCount} buổi bị kẹt.`,
          sessions: comboSessions,
        });
      }
    }

    // Sắp xếp sân trống 100% lên đầu
    const sortedCourts = [...courtOptions].sort(
      (a, b) => b.freeDates.length - a.freeDates.length,
    );

    const payload: MonthlyAvailabilityResponseDto = {
      fromDate,
      toDate,
      daysOfWeek,
      startTime,
      endTime,
      durationHours,
      matchedDates,
      courts: sortedCourts,
      smartComboPlans,
    };

    return NextResponse.json(payload, { status: 200 });
  } catch (error: unknown) {
    console.error("[POST /api/courts/monthly-availability] Lỗi tra cứu lịch tháng:", error);
    return NextResponse.json(
      { error: "Không thể kiểm tra lịch trống cả tháng trên Neon." },
      { status: 500 },
    );
  }
}
