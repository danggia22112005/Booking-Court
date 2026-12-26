import { type FunctionDeclaration, Type } from "@google/genai";
import { BookingStatus, CourtStatus, PaymentStatus, Prisma } from "@prisma/client";
import {
  ACTIVE_OCCUPYING_STATUSES,
  releaseExpiredPendingBookings,
} from "@/lib/booking-holds";
import { getTodayVietnamDateString } from "@/lib/gemini-tools";
import { resolveCourtPricing } from "@/lib/pricing";
import { prisma } from "@/lib/prisma";
import {
  queryCourtOccupancyArgsSchema,
  queryOptionalRangeArgsSchema,
  queryRevenueStatsArgsSchema,
} from "@/schemas/admin-copilot.schema";
import {
  HALF_HOUR_SLOTS,
  parseTimeToMinutes,
  SLOT_DURATION_MINUTES,
} from "@/schemas/booking.schema";
import type { ToolCallTrace } from "@/schemas/matchmaking.schema";

/**
 * Tính sẵn các mốc lịch Việt Nam (hôm nay, hôm qua, đầu-cuối tuần hiện tại T2-CN, đầu-cuối tháng)
 * để AI map chính xác 100% câu hỏi tự nhiên ("hôm nay", "tuần này", "tháng này") sang YYYY-MM-DD.
 */
export function getVietnamCalendarAnchors(): {
  today: string;
  yesterday: string;
  tomorrow: string;
  weekStart: string;
  weekEnd: string;
  monthStart: string;
  monthEnd: string;
} {
  const today = getTodayVietnamDateString();
  const base = new Date(`${today}T00:00:00.000Z`);

  const shift = (days: number): string => {
    const d = new Date(base.getTime());
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };

  // Quy ước tuần Việt Nam: Thứ 2 -> Chủ Nhật
  const dow = base.getUTCDay(); // 0=CN, 1=T2..6=T7
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  const weekStart = shift(diffToMonday);
  const weekEnd = shift(diffToMonday + 6);

  const year = base.getUTCFullYear();
  const month = base.getUTCMonth();
  const monthStart = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  const monthEnd = new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10);

  return {
    today,
    yesterday: shift(-1),
    tomorrow: shift(1),
    weekStart,
    weekEnd,
    monthStart,
    monthEnd,
  };
}

/**
 * Tool 1 (READ-ONLY): Thống kê doanh thu tổng, tách Tiền sân vs Cầu/Nước, đã thu vs chưa thu, theo từng sân & từng ngày.
 */
