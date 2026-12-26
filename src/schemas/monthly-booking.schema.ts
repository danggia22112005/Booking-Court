import { z } from "zod";
import {
  adminInitialPaymentStatusSchema,
  guestRecruitmentSchema,
  HALF_HOUR_SLOTS,
  parseTimeToMinutes,
  paymentMethodSchema,
  TIMELINE_TICKS,
} from "@/schemas/booking.schema";
import {
  dateStringSchema,
  sportTypeSchema,
  timeStringSchema,
} from "@/schemas/matchmaking.schema";

/**
 * Thứ trong tuần theo chuẩn JS getUTCDay(): 0 = Chủ Nhật, 1 = Thứ 2, ..., 6 = Thứ 7.
 */
export const dayOfWeekSchema = z.number().int().min(0).max(6);

const validStartTimes = new Set<string>(HALF_HOUR_SLOTS);
const validEndTimes = new Set<string>(TIMELINE_TICKS.slice(1));

/**
 * Schema validate đầu vào cho POST /api/courts/monthly-availability.
 * Khách chọn khoảng ngày (từ ngày -> đến ngày), các Thứ trong tuần và khung giờ.
 */
export const monthlyAvailabilitySchema = z
  .object({
    fromDate: dateStringSchema,
    toDate: dateStringSchema,
    daysOfWeek: z
      .array(dayOfWeekSchema)
      .min(1, "Vui lòng chọn ít nhất 1 thứ trong tuần (VD: Thứ 3, Thứ 5)")
      .max(7),
    startTime: timeStringSchema.refine(
      (v) => validStartTimes.has(v),
      "Giờ bắt đầu phải theo bước 30 phút trong khung 05:00 - 21:30",
    ),
    endTime: timeStringSchema.refine(
      (v) => validEndTimes.has(v),
      "Giờ kết thúc phải theo bước 30 phút trong khung 05:30 - 22:00",
    ),
    sportType: sportTypeSchema.optional(),
  })
  .refine((data) => data.toDate >= data.fromDate, {
    message: "Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu",
    path: ["toDate"],
  })
  .refine((data) => data.endTime > data.startTime, {
    message: "Giờ kết thúc phải lớn hơn giờ bắt đầu",
    path: ["endTime"],
  })
  .refine(
    (data) => {
      const startMs = new Date(`${data.fromDate}T00:00:00.000Z`).getTime();
      const endMs = new Date(`${data.toDate}T00:00:00.000Z`).getTime();
      const diffDays = Math.round((endMs - startMs) / (1000 * 60 * 60 * 24));
      return diffDays <= 95;
    },
    {
      message: "Khoảng thời gian đặt sân tháng tối đa 3 tháng (95 ngày) mỗi lượt",
      path: ["toDate"],
    },
  );

export type MonthlyAvailabilityInput = z.infer<typeof monthlyAvailabilitySchema>;

/**
 * Từng buổi đặt cụ thể trong 1 gói đặt sân tháng (cho phép giữ 1 sân cố định hoặc ghép sân tự động).
 */
export const monthlySessionItemSchema = z
  .object({
    courtId: z.string().uuid("Mã sân không hợp lệ"),
    bookingDate: dateStringSchema,
    startTime: timeStringSchema.refine((v) => validStartTimes.has(v), "Giờ bắt đầu không hợp lệ"),
    endTime: timeStringSchema.refine((v) => validEndTimes.has(v), "Giờ kết thúc không hợp lệ"),
  })
  .refine((s) => s.endTime > s.startTime, {
    message: "Giờ kết thúc phải lớn hơn giờ bắt đầu",
    path: ["endTime"],
  });

/**
 * Schema validate đầu vào cho POST /api/bookings/monthly.
 * Lưu nguyên tử toàn bộ danh sách các buổi tháng với chung 1 recurringGroupId.
 * - Khách hàng (PLAYER): tạo gói PENDING giữ chỗ chờ chuyển khoản VietQR / Chủ sân duyệt.
 * - Quản trị viên (ADMIN/COURT_OWNER): chọn hình thức thanh toán hộ khách và chốt CONFIRMED trực tiếp tại quầy.
 */
export const createMonthlyBookingSchema = z
  .object({
    userId: z.string().uuid("Mã người đặt sân không hợp lệ").optional(),
    sessions: z
      .array(monthlySessionItemSchema)
      .min(1, "Cần ít nhất 1 buổi hợp lệ để đặt lịch tháng")
      .max(60, "Mỗi đơn đặt lịch tháng tối đa 60 buổi"),
    paymentMethod: paymentMethodSchema.default("VIETQR_FULL"),
    adminMode: z.boolean().optional().default(false),
    adminInitialPaymentStatus: adminInitialPaymentStatusSchema.optional(),
    openForGuests: z.boolean().default(false),
    guestRecruitment: guestRecruitmentSchema.optional(),
  })
  .refine(
    (data) => !data.openForGuests || Boolean(data.guestRecruitment),
    {
      message: "Vui lòng điền thông tin tuyển vãng lai khi bật Mở tuyển vãng lai",
      path: ["guestRecruitment"],
    },
  );

export type CreateMonthlyBookingInput = z.infer<typeof createMonthlyBookingSchema>;

/**
 * Tạo danh sách toàn bộ ngày YYYY-MM-DD trong đoạn [fromDate..toDate] khớp các thứ trong tuần.
 */
export function expandDatesByDaysOfWeek(
  fromDateStr: string,
  toDateStr: string,
  daysOfWeek: readonly number[],
): string[] {
  const allowed = new Set(daysOfWeek);
  const dates: string[] = [];
  const cursor = new Date(`${fromDateStr}T00:00:00.000Z`);
  const end = new Date(`${toDateStr}T00:00:00.000Z`);

  while (cursor.getTime() <= end.getTime()) {
    if (allowed.has(cursor.getUTCDay())) {
      dates.push(cursor.toISOString().slice(0, 10));
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

export function computeDurationHours(startTime: string, endTime: string): number {
  return (parseTimeToMinutes(endTime) - parseTimeToMinutes(startTime)) / 60;
}

// ======================== Response DTOs ========================

export interface MonthlyCourtConflictDto {
  date: string;
  conflictRange: string;
  bookedByName: string;
}

export interface MonthlyCourtOptionDto {
  courtId: string;
  courtName: string;
  sportType: "BADMINTON" | "PICKLEBALL";
  district: string;
  pricePerHour: number;
  peakPricePerHour: number;
  weekendPricePerHour: number;
  peakStartTime: string;
  isIndoor: boolean;
  totalRequestedSessions: number;
  freeDates: string[];
  freeSessionPricesByDate: Record<string, number>;
  conflicts: MonthlyCourtConflictDto[];
  availabilityStatus: "FULL_AVAILABLE" | "PARTIAL" | "UNAVAILABLE";
  pricePerSessionVnd: number;
  totalFreeSessionsPriceVnd: number;
}

export interface SmartComboSessionDto {
  date: string;
  courtId: string;
  courtName: string;
  priceVnd: number;
  isSwapped: boolean;
}

export interface SmartComboPlanDto {
  sportType: "BADMINTON" | "PICKLEBALL";
  primaryCourtId: string;
  primaryCourtName: string;
  totalSessions: number;
  swappedSessionsCount: number;
  totalPriceVnd: number;
  summary: string;
  sessions: SmartComboSessionDto[];
}

export interface MonthlyAvailabilityResponseDto {
  fromDate: string;
  toDate: string;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  durationHours: number;
  matchedDates: string[];
  courts: MonthlyCourtOptionDto[];
  smartComboPlans: SmartComboPlanDto[];
}
