import { z } from "zod";
import { dateStringSchema, timeStringSchema } from "@/schemas/matchmaking.schema";

export const GRID_START_HOUR = 5;
export const GRID_END_HOUR = 22;
export const SLOT_DURATION_MINUTES = 30;

/**
 * Danh sách 34 ô khung giờ 30 phút (từ 05:00–05:30 đến 21:30–22:00).
 * Mỗi phần tử là giờ bắt đầu của ô đó.
 */
export const HALF_HOUR_SLOTS: readonly string[] = Array.from(
  { length: (GRID_END_HOUR - GRID_START_HOUR) * 2 },
  (_, index) => {
    const totalMinutes = GRID_START_HOUR * 60 + index * SLOT_DURATION_MINUTES;
    const hh = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
    const mm = String(totalMinutes % 60).padStart(2, "0");
    return `${hh}:${mm}`;
  },
);

/**
 * Danh sách 35 vạch mốc giờ trên thước kẻ (05:00, 05:30, 06:00, ..., 21:30, 22:00).
 * Đặt chính xác trên các đường biên giữa các ô: 2 ô 30 phút sẽ có đúng 3 mốc giờ (VD: 05:00 | 05:30 | 06:00).
 */
export const TIMELINE_TICKS: readonly string[] = [
  ...HALF_HOUR_SLOTS,
  `${String(GRID_END_HOUR).padStart(2, "0")}:00`,
];

/**
 * Chuyển chuỗi "HH:mm" thành số phút trong ngày.
 */
export function parseTimeToMinutes(timeStr: string): number {
  const [hours = 0, minutes = 0] = timeStr.split(":").map(Number);
  return hours * 60 + minutes;
}

/**
 * Chuyển số phút trong ngày thành chuỗi "HH:mm".
 */