export async function queryRevenueStats(rawArgs: unknown) {
  const parsed = queryRevenueStatsArgsSchema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    throw new Error(
      `Tham số queryRevenueStats không hợp lệ: ${parsed.error.issues
        .map((i) => i.message)
        .join("; ")}`,
    );
  }

  const { fromDate, toDate } = parsed.data;
  await releaseExpiredPendingBookings();

  const rows = await prisma.booking.findMany({
    where: {
      bookingDate: {
        gte: new Date(`${fromDate}T00:00:00.000Z`),
        lte: new Date(`${toDate}T00:00:00.000Z`),
      },
      status: { in: [BookingStatus.CONFIRMED, BookingStatus.COMPLETED] },
    },
    select: {
      id: true,
      bookingDate: true,
      totalPrice: true,
      serviceTotal: true,
      paymentStatus: true,
      bookingType: true,
      court: {
        select: {
          name: true,
          sportType: true,
        },
      },
    },
  });

  let courtRevenueVnd = 0;
  let serviceRevenueVnd = 0;
  let paidRevenueVnd = 0;
  let pendingOrUnpaidRevenueVnd = 0;
  let paidCount = 0;

  const byCourt = new Map<
    string,
    { courtName: string; bookingsCount: number; courtVnd: number; serviceVnd: number; totalVnd: number }
  >();
  const byDay = new Map<string, { date: string; bookingsCount: number; totalVnd: number }>();

  for (const r of rows) {
    const lineTotal = r.totalPrice + r.serviceTotal;
    courtRevenueVnd += r.totalPrice;
    serviceRevenueVnd += r.serviceTotal;
    if (r.paymentStatus === PaymentStatus.PAID) {
      paidRevenueVnd += lineTotal;
      paidCount += 1;
    } else {
      pendingOrUnpaidRevenueVnd += lineTotal;
    }

    const courtAcc = byCourt.get(r.court.name) ?? {
      courtName: r.court.name,
      bookingsCount: 0,
      courtVnd: 0,
      serviceVnd: 0,
      totalVnd: 0,
    };
    courtAcc.bookingsCount += 1;
    courtAcc.courtVnd += r.totalPrice;
    courtAcc.serviceVnd += r.serviceTotal;
    courtAcc.totalVnd += lineTotal;
    byCourt.set(r.court.name, courtAcc);

    const dStr = r.bookingDate.toISOString().slice(0, 10);
    const dayAcc = byDay.get(dStr) ?? { date: dStr, bookingsCount: 0, totalVnd: 0 };
    dayAcc.bookingsCount += 1;
    dayAcc.totalVnd += lineTotal;
    byDay.set(dStr, dayAcc);
  }

  return {
    fromDate,
    toDate,
    bookingsCount: rows.length,
    paidBookingsCount: paidCount,
    unpaidOrPendingCount: rows.length - paidCount,
    courtRevenueVnd,
    serviceRevenueVnd,
    grandTotalRevenueVnd: courtRevenueVnd + serviceRevenueVnd,
    paidRevenueVnd,
    pendingOrUnpaidRevenueVnd,
    byCourt: Array.from(byCourt.values()).sort((a, b) => b.totalVnd - a.totalVnd),
    byDay: Array.from(byDay.values()).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

/**
 * Tool 2 (READ-ONLY): Tra cứu đơn chờ duyệt VietQR, đơn chưa thu tiền và đơn bị hủy gần đây.
 */
export async function queryPendingPaymentsAndCancellations(rawArgs: unknown) {
  const parsed = queryOptionalRangeArgsSchema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    throw new Error("Tham số queryPendingPaymentsAndCancellations không hợp lệ.");
  }

  const dateFilter: Prisma.BookingWhereInput["bookingDate"] =
    parsed.data.fromDate || parsed.data.toDate
      ? {
          ...(parsed.data.fromDate
            ? { gte: new Date(`${parsed.data.fromDate}T00:00:00.000Z`) }
            : {}),
          ...(parsed.data.toDate
            ? { lte: new Date(`${parsed.data.toDate}T00:00:00.000Z`) }
            : {}),
        }
      : undefined;

  const [pendingQr, unpaid, cancelled] = await Promise.all([
    prisma.booking.findMany({
      where: {
        status: { not: BookingStatus.CANCELLED },
        paymentStatus: PaymentStatus.PENDING_APPROVAL,
        ...(dateFilter ? { bookingDate: dateFilter } : {}),
      },
      orderBy: { bookingDate: "asc" },
      take: 15,
      select: {
        id: true,
        bookingDate: true,
        startTime: true,
        endTime: true,
        totalPrice: true,
        serviceTotal: true,
        paymentProofNote: true,
        court: { select: { name: true } },
        user: { select: { fullName: true, phone: true } },
      },
    }),
    prisma.booking.findMany({
      where: {
        status: { not: BookingStatus.CANCELLED },
        paymentStatus: PaymentStatus.UNPAID,
        ...(dateFilter ? { bookingDate: dateFilter } : {}),
      },
      orderBy: { bookingDate: "asc" },
      take: 15,
      select: {
        id: true,
        bookingDate: true,
        startTime: true,
        endTime: true,
        totalPrice: true,
        serviceTotal: true,
        court: { select: { name: true } },
        user: { select: { fullName: true } },
      },
    }),
    prisma.booking.findMany({
      where: {
        status: BookingStatus.CANCELLED,
        ...(dateFilter ? { bookingDate: dateFilter } : {}),
      },
      orderBy: { cancelledAt: "desc" },
      take: 10,
      select: {
        bookingDate: true,
        startTime: true,
        endTime: true,
        cancelReason: true,
        court: { select: { name: true } },
        user: { select: { fullName: true } },
      },
    }),
  ]);

  const totalPendingQrVnd = pendingQr.reduce(
    (s, b) => s + b.totalPrice + b.serviceTotal,
    0,
  );
  const totalUnpaidVnd = unpaid.reduce((s, b) => s + b.totalPrice + b.serviceTotal, 0);

  return {
    pendingApprovalCount: pendingQr.length,
    totalPendingQrVnd,
    pendingApprovalList: pendingQr.map((b) => ({
      invoiceCode: `HD-${b.id.slice(0, 8).toUpperCase()}`,
      courtName: b.court.name,
      customerName: b.user.fullName,
      date: b.bookingDate.toISOString().slice(0, 10),
      timeRange: `${b.startTime}-${b.endTime}`,
      grandTotalVnd: b.totalPrice + b.serviceTotal,
      note: b.paymentProofNote,
    })),
    unpaidCount: unpaid.length,
    totalUnpaidVnd,
    cancelledCount: cancelled.length,
    recentCancellations: cancelled.map((c) => ({
      courtName: c.court.name,
      customerName: c.user.fullName,
      date: c.bookingDate.toISOString().slice(0, 10),
      timeRange: `${c.startTime}-${c.endTime}`,
      reason: c.cancelReason,
    })),
  };
}

