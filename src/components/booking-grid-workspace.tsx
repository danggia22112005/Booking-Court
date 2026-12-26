"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { InlineAuthModal } from "@/components/inline-auth-modal";
import type { DemoPlayerOption } from "@/components/matchmaking-workspace";
import { MonthlyBookingPanel } from "@/components/monthly-booking-panel";
import { NlBookingAssistant } from "@/components/nl-booking-assistant";
import {
  clearDailyBookingDraft,
  loadDailyBookingDraft,
  saveDailyBookingDraft,
} from "@/lib/booking-draft";
import { getCourtVisualMeta } from "@/lib/court-visuals";
import {
  calculateDynamicCourtPrice,
  isPastSlotForDate,
  isWeekendDateString,
} from "@/lib/pricing";
import type { SessionUserDto } from "@/schemas/auth.schema";
import {
  type AdminInitialPaymentStatusType,
  type AvailabilityApiResponse,
  type CourtAvailabilityDto,
  type CourtBookedSlotDto,
  formatMinutesToTime,
  HALF_HOUR_SLOTS,
  parseTimeToMinutes,
  type PaymentMethodType,
  SLOT_DURATION_MINUTES,
  TIMELINE_TICKS,
} from "@/schemas/booking.schema";
import type { AiNlBookingProposal } from "@/schemas/settings-profile.schema";

interface BookingGridWorkspaceProps {
  portalMode?: "CUSTOMER" | "ADMIN";
  currentUser?: SessionUserDto | null;
  initialDate: string;
  currentVietnamMinutes?: number;
  initialMode?: "DAILY_GRID" | "MONTHLY";
  initialSportFilter?: "ALL" | "BADMINTON" | "PICKLEBALL";
  initialCourts: CourtAvailabilityDto[];
  players: DemoPlayerOption[];
  onAdminBookingCreated?: () => void;
}

interface SelectedCourtBookingItem {
  key: string;
  court: CourtAvailabilityDto;
  startIndex: number;
  endIndex: number;
  startTime: string;
  endTime: string;
  slotsCount: number;
  durationHours: number;
  pricePerSession: number;
  pricingBreakdownLabel: string;
}

interface DragState {
  courtId: string;
  mode: "select" | "deselect";
}

interface BookingSuccessResult {
  message: string;
  requiresApproval: boolean;
  bookingStatus: "PENDING" | "CONFIRMED";
  paymentMethod: PaymentMethodType;
  holdExpiresAt: string | null;
  invoiceUrl: string | null;
  courtNames: string[];
  bookingType: "SINGLE" | "RECURRING";
  recurringGroupId: string | null;
  weeksCount: number;
  bookingsCount: number;
  totalAmountVnd: number;
  totalDepositVnd: number;
  openForGuests: boolean;
  bookings: Array<{
    id: string;
    courtId: string;
    courtName: string;
    bookingDate: string;
    startTime: string;
    endTime: string;
    totalPrice: number;
    matchRequestId: string | null;
  }>;
}

const WEEK_OPTIONS = [2, 4, 6, 8] as const;

const CUSTOMER_PAYMENT_OPTIONS: ReadonlyArray<{
  value: PaymentMethodType;
  label: string;
  desc: string;
}> = [
  {
    value: "VIETQR_FULL",
    label: "Chuyển khoản VietQR 100%",
    desc: "Giữ chỗ 15 phút để quét mã QR & tải ảnh biên lai chờ Chủ sân duyệt",
  },
  {
    value: "VIETQR_DEPOSIT_50",
    label: "Đặt cọc 50% qua VietQR",
    desc: "Cọc trước 50% qua QR, phần còn lại thanh toán trực tiếp tại sân",
  },
  {
    value: "PAY_AT_COUNTER",
    label: "Thanh toán tại quầy",
    desc: "Gửi yêu cầu giữ sân — chờ Chủ sân xác nhận duyệt đơn",
  },
];

const ADMIN_PAYMENT_OPTIONS: ReadonlyArray<{
  value: PaymentMethodType;
  label: string;
  desc: string;
}> = [
  { value: "CASH", label: "Tiền mặt tại quầy", desc: "Thu trực tiếp bằng tiền mặt" },
  { value: "VIETQR_FULL", label: "Chuyển khoản VietQR 100%", desc: "Khách chuyển khoản đủ tại quầy" },
  { value: "VIETQR_DEPOSIT_50", label: "Đặt cọc 50%", desc: "Thu trước 50% tiền cọc" },
  { value: "PAY_AT_COUNTER", label: "Ghi nợ / Thu sau", desc: "Chốt sân ngay, thu tiền cuối giờ" },
];

// Chiều rộng cố định mỗi ô 30 phút (52px) giúp 35 mốc giờ cùng cỡ chữ đứng ngang hàng thoáng mắt, khớp từng đường biên ô
const SLOT_WIDTH_PX = 52;
const TIMELINE_WIDTH_PX = HALF_HOUR_SLOTS.length * SLOT_WIDTH_PX;

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)} VNĐ`;
}

function formatDateVi(dateStr: string): string {
  const [yyyy, mm, dd] = dateStr.split("-");
  if (!yyyy || !mm || !dd) return dateStr;
  return `${dd}/${mm}/${yyyy}`;
}

function getShortWeekdayVi(dateStr: string): string {
  const day = new Date(`${dateStr}T00:00:00.000Z`).getUTCDay();
  const labels = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;
  return labels[day] ?? "";
}

function shiftDateString(baseDateStr: string, daysOffset: number): string {
  const date = new Date(`${baseDateStr}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + daysOffset);
  return date.toISOString().slice(0, 10);
}

function findBookingAtSlot(
  court: CourtAvailabilityDto,
  slotStart: string,
): CourtBookedSlotDto | null {
  const slotStartMin = parseTimeToMinutes(slotStart);
  const slotEndMin = slotStartMin + SLOT_DURATION_MINUTES;

  for (const booking of court.bookings) {
    const bStart = parseTimeToMinutes(booking.startTime);
    const bEnd = parseTimeToMinutes(booking.endTime);
    if (bStart < slotEndMin && bEnd > slotStartMin) {
      return booking;
    }
  }
  return null;
}

function mergeContiguousSlotIndices(
  indices: readonly number[],
): Array<{ startIndex: number; endIndex: number }> {
  if (indices.length === 0) return [];
  const sorted = Array.from(new Set(indices)).sort((a, b) => a - b);
  const first = sorted[0];
  if (first === undefined) return [];

  const groups: Array<{ startIndex: number; endIndex: number }> = [];
  let currentStart = first;
  let currentEnd = first;

  for (let i = 1; i < sorted.length; i++) {
    const nextIdx = sorted[i];
    if (nextIdx === undefined) continue;
    if (nextIdx === currentEnd + 1) {
      currentEnd = nextIdx;
    } else {
      groups.push({ startIndex: currentStart, endIndex: currentEnd });
      currentStart = nextIdx;
      currentEnd = nextIdx;
    }
  }
  groups.push({ startIndex: currentStart, endIndex: currentEnd });
  return groups;
}

