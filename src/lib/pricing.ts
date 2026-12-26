import { parseTimeToMinutes, SLOT_DURATION_MINUTES } from "@/schemas/booking.schema";

/**
 * Cấu hình bảng giá 3 khung thực tế của sân thể thao Việt Nam:
 * - Giờ thường (T2–T6 trước peakStartTime, VD 05:00–17:00)
 * - Giờ vàng tối (T2–T6 từ peakStartTime trở đi, VD 17:00–22:00)
 * - Cuối tuần (Thứ 7 & Chủ Nhật)
 */
export interface CourtPricingConfig {
  pricePerHour: number;
  peakPricePerHour?: number | null;
  weekendPricePerHour?: number | null;
  peakStartTime?: string | null;
}

export interface ResolvedCourtPricing {
  normalPricePerHour: number;
  peakPricePerHour: number;
  weekendPricePerHour: number;
  peakStartTime: string;
}

export type PriceTierType = "NORMAL" | "PEAK" | "WEEKEND";

export interface DynamicPriceBreakdown {
  totalPriceVnd: number;
  normalHours: number;
  peakHours: number;
  weekendHours: number;
  normalVnd: number;
  peakVnd: number;
  weekendVnd: number;
  summaryLabel: string;
  isWeekend: boolean;
}

/**
 * Chuẩn hóa cấu hình giá sân với fallback an toàn nếu chưa cấu hình riêng giá giờ vàng / cuối tuần.
 */
export function resolveCourtPricing(config: CourtPricingConfig): ResolvedCourtPricing {
  const normalPricePerHour = config.pricePerHour;
  const peakPricePerHour =
    config.peakPricePerHour && config.peakPricePerHour > 0
      ? config.peakPricePerHour
      : normalPricePerHour;
  const weekendPricePerHour =
    config.weekendPricePerHour && config.weekendPricePerHour > 0
      ? config.weekendPricePerHour
      : peakPricePerHour;
  const peakStartTime =
    config.peakStartTime && /^\d{2}:\d{2}$/.test(config.peakStartTime)
      ? config.peakStartTime
      : "17:00";

  return {
    normalPricePerHour,
    peakPricePerHour,
    weekendPricePerHour,
    peakStartTime,
  };
}

/**
 * Kiểm tra chuỗi ngày YYYY-MM-DD có rơi vào Thứ 7 (6) hoặc Chủ Nhật (0) hay không.
 */
export function isWeekendDateString(dateStr: string): boolean {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  const dow = d.getUTCDay();
  return dow === 0 || dow === 6;
}

/**
 * Trả về hạng giá & đơn giá cho 1 ô 30 phút cụ thể (VD: "17:00" ứng với 17:00–17:30).
 */
export function getSlotRateInfo(
  dateStr: string,
  slotStartTime: string,
  config: CourtPricingConfig,
): {
  tier: PriceTierType;
  hourlyRate: number;
  slotPriceVnd: number;
  tierLabel: string;
} {
  const resolved = resolveCourtPricing(config);
  if (isWeekendDateString(dateStr)) {
    return {
      tier: "WEEKEND",
      hourlyRate: resolved.weekendPricePerHour,
      slotPriceVnd: Math.round(resolved.weekendPricePerHour / 2),
      tierLabel: "Cuối tuần",
    };
  }

  const slotMin = parseTimeToMinutes(slotStartTime);
  const peakMin = parseTimeToMinutes(resolved.peakStartTime);

  if (slotMin >= peakMin) {
    return {
      tier: "PEAK",
      hourlyRate: resolved.peakPricePerHour,
      slotPriceVnd: Math.round(resolved.peakPricePerHour / 2),
      tierLabel: "Giờ vàng",
    };
  }

  return {
    tier: "NORMAL",
    hourlyRate: resolved.normalPricePerHour,
    slotPriceVnd: Math.round(resolved.normalPricePerHour / 2),
    tierLabel: "Giờ thường",
  };
}

/**
 * Tính tiền thuê sân chính xác theo từng bước 30 phút (kể cả khi đặt vắt qua mốc 17:00 giữa Giờ thường và Giờ vàng!).
 * Dùng chung giữa Client (hiển thị giá minh bạch tức thì) và Server (tính tiền chính thức ghi DB).
 */
export function calculateDynamicCourtPrice(
  dateStr: string,
  startTime: string,
  endTime: string,
  config: CourtPricingConfig,
): DynamicPriceBreakdown {
  const resolved = resolveCourtPricing(config);
  const startMin = parseTimeToMinutes(startTime);
  const endMin = parseTimeToMinutes(endTime);
  const isWeekend = isWeekendDateString(dateStr);

  if (endMin <= startMin) {
    return {
      totalPriceVnd: 0,
      normalHours: 0,
      peakHours: 0,
      weekendHours: 0,
      normalVnd: 0,
      peakVnd: 0,
      weekendVnd: 0,
      summaryLabel: "0 giờ",
      isWeekend,
    };
  }

  const peakMin = parseTimeToMinutes(resolved.peakStartTime);
  let normalMinutes = 0;
  let peakMinutes = 0;
  let weekendMinutes = 0;

  for (let cursor = startMin; cursor < endMin; cursor += SLOT_DURATION_MINUTES) {
    const step = Math.min(SLOT_DURATION_MINUTES, endMin - cursor);
    if (isWeekend) {
      weekendMinutes += step;
    } else if (cursor >= peakMin) {
      peakMinutes += step;
    } else {
      normalMinutes += step;
    }
  }

  const normalHours = normalMinutes / 60;
  const peakHours = peakMinutes / 60;
  const weekendHours = weekendMinutes / 60;

  const normalVnd = Math.round(normalHours * resolved.normalPricePerHour);
  const peakVnd = Math.round(peakHours * resolved.peakPricePerHour);
  const weekendVnd = Math.round(weekendHours * resolved.weekendPricePerHour);
  const totalPriceVnd = normalVnd + peakVnd + weekendVnd;

  const parts: string[] = [];
  if (weekendHours > 0) parts.push(`${weekendHours}h cuối tuần`);
  if (normalHours > 0) parts.push(`${normalHours}h thường`);
  if (peakHours > 0) parts.push(`${peakHours}h giờ vàng`);

  return {
    totalPriceVnd,
    normalHours,
    peakHours,
    weekendHours,
    normalVnd,
    peakVnd,
    weekendVnd,
    summaryLabel: parts.join(" + "),
    isWeekend,
  };
}

/**
 * Kiểm tra 1 ô khung giờ có đã trôi qua so với thời điểm hiện tại theo múi giờ Việt Nam (+07:00) hay chưa.
 */
export function isPastSlotForDate(
  dateStr: string,
  slotStartTime: string,
  todayStr: string,
  currentVietnamMinutes: number,
): boolean {
  if (dateStr < todayStr) return true;
  if (dateStr > todayStr) return false;
  return parseTimeToMinutes(slotStartTime) < currentVietnamMinutes;
}