/**
 * Tool 3 (READ-ONLY): Thống kê Top mặt hàng Cầu/Nước bán chạy và Đánh giá 5 sao của khách.
 */
export async function queryTopServicesAndReviews(rawArgs: unknown) {
  const parsed = queryOptionalRangeArgsSchema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    throw new Error("Tham số queryTopServicesAndReviews không hợp lệ.");
  }

  const dateFilter =
    parsed.data.fromDate || parsed.data.toDate
      ? {
          ...(parsed.data.fromDate
            ? { gte: new Date(`${parsed.data.fromDate}T00:00:00.000Z`) }
            : {}),
          ...(parsed.data.toDate
            ? { lte: new Date(`${parsed.data.toDate}T00:00:00.000Z`) }
            : {}),
        }
      : undefined;

  const [serviceLines, reviews] = await Promise.all([
    prisma.bookingServiceItem.findMany({
      where: {
        booking: {
          status: { not: BookingStatus.CANCELLED },
          ...(dateFilter ? { bookingDate: dateFilter } : {}),
        },
      },
      select: {
        quantity: true,
        lineTotal: true,
        serviceItem: {
          select: { name: true, category: true, unit: true },
        },
      },
    }),
    prisma.review.findMany({
      orderBy: { createdAt: "desc" },
      take: 15,
      select: {
        rating: true,
        comment: true,
        createdAt: true,
        user: { select: { fullName: true } },
        court: { select: { name: true } },
      },
    }),
  ]);

  const itemTotals = new Map<
    string,
    { name: string; unit: string; totalQuantity: number; totalRevenueVnd: number }
  >();

  for (const line of serviceLines) {
    const acc = itemTotals.get(line.serviceItem.name) ?? {
      name: line.serviceItem.name,
      unit: line.serviceItem.unit,
      totalQuantity: 0,
      totalRevenueVnd: 0,
    };
    acc.totalQuantity += line.quantity;
    acc.totalRevenueVnd += line.lineTotal;
    itemTotals.set(line.serviceItem.name, acc);
  }

  const avgRating =
    reviews.length > 0
      ? Number(
          (reviews.reduce((s, r) => s + r.rating, 0) / reviews.length).toFixed(2),
        )
      : null;

  return {
    topServices: Array.from(itemTotals.values()).sort(
      (a, b) => b.totalRevenueVnd - a.totalRevenueVnd,
    ),
    reviewsCount: reviews.length,
    averageRating: avgRating,
    recentReviews: reviews.map((r) => ({
      courtName: r.court.name,
      userName: r.user.fullName,
      rating: r.rating,
      comment: r.comment,
    })),
  };
}

/**
 * Tool 4 (READ-ONLY): Tính tỷ lệ lấp đầy từng sân trong 1 ngày và phát hiện các khung giờ vắng/ô trống lẻ.
 */
