import type { PaymentMethodType } from "@/schemas/booking.schema";

const DAILY_DRAFT_KEY = "smartcourt_daily_booking_draft_v1";
const MONTHLY_DRAFT_KEY = "smartcourt_monthly_booking_draft_v1";
const DRAFT_TTL_MS = 30 * 60 * 1000; // Tự hết hạn sau 30 phút

export interface DailyBookingDraft {
  savedAt: number;
  selectedDate: string;
  selectedSlotsByCourt: Record<string, number[]>;
  bookingType: "SINGLE" | "RECURRING";
  weeksCount: number;
  paymentMethod: PaymentMethodType;
  openForGuests: boolean;
  currentPlayers: number;
  maxPlayers: number;
  feePerPlayer: number;
  levelMin: number;
  levelMax: number;
  note: string;
}

export interface MonthlyBookingDraft {
  savedAt: number;
  fromDate: string;
  toDate: string;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  sportType: "" | "BADMINTON" | "PICKLEBALL";
  paymentMethod: PaymentMethodType;
  openForGuests: boolean;
  selectedPlan: {
    title: string;
    subtitle: string;
    sessions: Array<{
      bookingDate: string;
      courtId: string;
      courtName: string;
      startTime: string;
      endTime: string;
      priceVnd: number;
      isSwapped?: boolean;
    }>;
    totalAmountVnd: number;
  } | null;
}

export function saveDailyBookingDraft(
  draft: Omit<DailyBookingDraft, "savedAt">,
): void {
  if (typeof window === "undefined") return;
  try {
    const hasSlots = Object.values(draft.selectedSlotsByCourt).some(
      (arr) => arr.length > 0,
    );
    if (!hasSlots) {
      window.sessionStorage.removeItem(DAILY_DRAFT_KEY);
      return;
    }
    const payload: DailyBookingDraft = { ...draft, savedAt: Date.now() };
    window.sessionStorage.setItem(DAILY_DRAFT_KEY, JSON.stringify(payload));
  } catch {
    // Bỏ qua nếu trình duyệt chặn storage ở chế độ riêng tư
  }
}

export function loadDailyBookingDraft(): DailyBookingDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(DAILY_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DailyBookingDraft;
    if (!parsed || typeof parsed.savedAt !== "number") return null;
    if (Date.now() - parsed.savedAt > DRAFT_TTL_MS) {
      window.sessionStorage.removeItem(DAILY_DRAFT_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearDailyBookingDraft(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(DAILY_DRAFT_KEY);
  } catch {
    // Bỏ qua
  }
}

export function saveMonthlyBookingDraft(
  draft: Omit<MonthlyBookingDraft, "savedAt">,
): void {
  if (typeof window === "undefined") return;
  try {
    if (!draft.selectedPlan) {
      window.sessionStorage.removeItem(MONTHLY_DRAFT_KEY);
      return;
    }
    const payload: MonthlyBookingDraft = { ...draft, savedAt: Date.now() };
    window.sessionStorage.setItem(MONTHLY_DRAFT_KEY, JSON.stringify(payload));
  } catch {
    // Bỏ qua
  }
}

export function loadMonthlyBookingDraft(): MonthlyBookingDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(MONTHLY_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MonthlyBookingDraft;
    if (!parsed || typeof parsed.savedAt !== "number") return null;
    if (Date.now() - parsed.savedAt > DRAFT_TTL_MS) {
      window.sessionStorage.removeItem(MONTHLY_DRAFT_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearMonthlyBookingDraft(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(MONTHLY_DRAFT_KEY);
  } catch {
    // Bỏ qua
  }
}
