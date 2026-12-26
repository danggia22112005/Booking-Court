import {
  BookingStatus,
  MatchRequestStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  UserRole,
} from "@prisma/client";
import {
  PAYMENT_METHOD_LABELS,
  releaseExpiredPendingBookings,
} from "@/lib/booking-holds";
import { getClubSettings } from "@/lib/club-settings";
import { calculateDynamicCourtPrice, resolveCourtPricing } from "@/lib/pricing";
import { prisma } from "@/lib/prisma";
import { parseTimeToMinutes } from "@/schemas/booking.schema";
import type {
  AdminAnalyticsDto,
  AdminBookingRowDto,
  AdminCourtDto,
  AdminCourtPerformanceDto,
  AdminCustomerOptionDto,
  AdminHourlyHeatRowDto,
  AdminOverviewResponseDto,
  AdminPaymentMixItemDto,
  AdminSportRevenueItemDto,
  AdminTopServiceDto,
  DailyRevenuePointDto,
  InvoiceDto,
  PaymentStatusType,
  ReviewItemDto,
  ServiceItemDto,
} from "@/schemas/pos-admin.schema";

/**
 * Tải dữ liệu Hóa đơn (Bill) đầy đủ của 1 lượt đặt sân:
 * Tiền sân + Chi tiết Cầu/Nước + trạng thái cọc/thanh toán + thông tin gộp nhóm tháng/nhiều sân + mã VietQR.
 */