export async function queryCourtOccupancyAndGaps(rawArgs: unknown) {
  const parsed = queryCourtOccupancyArgsSchema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    throw new Error("Tham số queryCourtOccupancyAndGaps không hợp lệ.");
  }

  const { date } = parsed.data;
  const targetDate = new Date(`${date}T00:00:00.000Z`);

  const courts = await prisma.court.findMany({
    where: { status: CourtStatus.ACTIVE },
    orderBy: { name: "asc" },
    select: {
      name: true,
      sportType: true,
      pricePerHour: true,
      peakPricePerHour: true,
      weekendPricePerHour: true,
      peakStartTime: true,
      bookings: {
        where: {
          bookingDate: targetDate,
          status: { in: ACTIVE_OCCUPYING_STATUSES },
        },
        select: {
          startTime: true,
          endTime: true,
        },
      },
    },
  });

  const totalSlotsPerDay = HALF_HOUR_SLOTS.length; // 34 ô (05:00 - 22:00)

  const occupancyByCourt = courts.map((court) => {
    let bookedSlots = 0;
    let emptyMorningSlots = 0; // 05:00-12:00
    let emptyAfternoonSlots = 0; // 12:00-17:00
    let emptyEveningSlots = 0; // 17:00-22:00

    for (const slot of HALF_HOUR_SLOTS) {
      const sMin = parseTimeToMinutes(slot);
      const eMin = sMin + SLOT_DURATION_MINUTES;
      const isBooked = court.bookings.some(
        (b) => parseTimeToMinutes(b.startTime) < eMin && parseTimeToMinutes(b.endTime) > sMin,
      );
      if (isBooked) {
        bookedSlots += 1;
      } else if (sMin < 12 * 60) {
        emptyMorningSlots += 1;
      } else if (sMin < 17 * 60) {
        emptyAfternoonSlots += 1;
      } else {
        emptyEveningSlots += 1;
      }
    }

    const pricing = resolveCourtPricing(court);
    return {
      courtName: court.name,
      sportType: court.sportType,
      normalPricePerHourVnd: pricing.normalPricePerHour,
      peakPricePerHourVnd: pricing.peakPricePerHour,
      weekendPricePerHourVnd: pricing.weekendPricePerHour,
      peakStartTime: pricing.peakStartTime,
      bookedHours: bookedSlots * 0.5,
      freeHours: (totalSlotsPerDay - bookedSlots) * 0.5,
      occupancyPercent: Math.round((bookedSlots / totalSlotsPerDay) * 100),
      freeHoursByPeriod: {
        morning05to12: emptyMorningSlots * 0.5,
        afternoon12to17: emptyAfternoonSlots * 0.5,
        evening17to22: emptyEveningSlots * 0.5,
      },
    };
  });

  return {
    date,
    courts: occupancyByCourt,
  };
}

/**
 * Function Declarations chuẩn cho @google/genai SDK (READ-ONLY) của AI Cố vấn Chủ sân.
 */
