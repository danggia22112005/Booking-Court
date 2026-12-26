import { z } from "zod";
import type { PaymentMethodType } from "@/schemas/booking.schema";
import { dateStringSchema } from "@/schemas/matchmaking.schema";
import type { ClubSettingDto } from "@/schemas/settings-profile.schema";

export const serviceCategorySchema = z.enum([
  "SHUTTLECOCK",
  "DRINK",
  "RENTAL",
  "OTHER",
]);

export const paymentStatusSchema = z.enum([
  "UNPAID",
  "PENDING_APPROVAL",
  "DEPOSITED",
  "PAID",
  "REJECTED",
]);

export type PaymentStatusType = z.infer<typeof paymentStatusSchema>;

/**
 * Schema validate thêm / sửa số lượng / xóa món dịch vụ (Cầu, Nước, Thuê vợt) vào 1 lượt sân (Booking).
 * Truyền quantity = 0 để xóa món khỏi hóa đơn sân đó.
 */
export const upsertBookingServiceSchema = z.object({
  serviceItemId: z.string().uuid("Mã dịch vụ không hợp lệ"),
  quantity: z
    .number({ error: "Số lượng phải là số nguyên" })
    .int("Số lượng phải là số nguyên")
    .min(0, "Số lượng không được âm")
    .max(99, "Số lượng tối đa là 99 mỗi món"),
});

export type UpsertBookingServiceInput = z.infer<typeof upsertBookingServiceSchema>;

/**
 * Schema validate tạo mới 1 mặt hàng dịch vụ tại quầy sân (Admin).
 */
export const createServiceItemSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Tên mặt hàng phải từ 2 ký tự")
    .max(120, "Tên mặt hàng tối đa 120 ký tự"),
  category: serviceCategorySchema,
  unit: z.string().trim().min(1, "Thiếu đơn vị tính").max(30),
  unitPrice: z
    .number({ error: "Đơn giá phải là số nguyên" })
    .int("Đơn giá phải là số nguyên (VNĐ)")
    .min(1000, "Đơn giá tối thiểu 1.000 VNĐ")
    .max(10000000, "Đơn giá vượt giới hạn"),
});

/**
 * Schema validate cập nhật trạng thái thanh toán / gửi minh chứng chuyển khoản VietQR.
 * - Khách hàng: chỉ được gửi paymentStatus = "PENDING_APPROVAL" kèm ảnh/ghi chú minh chứng.
 * - Chủ sân / Admin: được duyệt PAID / DEPOSITED / REJECTED / UNPAID.
 */
export const updatePaymentStatusSchema = z.object({
  paymentStatus: paymentStatusSchema,
  paymentProofNote: z.string().trim().max(300, "Ghi chú tối đa 300 ký tự").optional(),
  paymentProofImage: z
    .string()
    .max(900_000, "Ảnh minh chứng quá lớn (vui lòng chọn ảnh dưới 600KB)")
    .refine(
      (val) => val.startsWith("data:image/"),
      "Ảnh minh chứng phải có định dạng hình ảnh hợp lệ (JPG, PNG, WebP)",
    )
    .optional(),
  applyToGroup: z.boolean().optional().default(true),
});

export type UpdatePaymentStatusInput = z.infer<typeof updatePaymentStatusSchema>;

/**
 * Schema validate quyết định duyệt hoặc từ chối đơn đặt sân từ Cổng Quản trị Chủ sân.
 */
export const adminReviewBookingSchema = z.object({
  decision: z.enum(["APPROVE_PAID", "APPROVE_DEPOSIT", "APPROVE_COUNTER", "REJECT"], {
    error: "Hành động duyệt đơn không hợp lệ",
  }),
  applyToGroup: z.boolean().optional().default(true),
  note: z.string().trim().max(300, "Ghi chú duyệt tối đa 300 ký tự").optional(),
});

export type AdminReviewBookingInput = z.infer<typeof adminReviewBookingSchema>;

/**
 * Schema validate Admin cập nhật bảng giá 3 khung (Giờ thường / Giờ vàng / Cuối tuần) hoặc bật/tắt bảo trì sân.
 */