export function formatMinutesToTime(totalMinutes: number): string {
  const hh = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
  const mm = String(totalMinutes % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

/**
 * Kiểm tra mốc giờ nằm trong khung 05:00 - 22:00 và là bội số 30 phút.
 */
function isValidGridTime(timeStr: string): boolean {
  const mins = parseTimeToMinutes(timeStr);
  return (
    mins >= GRID_START_HOUR * 60 &&
    mins <= GRID_END_HOUR * 60 &&
    mins % SLOT_DURATION_MINUTES === 0
  );
}

/**
 * Schema validate query string cho GET /api/courts/availability?date=YYYY-MM-DD.
 */
export const availabilityQuerySchema = z.object({
  date: dateStringSchema.optional(),
});

/**
 * Schema validate thông tin tuyển vãng lai khi người đặt sân bật nút gạt "Mở tuyển vãng lai".
 */
export const guestRecruitmentSchema = z
  .object({
    currentPlayers: z
      .number({ error: "Số người hiện có phải là số" })
      .int("Số người hiện có phải là số nguyên")
      .min(1, "Số người hiện có tối thiểu là 1")
      .max(11, "Số người hiện có tối đa là 11"),
    maxPlayers: z
      .number({ error: "Sĩ số tối đa phải là số" })
      .int("Sĩ số tối đa phải là số nguyên")
      .min(2, "Sĩ số tối đa ít nhất là 2 người")
      .max(12, "Sĩ số tối đa là 12 người"),
    feePerPlayer: z
      .number({ error: "Phí vãng lai phải là số" })
      .int("Phí vãng lai phải là số nguyên (VNĐ)")
      .min(0, "Phí vãng lai không được âm")
      .max(1000000, "Phí vãng lai vượt quá giới hạn cho phép"),
    levelMin: z
      .number({ error: "Trình độ tối thiểu phải là số" })
      .min(1.0, "Trình độ tối thiểu là 1.0")
      .max(5.0, "Trình độ tối thiểu không vượt quá 5.0"),
    levelMax: z
      .number({ error: "Trình độ tối đa phải là số" })
      .min(1.0, "Trình độ tối đa ít nhất là 1.0")
      .max(5.0, "Trình độ tối đa không vượt quá 5.0"),
    note: z.string().trim().max(500, "Ghi chú tối đa 500 ký tự").optional(),
  })
  .refine((data) => data.maxPlayers > data.currentPlayers, {
    message: "Sĩ số tối đa phải lớn hơn số người hiện có để còn chỗ tuyển vãng lai",
    path: ["maxPlayers"],
  })
  .refine((data) => data.levelMax >= data.levelMin, {
    message: "Trình độ tối đa phải lớn hơn hoặc bằng trình độ tối thiểu",
    path: ["levelMax"],
  });

export type GuestRecruitmentInput = z.infer<typeof guestRecruitmentSchema>;

/**
 * Schema cho từng sân/khung giờ trong 1 đơn đặt sân (hỗ trợ đặt nhiều sân cùng lúc, VD: Sân 1 & Sân 2).
 */
export const bookingItemSchema = z
  .object({
    courtId: z.string().uuid("Mã sân không hợp lệ"),
    startTime: timeStringSchema.refine(
      isValidGridTime,
      "Giờ bắt đầu phải theo bước 30 phút trong khung 05:00 - 22:00",
    ),
    endTime: timeStringSchema.refine(
      isValidGridTime,
      "Giờ kết thúc phải theo bước 30 phút trong khung 05:00 - 22:00",
    ),
  })
  .refine((data) => data.endTime > data.startTime, {
    message: "Giờ kết thúc phải lớn hơn giờ bắt đầu",
    path: ["endTime"],
  });

export type BookingItemInput = z.infer<typeof bookingItemSchema>;

export const paymentMethodSchema = z.enum(
  ["VIETQR_FULL", "VIETQR_DEPOSIT_50", "PAY_AT_COUNTER", "CASH"],
  {
    error: "Hình thức thanh toán không hợp lệ",
  },
);

export type PaymentMethodType = z.infer<typeof paymentMethodSchema>;

export const adminInitialPaymentStatusSchema = z.enum([
  "UNPAID",
  "DEPOSITED",
  "PAID",
]);

export type AdminInitialPaymentStatusType = z.infer<
  typeof adminInitialPaymentStatusSchema
>;

/**
 * Schema validate đầu vào cho POST /api/bookings.
 * Hỗ trợ đặt 1 hoặc nhiều sân cùng lúc (items[]) theo ngày lẻ (SINGLE) hoặc cố định nhiều tuần (RECURRING).
 * - Khách hàng (PLAYER): chọn hình thức thanh toán -> tạo đơn giữ chỗ PENDING chờ chuyển khoản/Chủ sân duyệt.
 * - Quản trị viên (ADMIN/COURT_OWNER): có thể chọn hình thức thanh toán & chốt CONFIRMED trực tiếp tại quầy.
 */
export const createBookingSchema = z
  .object({
    userId: z.string().uuid("Mã người đặt sân không hợp lệ").optional(),
    bookingType: z.enum(["SINGLE", "RECURRING"], {
      error: "Loại đặt sân phải là SINGLE hoặc RECURRING",
    }),
    bookingDate: dateStringSchema,
    weeksCount: z
      .number({ error: "Số tuần đặt cố định phải là số" })
      .int("Số tuần phải là số nguyên")
      .min(2, "Đặt cố định tối thiểu 2 tuần")
      .max(12, "Đặt cố định tối đa 12 tuần")
      .optional(),
    items: z
      .array(bookingItemSchema)
      .min(1, "Vui lòng chọn ít nhất 1 khung giờ sân để đặt")
      .max(20, "Mỗi lượt đặt tối đa 20 khung sân cùng lúc"),
    paymentMethod: paymentMethodSchema.default("VIETQR_FULL"),
    adminMode: z.boolean().optional().default(false),
    adminInitialPaymentStatus: adminInitialPaymentStatusSchema.optional(),
    openForGuests: z.boolean().default(false),
    guestRecruitment: guestRecruitmentSchema.optional(),
  })
  .refine(
    (data) => {
      // Đảm bảo trong cùng 1 request không có 2 item tự giao nhau trên cùng 1 sân
      for (let i = 0; i < data.items.length; i++) {
        const a = data.items[i];
        if (!a) continue;
        for (let j = i + 1; j < data.items.length; j++) {
          const b = data.items[j];
          if (!b) continue;
          if (a.courtId === b.courtId && a.startTime < b.endTime && a.endTime > b.startTime) {
            return false;
          }
        }
      }
      return true;
    },
    {
      message: "Có khung giờ bị chồng chéo trên cùng một sân trong danh sách chọn",
      path: ["items"],
    },
  )
  .refine(
    (data) => !data.openForGuests || Boolean(data.guestRecruitment),
    {
      message: "Vui lòng điền thông tin tuyển vãng lai khi bật tùy chọn Mở tuyển vãng lai",
      path: ["guestRecruitment"],
    },
  );

export type CreateBookingInput = z.infer<typeof createBookingSchema>;

export interface CourtBookedSlotDto {
  bookingId: string;
  bookingType: "SINGLE" | "RECURRING";
  recurringGroupId: string | null;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED";
  paymentStatus: "UNPAID" | "PENDING_APPROVAL" | "DEPOSITED" | "PAID" | "REJECTED";
  paymentMethod: PaymentMethodType;
  holdExpiresAt: string | null;
  startTime: string;
  endTime: string;
  bookedByName: string;
  matchRequest: {
    id: string;
    status: "OPEN" | "MATCHED" | "CANCELLED" | "EXPIRED";
    currentPlayers: number;
    maxPlayers: number;
    feePerPlayer: number;
    levelMin: number;
    levelMax: number;
  } | null;
}

export interface CourtAvailabilityDto {
  id: string;
  name: string;
  sportType: "BADMINTON" | "PICKLEBALL";
  address: string;
  district: string;
  pricePerHour: number;
  peakPricePerHour: number;
  weekendPricePerHour: number;
  peakStartTime: string;
  openTime: string;
  closeTime: string;
  isIndoor: boolean;
  bookings: CourtBookedSlotDto[];
}

export interface AvailabilityApiResponse {
  date: string;
  courts: CourtAvailabilityDto[];
}