export const adminCopilotToolDeclarations: FunctionDeclaration[] = [
  {
    name: "queryRevenueStats",
    description:
      "Thống kê chính xác doanh thu (VNĐ) trong khoảng [fromDate..toDate]: tổng doanh thu, tiền thuê sân, tiền dịch vụ Cầu/Nước, doanh thu đã thu vs chưa thu, số lượt sân, chi tiết theo từng sân và từng ngày.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        fromDate: {
          type: Type.STRING,
          description: "Ngày bắt đầu (YYYY-MM-DD, bắt buộc).",
        },
        toDate: {
          type: Type.STRING,
          description: "Ngày kết thúc (YYYY-MM-DD, bắt buộc).",
        },
      },
      required: ["fromDate", "toDate"],
    },
  },
  {
    name: "queryPendingPaymentsAndCancellations",
    description:
      "Tra cứu danh sách các đơn đang chờ duyệt chuyển khoản VietQR (PENDING_APPROVAL), các đơn chưa thanh toán (UNPAID), tổng số tiền chưa thu và các đơn bị hủy gần đây.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        fromDate: {
          type: Type.STRING,
          description: "Ngày bắt đầu lọc (YYYY-MM-DD, tùy chọn).",
        },
        toDate: {
          type: Type.STRING,
          description: "Ngày kết thúc lọc (YYYY-MM-DD, tùy chọn).",
        },
      },
    },
  },
  {
    name: "queryTopServicesAndReviews",
    description:
      "Thống kê các mặt hàng Cầu/Nước/Thuê vợt bán chạy nhất (số lượng & doanh thu) và tổng hợp điểm sao + nhận xét đánh giá mới nhất của khách hàng.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        fromDate: {
          type: Type.STRING,
          description: "Ngày bắt đầu lọc doanh số dịch vụ (YYYY-MM-DD, tùy chọn).",
        },
        toDate: {
          type: Type.STRING,
          description: "Ngày kết thúc lọc doanh số dịch vụ (YYYY-MM-DD, tùy chọn).",
        },
      },
    },
  },
  {
    name: "queryCourtOccupancyAndGaps",
    description:
      "Tính tỷ lệ lấp đầy (%) của toàn bộ các sân (8 sân Cầu lông & Pickleball) trong một ngày cụ thể và thống kê số giờ còn trống theo 3 khung Sáng (05-12h), Chiều (12-17h), Tối (17-22h) để tư vấn khuyến mãi lấp trống.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: {
          type: Type.STRING,
          description: "Ngày cần phân tích lấp đầy (YYYY-MM-DD, bắt buộc).",
        },
      },
      required: ["date"],
    },
  },
];

/**
 * Điều phối thực thi Function Call READ-ONLY cho AI Cố vấn Chủ sân.
 */
export async function executeAdminCopilotTool(
  toolName: string,
  rawArgs: unknown,
): Promise<{
  responsePayload: Record<string, unknown>;
  trace: ToolCallTrace;
}> {
  const safeArgs =
    typeof rawArgs === "object" && rawArgs !== null
      ? (rawArgs as Record<string, unknown>)
      : {};

  if (toolName === "queryRevenueStats") {
    const res = await queryRevenueStats(safeArgs);
    return {
      responsePayload: res,
      trace: {
        toolName,
        args: safeArgs,
        resultCount: res.bookingsCount,
        summary: `Thống kê ${res.bookingsCount} lượt sân (${res.fromDate} → ${res.toDate}): tổng ${new Intl.NumberFormat("vi-VN").format(res.grandTotalRevenueVnd)} VNĐ.`,
      },
    };
  }

  if (toolName === "queryPendingPaymentsAndCancellations") {
    const res = await queryPendingPaymentsAndCancellations(safeArgs);
    return {
      responsePayload: res,
      trace: {
        toolName,
        args: safeArgs,
        resultCount: res.pendingApprovalCount + res.unpaidCount,
        summary: `${res.pendingApprovalCount} đơn chờ duyệt QR, ${res.unpaidCount} đơn chưa thu, ${res.cancelledCount} đơn đã hủy.`,
      },
    };
  }

  if (toolName === "queryTopServicesAndReviews") {
    const res = await queryTopServicesAndReviews(safeArgs);
    return {
      responsePayload: res,
      trace: {
        toolName,
        args: safeArgs,
        resultCount: res.topServices.length + res.reviewsCount,
        summary: `${res.topServices.length} mặt hàng có doanh số và ${res.reviewsCount} đánh giá khách hàng.`,
      },
    };
  }

  if (toolName === "queryCourtOccupancyAndGaps") {
    const res = await queryCourtOccupancyAndGaps(safeArgs);
    return {
      responsePayload: res,
      trace: {
        toolName,
        args: safeArgs,
        resultCount: res.courts.length,
        summary: `Phân tích tỷ lệ lấp đầy ${res.courts.length} sân ngày ${res.date}.`,
      },
    };
  }

  return {
    responsePayload: { error: `Công cụ "${toolName}" không tồn tại.` },
    trace: {
      toolName,
      args: safeArgs,
      resultCount: 0,
      summary: `Từ chối tool không hợp lệ: ${toolName}`,
    },
  };
}