export function BookingGridWorkspace({
  portalMode = "CUSTOMER",
  currentUser = null,
  initialDate,
  currentVietnamMinutes = 0,
  initialMode = "DAILY_GRID",
  initialSportFilter = "ALL",
  initialCourts,
  players,
  onAdminBookingCreated,
}: BookingGridWorkspaceProps) {
  const router = useRouter();
  const isAdminPortal = portalMode === "ADMIN";
  // Lưu tài khoản đang đăng nhập trong state để khi đăng nhập trực tiếp qua Modal, trang cập nhật tức thì mà KHÔNG reload mất sân đang chọn!
  const [activeUser, setActiveUser] = useState<SessionUserDto | null>(currentUser);
  useEffect(() => {
    if (currentUser) {
      setActiveUser(currentUser);
      if (!isAdminPortal) {
        setSelectedUserId(currentUser.id);
      }
    }
  }, [currentUser, isAdminPortal]);
  const isLoggedIn = Boolean(activeUser);
  const isLoggedInAdminOnCustomerSite =
    !isAdminPortal &&
    (activeUser?.role === "ADMIN" || activeUser?.role === "COURT_OWNER");

  const defaultPlayer = players.find((p) => p.skillLevel === 3.0) ?? players[0];

  const [bookingMode, setBookingMode] = useState<"DAILY_GRID" | "MONTHLY">(initialMode);
  const [sportFilter, setSportFilter] = useState<"ALL" | "BADMINTON" | "PICKLEBALL">(
    initialSportFilter,
  );

  const [selectedDate, setSelectedDate] = useState<string>(initialDate);
  const [courts, setCourts] = useState<CourtAvailabilityDto[]>(initialCourts);
  const [isLoadingGrid, setIsLoadingGrid] = useState<boolean>(false);
  const [gridError, setGridError] = useState<string | null>(null);

  // Trong Cổng Khách hàng: dùng tài khoản đã đăng nhập; trong Cổng Admin: chọn khách hàng đặt hộ tại quầy
  const [selectedUserId, setSelectedUserId] = useState<string>(
    isAdminPortal
      ? (defaultPlayer?.id ?? "")
      : (activeUser?.id ?? defaultPlayer?.id ?? ""),
  );

  const [isQuickLoggingIn, setIsQuickLoggingIn] = useState<boolean>(false);
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const [restoredDraftBanner, setRestoredDraftBanner] = useState<boolean>(false);
  const [draftHydrated, setDraftHydrated] = useState<boolean>(false);

  const [selectedSlotsByCourt, setSelectedSlotsByCourt] = useState<
    Record<string, number[]>
  >({});
  const [dragState, setDragState] = useState<DragState | null>(null);

  // Cấu hình panel đặt sân & hình thức thanh toán
  const [bookingType, setBookingType] = useState<"SINGLE" | "RECURRING">("SINGLE");
  const [weeksCount, setWeeksCount] = useState<number>(4);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodType>(
    isAdminPortal ? "CASH" : "VIETQR_FULL",
  );
  const [adminInitialPaymentStatus, setAdminInitialPaymentStatus] =
    useState<AdminInitialPaymentStatusType>("PAID");

  const [openForGuests, setOpenForGuests] = useState<boolean>(false);
  const [currentPlayers, setCurrentPlayers] = useState<number>(2);
  const [maxPlayers, setMaxPlayers] = useState<number>(4);
  const [feePerPlayer, setFeePerPlayer] = useState<number>(80000);
  const [levelMin, setLevelMin] = useState<number>(2.5);
  const [levelMax, setLevelMax] = useState<number>(3.5);
  const [note, setNote] = useState<string>("");

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [bookingSuccess, setBookingSuccess] = useState<BookingSuccessResult | null>(null);

  useEffect(() => {
    if (!dragState) return;
    function handleWindowMouseUp(): void {
      setDragState(null);
    }
    window.addEventListener("mouseup", handleWindowMouseUp);
    return () => window.removeEventListener("mouseup", handleWindowMouseUp);
  }, [dragState]);

  const fetchAvailability = useCallback(async (dateStr: string): Promise<CourtAvailabilityDto[] | null> => {
    setIsLoadingGrid(true);
    setGridError(null);
    try {
      const response = await fetch(
        `/api/courts/availability?date=${encodeURIComponent(dateStr)}`,
        { cache: "no-store" },
      );
      const data: unknown = await response.json();

      if (!response.ok) {
        const msg =
          typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
            ? data.error
            : "Không thể tải sơ đồ lịch trống.";
        setGridError(msg);
        return null;
      }

      const payload = data as AvailabilityApiResponse;
      setCourts(payload.courts);
      return payload.courts;
    } catch {
      setGridError("Lỗi kết nối máy chủ khi tải sơ đồ lịch sân.");
      return null;
    } finally {
      setIsLoadingGrid(false);
    }
  }, []);

  // Tự động khôi phục các ô sân khách vừa chọn trước khi đi Đăng nhập / Đăng ký (không bao giờ bắt chọn lại!)
  useEffect(() => {
    if (isAdminPortal) {
      setDraftHydrated(true);
      return;
    }
    const draft = loadDailyBookingDraft();
    if (!draft) {
      setDraftHydrated(true);
      return;
    }

    const validDate = draft.selectedDate >= initialDate ? draft.selectedDate : initialDate;
    setSelectedDate(validDate);
    setBookingType(draft.bookingType);
    setWeeksCount(draft.weeksCount);
    if (draft.paymentMethod !== "CASH") {
      setPaymentMethod(draft.paymentMethod);
    }
    setOpenForGuests(draft.openForGuests);
    setCurrentPlayers(draft.currentPlayers);
    setMaxPlayers(draft.maxPlayers);
    setFeePerPlayer(draft.feePerPlayer);
    setLevelMin(draft.levelMin);
    setLevelMax(draft.levelMax);
    setNote(draft.note);

    const applySanitizedSlots = (targetCourts: CourtAvailabilityDto[]): void => {
      const cleaned: Record<string, number[]> = {};
      let restoredAny = false;
      for (const court of targetCourts) {
        const rawIndices = draft.selectedSlotsByCourt[court.id];
        if (!rawIndices || rawIndices.length === 0) continue;
        const validIndices = rawIndices.filter((idx) => {
          const slot = HALF_HOUR_SLOTS[idx];
          if (!slot) return false;
          if (findBookingAtSlot(court, slot)) return false;
          if (isPastSlotForDate(validDate, slot, initialDate, currentVietnamMinutes)) {
            return false;
          }
          return true;
        });
        if (validIndices.length > 0) {
          cleaned[court.id] = validIndices;
          restoredAny = true;
        }
      }
      if (restoredAny) {
        setSelectedSlotsByCourt(cleaned);
        setRestoredDraftBanner(true);
      }
      setDraftHydrated(true);
    };

    if (validDate !== initialDate) {
      void fetchAvailability(validDate).then((fetched) => {
        applySanitizedSlots(fetched ?? initialCourts);
      });
    } else {
      applySanitizedSlots(initialCourts);
    }
  }, [isAdminPortal, initialDate, currentVietnamMinutes, initialCourts, fetchAvailability]);

  // Lưu tự động mọi khung giờ khách đang chọn vào sessionStorage để kể cả có chuyển sang /login hay /register vẫn giữ nguyên 100%
  useEffect(() => {
    if (isAdminPortal || !draftHydrated) return;
    saveDailyBookingDraft({
      selectedDate,
      selectedSlotsByCourt,
      bookingType,
      weeksCount,
      paymentMethod,
      openForGuests,
      currentPlayers,
      maxPlayers,
      feePerPlayer,
      levelMin,
      levelMax,
      note,
    });
  }, [
    isAdminPortal,
    draftHydrated,
    selectedDate,
    selectedSlotsByCourt,
    bookingType,
    weeksCount,
    paymentMethod,
    openForGuests,
    currentPlayers,
    maxPlayers,
    feePerPlayer,
    levelMin,
    levelMax,
    note,
  ]);

  async function handleQuickDemoCustomerLogin(): Promise<void> {
    setIsQuickLoggingIn(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ demoRole: "PLAYER" }),
      });
      if (response.ok) {
        const json = (await response.json()) as { user: SessionUserDto };
        setActiveUser(json.user);
        setSelectedUserId(json.user.id);
        router.refresh();
      }
    } finally {
      setIsQuickLoggingIn(false);
    }
  }

  function handleDateChange(nextDate: string): void {
    setSelectedDate(nextDate);
    setSelectedSlotsByCourt({});
    setDragState(null);
    setSubmitError(null);
    setBookingSuccess(null);
    void fetchAvailability(nextDate);
  }

  function handleSelectPaymentMethod(method: PaymentMethodType): void {
    setPaymentMethod(method);
    if (isAdminPortal) {
      if (method === "PAY_AT_COUNTER") setAdminInitialPaymentStatus("UNPAID");
      else if (method === "VIETQR_DEPOSIT_50") setAdminInitialPaymentStatus("DEPOSITED");
      else setAdminInitialPaymentStatus("PAID");
    }
  }

  function applySlotMode(
    courtId: string,
    slotIndex: number,
    mode: "select" | "deselect",
  ): void {
    setSelectedSlotsByCourt((prev) => {
      const current = prev[courtId] ?? [];
      const exists = current.includes(slotIndex);

      if (mode === "select") {
        if (exists) return prev;
        return {
          ...prev,
          [courtId]: [...current, slotIndex].sort((a, b) => a - b),
        };
      }

      if (!exists) return prev;
      const filtered = current.filter((idx) => idx !== slotIndex);
      if (filtered.length === 0) {
        const next = { ...prev };
        delete next[courtId];
        return next;
      }
      return {
        ...prev,
        [courtId]: filtered,
      };
    });
  }

  function removeSelectedBlock(courtId: string, startIndex: number, endIndex: number): void {
    setSelectedSlotsByCourt((prev) => {
      const current = prev[courtId] ?? [];
      const filtered = current.filter((idx) => idx < startIndex || idx > endIndex);
      if (filtered.length === 0) {
        const next = { ...prev };
        delete next[courtId];
        return next;
      }
      return {
        ...prev,
        [courtId]: filtered,
      };
    });
  }

  function isSlotLockedAsPast(slotTime: string): boolean {
    if (isAdminPortal) return false;
    return isPastSlotForDate(selectedDate, slotTime, initialDate, currentVietnamMinutes);
  }

  function handleSlotMouseDown(court: CourtAvailabilityDto, slotIndex: number): void {
    const slotTime = HALF_HOUR_SLOTS[slotIndex];
    if (!slotTime || findBookingAtSlot(court, slotTime) || isSlotLockedAsPast(slotTime)) {
      return;
    }

    setSubmitError(null);
    setBookingSuccess(null);

    const currentSlots = selectedSlotsByCourt[court.id] ?? [];
    const nextMode: "select" | "deselect" = currentSlots.includes(slotIndex)
      ? "deselect"
      : "select";

    applySlotMode(court.id, slotIndex, nextMode);
    setDragState({ courtId: court.id, mode: nextMode });
  }

  function handleSlotMouseEnter(court: CourtAvailabilityDto, slotIndex: number): void {
    if (!dragState || dragState.courtId !== court.id) {
      return;
    }
    const slotTime = HALF_HOUR_SLOTS[slotIndex];
    if (!slotTime || findBookingAtSlot(court, slotTime) || isSlotLockedAsPast(slotTime)) {
      return;
    }
    applySlotMode(court.id, slotIndex, dragState.mode);
  }

  const selectedItems = useMemo<SelectedCourtBookingItem[]>(() => {
    const items: SelectedCourtBookingItem[] = [];

    for (const court of courts) {
      const slotIndices = selectedSlotsByCourt[court.id];
      if (!slotIndices || slotIndices.length === 0) continue;

      const mergedRanges = mergeContiguousSlotIndices(slotIndices);

      for (const range of mergedRanges) {
        const startSlot = HALF_HOUR_SLOTS[range.startIndex];
        if (!startSlot) continue;

        const slotsCount = range.endIndex - range.startIndex + 1;
        const durationMinutes = slotsCount * SLOT_DURATION_MINUTES;
        const startMinutes = parseTimeToMinutes(startSlot);
        const endTime = formatMinutesToTime(startMinutes + durationMinutes);
        const durationHours = durationMinutes / 60;
        const calc = calculateDynamicCourtPrice(
          selectedDate,
          startSlot,
          endTime,
          court,
        );

        items.push({
          key: `${court.id}:${startSlot}-${endTime}`,
          court,
          startIndex: range.startIndex,
          endIndex: range.endIndex,
          startTime: startSlot,
          endTime,
          slotsCount,
          durationHours,
          pricePerSession: calc.totalPriceVnd,
          pricingBreakdownLabel: calc.summaryLabel,
        });
      }
    }

    return items;
  }, [courts, selectedSlotsByCourt, selectedDate]);

  const distinctSelectedCourtsCount = useMemo(
    () => new Set(selectedItems.map((item) => item.court.id)).size,
    [selectedItems],
  );

  const orderSummary = useMemo(() => {
    if (selectedItems.length === 0) return null;

    const totalPricePerDay = selectedItems.reduce(
      (sum, item) => sum + item.pricePerSession,
      0,
    );
    const totalHoursPerDay = selectedItems.reduce(
      (sum, item) => sum + item.durationHours,
      0,
    );
    const totalWeeks = bookingType === "RECURRING" ? weeksCount : 1;
    const totalBookingsCount = selectedItems.length * totalWeeks;
    const totalAmountVnd = totalPricePerDay * totalWeeks;
    const scheduledDates = Array.from({ length: totalWeeks }, (_, i) =>
      shiftDateString(selectedDate, i * 7),
    );
    const avgPricePerCourtSession = Math.round(totalPricePerDay / selectedItems.length);
    const upfrontVnd =
      paymentMethod === "VIETQR_DEPOSIT_50"
        ? Math.round((totalAmountVnd * 0.5) / 1000) * 1000
        : paymentMethod === "PAY_AT_COUNTER"
          ? 0
          : totalAmountVnd;

    return {
      totalPricePerDay,
      totalHoursPerDay,
      totalWeeks,
      totalBookingsCount,
      totalAmountVnd,
      upfrontVnd,
      scheduledDates,
      avgPricePerCourtSession,
    };
  }, [selectedItems, bookingType, weeksCount, selectedDate, paymentMethod]);

  useEffect(() => {
    if (!orderSummary) return;
    const suggested =
      Math.round(orderSummary.avgPricePerCourtSession / Math.max(2, maxPlayers) / 5000) *
      5000;
    setFeePerPlayer(Math.max(20000, suggested));
  }, [orderSummary?.avgPricePerCourtSession, maxPlayers]);

  /**
   * Thực thi gọi POST /api/bookings (nhận overrideUserId khi vừa đăng nhập xong từ Modal để sang thanh toán luôn!).
   */
  async function submitBookingOrder(overrideUserId?: string): Promise<void> {
    if (selectedItems.length === 0) return;

    const effectiveUid =
      overrideUserId ??
      (isAdminPortal ? selectedUserId : (activeUser?.id ?? selectedUserId));
    if (!effectiveUid) return;

    setIsSubmitting(true);
    setSubmitError(null);
    setBookingSuccess(null);

    try {
      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: effectiveUid,
          bookingType,
          bookingDate: selectedDate,
          weeksCount: bookingType === "RECURRING" ? weeksCount : undefined,
          paymentMethod,
          adminMode: isAdminPortal,
          adminInitialPaymentStatus: isAdminPortal ? adminInitialPaymentStatus : undefined,
          items: selectedItems.map((item) => ({
            courtId: item.court.id,
            startTime: item.startTime,
            endTime: item.endTime,
          })),
          openForGuests,
          guestRecruitment: openForGuests
            ? {
                currentPlayers,
                maxPlayers,
                feePerPlayer,
                levelMin,
                levelMax,
                note: note.trim() || undefined,
              }
            : undefined,
        }),
      });

      const data: unknown = await response.json();

      if (!response.ok) {
        const errMsg =
          typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
            ? data.error
            : "Không thể hoàn tất đặt sân. Vui lòng thử lại.";
        setSubmitError(errMsg);
        return;
      }

      const result = data as BookingSuccessResult;
      clearDailyBookingDraft();
      setRestoredDraftBanner(false);
      setSelectedSlotsByCourt({});
      setNote("");
      await fetchAvailability(selectedDate);
      onAdminBookingCreated?.();

      // Khách hàng chọn VietQR 100% hoặc Cọc 50% -> sang thẳng trang Quét VietQR & Tải ảnh minh chứng!
      if (
        !isAdminPortal &&
        result.requiresApproval &&
        result.invoiceUrl &&
        (result.paymentMethod === "VIETQR_FULL" ||
          result.paymentMethod === "VIETQR_DEPOSIT_50")
      ) {
        window.location.assign(result.invoiceUrl);
        return;
      }

      setBookingSuccess(result);
      if (!isAdminPortal) {
        router.refresh();
      }
    } catch {
      setSubmitError("Mất kết nối tới máy chủ khi xác nhận đặt sân.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleConfirmBooking(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (selectedItems.length === 0) return;

    // Nếu khách chưa đăng nhập -> mở Modal đăng nhập tại chỗ (GIỮ NGUYÊN SÂN ĐANG CHỌN) và tự động đặt + sang thanh toán ngay sau khi đăng nhập!
    if (!isAdminPortal && !isLoggedIn) {
      setShowAuthModal(true);
      return;
    }

    await submitBookingOrder();
  }

  /**
   * Áp dụng 1-click đề xuất từ Trợ lý AI Đặt sân Ngôn ngữ Tự nhiên (Luồng AI #4):
   * Chuyển đúng ngày, đồng bộ lưới 8 sân, bôi xanh khung giờ đề xuất và cuộn tới khung thanh toán!
   */
  async function handleApplyAiProposal(proposal: AiNlBookingProposal): Promise<void> {
    setSubmitError(null);
    setBookingSuccess(null);
    setSportFilter("ALL");

    let activeCourts = courts;
    if (proposal.bookingDate !== selectedDate) {
      setSelectedDate(proposal.bookingDate);
      const fetched = await fetchAvailability(proposal.bookingDate);
      if (fetched) {
        activeCourts = fetched;
      }
    }

    const startMin = parseTimeToMinutes(proposal.startTime);
    const endMin = parseTimeToMinutes(proposal.endTime);
    const targetCourt = activeCourts.find((c) => c.id === proposal.courtId);
    if (!targetCourt) return;

    const slotIndices: number[] = [];
    for (let idx = 0; idx < HALF_HOUR_SLOTS.length; idx += 1) {
      const slot = HALF_HOUR_SLOTS[idx];
      if (!slot) continue;
      const m = parseTimeToMinutes(slot);
      if (m >= startMin && m < endMin && !findBookingAtSlot(targetCourt, slot)) {
        slotIndices.push(idx);
      }
    }

    if (slotIndices.length > 0) {
      setSelectedSlotsByCourt({ [proposal.courtId]: slotIndices });
      setTimeout(() => {
        document
          .getElementById("booking-checkout-panel")
          ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 120);
    }
  }

  const visibleCourts = useMemo(
    () =>
      sportFilter === "ALL"
        ? courts
        : courts.filter((c) => c.sportType === sportFilter),
    [courts, sportFilter],
  );

  const badmintonCourtsCount = useMemo(
    () => courts.filter((c) => c.sportType === "BADMINTON").length,
    [courts],
  );
  const pickleballCourtsCount = useMemo(
    () => courts.filter((c) => c.sportType === "PICKLEBALL").length,
    [courts],
  );

  const paymentOptions = isAdminPortal ? ADMIN_PAYMENT_OPTIONS : CUSTOMER_PAYMENT_OPTIONS;
  const effectiveUserId = isAdminPortal ? selectedUserId : (activeUser?.id ?? selectedUserId);

  return (
    <div
      className={
        isAdminPortal
          ? "select-none space-y-5"
          : "smartcourt-canvas min-h-screen select-none pb-20 xl:pb-10"
      }
    >
      <main
        className={
          isAdminPortal ? "space-y-5" : "mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6"
        }
      >
        {/* Banner gợi ý đăng nhập cho Khách hàng chưa đăng nhập (Cổng Khách hàng) */}
        {!isAdminPortal && !isLoggedIn && (
          <section className="flex flex-col gap-3 rounded-2xl border border-emerald-300/70 bg-white/90 px-5 py-3.5 shadow-xs backdrop-blur-md sm:flex-row sm:items-center sm:justify-between select-text">
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-xs font-extrabold text-emerald-700">
                ⚡
              </span>
              <div>
                <p className="text-xs font-extrabold text-slate-900 sm:text-sm">
                  Chọn sân ngay không cần đăng nhập trước — Đăng nhập sau vẫn giữ nguyên khung giờ!
                </p>
                <p className="text-[11px] text-slate-600">
                  Cứ thoải mái chọn khung giờ trên {courts.length} sân bên dưới, lúc bấm Thanh toán bạn chỉ cần đăng nhập 1 chạm là sang VietQR ngay.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isQuickLoggingIn}
                onClick={() => void handleQuickDemoCustomerLogin()}
                className="rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:from-emerald-700 hover:to-teal-600 disabled:opacity-50"
              >
                {isQuickLoggingIn ? "Đang đăng nhập..." : "Dùng thử Khách Demo ngay"}
              </button>
              <Link
                href="/login?next=/booking"
                className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                Đăng nhập
              </Link>
            </div>
          </section>
        )}

        {/* Thông báo tinh tế nếu Chủ sân đang xem thử giao diện phía Khách hàng */}
        {isLoggedInAdminOnCustomerSite && (
          <section className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-xs text-slate-200 select-text">
            <p>
              Bạn đang xem trước <strong>Giao diện Khách hàng</strong> (đặt đơn ở đây sẽ đi qua
              luồng giữ chỗ &amp; chờ duyệt như khách). Để chốt lịch trực tiếp tại quầy và thu tiền
              ngay, hãy dùng Cổng Chủ sân.
            </p>
            <Link
              href="/admin?tab=live-board"
              className="rounded-xl bg-emerald-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-emerald-400"
            >
              Mở Điều hành Sân &amp; POS (Admin) →
            </Link>
          </section>
        )}

        {/* Header Hiện đại Tông tối Emerald-Obsidian + Dải lịch chọn nhanh 7 ngày */}
        <section className="overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-sm">
          <div className="relative overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 px-5 py-6 text-white sm:px-7">
            <div className="pointer-events-none absolute -top-20 right-0 h-56 w-56 rounded-full bg-emerald-500/20 blur-3xl" />
            <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <div className="inline-flex rounded-2xl border border-white/15 bg-white/10 p-1 backdrop-blur-md">
                  <button
                    type="button"
                    onClick={() => setBookingMode("DAILY_GRID")}
                    className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                      bookingMode === "DAILY_GRID"
                        ? "bg-emerald-400 text-slate-950 shadow-sm"
                        : "text-slate-200 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    Đặt lịch ngày ({courts.length} sân)
                  </button>
                  <button
                    type="button"
                    onClick={() => setBookingMode("MONTHLY")}
                    className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                      bookingMode === "MONTHLY"
                        ? "bg-emerald-400 text-slate-950 shadow-sm"
                        : "text-slate-200 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    Đặt gói cố định tháng (Smart Swap)
                  </button>
                </div>

                <h1 className="mt-3 text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                  {isAdminPortal
                    ? "Tạo lịch đặt sân trực tiếp tại quầy (Chủ sân)"
                    : `Sơ đồ Đặt ${courts.length} Sân Cầu Lông & Pickleball`}
                </h1>
                <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-300 sm:text-sm">
                  {bookingMode === "DAILY_GRID" ? (
                    isAdminPortal ? (
                      <>
                        Chọn khách hàng, kéo chọn các ô trống và chọn hình thức thu tiền để{" "}
                        <strong className="text-emerald-300">chốt sân ngay</strong> không cần qua hàng đợi duyệt.
                      </>
                    ) : (
                      <>
                        Click hoặc giữ chuột kéo ngang trên các ô trống. Hệ thống tự tách giá 3 khung theo từng 30 phút và{" "}
                        <strong className="text-emerald-300">giữ chỗ 15 phút</strong> để bạn quét VietQR tiện lợi.
                      </>
                    )
                  ) : (
                    <>
                      Chọn khoảng ngày, tích chọn các Thứ trong tuần và khung giờ để quét toàn bộ{" "}
                      {courts.length} sân báo rõ sân trống 100% hoặc tự động ghép sân giữ trọn lịch cả tháng.
                    </>
                  )}
                </p>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                {isAdminPortal ? (
                  <div className="sm:w-64">
                    <label
                      htmlFor="booking-user-admin"
                      className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-emerald-300"
                    >
                      Khách hàng đặt tại quầy
                    </label>
                    <select
                      id="booking-user-admin"
                      value={selectedUserId}
                      onChange={(e) => setSelectedUserId(e.target.value)}
                      className="w-full rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-sm font-semibold text-white backdrop-blur-md focus:border-emerald-400 focus:outline-none"
                    >
                      {players.map((player) => (
                        <option key={player.id} value={player.id} className="text-slate-900">
                          {player.fullName} (Trình {player.skillLevel.toFixed(1)})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  activeUser && (
                    <div className="rounded-2xl border border-emerald-400/25 bg-white/10 px-4 py-2.5 text-xs backdrop-blur-md">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                        Tài khoản đặt sân
                      </p>
                      <p className="mt-0.5 font-bold text-white">{activeUser.fullName}</p>
                      <p className="text-[11px] text-slate-300">
                        {activeUser.phone ?? activeUser.email}
                      </p>
                    </div>
                  )
                )}

                {bookingMode === "DAILY_GRID" && (
                  <div>
                    <label
                      htmlFor="grid-date"
                      className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-emerald-300"
                    >
                      Chọn ngày bất kỳ
                    </label>
                    <input
                      id="grid-date"
                      type="date"
                      min={isAdminPortal ? undefined : initialDate}
                      value={selectedDate}
                      onChange={(e) => handleDateChange(e.target.value)}
                      className="rounded-xl border border-white/20 bg-white px-3 py-2 text-sm font-bold text-slate-900 shadow-xs focus:border-emerald-400 focus:outline-none"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Dải lịch 7 ngày trực quan + Chú thích màu hiện đại */}
          {bookingMode === "DAILY_GRID" && (
            <div className="space-y-3 bg-white px-5 py-4 sm:px-7">
              <div className="smartcourt-scroll flex items-center gap-2 overflow-x-auto pb-1">
                {Array.from({ length: 7 }, (_, offset) => {
                  const target = shiftDateString(initialDate, offset);
                  const active = selectedDate === target;
                  const isWknd = isWeekendDateString(target);
                  const dayTag =
                    offset === 0
                      ? "Hôm nay"
                      : offset === 1
                        ? "Ngày mai"
                        : getShortWeekdayVi(target);

                  return (
                    <button
                      key={target}
                      type="button"
                      onClick={() => handleDateChange(target)}
                      className={`flex min-w-[92px] shrink-0 flex-col items-center rounded-2xl border px-3 py-2 text-center transition ${
                        active
                          ? "border-emerald-600 bg-gradient-to-br from-emerald-600 to-teal-500 text-white shadow-sm shadow-emerald-600/20"
                          : isWknd
                            ? "border-indigo-200/80 bg-indigo-50/50 text-indigo-950 hover:border-indigo-400"
                            : "border-slate-200 bg-slate-50/70 text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/50"
                      }`}
                    >
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wide ${
                          active
                            ? "text-emerald-100"
                            : isWknd
                              ? "text-indigo-600"
                              : "text-slate-500"
                        }`}
                      >
                        {dayTag}
                      </span>
                      <span className="mt-0.5 text-sm font-extrabold tabular-nums">
                        {formatDateVi(target).slice(0, 5)}
                      </span>
                    </button>
                  );
                })}

                {isLoadingGrid && (
                  <span className="ml-2 inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
                    Đang tải lịch...
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-3 text-[11px] font-semibold text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3.5 w-3.5 rounded border border-slate-300 bg-white" />
                  Còn trống
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3.5 w-3.5 rounded border border-emerald-700 bg-emerald-600" />
                  Đang chọn
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3.5 w-3.5 rounded border border-amber-400 bg-amber-100" />
                  Giữ chỗ / Chờ duyệt
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3.5 w-3.5 rounded border border-slate-300 bg-slate-200" />
                  Đã chốt
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3.5 w-3.5 rounded border border-amber-200 bg-amber-50" />
                  Giờ vàng (17:00+)
                </span>
                {!isAdminPortal && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3.5 w-3.5 rounded border border-slate-200 bg-slate-100" />
                    Đã qua giờ
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-flex h-4 items-center rounded bg-amber-100 px-1 text-[10px] font-bold text-amber-800 ring-1 ring-amber-300">
                    VL
                  </span>
                  Tuyển vãng lai
                </span>
              </div>
            </div>
          )}
        </section>

        {bookingMode === "MONTHLY" ? (
          <MonthlyBookingPanel
            portalMode={portalMode}
            initialDate={initialDate}
            selectedUserId={effectiveUserId}
            isAuthenticatedCustomer={isAdminPortal || isLoggedIn}
            onAuthenticated={(user) => {
              setActiveUser(user);
              setSelectedUserId(user.id);
              router.refresh();
            }}
            onBookingCreated={() => {
              void fetchAvailability(selectedDate);
              onAdminBookingCreated?.();
            }}
          />
        ) : (
          <>
            {restoredDraftBanner && selectedItems.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 select-text">
                <span>
                  <strong>✓ Đã giữ nguyên khung sân bạn chọn trước đó!</strong> Bạn chỉ cần kiểm
                  tra lại và bấm nút thanh toán bên phải — không cần chọn lại từ đầu.
                </span>
                <button
                  type="button"
                  onClick={() => setRestoredDraftBanner(false)}
                  className="font-bold text-emerald-700 hover:underline"
                >
                  Đóng
                </button>
              </div>
            )}

            {gridError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {gridError}
              </div>
            )}

            {/* Thông báo tạo đơn thành công */}
            {bookingSuccess && (
              <section
                className={`rounded-2xl border p-5 shadow-xs select-text ${
                  bookingSuccess.requiresApproval
                    ? "border-amber-300 bg-amber-50"
                    : "border-emerald-300 bg-emerald-50"
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p
                      className={`text-sm font-bold ${
                        bookingSuccess.requiresApproval ? "text-amber-950" : "text-emerald-900"
                      }`}
                    >
                      {bookingSuccess.requiresApproval
                        ? "Đã gửi yêu cầu giữ sân — Chờ Chủ sân duyệt!"
                        : "Chủ sân đã tạo & chốt lịch thành công trên Neon!"}
                    </p>
                    <p
                      className={`mt-1 text-sm ${
                        bookingSuccess.requiresApproval ? "text-amber-900" : "text-emerald-800"
                      }`}
                    >
                      {bookingSuccess.message}
                    </p>
                    <p className="mt-1.5 text-xs text-slate-700">
                      Tổng thanh toán:{" "}
                      <strong>{formatVnd(bookingSuccess.totalAmountVnd)}</strong> (
                      {bookingSuccess.bookingsCount} lượt đặt sân)
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {bookingSuccess.invoiceUrl && (
                      <Link
                        href={bookingSuccess.invoiceUrl}
                        className="inline-flex w-fit items-center rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-700"
                      >
                        {bookingSuccess.requiresApproval
                          ? "Xem chi tiết đơn & Thanh toán →"
                          : "🖨️ Mở Bill & In hóa đơn"}
                      </Link>
                    )}
                    {!isAdminPortal && bookingSuccess.openForGuests && (
                      <Link
                        href="/matchmaking"
                        className="inline-flex w-fit items-center rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700"
                      >
                        Xem trên Tìm vãng lai AI →
                      </Link>
                    )}
                  </div>
                </div>
              </section>
            )}

            {/* Luồng AI #4: Trợ lý Đặt sân bằng Ngôn ngữ Tự nhiên (chỉ hiển thị trên Cổng Khách hàng) */}
            {!isAdminPortal && (
              <NlBookingAssistant
                selectedDate={selectedDate}
                onApplyProposal={handleApplyAiProposal}
              />
            )}

            {/* Bố cục chính: Bảng lưới ngang bên trái + Panel xác nhận bên phải */}
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
              <section className="xl:col-span-8 rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-bold text-slate-800">
                      Lịch {courts.length} sân ngày {formatDateVi(selectedDate)}
                    </p>
                    <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-bold">
                      {(
                        [
                          { id: "ALL", label: `Tất cả (${courts.length})` },
                          { id: "BADMINTON", label: `Cầu lông (${badmintonCourtsCount})` },
                          { id: "PICKLEBALL", label: `Pickleball (${pickleballCourtsCount})` },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setSportFilter(f.id)}
                          className={`rounded-md px-2.5 py-1 transition ${
                            sportFilter === f.id
                              ? "bg-white text-emerald-700 shadow-xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <span className="text-xs text-slate-500">
                    Click từng ô hoặc giữ chuột kéo ngang · Ô kề nhau tự nối liền
                  </span>
                </div>

                <div className="smartcourt-scroll overflow-x-auto">
                  <div style={{ width: `${208 + 48 + TIMELINE_WIDTH_PX}px` }}>
                    {/* Hàng thước kẻ thời gian: 35 mốc giờ cùng 1 hàng ngang thẳng tắp */}
                    <div className="flex border-b border-slate-200 bg-slate-50">
                      <div className="sticky left-0 z-20 flex w-52 shrink-0 items-center border-r border-slate-200 bg-slate-100 px-3.5 text-xs font-bold uppercase tracking-wide text-slate-600">
                        Sân / Mốc giờ
                      </div>

                      <div className="pl-6 pr-6">
                        <div
                          className="relative h-11"
                          style={{ width: `${TIMELINE_WIDTH_PX}px` }}
                        >
                          {TIMELINE_TICKS.map((tick, tickIndex) => {
                            const isFullHour = tick.endsWith(":00");
                            const isWeekend = isWeekendDateString(selectedDate);
                            const isPeakTick = !isWeekend && tick >= "17:00";
                            return (
                              <div
                                key={tick}
                                style={{ left: `${tickIndex * SLOT_WIDTH_PX}px` }}
                                className="absolute inset-y-0 flex -translate-x-1/2 flex-col items-center justify-end"
                              >
                                {tick === "17:00" && !isWeekend && (
                                  <span className="mb-0.5 rounded bg-amber-100 px-1 text-[8px] font-extrabold text-amber-800">
                                    VÀNG
                                  </span>
                                )}
                                <span
                                  className={`font-mono text-[10px] leading-none ${
                                    isPeakTick
                                      ? "font-bold text-amber-700"
                                      : isFullHour
                                        ? "font-bold text-slate-900"
                                        : "font-medium text-slate-500"
                                  }`}
                                >
                                  {tick}
                                </span>
                                <span
                                  className={`mt-1 h-2 w-px ${
                                    isFullHour ? "bg-slate-400" : "bg-slate-300"
                                  }`}
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Hàng sân tương ứng theo bộ lọc môn */}
                    {visibleCourts.map((court) => {
                      const courtSelectedIndices = selectedSlotsByCourt[court.id] ?? [];
                      const selectedSet = new Set(courtSelectedIndices);
                      const visual = getCourtVisualMeta(
                        court.name,
                        court.sportType,
                        court.isIndoor,
                      );

                      return (
                        <div
                          key={court.id}
                          className="flex border-b border-slate-200/80 last:border-b-0"
                        >
                          <div className="sticky left-0 z-10 flex w-52 shrink-0 items-center gap-2.5 border-r border-slate-200 bg-white px-2.5 py-2.5">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={visual.imageSrc}
                              alt={court.name}
                              className="h-11 w-11 shrink-0 rounded-lg object-cover ring-1 ring-slate-200"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1">
                                <p className="truncate text-xs font-bold text-slate-900 leading-snug">
                                  {court.name.split("—")[0]?.trim() || court.name}
                                </p>
                                {courtSelectedIndices.length > 0 && (
                                  <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                                    {(courtSelectedIndices.length * SLOT_DURATION_MINUTES) / 60}h
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
                                <span
                                  className={`rounded px-1.5 py-0.5 font-semibold ${
                                    court.sportType === "PICKLEBALL"
                                      ? "bg-teal-50 text-teal-700"
                                      : "bg-indigo-50 text-indigo-700"
                                  }`}
                                >
                                  {court.sportType === "PICKLEBALL" ? "Pickleball" : "Cầu lông"}
                                </span>
                                <span className="font-semibold text-slate-600">
                                  {Math.round(court.pricePerHour / 1000)}k
                                </span>
                                <span className="font-semibold text-amber-700">
                                  /{Math.round(court.peakPricePerHour / 1000)}k
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="pl-6 pr-6 bg-slate-50/30">
                            <div
                              className="flex"
                              style={{ width: `${TIMELINE_WIDTH_PX}px` }}
                            >
                              {HALF_HOUR_SLOTS.map((slot, slotIndex) => {
                                const booked = findBookingAtSlot(court, slot);
                                const isSelected = selectedSet.has(slotIndex);
                                const hasSelectedLeft =
                                  isSelected && selectedSet.has(slotIndex - 1);
                                const hasSelectedRight =
                                  isSelected && selectedSet.has(slotIndex + 1);

                                const slotEnd = formatMinutesToTime(
                                  parseTimeToMinutes(slot) + SLOT_DURATION_MINUTES,
                                );
                                const endsOnFullHour = slotIndex % 2 === 1;
                                const cellBorderClass = `${
                                  slotIndex === 0 ? "border-l border-slate-300" : ""
                                } ${
                                  endsOnFullHour
                                    ? "border-r border-slate-300"
                                    : "border-r border-dashed border-slate-200"
                                }`;

                                if (booked) {
                                  const isPending = booked.status === "PENDING";
                                  const hasOpenGuest =
                                    !isPending &&
                                    booked.matchRequest &&
                                    booked.matchRequest.status === "OPEN";

                                  const statusLabel = isPending
                                    ? booked.paymentStatus === "PENDING_APPROVAL"
                                      ? "Đã chuyển khoản · Chờ Chủ sân duyệt"
                                      : "Đang giữ chỗ chờ chuyển khoản / duyệt"
                                    : "Đã duyệt chốt sân";

                                  const tooltipText = [
                                    `${court.name} (${booked.startTime} – ${booked.endTime})`,
                                    `Trạng thái: ${statusLabel}`,
                                    `Khách: ${booked.bookedByName} (${
                                      booked.bookingType === "RECURRING"
                                        ? "Lịch cố định"
                                        : "Ngày lẻ"
                                    })`,
                                    hasOpenGuest && booked.matchRequest
                                      ? `Đang tuyển vãng lai: ${booked.matchRequest.currentPlayers}/${booked.matchRequest.maxPlayers} · Trình ${booked.matchRequest.levelMin}–${booked.matchRequest.levelMax} · ${formatVnd(booked.matchRequest.feePerPlayer)}/người`
                                      : null,
                                  ]
                                    .filter(Boolean)
                                    .join("\n");

                                  return (
                                    <div
                                      key={slot}
                                      style={{ width: `${SLOT_WIDTH_PX}px` }}
                                      className={`shrink-0 p-1 ${cellBorderClass}`}
                                    >
                                      <button
                                        type="button"
                                        disabled
                                        title={tooltipText}
                                        className={`flex h-12 w-full flex-col items-center justify-center rounded-md border text-[10px] font-bold cursor-not-allowed ${
                                          isPending
                                            ? "border-amber-400 bg-amber-100 text-amber-900"
                                            : hasOpenGuest
                                              ? "border-amber-300 bg-rose-100 text-rose-700"
                                              : "border-slate-300 bg-slate-200/90 text-slate-500"
                                        }`}
                                      >
                                        {isPending ? (
                                          <span className="text-[9px] font-extrabold">
                                            {booked.paymentStatus === "PENDING_APPROVAL"
                                              ? "Duyệt"
                                              : "Giữ"}
                                          </span>
                                        ) : hasOpenGuest ? (
                                          <span className="rounded bg-amber-100 px-1 py-0.5 text-[9px] text-amber-800 ring-1 ring-amber-300">
                                            VL
                                          </span>
                                        ) : (
                                          <span>×</span>
                                        )}
                                      </button>
                                    </div>
                                  );
                                }

                                if (!booked && isSlotLockedAsPast(slot)) {
                                  return (
                                    <div
                                      key={slot}
                                      style={{ width: `${SLOT_WIDTH_PX}px` }}
                                      className={`shrink-0 p-1 ${cellBorderClass}`}
                                    >
                                      <button
                                        type="button"
                                        disabled
                                        title={`Khung giờ ${slot}–${slotEnd} đã trôi qua`}
                                        className="flex h-12 w-full items-center justify-center rounded-md border border-slate-200/80 bg-slate-100/80 text-[9px] font-medium text-slate-400 cursor-not-allowed"
                                      >
                                        Qua
                                      </button>
                                    </div>
                                  );
                                }

                                const isWeekend = isWeekendDateString(selectedDate);
                                const isPeakSlot = !isWeekend && slot >= court.peakStartTime;
                                const hourlyRateHint = isWeekend
                                  ? `Cuối tuần ${Math.round(court.weekendPricePerHour / 1000)}k/h`
                                  : isPeakSlot
                                    ? `Giờ vàng ${Math.round(court.peakPricePerHour / 1000)}k/h`
                                    : `Giờ thường ${Math.round(court.pricePerHour / 1000)}k/h`;

                                const wrapperPaddingClass = isSelected
                                  ? `py-1 ${hasSelectedLeft ? "pl-0" : "pl-1"} ${
                                      hasSelectedRight ? "pr-0" : "pr-1"
                                    }`
                                  : "p-1";

                                const selectedShapeClass = isSelected
                                  ? `${hasSelectedLeft ? "rounded-l-none border-l-0" : "rounded-l-md border-l"} ${
                                      hasSelectedRight
                                        ? "rounded-r-none border-r-0"
                                        : "rounded-r-md border-r"
                                    } border-y border-emerald-700 bg-emerald-600 text-white`
                                  : isPeakSlot
                                    ? "rounded-md border border-amber-200/90 bg-amber-50/40 text-amber-700 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700"
                                    : "rounded-md border border-slate-200 bg-white text-slate-400 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700";

                                return (
                                  <div
                                    key={slot}
                                    style={{ width: `${SLOT_WIDTH_PX}px` }}
                                    className={`shrink-0 ${wrapperPaddingClass} ${cellBorderClass}`}
                                  >
                                    <button
                                      type="button"
                                      onMouseDown={() => handleSlotMouseDown(court, slotIndex)}
                                      onMouseEnter={() => handleSlotMouseEnter(court, slotIndex)}
                                      title={`${court.name} · ${
                                        isSelected ? "Đang chọn" : "Trống"
                                      } ${slot} – ${slotEnd} (${hourlyRateHint})`}
                                      className={`h-12 w-full text-[11px] font-semibold transition ${selectedShapeClass}`}
                                    >
                                      {isSelected && !hasSelectedLeft ? "✓" : ""}
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>

              {/* Panel Xác nhận đặt sân & Chọn phương thức thanh toán bên phải */}
              <aside id="booking-checkout-panel" className="xl:col-span-4 select-text">
                <div className="sticky top-20 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <h2 className="text-base font-bold text-slate-900">
                      {isAdminPortal ? "Tạo đơn tại quầy" : "Thông tin đặt sân"}{" "}
                      {selectedItems.length > 0 && (
                        <span className="ml-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">
                          {selectedItems.length} khung
                          {distinctSelectedCourtsCount > 1
                            ? ` · ${distinctSelectedCourtsCount} sân`
                            : ""}
                        </span>
                      )}
                    </h2>
                    {selectedItems.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedSlotsByCourt({})}
                        className="text-xs font-semibold text-rose-600 hover:text-rose-700"
                      >
                        Xóa tất cả
                      </button>
                    )}
                  </div>

                  {selectedItems.length === 0 || !orderSummary ? (
                    <div className="py-10 text-center">
                      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-xl text-emerald-600">
                        📅
                      </div>
                      <p className="mt-3 text-sm font-semibold text-slate-800">
                        Chưa chọn khung giờ nào
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500">
                        Click từng ô hoặc giữ chuột kéo ngang trên sơ đồ. Hỗ trợ đặt{" "}
                        <strong className="text-slate-700">nhiều sân</strong> hoặc{" "}
                        <strong className="text-slate-700">nhiều khung giờ rời nhau</strong> trong
                        cùng 1 đơn thanh toán.
                      </p>
                    </div>
                  ) : (
                    <form onSubmit={handleConfirmBooking} className="mt-4 space-y-4">
                      {/* Danh sách các khối khung giờ đã gộp */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span>Ngày bắt đầu:</span>
                          <strong className="text-slate-800">{formatDateVi(selectedDate)}</strong>
                        </div>

                        <div className="max-h-44 space-y-2 overflow-y-auto pr-0.5">
                          {selectedItems.map((item) => (
                            <div
                              key={item.key}
                              className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-xs"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <p className="font-bold text-slate-900">{item.court.name}</p>
                                <button
                                  type="button"
                                  onClick={() =>
                                    removeSelectedBlock(
                                      item.court.id,
                                      item.startIndex,
                                      item.endIndex,
                                    )
                                  }
                                  title={`Bỏ chọn ${item.court.name} (${item.startTime}–${item.endTime})`}
                                  className="rounded px-1.5 py-0.5 text-[11px] font-bold text-slate-400 hover:bg-rose-100 hover:text-rose-600"
                                >
                                  ✕
                                </button>
                              </div>
                              <div className="mt-1 flex items-center justify-between text-slate-700">
                                <span>
                                  <strong className="text-emerald-700">
                                    {item.startTime} – {item.endTime}
                                  </strong>{" "}
                                  ({item.pricingBreakdownLabel})
                                </span>
                                <strong className="text-slate-900">
                                  {formatVnd(item.pricePerSession)}
                                </strong>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Chọn đặt ngày lẻ vs đặt cố định */}
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Hình thức đặt sân
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setBookingType("SINGLE")}
                            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                              bookingType === "SINGLE"
                                ? "border-emerald-600 bg-emerald-600 text-white"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                            }`}
                          >
                            Đặt ngày lẻ
                          </button>
                          <button
                            type="button"
                            onClick={() => setBookingType("RECURRING")}
                            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                              bookingType === "RECURRING"
                                ? "border-emerald-600 bg-emerald-600 text-white"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                            }`}
                          >
                            Đặt cố định tuần
                          </button>
                        </div>

                        {bookingType === "RECURRING" && (
                          <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                            <p className="mb-1.5 font-semibold text-slate-700">
                              Số tuần lặp lại liên tiếp
                            </p>
                            <div className="grid grid-cols-4 gap-1.5">
                              {WEEK_OPTIONS.map((w) => (
                                <button
                                  key={w}
                                  type="button"
                                  onClick={() => setWeeksCount(w)}
                                  className={`rounded-lg border py-1.5 text-xs font-semibold ${
                                    weeksCount === w
                                      ? "border-slate-900 bg-slate-900 text-white"
                                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                                  }`}
                                >
                                  {w} tuần
                                </button>
                              ))}
                            </div>
                            <p className="mt-2 text-[11px] text-slate-500">
                              Các ngày:{" "}
                              {orderSummary.scheduledDates
                                .map((d) => formatDateVi(d).slice(0, 5))
                                .join(", ")}
                            </p>
                          </div>
                        )}
                      </div>

                      {/* Chọn hình thức thanh toán */}
                      <div className="space-y-2">
                        <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                          {isAdminPortal ? "Hình thức thu tiền hộ khách" : "Hình thức thanh toán"}
                        </label>
                        <div className="space-y-1.5">
                          {paymentOptions.map((opt) => {
                            const checked = paymentMethod === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => handleSelectPaymentMethod(opt.value)}
                                className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                                  checked
                                    ? "border-emerald-600 bg-emerald-50/80 ring-1 ring-emerald-500/30"
                                    : "border-slate-200 bg-white hover:bg-slate-50"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold text-slate-900">
                                    {opt.label}
                                  </span>
                                  <span
                                    className={`h-3.5 w-3.5 rounded-full border-2 ${
                                      checked
                                        ? "border-emerald-600 bg-emerald-600"
                                        : "border-slate-300"
                                    }`}
                                  />
                                </div>
                                <p className="mt-0.5 text-[11px] text-slate-500">{opt.desc}</p>
                              </button>
                            );
                          })}
                        </div>

                        {isAdminPortal && (
                          <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs">
                            <p className="mb-1.5 font-semibold text-slate-700">
                              Trạng thái thu tiền ngay:
                            </p>
                            <div className="grid grid-cols-3 gap-1.5">
                              {(
                                [
                                  { val: "PAID", label: "Đã thu đủ" },
                                  { val: "DEPOSITED", label: "Đã cọc 50%" },
                                  { val: "UNPAID", label: "Thu sau" },
                                ] as const
                              ).map((st) => (
                                <button
                                  key={st.val}
                                  type="button"
                                  onClick={() => setAdminInitialPaymentStatus(st.val)}
                                  className={`rounded-lg border py-1.5 text-[11px] font-bold ${
                                    adminInitialPaymentStatus === st.val
                                      ? "border-slate-900 bg-slate-900 text-white"
                                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                                  }`}
                                >
                                  {st.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Nút gạt "Mở tuyển vãng lai" */}
                      <div className="rounded-xl border border-slate-200 p-3">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="text-xs font-bold text-slate-900">
                              Mở tuyển vãng lai
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {isAdminPortal
                                ? "Đăng kèo tuyển vãng lai lên AI ngay khi chốt"
                                : "Tự động lên AI sau khi Chủ sân duyệt đơn"}
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={openForGuests}
                            onClick={() => setOpenForGuests((prev) => !prev)}
                            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                              openForGuests ? "bg-emerald-600" : "bg-slate-300"
                            }`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition ${
                                openForGuests ? "translate-x-5" : "translate-x-0"
                              }`}
                            />
                          </button>
                        </div>

                        {openForGuests && (
                          <div className="mt-3 space-y-2.5 border-t border-slate-100 pt-3 text-xs">
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label
                                  htmlFor="current-players"
                                  className="mb-1 block font-semibold text-slate-700"
                                >
                                  Đã có (người)
                                </label>
                                <input
                                  id="current-players"
                                  type="number"
                                  min={1}
                                  max={11}
                                  value={currentPlayers}
                                  onChange={(e) => setCurrentPlayers(Number(e.target.value))}
                                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor="max-players"
                                  className="mb-1 block font-semibold text-slate-700"
                                >
                                  Tối đa (người)
                                </label>
                                <input
                                  id="max-players"
                                  type="number"
                                  min={2}
                                  max={12}
                                  value={maxPlayers}
                                  onChange={(e) => setMaxPlayers(Number(e.target.value))}
                                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                                />
                              </div>
                            </div>

                            <div>
                              <label
                                htmlFor="fee-per-player"
                                className="mb-1 block font-semibold text-slate-700"
                              >
                                Phí vãng lai / người (VNĐ)
                              </label>
                              <input
                                id="fee-per-player"
                                type="number"
                                min={0}
                                step={5000}
                                value={feePerPlayer}
                                onChange={(e) => setFeePerPlayer(Number(e.target.value))}
                                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-semibold text-emerald-700"
                              />
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label
                                  htmlFor="level-min"
                                  className="mb-1 block font-semibold text-slate-700"
                                >
                                  Trình tối thiểu
                                </label>
                                <input
                                  id="level-min"
                                  type="number"
                                  min={1.0}
                                  max={5.0}
                                  step={0.1}
                                  value={levelMin}
                                  onChange={(e) => setLevelMin(Number(e.target.value))}
                                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor="level-max"
                                  className="mb-1 block font-semibold text-slate-700"
                                >
                                  Trình tối đa
                                </label>
                                <input
                                  id="level-max"
                                  type="number"
                                  min={1.0}
                                  max={5.0}
                                  step={0.1}
                                  value={levelMax}
                                  onChange={(e) => setLevelMax(Number(e.target.value))}
                                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                                />
                              </div>
                            </div>

                            <input
                              id="guest-note"
                              type="text"
                              value={note}
                              onChange={(e) => setNote(e.target.value)}
                              placeholder="Ghi chú cho vãng lai (VD: Bao cầu, đánh hòa đồng)..."
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                            />
                          </div>
                        )}
                      </div>

                      {/* Tổng tiền & số tiền chuyển khoản ngay */}
                      <div className="space-y-1.5 rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 px-4 py-3.5 text-white shadow-sm">
                        <div className="flex items-center justify-between text-xs text-slate-300">
                          <span>
                            Tổng tiền sân ({orderSummary.totalBookingsCount} lượt ·{" "}
                            {orderSummary.totalHoursPerDay * orderSummary.totalWeeks}h):
                          </span>
                          <strong className="tabular-nums text-white">
                            {formatVnd(orderSummary.totalAmountVnd)}
                          </strong>
                        </div>
                        {!isAdminPortal && paymentMethod !== "PAY_AT_COUNTER" && (
                          <div className="flex items-center justify-between border-t border-white/10 pt-2 text-xs">
                            <span className="text-emerald-300">
                              {paymentMethod === "VIETQR_DEPOSIT_50"
                                ? "Cần chuyển cọc 50%:"
                                : "Cần chuyển VietQR 100%:"}
                            </span>
                            <strong className="text-lg font-extrabold tabular-nums text-emerald-400">
                              {formatVnd(orderSummary.upfrontVnd)}
                            </strong>
                          </div>
                        )}
                      </div>

                      {!isAdminPortal && (
                        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
                          <strong>Lưu ý duyệt đơn:</strong> Đặt sân online sẽ giữ chỗ tạm thời và{" "}
                          <strong>chỉ chính thức chốt sân sau khi Chủ sân duyệt</strong> thanh toán.
                        </p>
                      )}

                      {submitError && (
                        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700">
                          {submitError}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-500 px-4 py-3.5 text-sm font-extrabold text-white shadow-md shadow-emerald-600/20 transition hover:from-emerald-700 hover:to-teal-600 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isSubmitting ? (
                          <>
                            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                            Đang kiểm tra trùng lịch &amp; chuyển sang thanh toán...
                          </>
                        ) : isAdminPortal ? (
                          `✓ Tạo & Chốt ngay ${selectedItems.length} khung tại quầy`
                        ) : !isLoggedIn ? (
                          `Đăng nhập & Thanh toán ngay (${formatVnd(
                            paymentMethod === "PAY_AT_COUNTER"
                              ? orderSummary.totalAmountVnd
                              : orderSummary.upfrontVnd,
                          )}) →`
                        ) : paymentMethod === "PAY_AT_COUNTER" ? (
                          `Gửi yêu cầu giữ ${selectedItems.length} khung (Chờ duyệt)`
                        ) : (
                          `Giữ chỗ & Sang trang Quét VietQR →`
                        )}
                      </button>
                    </form>
                  )}
                </div>
              </aside>
            </div>

            {/* Thanh hành động nổi cuối màn hình cho Mobile khi đã chọn khung sân */}
            {selectedItems.length > 0 && orderSummary && (
              <div className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-4 py-3 shadow-2xl backdrop-blur-lg xl:hidden">
                <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Đã chọn {selectedItems.length} khung · {orderSummary.totalHoursPerDay}h
                    </p>
                    <p className="text-sm font-extrabold text-emerald-700">
                      {formatVnd(orderSummary.totalAmountVnd)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      document
                        .getElementById("booking-checkout-panel")
                        ?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}
                    className="rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
                  >
                    Xem &amp; Thanh toán →
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {/* Modal Đăng nhập / Đăng ký ngay tại chỗ — Đăng nhập xong lập tức tạo đơn & chuyển thẳng sang VietQR! */}
      <InlineAuthModal
        isOpen={showAuthModal}
        orderSummaryTitle={
          selectedItems.length === 1 && selectedItems[0]
            ? `${selectedItems[0].court.name} · ${selectedItems[0].startTime}–${selectedItems[0].endTime} (${formatDateVi(selectedDate)})`
            : `${selectedItems.length} khung giờ ngày ${formatDateVi(selectedDate)}`
        }
        orderSummarySubtitle={
          orderSummary
            ? `Tổng tiền sân: ${formatVnd(orderSummary.totalAmountVnd)}${
                paymentMethod === "VIETQR_DEPOSIT_50"
                  ? ` · Cần chuyển cọc 50%: ${formatVnd(orderSummary.upfrontVnd)}`
                  : paymentMethod === "VIETQR_FULL"
                    ? ` · Thanh toán VietQR 100%`
                    : ` · Thanh toán tại quầy`
              }`
            : ""
        }
        onClose={() => setShowAuthModal(false)}
        onAuthenticated={async (user) => {
          setActiveUser(user);
          setSelectedUserId(user.id);
          setShowAuthModal(false);
          await submitBookingOrder(user.id);
        }}
      />
    </div>
  );
}