export async function loadInvoiceDto(bookingId: string): Promise<InvoiceDto | null> {
  await releaseExpiredPendingBookings();

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      recurringGroupId: true,
      bookingType: true,
      bookingDate: true,
      startTime: true,
      endTime: true,
      totalPrice: true,
      serviceTotal: true,
      paymentMethod: true,
      depositAmount: true,
      paidAmount: true,
      status: true,
      paymentStatus: true,
      paymentProofNote: true,
      paymentProofImage: true,
      holdExpiresAt: true,
      approvedAt: true,
      checkedInAt: true,
      approvedBy: {
        select: { fullName: true },
      },
      paidAt: true,
      createdAt: true,
      user: {
        select: {
          id: true,
          fullName: true,
          phone: true,
          email: true,
        },
      },
      court: {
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
        },
      },
      serviceItems: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          serviceItemId: true,
          quantity: true,
          unitPrice: true,
          lineTotal: true,
          serviceItem: {
            select: {
              name: true,
              category: true,
              unit: true,
            },
          },
        },
      },
    },
  });

  if (!booking) {
    return null;
  }

  const durationHours =
    (parseTimeToMinutes(booking.endTime) - parseTimeToMinutes(booking.startTime)) / 60;
  const serviceTotalVnd = booking.serviceItems.reduce(
    (sum, item) => sum + item.lineTotal,
    0,
  );
  const grandTotalVnd = booking.totalPrice + serviceTotalVnd;
  const effectivePaidVnd =
    booking.paymentStatus === PaymentStatus.PAID
      ? grandTotalVnd
      : booking.paidAmount;
  const remainingAmountVnd = Math.max(0, grandTotalVnd - effectivePaidVnd);

  // Nếu đơn thuộc nhóm nhiều buổi (đặt tháng hoặc đặt nhiều sân cùng lúc), tổng hợp thông tin cả nhóm để khách quét 1 mã VietQR duy nhất
  let groupSummary: InvoiceDto["groupSummary"] = null;
  if (booking.recurringGroupId) {
    const siblings = await prisma.booking.findMany({
      where: {
        recurringGroupId: booking.recurringGroupId,
        status: { not: BookingStatus.CANCELLED },
      },
      orderBy: [{ bookingDate: "asc" }, { startTime: "asc" }],
      select: {
        id: true,
        bookingDate: true,
        startTime: true,
        endTime: true,
        totalPrice: true,
        serviceTotal: true,
        depositAmount: true,
        paidAmount: true,
        status: true,
        paymentStatus: true,
        court: { select: { name: true } },
      },
    });

    if (siblings.length > 1) {
      const groupCourtTotalVnd = siblings.reduce((s, x) => s + x.totalPrice, 0);
      const groupServiceTotalVnd = siblings.reduce((s, x) => s + x.serviceTotal, 0);
      const groupGrandTotalVnd = groupCourtTotalVnd + groupServiceTotalVnd;
      const groupDepositTotalVnd = siblings.reduce(
        (s, x) => s + (x.depositAmount > 0 ? x.depositAmount : x.totalPrice),
        0,
      );
      const groupPaidTotalVnd = siblings.reduce(
        (s, x) =>
          s +
          (x.paymentStatus === PaymentStatus.PAID
            ? x.totalPrice + x.serviceTotal
            : x.paidAmount),
        0,
      );

      groupSummary = {
        sessionsCount: siblings.length,
        groupCourtTotalVnd,
        groupServiceTotalVnd,
        groupGrandTotalVnd,
        groupDepositTotalVnd,
        groupPaidTotalVnd,
        sessions: siblings.map((s) => ({
          bookingId: s.id,
          invoiceCode: `HD-${s.id.slice(0, 8).toUpperCase()}`,
          courtName: s.court.name,
          bookingDate: s.bookingDate.toISOString().slice(0, 10),
          startTime: s.startTime,
          endTime: s.endTime,
          totalPriceVnd: s.totalPrice,
          depositAmountVnd: s.depositAmount,
          status: s.status,
          paymentStatus: s.paymentStatus,
        })),
      };
    }
  }

  // Tính số tiền hiển thị trên mã VietQR:
  // - Nếu là đơn gói tháng / nhiều sân đang chờ thanh toán -> quét đúng tổng cọc hoặc tổng gói
  // - Nếu đơn đã cọc 50% (DEPOSITED) -> mã QR quét phần còn lại (kèm tiền Cầu/Nước nếu có)
  let qrTransferAmountVnd = grandTotalVnd;
  if (
    booking.paymentStatus === PaymentStatus.UNPAID ||
    booking.paymentStatus === PaymentStatus.PENDING_APPROVAL
  ) {
    if (groupSummary) {
      qrTransferAmountVnd =
        booking.paymentMethod === PaymentMethod.VIETQR_DEPOSIT_50
          ? groupSummary.groupDepositTotalVnd
          : groupSummary.groupGrandTotalVnd;
    } else if (
      booking.paymentMethod === PaymentMethod.VIETQR_DEPOSIT_50 &&
      booking.depositAmount > 0
    ) {
      qrTransferAmountVnd = booking.depositAmount;
    } else {
      qrTransferAmountVnd = grandTotalVnd;
    }
  } else if (booking.paymentStatus === PaymentStatus.DEPOSITED) {
    qrTransferAmountVnd = remainingAmountVnd > 0 ? remainingAmountVnd : grandTotalVnd;
  }

  const clubSettings = await getClubSettings();
  const invoiceCode = `HD-${booking.id.slice(0, 8).toUpperCase()}`;
  const transferContent = groupSummary
    ? `DATSAN GOI ${groupSummary.sessionsCount}B ${invoiceCode}`
    : `THANHTOAN ${invoiceCode}`;
  const vietQrUrl = `https://img.vietqr.io/image/${encodeURIComponent(clubSettings.bankCode)}-${encodeURIComponent(clubSettings.bankAccountNumber)}-compact2.png?amount=${qrTransferAmountVnd}&addInfo=${encodeURIComponent(transferContent)}&accountName=${encodeURIComponent(clubSettings.bankAccountName)}`;

  const resolvedCourtPricing = resolveCourtPricing(booking.court);
  const bookingDateStr = booking.bookingDate.toISOString().slice(0, 10);
  const pricingBreakdownLabel = calculateDynamicCourtPrice(
    bookingDateStr,
    booking.startTime,
    booking.endTime,
    booking.court,
  ).summaryLabel;

  return {
    bookingId: booking.id,
    invoiceCode,
    recurringGroupId: booking.recurringGroupId,
    bookingType: booking.bookingType,
    bookingDate: bookingDateStr,
    startTime: booking.startTime,
    endTime: booking.endTime,
    durationHours,
    status: booking.status,
    paymentMethod: booking.paymentMethod,
    paymentStatus: booking.paymentStatus,
    depositAmountVnd: booking.depositAmount,
    paidAmountVnd: effectivePaidVnd,
    remainingAmountVnd,
    paymentProofNote: booking.paymentProofNote,
    paymentProofImage: booking.paymentProofImage,
    holdExpiresAt: booking.holdExpiresAt ? booking.holdExpiresAt.toISOString() : null,
    approvedByName: booking.approvedBy?.fullName ?? null,
    approvedAt: booking.approvedAt ? booking.approvedAt.toISOString() : null,
    checkedInAt: booking.checkedInAt ? booking.checkedInAt.toISOString() : null,
    paidAt: booking.paidAt ? booking.paidAt.toISOString() : null,
    createdAt: booking.createdAt.toISOString(),
    customer: booking.user,
    court: {
      id: booking.court.id,
      name: booking.court.name,
      sportType: booking.court.sportType,
      address: booking.court.address,
      district: booking.court.district,
      pricePerHour: resolvedCourtPricing.normalPricePerHour,
      peakPricePerHour: resolvedCourtPricing.peakPricePerHour,
      weekendPricePerHour: resolvedCourtPricing.weekendPricePerHour,
      peakStartTime: resolvedCourtPricing.peakStartTime,
    },
    pricingBreakdownLabel,
    courtTotalVnd: booking.totalPrice,
    serviceTotalVnd,
    grandTotalVnd,
    qrTransferAmountVnd,
    serviceItems: booking.serviceItems.map((line) => ({
      id: line.id,
      serviceItemId: line.serviceItemId,
      serviceName: line.serviceItem.name,
      category: line.serviceItem.category,
      unit: line.serviceItem.unit,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      lineTotal: line.lineTotal,
    })),
    groupSummary,
    vietQrUrl,
    bankInfo: {
      bankName: clubSettings.bankName,
      accountNumber: clubSettings.bankAccountNumber,
      accountName: clubSettings.bankAccountName,
      transferContent,
    },
  };
}