export const updateCourtConfigSchema = z.object({
  courtId: z.string().uuid("Mã sân không hợp lệ"),
  pricePerHour: z
    .number({ error: "Giá giờ thường phải là số nguyên" })
    .int("Giá giờ thường phải là số nguyên (VNĐ)")
    .min(20000, "Giá sân tối thiểu 20.000 VNĐ/giờ")
    .max(2000000, "Giá sân vượt giới hạn")
    .optional(),
  peakPricePerHour: z
    .number({ error: "Giá giờ vàng phải là số nguyên" })
    .int("Giá giờ vàng phải là số nguyên (VNĐ)")
    .min(20000, "Giá giờ vàng tối thiểu 20.000 VNĐ/giờ")
    .max(3000000, "Giá giờ vàng vượt giới hạn")
    .optional(),
  weekendPricePerHour: z
    .number({ error: "Giá cuối tuần phải là số nguyên" })
    .int("Giá cuối tuần phải là số nguyên (VNĐ)")
    .min(20000, "Giá cuối tuần tối thiểu 20.000 VNĐ/giờ")
    .max(3000000, "Giá cuối tuần vượt giới hạn")
    .optional(),
  peakStartTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):(00|30)$/, "Mốc giờ vàng phải là định dạng HH:00 hoặc HH:30")
    .optional(),
  status: z.enum(["ACTIVE", "MAINTENANCE"]).optional(),
});

export type UpdateCourtConfigInput = z.infer<typeof updateCourtConfigSchema>;

/**
 * Schema validate gửi đánh giá 5 sao cho lượt đặt sân (1 lượt chỉ đánh giá 1 lần chống spam).
 */
export const createReviewSchema = z.object({
  bookingId: z.string().uuid("Mã lượt đặt sân không hợp lệ"),
  userId: z.string().uuid("Mã người đánh giá không hợp lệ"),
  rating: z
    .number({ error: "Số sao phải là số nguyên" })
    .int()
    .min(1, "Đánh giá tối thiểu 1 sao")
    .max(5, "Đánh giá tối đa 5 sao"),
  comment: z
    .string()
    .trim()
    .min(3, "Vui lòng nhập nhận xét (ít nhất 3 ký tự)")
    .max(500, "Nhận xét tối đa 500 ký tự"),
});

export type CreateReviewInput = z.infer<typeof createReviewSchema>;

/**
 * Schema validate bộ lọc trang quản trị Admin /api/admin/overview.
 */
export const adminOverviewQuerySchema = z.object({
  fromDate: dateStringSchema.optional(),
  toDate: dateStringSchema.optional(),
  paymentStatus: paymentStatusSchema.optional(),
  search: z.string().trim().max(100).optional(),
});

// ======================== Shared DTO Types ========================

export interface ServiceItemDto {
  id: string;
  name: string;
  category: "SHUTTLECOCK" | "DRINK" | "RENTAL" | "OTHER";
  unit: string;
  unitPrice: number;
  stockQuantity: number;
  isActive: boolean;
}

