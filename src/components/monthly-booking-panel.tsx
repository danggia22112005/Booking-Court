"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { InlineAuthModal } from "@/components/inline-auth-modal";
import {
  clearMonthlyBookingDraft,
  loadMonthlyBookingDraft,
  saveMonthlyBookingDraft,
} from "@/lib/booking-draft";
import type { SessionUserDto } from "@/schemas/auth.schema";
import {
  type AdminInitialPaymentStatusType,
  HALF_HOUR_SLOTS,
  type PaymentMethodType,
  TIMELINE_TICKS,
} from "@/schemas/booking.schema";
import type {
  MonthlyAvailabilityResponseDto,
  MonthlyCourtOptionDto,
  SmartComboPlanDto,
} from "@/schemas/monthly-booking.schema";

interface MonthlyBookingPanelProps {
  portalMode?: "CUSTOMER" | "ADMIN";
  initialDate: string;
  selectedUserId: string;
  isAuthenticatedCustomer?: boolean;
  onAuthenticated?: (user: SessionUserDto) => void;
  onBookingCreated?: () => void;
}

interface SelectedMonthlyPlan {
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
}

interface MonthlySuccessResult {
  message: string;
  requiresApproval: boolean;
  bookingStatus: "PENDING" | "CONFIRMED";
  paymentMethod: PaymentMethodType;
  holdExpiresAt: string | null;
  invoiceUrl: string | null;
  recurringGroupId: string;
  sessionsCount: number;
  totalAmountVnd: number;
  totalDepositVnd: number;
  openForGuests: boolean;
  bookings: Array<{
    id: string;
    courtName: string;
    bookingDate: string;
    startTime: string;
    endTime: string;
    totalPrice: number;
  }>;
}

const WEEKDAY_BUTTONS = [
  { value: 1, short: "T2", full: "Thứ 2" },
  { value: 2, short: "T3", full: "Thứ 3" },
  { value: 3, short: "T4", full: "Thứ 4" },
  { value: 4, short: "T5", full: "Thứ 5" },
  { value: 5, short: "T6", full: "Thứ 6" },
  { value: 6, short: "T7", full: "Thứ 7" },
  { value: 0, short: "CN", full: "Chủ Nhật" },
] as const;

const CUSTOMER_PAYMENT_OPTIONS: ReadonlyArray<{
  value: PaymentMethodType;
  label: string;
  desc: string;
}> = [
  {
    value: "VIETQR_DEPOSIT_50",
    label: "Đặt cọc 50% qua VietQR",
    desc: "Cọc trước 50% cả gói tháng, gửi ảnh chuyển khoản để Chủ sân duyệt",
  },
  {
    value: "VIETQR_FULL",
    label: "Chuyển khoản VietQR 100%",
    desc: "Thanh toán trọn gói 1 lần, quét 1 mã QR duy nhất",
  },
  {
    value: "PAY_AT_COUNTER",
    label: "Thanh toán tại quầy",
    desc: "Gửi yêu cầu giữ lịch tháng — chờ Chủ sân liên hệ duyệt đơn",
  },
];

const ADMIN_PAYMENT_OPTIONS: ReadonlyArray<{
  value: PaymentMethodType;
  label: string;
  desc: string;
}> = [
  { value: "CASH", label: "Tiền mặt tại quầy", desc: "Thu tiền mặt trực tiếp" },
  { value: "VIETQR_FULL", label: "Chuyển khoản VietQR 100%", desc: "Khách chuyển khoản đủ tại quầy" },
  { value: "VIETQR_DEPOSIT_50", label: "Đặt cọc 50%", desc: "Nhận cọc 50% gói tháng trước" },
  { value: "PAY_AT_COUNTER", label: "Ghi nợ / Thu sau", desc: "Chốt sân trước, thanh toán sau" },
];