/**
 * Tải dữ liệu tổng hợp cho Cổng Quản trị Chủ sân (/admin):
 * - Hàng đợi duyệt đơn VietQR / giữ chỗ mới (pendingQueue)
 * - Danh sách toàn bộ đơn sân & POS Cầu/Nước
 * - Thống kê doanh thu tách Tiền sân & Cầu/Nước, Biểu đồ theo ngày
 * - Danh sách 4 sân, Đánh giá 5 sao và Danh sách Khách hàng (cho tính năng đặt sân hộ tại quầy).
 */
export async function loadAdminOverviewDto(filters?: {
  fromDate?: string;
  toDate?: string;
  paymentStatus?: PaymentStatusType;
  search?: string;
}): Promise<AdminOverviewResponseDto> {
  await releaseExpiredPendingBookings();

  const bookingWhere: Prisma.BookingWhereInput = {};

  if (filters?.fromDate || filters?.toDate) {
    bookingWhere.bookingDate = {
      ...(filters.fromDate
        ? { gte: new Date(`${filters.fromDate}T00:00:00.000Z`) }
        : {}),
      ...(filters.toDate
        ? { lte: new Date(`${filters.toDate}T00:00:00.000Z`) }
        : {}),
    };
  }

  if (filters?.paymentStatus) {
    bookingWhere.paymentStatus = filters.paymentStatus as PaymentStatus;
  }

  if (filters?.search && filters.search.length > 0) {
    bookingWhere.OR = [
      { user: { fullName: { contains: filters.search, mode: "insensitive" } } },
      { user: { phone: { contains: filters.search, mode: "insensitive" } } },
      { court: { name: { contains: filters.search, mode: "insensitive" } } },
    ];
  }

  const bookingSelect = {
    id: true,
    recurringGroupId: true,
    bookingType: true,
    bookingDate: true,
    startTime: true,
    endTime: true,
    totalPrice: true,
    serviceTotal: true,
    paymentMethod: true,
    depositAmount: true,
    paidAmount: true,
    status: true,
    paymentStatus: true,
    paymentProofNote: true,
    paymentProofImage: true,
    holdExpiresAt: true,
    approvedAt: true,
    approvedBy: { select: { fullName: true } },
    user: {
      select: {
        fullName: true,
        phone: true,
      },
    },
    court: {
      select: {
        id: true,
        name: true,
        sportType: true,
      },
    },
    matchRequest: {
      select: {
        status: true,
      },
    },
    serviceItems: {
      orderBy: { createdAt: "asc" as const },
      select: {
        id: true,
        serviceItemId: true,
        quantity: true,
        unitPrice: true,
        lineTotal: true,
        serviceItem: {
          select: {
            name: true,
            category: true,
            unit: true,
          },
        },
      },
    },
  } as const;

  const [
    bookingsRaw,
    pendingQueueRaw,
    servicesRaw,
    courtsRaw,
    reviewsRaw,
    customersRaw,
    clubSettings,
  ] = await Promise.all([
      prisma.booking.findMany({
        where: bookingWhere,
        orderBy: [{ createdAt: "desc" }],
        take: 200,
        select: bookingSelect,
      }),
      prisma.booking.findMany({
        where: {
          status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
          OR: [
            { status: BookingStatus.PENDING },
            { paymentStatus: PaymentStatus.PENDING_APPROVAL },
          ],
        },
        orderBy: [{ createdAt: "desc" }],
        take: 50,
        select: bookingSelect,
      }),
      prisma.serviceItem.findMany({
        where: { isActive: true },
        orderBy: [{ category: "asc" }, { unitPrice: "asc" }],
        select: {
          id: true,
          name: true,
          category: true,
          unit: true,
          unitPrice: true,
          stockQuantity: true,
          isActive: true,
        },
      }),
      prisma.court.findMany({
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          sportType: true,
          district: true,
          address: true,
          pricePerHour: true,
          peakPricePerHour: true,
          weekendPricePerHour: true,
          peakStartTime: true,
          openTime: true,
          closeTime: true,
          isIndoor: true,
          status: true,
          _count: {
            select: {
              bookings: {
                where: {
                  status: { in: [BookingStatus.CONFIRMED, BookingStatus.COMPLETED] },
                },
              },
            },
          },
        },
      }),
      prisma.review.findMany({
        orderBy: { createdAt: "desc" },
        take: 40,
        select: {
          id: true,
          bookingId: true,
          rating: true,
          comment: true,
          createdAt: true,
          user: { select: { fullName: true } },
          court: { select: { id: true, name: true, sportType: true } },
        },
      }),
      prisma.user.findMany({
        where: { role: UserRole.PLAYER },
        orderBy: { fullName: "asc" },
        select: {
          id: true,
          fullName: true,
          phone: true,
          email: true,
          skillLevel: true,
        },
      }),
      getClubSettings(),
    ]);

  // Đếm số buổi theo recurringGroupId để hiển thị badge gói nhiều buổi
  const groupCountMap = new Map<string, number>();
  for (const row of [...bookingsRaw, ...pendingQueueRaw]) {
    if (row.recurringGroupId && row.status !== BookingStatus.CANCELLED) {
      groupCountMap.set(
        row.recurringGroupId,
        (groupCountMap.get(row.recurringGroupId) ?? 0) + 1,
      );
    }
  }
  // Tránh đếm đôi giữa bookingsRaw & pendingQueueRaw
  const uniqueIdsByGroup = new Map<string, Set<string>>();
  for (const row of [...bookingsRaw, ...pendingQueueRaw]) {
    if (row.recurringGroupId && row.status !== BookingStatus.CANCELLED) {
      const existingSet = uniqueIdsByGroup.get(row.recurringGroupId) ?? new Set<string>();
      existingSet.add(row.id);
      uniqueIdsByGroup.set(row.recurringGroupId, existingSet);
    }
  }

  const mapBookingRow = (b: (typeof bookingsRaw)[number]): AdminBookingRowDto => {
    const serviceTotalVnd = b.serviceItems.reduce((sum, item) => sum + item.lineTotal, 0);
    const groupSessionsCount = b.recurringGroupId
      ? (uniqueIdsByGroup.get(b.recurringGroupId)?.size ?? 1)
      : 1;

    return {
      id: b.id,
      invoiceCode: `HD-${b.id.slice(0, 8).toUpperCase()}`,
      recurringGroupId: b.recurringGroupId,
      groupSessionsCount,
      bookingType: b.bookingType,
      bookingDate: b.bookingDate.toISOString().slice(0, 10),
      startTime: b.startTime,
      endTime: b.endTime,
      status: b.status,
      paymentMethod: b.paymentMethod,
      paymentStatus: b.paymentStatus,
      depositAmountVnd: b.depositAmount,
      paidAmountVnd:
        b.paymentStatus === PaymentStatus.PAID
          ? b.totalPrice + serviceTotalVnd
          : b.paidAmount,
      paymentProofNote: b.paymentProofNote,
      paymentProofImage: b.paymentProofImage,
      holdExpiresAt: b.holdExpiresAt ? b.holdExpiresAt.toISOString() : null,
      approvedByName: b.approvedBy?.fullName ?? null,
      approvedAt: b.approvedAt ? b.approvedAt.toISOString() : null,
      courtTotalVnd: b.totalPrice,
      serviceTotalVnd,
      grandTotalVnd: b.totalPrice + serviceTotalVnd,
      customerName: b.user.fullName,
      customerPhone: b.user.phone,
      courtId: b.court.id,
      courtName: b.court.name,
      sportType: b.court.sportType,
      serviceItems: b.serviceItems.map((line) => ({
        id: line.id,
        serviceItemId: line.serviceItemId,
        serviceName: line.serviceItem.name,
        category: line.serviceItem.category,
        unit: line.serviceItem.unit,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        lineTotal: line.lineTotal,
      })),
      hasOpenGuestMatch: b.matchRequest?.status === MatchRequestStatus.OPEN,
    };
  };

  const bookings: AdminBookingRowDto[] = bookingsRaw.map(mapBookingRow);
  const pendingQueue: AdminBookingRowDto[] = pendingQueueRaw.map(mapBookingRow);

  // Doanh thu thực tế tính trên các đơn ĐÃ ĐƯỢC CHỐT (CONFIRMED / COMPLETED)
  const confirmedBookings = bookings.filter(
    (b) => b.status === BookingStatus.CONFIRMED || b.status === BookingStatus.COMPLETED,
  );
  const paidBookings = confirmedBookings.filter(
    (b) => b.paymentStatus === PaymentStatus.PAID,
  );
  const depositedBookings = confirmedBookings.filter(
    (b) => b.paymentStatus === PaymentStatus.DEPOSITED,
  );
  const pendingApprovalCount = pendingQueue.filter(
    (b) => b.paymentStatus === PaymentStatus.PENDING_APPROVAL,
  ).length;
  const pendingHoldCount = pendingQueue.filter(
    (b) => b.status === BookingStatus.PENDING && b.paymentStatus === PaymentStatus.UNPAID,
  ).length;
  const unpaidBookingsCount = confirmedBookings.filter(
    (b) => b.paymentStatus === PaymentStatus.UNPAID,
  ).length;

  const totalCourtRevenueVnd = confirmedBookings.reduce((sum, b) => sum + b.courtTotalVnd, 0);
  const totalServiceRevenueVnd = confirmedBookings.reduce(
    (sum, b) => sum + b.serviceTotalVnd,
    0,
  );

  // Gom nhóm doanh thu theo ngày để vẽ biểu đồ cột
  const dailyMap = new Map<string, DailyRevenuePointDto>();
  for (const b of confirmedBookings) {
    const existing = dailyMap.get(b.bookingDate);
    if (existing) {
      existing.courtRevenueVnd += b.courtTotalVnd;
      existing.serviceRevenueVnd += b.serviceTotalVnd;
      existing.totalRevenueVnd += b.grandTotalVnd;
      existing.bookingsCount += 1;
    } else {
      dailyMap.set(b.bookingDate, {
        date: b.bookingDate,
        courtRevenueVnd: b.courtTotalVnd,
        serviceRevenueVnd: b.serviceTotalVnd,
        totalRevenueVnd: b.grandTotalVnd,
        bookingsCount: 1,
      });
    }
  }

  const dailyRevenue = Array.from(dailyMap.values()).sort((a, b) =>
    a.date.localeCompare(b.date),
  );

  const services: ServiceItemDto[] = servicesRaw;

  const courts: AdminCourtDto[] = courtsRaw.map((c) => {
    const pricing = resolveCourtPricing(c);
    return {
      id: c.id,
      name: c.name,
      sportType: c.sportType,
      district: c.district,
      address: c.address,
      pricePerHour: pricing.normalPricePerHour,
      peakPricePerHour: pricing.peakPricePerHour,
      weekendPricePerHour: pricing.weekendPricePerHour,
      peakStartTime: pricing.peakStartTime,
      openTime: c.openTime,
      closeTime: c.closeTime,
      isIndoor: c.isIndoor,
      status: c.status,
      bookingsCount: c._count.bookings,
    };
  });

  const reviews: ReviewItemDto[] = reviewsRaw.map((r) => ({
    id: r.id,
    bookingId: r.bookingId,
    rating: r.rating,
    comment: r.comment,
    createdAt: r.createdAt.toISOString(),
    userName: r.user.fullName,
    courtName: r.court.name,
    sportType: r.court.sportType,
  }));

  const customers: AdminCustomerOptionDto[] = customersRaw.map((u) => ({
    id: u.id,
    fullName: u.fullName,
    phone: u.phone,
    email: u.email,
    skillLevel: Number(u.skillLevel),
  }));

  // Tổng hợp dữ liệu phân tích đa chiều cho Dashboard Thống kê tương tác (Recharts + Heatmap 8 sân)
  const sportAcc: Record<"BADMINTON" | "PICKLEBALL", AdminSportRevenueItemDto> = {
    BADMINTON: {
      sportType: "BADMINTON",
      label: "Cầu lông",
      revenueVnd: 0,
      courtRevenueVnd: 0,
      serviceRevenueVnd: 0,
      bookingsCount: 0,
      hoursBooked: 0,
    },
    PICKLEBALL: {
      sportType: "PICKLEBALL",
      label: "Pickleball",
      revenueVnd: 0,
      courtRevenueVnd: 0,
      serviceRevenueVnd: 0,
      bookingsCount: 0,
      hoursBooked: 0,
    },
  };

  const paymentAcc = new Map<PaymentMethod, AdminPaymentMixItemDto>();
  const courtPerfMap = new Map<string, AdminCourtPerformanceDto>();
  const reviewRatingByCourt = new Map<string, { sum: number; count: number }>();

  for (const r of reviewsRaw) {
    const agg = reviewRatingByCourt.get(r.court.id) ?? { sum: 0, count: 0 };
    agg.sum += r.rating;
    agg.count += 1;
    reviewRatingByCourt.set(r.court.id, agg);
  }

  for (const c of courts) {
    const revAgg = reviewRatingByCourt.get(c.id);
    courtPerfMap.set(c.id, {
      courtId: c.id,
      courtName: c.name,
      sportType: c.sportType,
      courtRevenueVnd: 0,
      serviceRevenueVnd: 0,
      totalRevenueVnd: 0,
      bookingsCount: 0,
      hoursBooked: 0,
      avgRating: revAgg && revAgg.count > 0 ? Number((revAgg.sum / revAgg.count).toFixed(1)) : 5.0,
      reviewsCount: revAgg?.count ?? 0,
    });
  }

  const serviceSalesMap = new Map<string, AdminTopServiceDto>();
  const hourlyMap = new Map<number, { totalBookings: number; byCourt: Record<string, number> }>();
  for (let h = 5; h <= 21; h += 1) {
    hourlyMap.set(h, { totalBookings: 0, byCourt: {} });
  }

  let totalHoursBooked = 0;

  for (const b of confirmedBookings) {
    const startMin = parseTimeToMinutes(b.startTime);
    const endMin = parseTimeToMinutes(b.endTime);
    const hours = Math.max(0.5, (endMin - startMin) / 60);
    totalHoursBooked += hours;

    // 1. Cơ cấu theo môn
    const sportBucket = sportAcc[b.sportType];
    sportBucket.revenueVnd += b.grandTotalVnd;
    sportBucket.courtRevenueVnd += b.courtTotalVnd;
    sportBucket.serviceRevenueVnd += b.serviceTotalVnd;
    sportBucket.bookingsCount += 1;
    sportBucket.hoursBooked = Number((sportBucket.hoursBooked + hours).toFixed(1));

    // 2. Cơ cấu theo phương thức thanh toán
    const payMethod = b.paymentMethod as PaymentMethod;
    const existingPay = paymentAcc.get(payMethod) ?? {
      method: b.paymentMethod,
      label: PAYMENT_METHOD_LABELS[payMethod],
      revenueVnd: 0,
      bookingsCount: 0,
    };
    existingPay.revenueVnd += b.grandTotalVnd;
    existingPay.bookingsCount += 1;
    paymentAcc.set(payMethod, existingPay);

    // 3. Hiệu suất từng sân (đủ cả 8 sân)
    const cp = courtPerfMap.get(b.courtId);
    if (cp) {
      cp.courtRevenueVnd += b.courtTotalVnd;
      cp.serviceRevenueVnd += b.serviceTotalVnd;
      cp.totalRevenueVnd += b.grandTotalVnd;
      cp.bookingsCount += 1;
      cp.hoursBooked = Number((cp.hoursBooked + hours).toFixed(1));
    }

    // 4. Doanh số mặt hàng POS
    for (const line of b.serviceItems) {
      const existingSvc = serviceSalesMap.get(line.serviceItemId) ?? {
        serviceItemId: line.serviceItemId,
        name: line.serviceName,
        category: line.category,
        unit: line.unit,
        quantitySold: 0,
        revenueVnd: 0,
      };
      existingSvc.quantitySold += line.quantity;
      existingSvc.revenueVnd += line.lineTotal;
      serviceSalesMap.set(line.serviceItemId, existingSvc);
    }

    // 5. Bản đồ nhiệt theo khung giờ (05:00 -> 21:00)
    const startHour = Math.floor(startMin / 60);
    const endHourCeil = Math.ceil(endMin / 60);
    for (let h = startHour; h < endHourCeil; h += 1) {
      const slot = hourlyMap.get(h);
      if (slot) {
        slot.totalBookings += 1;
        slot.byCourt[b.courtId] = (slot.byCourt[b.courtId] ?? 0) + 1;
      }
    }
  }

  const cancelledCount = bookings.filter((b) => b.status === BookingStatus.CANCELLED).length;
  const totalNonPending = confirmedBookings.length + cancelledCount;
  const grandTotalRevenueVnd = totalCourtRevenueVnd + totalServiceRevenueVnd;

  const hourlyHeatmap: AdminHourlyHeatRowDto[] = Array.from(hourlyMap.entries()).map(
    ([h, val]) => ({
      hour: `${String(h).padStart(2, "0")}:00`,
      totalBookings: val.totalBookings,
      byCourt: val.byCourt,
    }),
  );

  const analytics: AdminAnalyticsDto = {
    sportBreakdown: [sportAcc.BADMINTON, sportAcc.PICKLEBALL],
    paymentMix: Array.from(paymentAcc.values()).sort((a, b) => b.revenueVnd - a.revenueVnd),
    courtPerformance: Array.from(courtPerfMap.values()).sort(
      (a, b) => b.totalRevenueVnd - a.totalRevenueVnd,
    ),
    topServices: Array.from(serviceSalesMap.values())
      .sort((a, b) => b.revenueVnd - a.revenueVnd)
      .slice(0, 8),
    hourlyHeatmap,
    avgOrderValueVnd:
      confirmedBookings.length > 0
        ? Math.round(grandTotalRevenueVnd / confirmedBookings.length)
        : 0,
    totalHoursBooked: Number(totalHoursBooked.toFixed(1)),
    cancellationRatePercent:
      totalNonPending > 0
        ? Number(((cancelledCount / totalNonPending) * 100).toFixed(1))
        : 0,
  };

  return {
    summary: {
      totalBookings: confirmedBookings.length,
      paidBookingsCount: paidBookings.length,
      depositedBookingsCount: depositedBookings.length,
      pendingApprovalCount,
      pendingHoldCount,
      unpaidBookingsCount,
      totalCourtRevenueVnd,
      totalServiceRevenueVnd,
      grandTotalRevenueVnd,
    },
    analytics,
    clubSettings,
    dailyRevenue,
    pendingQueue,
    bookings,
    services,
    courts,
    reviews,
    customers,
  };
}
