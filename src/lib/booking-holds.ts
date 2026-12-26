import {
  BookingStatus,
  MatchRequestStatus,
  PaymentMethod,
  PaymentStatus,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Thời gian giữ chỗ mặc định (phút) cho đơn khách chọn VietQR chưa gửi minh chứng chuyển khoản.
 */
export const CUSTOMER_HOLD_MINUTES = 15;

/**
 * Các trạng thái lượt đặt đang chiếm dụng khung giờ sân (không cho người khác đặt trùng).
 * Bao gồm cả COMPLETED để khung giờ đã hoàn tất trong ngày không bao giờ bị mở lại đặt đè.
 */
export const ACTIVE_OCCUPYING_STATUSES: BookingStatus[] = [
  BookingStatus.CONFIRMED,
  BookingStatus.PENDING,
  BookingStatus.COMPLETED,
];

/**
 * Tự động nhả sân cho các lượt đặt PENDING + UNPAID đã quá hạn giữ chỗ (holdExpiresAt < hiện tại).
 * Đảm bảo sơ đồ lịch trống và tra cứu tháng luôn phản ánh chính xác theo thời gian thực.
 */
export async function releaseExpiredPendingBookings(): Promise<number> {
  const now = new Date();
  const expired = await prisma.booking.findMany({
    where: {
      status: BookingStatus.PENDING,
      paymentStatus: PaymentStatus.UNPAID,
      holdExpiresAt: {
        not: null,
        lt: now,
      },
    },
    select: { id: true },
  });

  if (expired.length === 0) {
    return 0;
  }

  const expiredIds = expired.map((b) => b.id);

  await prisma.$transaction([
    prisma.booking.updateMany({
      where: { id: { in: expiredIds } },
      data: {
        status: BookingStatus.CANCELLED,
        cancelReason: `Tự động nhả sân do hết thời gian giữ chỗ chuyển khoản (${CUSTOMER_HOLD_MINUTES} phút).`,
        cancelledAt: now,
      },
    }),
    prisma.matchRequest.updateMany({
      where: {
        bookingId: { in: expiredIds },
        status: MatchRequestStatus.OPEN,
      },
      data: {
        status: MatchRequestStatus.CANCELLED,
      },
    }),
  ]);

  return expiredIds.length;
}

/**
 * Tính số tiền cần thanh toán / đặt cọc trước (làm tròn theo bội 1.000 VNĐ cho VietQR).
 */
export function computeDepositAmount(
  totalPrice: number,
  paymentMethod: PaymentMethod,
): number {
  if (paymentMethod === PaymentMethod.VIETQR_DEPOSIT_50) {
    return Math.round((totalPrice * 0.5) / 1000) * 1000;
  }
  if (
    paymentMethod === PaymentMethod.VIETQR_FULL ||
    paymentMethod === PaymentMethod.CASH
  ) {
    return totalPrice;
  }
  return 0;
}

/**
 * Nhãn hiển thị tiếng Việt cho hình thức thanh toán.
 */
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  VIETQR_FULL: "Chuyển khoản VietQR 100%",
  VIETQR_DEPOSIT_50: "Đặt cọc 50% qua VietQR",
  PAY_AT_COUNTER: "Thanh toán tại quầy",
  CASH: "Tiền mặt tại quầy",
};

/**
 * Trả về ngày hôm nay (YYYY-MM-DD) và số phút hiện tại trong ngày theo múi giờ Việt Nam (UTC+7).
 */
export function getVietnamNowInfo(): {
  todayStr: string;
  currentMinutes: number;
} {
  const vnMs = Date.now() + 7 * 60 * 60 * 1000;
  const vnDate = new Date(vnMs);
  const yyyy = vnDate.getUTCFullYear();
  const mm = String(vnDate.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(vnDate.getUTCDate()).padStart(2, "0");
  const currentMinutes = vnDate.getUTCHours() * 60 + vnDate.getUTCMinutes();
  return {
    todayStr: `${yyyy}-${mm}-${dd}`,
    currentMinutes,
  };
}