export interface BookingServiceLineDto {
  id: string;
  serviceItemId: string;
  serviceName: string;
  category: "SHUTTLECOCK" | "DRINK" | "RENTAL" | "OTHER";
  unit: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface InvoiceGroupSessionDto {
  bookingId: string;
  invoiceCode: string;
  courtName: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  totalPriceVnd: number;
  depositAmountVnd: number;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED";
  paymentStatus: PaymentStatusType;
}

export interface InvoiceDto {
  bookingId: string;
  invoiceCode: string;
  recurringGroupId: string | null;
  bookingType: "SINGLE" | "RECURRING";
  bookingDate: string;
  startTime: string;
  endTime: string;
  durationHours: number;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED";
  paymentMethod: PaymentMethodType;
  paymentStatus: PaymentStatusType;
  depositAmountVnd: number;
  paidAmountVnd: number;
  remainingAmountVnd: number;
  paymentProofNote: string | null;
  paymentProofImage: string | null;
  holdExpiresAt: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  paidAt: string | null;
  createdAt: string;
  customer: {
    id: string;
    fullName: string;
    phone: string | null;
    email: string;
  };
  court: {
    id: string;
    name: string;
    sportType: "BADMINTON" | "PICKLEBALL";
    address: string;
    district: string;
    pricePerHour: number;
    peakPricePerHour: number;
    weekendPricePerHour: number;
    peakStartTime: string;
  };
  pricingBreakdownLabel: string;
  checkedInAt: string | null;
  courtTotalVnd: number;
  serviceTotalVnd: number;
  grandTotalVnd: number;
  /** Số tiền cần quét VietQR ngay (theo hình thức thanh toán & nhóm đơn nếu đặt tháng/nhiều sân) */
  qrTransferAmountVnd: number;
  serviceItems: BookingServiceLineDto[];
  groupSummary: {
    sessionsCount: number;
    groupCourtTotalVnd: number;
    groupServiceTotalVnd: number;
    groupGrandTotalVnd: number;
    groupDepositTotalVnd: number;
    groupPaidTotalVnd: number;
    sessions: InvoiceGroupSessionDto[];
  } | null;
  vietQrUrl: string;
  bankInfo: {
    bankName: string;
    accountNumber: string;
    accountName: string;
    transferContent: string;
  };
}

export interface AdminBookingRowDto {
  id: string;
  invoiceCode: string;
  recurringGroupId: string | null;
  groupSessionsCount: number;
  bookingType: "SINGLE" | "RECURRING";
  bookingDate: string;
  startTime: string;
  endTime: string;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED";
  paymentMethod: PaymentMethodType;
  paymentStatus: PaymentStatusType;
  depositAmountVnd: number;
  paidAmountVnd: number;
  paymentProofNote: string | null;
  paymentProofImage: string | null;
  holdExpiresAt: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  courtTotalVnd: number;
  serviceTotalVnd: number;
  grandTotalVnd: number;
  customerName: string;
  customerPhone: string | null;
  courtId: string;
  courtName: string;
  sportType: "BADMINTON" | "PICKLEBALL";
  serviceItems: BookingServiceLineDto[];
  hasOpenGuestMatch: boolean;
}

export interface DailyRevenuePointDto {
  date: string;
  courtRevenueVnd: number;
  serviceRevenueVnd: number;
  totalRevenueVnd: number;
  bookingsCount: number;
}

export interface ReviewItemDto {
  id: string;
  bookingId: string;
  rating: number;
  comment: string;
  createdAt: string;
  userName: string;
  courtName: string;
  sportType: "BADMINTON" | "PICKLEBALL";
}

export interface AdminCourtDto {
  id: string;
  name: string;
  sportType: "BADMINTON" | "PICKLEBALL";
  district: string;
  address: string;
  pricePerHour: number;
  peakPricePerHour: number;
  weekendPricePerHour: number;
  peakStartTime: string;
  openTime: string;
  closeTime: string;
  isIndoor: boolean;
  status: "ACTIVE" | "MAINTENANCE";
  bookingsCount: number;
}

export interface AdminCustomerOptionDto {
  id: string;
  fullName: string;
  phone: string | null;
  email: string;
  skillLevel: number;
}

export interface AdminSportRevenueItemDto {
  sportType: "BADMINTON" | "PICKLEBALL";
  label: string;
  revenueVnd: number;
  courtRevenueVnd: number;
  serviceRevenueVnd: number;
  bookingsCount: number;
  hoursBooked: number;
}

export interface AdminPaymentMixItemDto {
  method: PaymentMethodType;
  label: string;
  revenueVnd: number;
  bookingsCount: number;
}

export interface AdminCourtPerformanceDto {
  courtId: string;
  courtName: string;
  sportType: "BADMINTON" | "PICKLEBALL";
  courtRevenueVnd: number;
  serviceRevenueVnd: number;
  totalRevenueVnd: number;
  bookingsCount: number;
  hoursBooked: number;
  avgRating: number;
  reviewsCount: number;
}

export interface AdminTopServiceDto {
  serviceItemId: string;
  name: string;
  category: "SHUTTLECOCK" | "DRINK" | "RENTAL" | "OTHER";
  unit: string;
  quantitySold: number;
  revenueVnd: number;
}

export interface AdminHourlyHeatRowDto {
  hour: string;
  totalBookings: number;
  byCourt: Record<string, number>;
}

export interface AdminAnalyticsDto {
  sportBreakdown: AdminSportRevenueItemDto[];
  paymentMix: AdminPaymentMixItemDto[];
  courtPerformance: AdminCourtPerformanceDto[];
  topServices: AdminTopServiceDto[];
  hourlyHeatmap: AdminHourlyHeatRowDto[];
  avgOrderValueVnd: number;
  totalHoursBooked: number;
  cancellationRatePercent: number;
}

export interface AdminOverviewResponseDto {
  summary: {
    totalBookings: number;
    paidBookingsCount: number;
    depositedBookingsCount: number;
    pendingApprovalCount: number;
    pendingHoldCount: number;
    unpaidBookingsCount: number;
    totalCourtRevenueVnd: number;
    totalServiceRevenueVnd: number;
    grandTotalRevenueVnd: number;
  };
  analytics: AdminAnalyticsDto;
  clubSettings: ClubSettingDto;
  dailyRevenue: DailyRevenuePointDto[];
  pendingQueue: AdminBookingRowDto[];
  bookings: AdminBookingRowDto[];
  services: ServiceItemDto[];
  courts: AdminCourtDto[];
  reviews: ReviewItemDto[];
  customers: AdminCustomerOptionDto[];
}