const END_TIME_OPTIONS = TIMELINE_TICKS.slice(1);

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)} VNĐ`;
}

function formatDateVi(dateStr: string): string {
  const [yyyy, mm, dd] = dateStr.split("-");
  if (!yyyy || !mm || !dd) return dateStr;
  return `${dd}/${mm}/${yyyy}`;
}

function getShortWeekdayLabel(dateStr: string): string {
  const day = new Date(`${dateStr}T00:00:00.000Z`).getUTCDay();
  const found = WEEKDAY_BUTTONS.find((w) => w.value === day);
  return found?.short ?? "";
}

function addDays(baseDateStr: string, days: number): string {
  const d = new Date(`${baseDateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function getMonthBounds(baseDateStr: string, monthOffset: number): {
  from: string;
  to: string;
} {
  const base = new Date(`${baseDateStr}T00:00:00.000Z`);
  const year = base.getUTCFullYear();
  const month = base.getUTCMonth() + monthOffset;
  const firstDay = new Date(Date.UTC(year, month, 1));
  const lastDay = new Date(Date.UTC(year, month + 1, 0));

  const from =
    monthOffset === 0 && firstDay.getTime() < base.getTime()
      ? baseDateStr
      : firstDay.toISOString().slice(0, 10);
  const to = lastDay.toISOString().slice(0, 10);
  return { from, to };
}

/**
 * Panel Đặt sân tháng / Cố định chuẩn ALOBO hỗ trợ 2 chế độ:
 * - CUSTOMER: chọn hình thức thanh toán (Cọc 50% / VietQR 100% / Tại quầy) -> tạo đơn giữ chỗ PENDING -> chuyển sang trang Quét VietQR & Tải minh chứng chờ Chủ sân duyệt.
 * - ADMIN: Chủ sân chọn hình thức thu tiền hộ khách (Tiền mặt / VietQR / Cọc 50% / Ghi nợ) -> chốt CONFIRMED ngay tại quầy.
 */
export function MonthlyBookingPanel({
  portalMode = "CUSTOMER",
  initialDate,
  selectedUserId,
  isAuthenticatedCustomer = true,
  onAuthenticated,
  onBookingCreated,
}: MonthlyBookingPanelProps) {
  const isAdminPortal = portalMode === "ADMIN";
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const [restoredMonthlyDraft, setRestoredMonthlyDraft] = useState<boolean>(false);
  const [draftReady, setDraftReady] = useState<boolean>(false);

  const [fromDate, setFromDate] = useState<string>(initialDate);
  const [toDate, setToDate] = useState<string>(addDays(initialDate, 29));
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([2, 4]);
  const [startTime, setStartTime] = useState<string>("19:00");
  const [endTime, setEndTime] = useState<string>("21:00");
  const [sportType, setSportType] = useState<"" | "BADMINTON" | "PICKLEBALL">("");

  const [isChecking, setIsChecking] = useState<boolean>(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [availability, setAvailability] =
    useState<MonthlyAvailabilityResponseDto | null>(null);

  const [selectedPlan, setSelectedPlan] = useState<SelectedMonthlyPlan | null>(null);

  // Hình thức thanh toán (Khách chọn chờ duyệt vs Admin chọn thu tiền ngay tại quầy)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodType>(
    isAdminPortal ? "CASH" : "VIETQR_DEPOSIT_50",
  );
  const [adminInitialPaymentStatus, setAdminInitialPaymentStatus] =
    useState<AdminInitialPaymentStatusType>("PAID");

  // Tùy chọn mở tuyển vãng lai cho cả gói tháng
  const [openForGuests, setOpenForGuests] = useState<boolean>(false);
  const [currentPlayers, setCurrentPlayers] = useState<number>(2);
  const [maxPlayers, setMaxPlayers] = useState<number>(4);
  const [feePerPlayer, setFeePerPlayer] = useState<number>(80000);
  const [levelMin, setLevelMin] = useState<number>(2.5);
  const [levelMax, setLevelMax] = useState<number>(3.5);
  const [note, setNote] = useState<string>("");

  const [isConfirming, setIsConfirming] = useState<boolean>(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [successResult, setSuccessResult] = useState<MonthlySuccessResult | null>(null);

  // Tự khôi phục gói lịch tháng nếu khách vừa chọn xong rồi đi Đăng nhập / Đăng ký
  useEffect(() => {
    if (isAdminPortal) {
      setDraftReady(true);
      return;
    }
    const draft = loadMonthlyBookingDraft();
    if (draft?.selectedPlan) {
      setFromDate(draft.fromDate);
      setToDate(draft.toDate);
      setDaysOfWeek(draft.daysOfWeek);
      setStartTime(draft.startTime);
      setEndTime(draft.endTime);
      setSportType(draft.sportType);
      if (draft.paymentMethod !== "CASH") {
        setPaymentMethod(draft.paymentMethod);
      }
      setOpenForGuests(draft.openForGuests);
      setSelectedPlan(draft.selectedPlan);
      setRestoredMonthlyDraft(true);
    }
    setDraftReady(true);
  }, [isAdminPortal]);

  useEffect(() => {
    if (isAdminPortal || !draftReady) return;
    saveMonthlyBookingDraft({
      fromDate,
      toDate,
      daysOfWeek,
      startTime,
      endTime,
      sportType,
      paymentMethod,
      openForGuests,
      selectedPlan,
    });
  }, [
    isAdminPortal,
    draftReady,
    fromDate,
    toDate,
    daysOfWeek,
    startTime,
    endTime,
    sportType,
    paymentMethod,
    openForGuests,
    selectedPlan,
  ]);

  function toggleWeekday(dayVal: number): void {
    setDaysOfWeek((prev) =>
      prev.includes(dayVal)
        ? prev.filter((d) => d !== dayVal)
        : [...prev, dayVal].sort((a, b) => a - b),
    );
  }

  function handleSelectPaymentMethod(method: PaymentMethodType): void {
    setPaymentMethod(method);
    if (isAdminPortal) {
      if (method === "PAY_AT_COUNTER") setAdminInitialPaymentStatus("UNPAID");
      else if (method === "VIETQR_DEPOSIT_50") setAdminInitialPaymentStatus("DEPOSITED");
      else setAdminInitialPaymentStatus("PAID");
    }
  }

  async function handleCheckMonthlyAvailability(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    if (daysOfWeek.length === 0) {
      setCheckError("Vui lòng tích chọn ít nhất 1 thứ trong tuần (VD: T3, T5).");
      return;
    }

    setIsChecking(true);
    setCheckError(null);
    setConfirmError(null);
    setSuccessResult(null);
    setSelectedPlan(null);

    try {
      const response = await fetch("/api/courts/monthly-availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromDate,
          toDate,
          daysOfWeek,
          startTime,
          endTime,
          sportType: sportType || undefined,
        }),
      });

      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể kiểm tra lịch trống cả tháng.";
        setCheckError(msg);
        setAvailability(null);
        return;
      }

      const data = json as MonthlyAvailabilityResponseDto;
      setAvailability(data);

      const firstFull = data.courts.find((c) => c.availabilityStatus === "FULL_AVAILABLE");
      if (firstFull) {
        selectSingleCourtPlan(firstFull, data.startTime, data.endTime);
      }
    } catch {
      setCheckError("Mất kết nối máy chủ khi quét lịch trống cả tháng.");
    } finally {
      setIsChecking(false);
    }
  }

  function selectSingleCourtPlan(
    court: MonthlyCourtOptionDto,
    sTime: string,
    eTime: string,
  ): void {
    if (court.freeDates.length === 0) return;
    setConfirmError(null);
    setSelectedPlan({
      title: court.courtName,
      subtitle:
        court.availabilityStatus === "FULL_AVAILABLE"
          ? `Trống trọn ${court.freeDates.length}/${court.totalRequestedSessions} buổi cố định`
          : `Đặt ${court.freeDates.length}/${court.totalRequestedSessions} buổi còn trống (bỏ qua ${court.conflicts.length} ngày trùng)`,
      sessions: court.freeDates.map((d) => ({
        bookingDate: d,
        courtId: court.courtId,
        courtName: court.courtName,
        startTime: sTime,
        endTime: eTime,
        priceVnd: court.freeSessionPricesByDate[d] ?? court.pricePerSessionVnd,
        isSwapped: false,
      })),
      totalAmountVnd: court.totalFreeSessionsPriceVnd,
    });
  }

  function selectSmartComboPlan(
    combo: SmartComboPlanDto,
    sTime: string,
    eTime: string,
  ): void {
    setConfirmError(null);
    setSelectedPlan({
      title: `Gói Ghép Sân Thông Minh (${combo.primaryCourtName})`,
      subtitle: combo.summary,
      sessions: combo.sessions.map((s) => ({
        bookingDate: s.date,
        courtId: s.courtId,
        courtName: s.courtName,
        startTime: sTime,
        endTime: eTime,
        priceVnd: s.priceVnd,
        isSwapped: s.isSwapped,
      })),
      totalAmountVnd: combo.totalPriceVnd,
    });
  }

  const upfrontAmountVnd = useMemo(() => {
    if (!selectedPlan) return 0;
    if (paymentMethod === "VIETQR_DEPOSIT_50") {
      return Math.round((selectedPlan.totalAmountVnd * 0.5) / 1000) * 1000;
    }
    if (paymentMethod === "PAY_AT_COUNTER") return 0;
    return selectedPlan.totalAmountVnd;
  }, [selectedPlan, paymentMethod]);

  async function submitMonthlyOrder(overrideUserId?: string): Promise<void> {
    if (!selectedPlan) return;
    const effectiveUid = overrideUserId ?? selectedUserId;
    if (!effectiveUid) {
      setConfirmError("Vui lòng chọn khách hàng để tạo lịch tháng.");
      return;
    }

    setIsConfirming(true);
    setConfirmError(null);

    try {
      const response = await fetch("/api/bookings/monthly", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: effectiveUid,
          paymentMethod,
          adminMode: isAdminPortal,
          adminInitialPaymentStatus: isAdminPortal ? adminInitialPaymentStatus : undefined,
          sessions: selectedPlan.sessions.map((s) => ({
            courtId: s.courtId,
            bookingDate: s.bookingDate,
            startTime: s.startTime,
            endTime: s.endTime,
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

      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể hoàn tất đặt lịch cố định tháng.";
        setConfirmError(msg);
        return;
      }

      const created = json as MonthlySuccessResult;
      clearMonthlyBookingDraft();
      setRestoredMonthlyDraft(false);
      onBookingCreated?.();

      // Khách hàng chọn VietQR -> chuyển thẳng sang trang Quét VietQR & Tải ảnh minh chứng để chờ Chủ sân duyệt!
      if (
        !isAdminPortal &&
        created.requiresApproval &&
        created.invoiceUrl &&
        (created.paymentMethod === "VIETQR_FULL" ||
          created.paymentMethod === "VIETQR_DEPOSIT_50")
      ) {
        window.location.assign(created.invoiceUrl);
        return;
      }

      setSuccessResult(created);
      setSelectedPlan(null);
      setAvailability(null);
    } catch {
      setConfirmError("Lỗi kết nối khi ghi gói lịch tháng lên Neon.");
    } finally {
      setIsConfirming(false);
    }
  }

  async function handleConfirmMonthly(): Promise<void> {
    if (!selectedPlan) return;
    if (!isAdminPortal && !isAuthenticatedCustomer) {
      setShowAuthModal(true);
      return;
    }
    await submitMonthlyOrder();
  }

  const selectedWeekdayNames = useMemo(
    () =>
      WEEKDAY_BUTTONS.filter((w) => daysOfWeek.includes(w.value))
        .map((w) => w.full)
        .join(", "),
    [daysOfWeek],
  );

  const paymentOptions = isAdminPortal ? ADMIN_PAYMENT_OPTIONS : CUSTOMER_PAYMENT_OPTIONS;

  return (
    <div className="space-y-5 select-text">
      {/* Form chọn điều kiện đặt sân tháng kiểu Alobo */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {isAdminPortal
                ? "Tạo gói lịch sân tháng tại quầy (Chuẩn ALOBO)"
                : "Tra cứu & Đặt sân cố định theo tháng (Chuẩn ALOBO)"}
            </h2>
            <p className="text-xs text-slate-500">
              {isAdminPortal
                ? "Quét nhanh sân trống cả tháng, chọn hình thức thanh toán hộ khách (Tiền mặt / VietQR / Cọc 50% / Ghi nợ) và chốt lịch ngay."
                : "Chọn khoảng ngày, tích chọn các Thứ và khung giờ — sau khi chọn sân & phương thức thanh toán, bạn quét VietQR và tải biên lai để Chủ sân duyệt."}
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setFromDate(initialDate);
                setToDate(addDays(initialDate, 29));
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
            >
              30 ngày tới
            </button>
            <button
              type="button"
              onClick={() => {
                const range = getMonthBounds(initialDate, 0);
                setFromDate(range.from);
                setToDate(range.to);
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
            >
              Hết tháng này
            </button>
            <button
              type="button"
              onClick={() => {
                const range = getMonthBounds(initialDate, 1);
                setFromDate(range.from);
                setToDate(range.to);
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
            >
              Cả tháng sau
            </button>
          </div>
        </div>

        <form onSubmit={handleCheckMonthlyAvailability} className="space-y-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label htmlFor="monthly-from" className="mb-1 block text-xs font-semibold text-slate-700">
                Từ ngày
              </label>
              <input
                id="monthly-from"
                type="date"
                required
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="monthly-to" className="mb-1 block text-xs font-semibold text-slate-700">
                Đến ngày
              </label>
              <input
                id="monthly-to"
                type="date"
                required
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="monthly-start" className="mb-1 block text-xs font-semibold text-slate-700">
                Giờ bắt đầu
              </label>
              <select
                id="monthly-start"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900"
              >
                {HALF_HOUR_SLOTS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="monthly-end" className="mb-1 block text-xs font-semibold text-slate-700">
                Giờ kết thúc
              </label>
              <select
                id="monthly-end"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900"
              >
                {END_TIME_OPTIONS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="monthly-sport" className="mb-1 block text-xs font-semibold text-slate-700">
                Môn thể thao
              </label>
              <select
                id="monthly-sport"
                value={sportType}
                onChange={(e) =>
                  setSportType(e.target.value as "" | "BADMINTON" | "PICKLEBALL")
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Tất cả 8 sân</option>
                <option value="BADMINTON">Chỉ sân Cầu lông</option>
                <option value="PICKLEBALL">Chỉ sân Pickleball</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="mb-1.5 text-xs font-semibold text-slate-700">
                Chọn các thứ chơi cố định hàng tuần:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAY_BUTTONS.map((day) => {
                  const active = daysOfWeek.includes(day.value);
                  return (
                    <button
                      key={day.value}
                      type="button"
                      onClick={() => toggleWeekday(day.value)}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        active
                          ? "border-emerald-600 bg-emerald-600 text-white shadow-xs"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-300 hover:bg-emerald-50"
                      }`}
                    >
                      {day.full}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={isChecking}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-600 disabled:opacity-50"
            >
              {isChecking ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  Đang quét lịch cả tháng...
                </>
              ) : (
                "Kiểm tra sân trống cả tháng"
              )}
            </button>
          </div>
        </form>
      </section>

      {checkError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {checkError}
        </div>
      )}

      {/* Kết quả tạo đơn thành công (Admin chốt ngay hoặc Khách chọn Thanh toán tại quầy chờ duyệt) */}
      {successResult && (
        <section
          className={`rounded-2xl border p-5 shadow-xs ${
            successResult.requiresApproval
              ? "border-amber-300 bg-amber-50"
              : "border-emerald-300 bg-emerald-50"
          }`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p
                className={`text-sm font-bold ${
                  successResult.requiresApproval ? "text-amber-950" : "text-emerald-900"
                }`}
              >
                {successResult.requiresApproval
                  ? "Đã gửi yêu cầu giữ gói lịch tháng — Chờ Chủ sân duyệt!"
                  : "Đã tạo & chốt gói lịch tháng thành công!"}
              </p>
              <p
                className={`mt-1 text-sm ${
                  successResult.requiresApproval ? "text-amber-900" : "text-emerald-800"
                }`}
              >
                {successResult.message}
              </p>
              <p className="mt-1.5 text-xs text-slate-700">
                Tổng tiền gói tháng: <strong>{formatVnd(successResult.totalAmountVnd)}</strong> ·{" "}
                {successResult.sessionsCount} buổi · Mã nhóm:{" "}
                <code className="font-mono">{successResult.recurringGroupId.slice(0, 8)}...</code>
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {successResult.invoiceUrl && (
                <Link
                  href={successResult.invoiceUrl}
                  className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-700"
                >
                  {successResult.requiresApproval
                    ? "Mở trang Thanh toán / Chi tiết gói →"
                    : "🖨️ Mở Bill & In hóa đơn"}
                </Link>
              )}
              {!isAdminPortal && (
                <Link
                  href="/my-bookings"
                  className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Theo dõi trong Lịch của tôi →
                </Link>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Nếu khôi phục gói tháng đã chọn trước khi đăng nhập (chưa bấm kiểm tra lại) -> hiển thị ngay thẻ Thanh toán! */}
      {restoredMonthlyDraft && selectedPlan && !availability && (
        <section className="rounded-2xl border-2 border-emerald-400 bg-emerald-50/70 p-5 shadow-xs">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <span className="inline-flex rounded-full bg-emerald-600 px-2.5 py-0.5 text-[10px] font-bold text-white">
                ✓ Đã giữ nguyên gói lịch tháng bạn vừa chọn
              </span>
              <p className="mt-1.5 text-sm font-bold text-slate-900">
                {selectedPlan.title} ({selectedPlan.sessions.length} buổi) ·{" "}
                {formatVnd(selectedPlan.totalAmountVnd)}
              </p>
              <p className="text-xs text-slate-600">{selectedPlan.subtitle}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isConfirming}
                onClick={() => void handleConfirmMonthly()}
                className="rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
              >
                {isConfirming
                  ? "Đang chuyển sang thanh toán..."
                  : "Tiếp tục sang Thanh toán VietQR →"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedPlan(null);
                  setRestoredMonthlyDraft(false);
                  clearMonthlyBookingDraft();
                }}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Chọn lại
              </button>
            </div>
          </div>
          {confirmError && (
            <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {confirmError}
            </p>
          )}
        </section>
      )}

      {/* Kết quả quét từng sân + Cột xác nhận bên phải */}
      {availability && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <section className="space-y-4 xl:col-span-8">
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-700">
              Tìm thấy{" "}
              <strong className="text-emerald-700">
                {availability.matchedDates.length} buổi
              </strong>{" "}
              vào <strong>{selectedWeekdayNames}</strong> khung{" "}
              <strong>
                {availability.startTime} – {availability.endTime}
              </strong>{" "}
              ({availability.durationHours}h/buổi) từ{" "}
              <strong>{formatDateVi(availability.fromDate)}</strong> đến{" "}
              <strong>{formatDateVi(availability.toDate)}</strong>.
            </div>

            {/* Banner Gợi ý Ghép sân thông minh (Smart Swap) */}
            {availability.smartComboPlans.map((combo) => (
              <div
                key={`${combo.sportType}-${combo.primaryCourtId}`}
                className="rounded-2xl border-2 border-indigo-300 bg-indigo-50/70 p-4"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <span className="inline-block rounded-full bg-indigo-600 px-2.5 py-0.5 text-[10px] font-bold uppercase text-white">
                      Gợi ý Ghép sân thông minh (Smart Swap) · Giữ trọn 100% buổi
                    </span>
                    <p className="mt-1.5 text-sm font-bold text-indigo-950">
                      {combo.summary}
                    </p>
                    <p className="mt-0.5 text-xs text-indigo-800">
                      Tổng chi phí cả tháng: <strong>{formatVnd(combo.totalPriceVnd)}</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      selectSmartComboPlan(
                        combo,
                        availability.startTime,
                        availability.endTime,
                      )
                    }
                    className="shrink-0 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700"
                  >
                    Chọn gói ghép {combo.totalSessions}/{combo.totalSessions} buổi
                  </button>
                </div>
              </div>
            ))}

            {/* Thẻ trạng thái từng sân */}
            <div className="space-y-3">
              {availability.courts.map((court) => {
                const isFull = court.availabilityStatus === "FULL_AVAILABLE";
                const isPartial = court.availabilityStatus === "PARTIAL";
                const conflictMap = new Map(court.conflicts.map((c) => [c.date, c]));
                const isThisSelected = selectedPlan?.title === court.courtName;

                return (
                  <article
                    key={court.courtId}
                    className={`rounded-2xl border bg-white p-4 shadow-xs transition ${
                      isThisSelected
                        ? "border-2 border-emerald-500 ring-2 ring-emerald-500/10"
                        : "border-slate-200"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                              court.sportType === "PICKLEBALL"
                                ? "bg-teal-50 text-teal-700"
                                : "bg-indigo-50 text-indigo-700"
                            }`}
                          >
                            {court.sportType === "PICKLEBALL" ? "Pickleball" : "Cầu lông"}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              isFull
                                ? "bg-emerald-100 text-emerald-800"
                                : isPartial
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-rose-100 text-rose-700"
                            }`}
                          >
                            {isFull
                              ? `Trống 100% (${court.freeDates.length}/${court.totalRequestedSessions} buổi)`
                              : isPartial
                                ? `Trống ${court.freeDates.length}/${court.totalRequestedSessions} buổi (trùng ${court.conflicts.length} ngày)`
                                : `Kín lịch cả ${court.totalRequestedSessions} buổi`}
                          </span>
                        </div>

                        <h3 className="mt-1.5 text-base font-bold text-slate-900">
                          {court.courtName}
                        </h3>
                        <p className="text-xs text-slate-500">
                          Thường {Math.round(court.pricePerHour / 1000)}k · Giờ vàng{" "}
                          <strong className="text-amber-700">
                            {Math.round(court.peakPricePerHour / 1000)}k
                          </strong>{" "}
                          · T7–CN{" "}
                          <strong className="text-purple-700">
                            {Math.round(court.weekendPricePerHour / 1000)}k
                          </strong>{" "}
                          (TB <strong>{formatVnd(court.pricePerSessionVnd)}/buổi</strong>)
                        </p>
                      </div>

                      <div className="text-right">
                        {court.freeDates.length > 0 && (
                          <>
                            <p className="text-sm font-extrabold text-emerald-700">
                              {formatVnd(court.totalFreeSessionsPriceVnd)}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                selectSingleCourtPlan(
                                  court,
                                  availability.startTime,
                                  availability.endTime,
                                )
                              }
                              className={`mt-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                                isThisSelected
                                  ? "bg-emerald-600 text-white"
                                  : "bg-slate-900 text-white hover:bg-emerald-600"
                              }`}
                            >
                              {isThisSelected
                                ? "✓ Đang chọn sân này"
                                : isFull
                                  ? `Chọn trọn ${court.freeDates.length} buổi`
                                  : `Đặt ${court.freeDates.length} buổi trống`}
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
                      {availability.matchedDates.map((d) => {
                        const conflict = conflictMap.get(d);
                        const label = `${getShortWeekdayLabel(d)} ${formatDateVi(d).slice(0, 5)}`;

                        if (conflict) {
                          return (
                            <span
                              key={d}
                              title={`Đã có ${conflict.bookedByName} đặt khung ${conflict.conflictRange}`}
                              className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 line-through"
                            >
                              {label} ×
                            </span>
                          );
                        }

                        return (
                          <span
                            key={d}
                            className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800"
                          >
                            {label} ✓
                          </span>
                        );
                      })}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Panel xác nhận gói tháng + Chọn hình thức thanh toán bên phải */}
          <aside className="xl:col-span-4">
            <div className="sticky top-20 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="border-b border-slate-100 pb-3 text-base font-bold text-slate-900">
                {isAdminPortal ? "Chốt gói tháng tại quầy" : "Thanh toán & Giữ gói tháng"}
              </h3>

              {!selectedPlan ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  Hãy bấm chọn một sân trống hoặc gói ghép sân thông minh ở danh sách bên trái.
                </p>
              ) : (
                <div className="mt-4 space-y-4">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs">
                    <p className="font-bold text-slate-900">{selectedPlan.title}</p>
                    <p className="mt-0.5 text-emerald-800">{selectedPlan.subtitle}</p>
                  </div>

                  {/* Danh sách chi tiết từng buổi */}
                  <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1 text-xs">
                    {selectedPlan.sessions.map((s, idx) => (
                      <div
                        key={`${s.bookingDate}-${s.courtId}`}
                        className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5"
                      >
                        <div>
                          <span className="font-mono text-slate-400">#{idx + 1} </span>
                          <strong>
                            {getShortWeekdayLabel(s.bookingDate)} {formatDateVi(s.bookingDate)}
                          </strong>
                          <span className="ml-1.5 text-slate-600">
                            ({s.startTime}–{s.endTime})
                          </span>
                          {s.isSwapped && (
                            <span className="ml-1.5 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                              Chuyển sang {s.courtName.split("—")[0]?.trim()}
                            </span>
                          )}
                        </div>
                        <span className="font-semibold text-slate-800">
                          {Math.round(s.priceVnd / 1000)}k
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Chọn hình thức thanh toán (chuẩn Alobo: Khách phải quét QR & chờ duyệt; Admin chọn thu hộ) */}
                  <div className="space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      {isAdminPortal ? "Hình thức thanh toán của khách" : "Chọn hình thức thanh toán"}
                    </p>
                    <div className="space-y-1.5">
                      {paymentOptions.map((opt) => {
                        const checked = paymentMethod === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => handleSelectPaymentMethod(opt.value)}
                            className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${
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
                                className={`h-4 w-4 rounded-full border-2 ${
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

                    {/* Riêng Admin tại quầy chọn thêm tình trạng đã thu tiền hay chưa */}
                    {isAdminPortal && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                        <p className="mb-1.5 font-semibold text-slate-700">
                          Tình trạng thu tiền tại quầy:
                        </p>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(
                            [
                              { val: "PAID", label: "Đã thu đủ" },
                              { val: "DEPOSITED", label: "Đã cọc 50%" },
                              { val: "UNPAID", label: "Thu sau" },
                            ] as const
                          ).map((item) => (
                            <button
                              key={item.val}
                              type="button"
                              onClick={() => setAdminInitialPaymentStatus(item.val)}
                              className={`rounded-lg border py-1.5 text-[11px] font-bold ${
                                adminInitialPaymentStatus === item.val
                                  ? "border-slate-900 bg-slate-900 text-white"
                                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                              }`}
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Tùy chọn mở tuyển vãng lai */}
                  <div className="rounded-xl border border-slate-200 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-slate-900">
                          Mở tuyển vãng lai cho cả gói tháng
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {isAdminPortal
                            ? "Tự động mở tuyển vãng lai lên AI ngay khi tạo"
                            : "Tự động lên sóng AI sau khi Chủ sân duyệt đơn"}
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
                      <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="mb-0.5 block font-semibold text-slate-700">
                              Hiện có (người)
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={11}
                              value={currentPlayers}
                              onChange={(e) => setCurrentPlayers(Number(e.target.value))}
                              className="w-full rounded-lg border border-slate-300 px-2 py-1"
                            />
                          </div>
                          <div>
                            <label className="mb-0.5 block font-semibold text-slate-700">
                              Tối đa (người)
                            </label>
                            <input
                              type="number"
                              min={2}
                              max={12}
                              value={maxPlayers}
                              onChange={(e) => setMaxPlayers(Number(e.target.value))}
                              className="w-full rounded-lg border border-slate-300 px-2 py-1"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="mb-0.5 block font-semibold text-slate-700">
                              Phí VL
                            </label>
                            <input
                              type="number"
                              min={0}
                              step={5000}
                              value={feePerPlayer}
                              onChange={(e) => setFeePerPlayer(Number(e.target.value))}
                              className="w-full rounded-lg border border-slate-300 px-2 py-1"
                            />
                          </div>
                          <div>
                            <label className="mb-0.5 block font-semibold text-slate-700">
                              Trình min
                            </label>
                            <input
                              type="number"
                              min={1.0}
                              max={5.0}
                              step={0.1}
                              value={levelMin}
                              onChange={(e) => setLevelMin(Number(e.target.value))}
                              className="w-full rounded-lg border border-slate-300 px-2 py-1"
                            />
                          </div>
                          <div>
                            <label className="mb-0.5 block font-semibold text-slate-700">
                              Trình max
                            </label>
                            <input
                              type="number"
                              min={1.0}
                              max={5.0}
                              step={0.1}
                              value={levelMax}
                              onChange={(e) => setLevelMax(Number(e.target.value))}
                              className="w-full rounded-lg border border-slate-300 px-2 py-1"
                            />
                          </div>
                        </div>
                        <input
                          type="text"
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          placeholder="Ghi chú cho người vãng lai..."
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                        />
                      </div>
                    )}
                  </div>

                  {/* Tổng tiền & số tiền chuyển trước */}
                  <div className="space-y-1.5 rounded-xl bg-slate-900 px-4 py-3 text-white">
                    <div className="flex items-center justify-between text-xs text-slate-300">
                      <span>Tổng cả gói ({selectedPlan.sessions.length} buổi):</span>
                      <strong className="text-white">
                        {formatVnd(selectedPlan.totalAmountVnd)}
                      </strong>
                    </div>
                    {!isAdminPortal && paymentMethod !== "PAY_AT_COUNTER" && (
                      <div className="flex items-center justify-between border-t border-slate-700 pt-1.5 text-xs">
                        <span className="text-emerald-300">
                          {paymentMethod === "VIETQR_DEPOSIT_50"
                            ? "Cần chuyển cọc 50% ngay:"
                            : "Cần chuyển VietQR 100%:"}
                        </span>
                        <strong className="text-base font-extrabold text-emerald-400">
                          {formatVnd(upfrontAmountVnd)}
                        </strong>
                      </div>
                    )}
                  </div>

                  {!isAdminPortal && (
                    <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
                      <strong>Quy trình duyệt đơn:</strong> Bấm nút bên dưới sẽ{" "}
                      <strong>giữ chỗ tạm thời 15 phút</strong> (chưa chốt chính thức). Bạn cần
                      quét VietQR &amp; tải ảnh chuyển khoản để Chủ sân xác nhận duyệt.
                    </p>
                  )}

                  {confirmError && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                      {confirmError}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={isConfirming}
                    onClick={() => void handleConfirmMonthly()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {isConfirming
                      ? "Đang giữ lịch & chuyển sang thanh toán..."
                      : isAdminPortal
                        ? `✓ Chốt ngay gói ${selectedPlan.sessions.length} buổi tại quầy`
                        : !isAuthenticatedCustomer
                          ? `Đăng nhập & Thanh toán gói tháng →`
                          : paymentMethod === "PAY_AT_COUNTER"
                            ? `Gửi yêu cầu giữ ${selectedPlan.sessions.length} buổi (Chờ duyệt)`
                            : `Giữ chỗ & Sang trang Quét VietQR →`}
                  </button>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Modal Đăng nhập / Đăng ký tại chỗ cho Gói Tháng -> Đăng nhập xong tự tạo đơn & sang VietQR ngay! */}
      <InlineAuthModal
        isOpen={showAuthModal}
        orderSummaryTitle={
          selectedPlan
            ? `${selectedPlan.title} (${selectedPlan.sessions.length} buổi cố định)`
            : "Gói lịch sân tháng"
        }
        orderSummarySubtitle={
          selectedPlan
            ? `Tổng gói: ${formatVnd(selectedPlan.totalAmountVnd)}${
                paymentMethod === "VIETQR_DEPOSIT_50"
                  ? ` · Cần cọc 50%: ${formatVnd(upfrontAmountVnd)}`
                  : ""
              }`
            : ""
        }
        onClose={() => setShowAuthModal(false)}
        onAuthenticated={async (user) => {
          onAuthenticated?.(user);
          setShowAuthModal(false);
          await submitMonthlyOrder(user.id);
        }}
      />
    </div>
  );
}
