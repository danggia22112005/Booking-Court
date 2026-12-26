import {
  BookingStatus,
  MatchRequestStatus,
  PaymentStatus,
  UserRole,
} from "@prisma/client";
import { releaseExpiredPendingBookings } from "@/lib/booking-holds";
import { resolveCourtPricing } from "@/lib/pricing";
import { prisma } from "@/lib/prisma";
import type {
  AdminCustomerCrmDto,
  AdminLiveBoardCourtDto,
  AdminLiveBoardResponseDto,
} from "@/schemas/notification-crm.schema";

/**
 * Tải Sơ đồ Điều hành Sân trực tiếp (Live Court Board) cho Cổng Chủ sân trong 1 ngày:
 * Bao gồm bảng giá 3 khung, mọi đơn PENDING/CONFIRMED/COMPLETED, trạng thái Check-in, POS Cầu/Nước & ảnh VietQR.
 */
export async function loadAdminLiveBoardDto(
  dateStr: string,
): Promise<AdminLiveBoardResponseDto> {
  await releaseExpiredPendingBookings();
  const targetDate = new Date(`${dateStr}T00:00:00.000Z`);

  const courtsRaw = await prisma.court.findMany({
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
      openTime: true,
      closeTime: true,
      isIndoor: true,
      status: true,
      bookings: {
        where: {
          bookingDate: targetDate,
          status: {
            in: [BookingStatus.PENDING, BookingStatus.CONFIRMED, BookingStatus.COMPLETED],
          },
        },
        orderBy: { startTime: "asc" },
        select: {
          id: true,
          recurringGroupId: true,
          bookingType: true,
          bookingDate: true,
          startTime: true,
          endTime: true,
          status: true,
          paymentMethod: true,
          paymentStatus: true,
          totalPrice: true,
          serviceTotal: true,
          depositAmount: true,
          paidAmount: true,
          paymentProofNote: true,
          paymentProofImage: true,
          holdExpiresAt: true,
          checkedInAt: true,
          user: {
            select: {
              id: true,
              fullName: true,
              phone: true,
            },
          },
          matchRequest: {
            select: { status: true },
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
      },
    },
  });

  const courts: AdminLiveBoardCourtDto[] = courtsRaw.map((c) => {
    const pricing = resolveCourtPricing(c);
    return {
      id: c.id,
      name: c.name,
      sportType: c.sportType,
      district: c.district,
      pricePerHour: pricing.normalPricePerHour,
      peakPricePerHour: pricing.peakPricePerHour,
      weekendPricePerHour: pricing.weekendPricePerHour,
      peakStartTime: pricing.peakStartTime,
      openTime: c.openTime,
      closeTime: c.closeTime,
      isIndoor: c.isIndoor,
      status: c.status,
      bookings: c.bookings.map((b) => {
        const serviceTotalVnd = b.serviceItems.reduce((sum, x) => sum + x.lineTotal, 0);
        const grandTotalVnd = b.totalPrice + serviceTotalVnd;
        const effectivePaid =
          b.paymentStatus === PaymentStatus.PAID ? grandTotalVnd : b.paidAmount;
        return {
          bookingId: b.id,
          invoiceCode: `HD-${b.id.slice(0, 8).toUpperCase()}`,
          recurringGroupId: b.recurringGroupId,
          bookingType: b.bookingType,
          bookingDate: b.bookingDate.toISOString().slice(0, 10),
          startTime: b.startTime,
          endTime: b.endTime,
          status: b.status,
          paymentMethod: b.paymentMethod,
          paymentStatus: b.paymentStatus,
          courtTotalVnd: b.totalPrice,
          serviceTotalVnd,
          grandTotalVnd,
          depositAmountVnd: b.depositAmount,
          paidAmountVnd: effectivePaid,
          remainingAmountVnd: Math.max(0, grandTotalVnd - effectivePaid),
          paymentProofNote: b.paymentProofNote,
          paymentProofImage: b.paymentProofImage,
          holdExpiresAt: b.holdExpiresAt ? b.holdExpiresAt.toISOString() : null,
          checkedInAt: b.checkedInAt ? b.checkedInAt.toISOString() : null,
          customerId: b.user.id,
          customerName: b.user.fullName,
          customerPhone: b.user.phone,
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
      }),
    };
  });

  return { date: dateStr, courts };
}

/**
 * Tải danh sách Khách hàng (CRM) kèm lịch sử tổng chi tiêu, số lần đặt/hủy và trạng thái khóa chống bom sân.
 */
export async function loadAdminCustomersCrmDto(
  search?: string,
): Promise<AdminCustomerCrmDto[]> {
  const users = await prisma.user.findMany({
    where: {
      role: UserRole.PLAYER,
      ...(search && search.trim().length > 0
        ? {
            OR: [
              { fullName: { contains: search.trim(), mode: "insensitive" } },
              { phone: { contains: search.trim(), mode: "insensitive" } },
              { email: { contains: search.trim(), mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: [{ createdAt: "desc" }],
    select: {
      id: true,
      fullName: true,
      phone: true,
      email: true,
      preferredSport: true,
      skillLevel: true,
      reliabilityScore: true,
      isBlocked: true,
      createdAt: true,
      bookings: {
        select: {
          status: true,
          totalPrice: true,
          serviceTotal: true,
        },
      },
    },
  });

  return users.map((u) => {
    let totalSpentVnd = 0;
    let cancelledCount = 0;
    let validCount = 0;
    for (const b of u.bookings) {
      if (b.status === BookingStatus.CANCELLED) {
        cancelledCount += 1;
      } else if (
        b.status === BookingStatus.CONFIRMED ||
        b.status === BookingStatus.COMPLETED
      ) {
        validCount += 1;
        totalSpentVnd += b.totalPrice + b.serviceTotal;
      }
    }

    return {
      id: u.id,
      fullName: u.fullName,
      phone: u.phone,
      email: u.email,
      preferredSport: u.preferredSport,
      skillLevel: Number(u.skillLevel),
      reliabilityScore: u.reliabilityScore,
      isBlocked: u.isBlocked,
      totalBookingsCount: validCount,
      cancelledCount,
      totalSpentVnd,
      createdAt: u.createdAt.toISOString(),
    };
  });
}
