import { z } from "zod";
import type { PaymentMethodType } from "@/schemas/booking.schema";
import type { BookingServiceLineDto, PaymentStatusType } from "@/schemas/pos-admin.schema";

/**
 * Schema validate Admin tạo nhanh khách vãng lai / khách đặt qua điện thoại tại quầy.
 */
export const createWalkInCustomerSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Tên khách hàng phải từ 2 ký tự")
    .max(120, "Tên khách hàng tối đa 120 ký tự"),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\s.-]{9,15}$/, "Số điện thoại chưa đúng định dạng (9–15 chữ số)"),
  preferredSport: z.enum(["BADMINTON", "PICKLEBALL", "BOTH"]).default("BADMINTON"),
  skillLevel: z.number().min(1.0).max(5.0).default(2.5),
});

export type CreateWalkInCustomerInput = z.infer<typeof createWalkInCustomerSchema>;

/**
 * Schema validate Admin khóa / mở khóa tài khoản hay bom sân.
 */
export const toggleCustomerBlockSchema = z.object({
  isBlocked: z.boolean(),
});

/**
 * Schema validate thao tác Check-in nhận sân / Hoàn tất buổi chơi tại quầy lễ tân.
 */
export const adminCheckInSchema = z.object({
  action: z.enum(["CHECK_IN", "COMPLETE", "UNDO_CHECK_IN"], {
    error: "Thao tác lễ tân không hợp lệ",
  }),
});

/**
 * Schema validate đánh dấu đã đọc thông báo.
 */
export const markNotificationsReadSchema = z.object({
  notificationId: z.string().uuid().optional(),
  markAll: z.boolean().optional().default(false),
});

// ======================== DTO Types ========================

export interface NotificationItemDto {
  id: string;
  type: "BOOKING_APPROVED" | "BOOKING_REJECTED" | "BOOKING_CREATED" | "MATCH_JOINED" | "SYSTEM";
  title: string;
  message: string;
  linkUrl: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface AdminCustomerCrmDto {
  id: string;
  fullName: string;
  phone: string | null;
  email: string;
  preferredSport: "BADMINTON" | "PICKLEBALL" | "BOTH";
  skillLevel: number;
  reliabilityScore: number;
  isBlocked: boolean;
  totalBookingsCount: number;
  cancelledCount: number;
  totalSpentVnd: number;
  createdAt: string;
}

export interface AdminLiveBoardBookingDto {
  bookingId: string;
  invoiceCode: string;
  recurringGroupId: string | null;
  bookingType: "SINGLE" | "RECURRING";
  bookingDate: string;
  startTime: string;
  endTime: string;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED";
  paymentMethod: PaymentMethodType;
  paymentStatus: PaymentStatusType;
  courtTotalVnd: number;
  serviceTotalVnd: number;
  grandTotalVnd: number;
  depositAmountVnd: number;
  paidAmountVnd: number;
  remainingAmountVnd: number;
  paymentProofNote: string | null;
  paymentProofImage: string | null;
  holdExpiresAt: string | null;
  checkedInAt: string | null;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  serviceItems: BookingServiceLineDto[];
  hasOpenGuestMatch: boolean;
}

export interface AdminLiveBoardCourtDto {
  id: string;
  name: string;
  sportType: "BADMINTON" | "PICKLEBALL";
  district: string;
  pricePerHour: number;
  peakPricePerHour: number;
  weekendPricePerHour: number;
  peakStartTime: string;
  openTime: string;
  closeTime: string;
  isIndoor: boolean;
  status: "ACTIVE" | "MAINTENANCE";
  bookings: AdminLiveBoardBookingDto[];
}

export interface AdminLiveBoardResponseDto {
  date: string;
  courts: AdminLiveBoardCourtDto[];
}
