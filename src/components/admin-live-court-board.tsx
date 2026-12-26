"use client";

import {
  Ban,
  Bot,
  CheckCircle2,
  Copy,
  Plus,
  Printer,
  Sparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getCourtVisualMeta } from "@/lib/court-visuals";
import { calculateDynamicCourtPrice, isWeekendDateString } from "@/lib/pricing";
import {
  type AdminInitialPaymentStatusType,
  formatMinutesToTime,
  HALF_HOUR_SLOTS,
  parseTimeToMinutes,
  type PaymentMethodType,
  SLOT_DURATION_MINUTES,
  TIMELINE_TICKS,
} from "@/schemas/booking.schema";
import type { AiRecoveryProposal } from "@/schemas/cancellation.schema";
import type {
  AdminCustomerCrmDto,
  AdminLiveBoardBookingDto,
  AdminLiveBoardCourtDto,
  AdminLiveBoardResponseDto,
} from "@/schemas/notification-crm.schema";
import type { ServiceItemDto } from "@/schemas/pos-admin.schema";

interface AdminLiveCourtBoardProps {
  initialDate: string;
  initialBoard: AdminLiveBoardResponseDto;
  services: ServiceItemDto[];
  customers: AdminCustomerCrmDto[];
  onDataMutated: () => Promise<void>;
  onCustomerCreated: (customer: AdminCustomerCrmDto) => void;
  onOpenMenuConfig?: () => void;
}

interface CancelledSlotRescueTarget {
  bookingId: string;
  customerId: string;
  customerName: string;
  courtName: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  cancelReason: string;
  isSuddenCancellation: boolean;
}

interface LiveRecoveryResult {
  skillUsed: { id: string; name: string };
  modelUsed: string;
  summary: string;
  bookingId: string | null;
  proposals: AiRecoveryProposal[];
}

const ADMIN_CANCEL_QUICK_REASONS = [
  "Khách gọi điện báo bận đột xuất sát giờ chơi",
  "Thời tiết mưa lớn / kẹt xe khách xin hủy",
  "Khách xin dời lịch sang khung giờ khác",
] as const;

const SLOT_WIDTH_PX = 52;
const TIMELINE_WIDTH_PX = HALF_HOUR_SLOTS.length * SLOT_WIDTH_PX;

const ADMIN_PAYMENT_METHODS: ReadonlyArray<{
  value: PaymentMethodType;
  label: string;
}> = [
  { value: "CASH", label: "Tiền mặt" },
  { value: "VIETQR_FULL", label: "VietQR 100%" },
  { value: "VIETQR_DEPOSIT_50", label: "Cọc 50%" },
  { value: "PAY_AT_COUNTER", label: "Thu sau" },
];

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)} VNĐ`;
}

function formatDateVi(dateStr: string): string {
  const [yyyy, mm, dd] = dateStr.split("-");
  if (!yyyy || !mm || !dd) return dateStr;
  return `${dd}/${mm}/${yyyy}`;
}

function formatTimeVi(isoStr: string): string {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(isoStr));
}

function shiftDate(baseDate: string, daysOffset: number): string {
  const d = new Date(`${baseDate}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

function findBookingAtSlot(
  court: AdminLiveBoardCourtDto,
  slotStart: string,
): AdminLiveBoardBookingDto | null {
  const sMin = parseTimeToMinutes(slotStart);
  const eMin = sMin + SLOT_DURATION_MINUTES;
  for (const b of court.bookings) {
    if (parseTimeToMinutes(b.startTime) < eMin && parseTimeToMinutes(b.endTime) > sMin) {
      return b;
    }
  }
  return null;
}

function mergeContiguousIndices(
  indices: readonly number[],
): Array<{ startIndex: number; endIndex: number }> {
  if (indices.length === 0) return [];
  const sorted = Array.from(new Set(indices)).sort((a, b) => a - b);
  const first = sorted[0];
  if (first === undefined) return [];
  const ranges: Array<{ startIndex: number; endIndex: number }> = [];
  let start = first;
  let end = first;
  for (let i = 1; i < sorted.length; i++) {
    const idx = sorted[i];
    if (idx === undefined) continue;
    if (idx === end + 1) {
      end = idx;
    } else {
      ranges.push({ startIndex: start, endIndex: end });
      start = idx;
      end = idx;
    }
  }
  ranges.push({ startIndex: start, endIndex: end });
  return ranges;
}

/**
 * Sơ đồ Điều hành Sân trực tiếp tại quầy lễ tân (chuẩn Alobo Manager):
 * - Click ô ĐÃ ĐẶT / GIỮ CHỖ -> mở ngăn kéo Check-in, Duyệt QR, Nhập POS Cầu/Nước & Thu tiền ngay tại chỗ.
 * - Click / kéo ô TRỐNG -> đặt hộ khách (hoặc tạo nhanh khách vãng lai bằng Tên + SĐT) và chốt ngay.
 */
export function AdminLiveCourtBoard({
  initialDate,
  initialBoard,
  services,
  customers,
  onDataMutated,
  onCustomerCreated,
  onOpenMenuConfig,
}: AdminLiveCourtBoardProps) {
  const [selectedDate, setSelectedDate] = useState<string>(initialDate);
  const [board, setBoard] = useState<AdminLiveBoardResponseDto>(initialBoard);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  // Đơn đang được click xem & điều hành tại Drawer bên phải
  const [activeBookingId, setActiveBookingId] = useState<string | null>(null);

  // Các ô trống đang chọn để tạo lịch nhanh tại quầy
  const [selectedSlotsByCourt, setSelectedSlotsByCourt] = useState<
    Record<string, number[]>
  >({});
  const [dragState, setDragState] = useState<{
    courtId: string;
    mode: "select" | "deselect";
  } | null>(null);

  // Form đặt sân tại quầy & tạo nhanh khách vãng lai
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(
    customers[0]?.id ?? "",
  );
  const [showQuickCustomer, setShowQuickCustomer] = useState<boolean>(false);
  const [walkInName, setWalkInName] = useState<string>("");
  const [walkInPhone, setWalkInPhone] = useState<string>("");
  const [isCreatingWalkIn, setIsCreatingWalkIn] = useState<boolean>(false);

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodType>("CASH");
  const [initialPayStatus, setInitialPayStatus] =
    useState<AdminInitialPaymentStatusType>("PAID");
  const [isCreatingBooking, setIsCreatingBooking] = useState<boolean>(false);

  // Thao tác trên Drawer (Check-in, Duyệt đơn, POS, Hủy sân khẩn cấp + AI #2 cứu kèo)
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [zoomedProof, setZoomedProof] = useState<string | null>(null);

  // Hủy sân khi khách gọi điện báo hủy (ngay tại ô sân trên sơ đồ)
  const [showCancelForm, setShowCancelForm] = useState<boolean>(false);
  const [adminCancelReason, setAdminCancelReason] = useState<string>(
    ADMIN_CANCEL_QUICK_REASONS[0],
  );
  const [refundPolicy, setRefundPolicy] = useState<
    "FORFEIT_DEPOSIT" | "REFUND_CUSTOMER" | "NO_CHARGE"
  >("FORFEIT_DEPOSIT");
  const [deductReliability, setDeductReliability] = useState<boolean>(true);
  const [rescueTarget, setRescueTarget] = useState<CancelledSlotRescueTarget | null>(null);
  const [isRunningAiRescue, setIsRunningAiRescue] = useState<boolean>(false);
  const [aiRescueResult, setAiRescueResult] = useState<LiveRecoveryResult | null>(null);
  const [copiedInviteRank, setCopiedInviteRank] = useState<number | null>(null);

  useEffect(() => {
    if (!dragState) return;
    const stopDrag = () => setDragState(null);
    window.addEventListener("mouseup", stopDrag);
    return () => window.removeEventListener("mouseup", stopDrag);
  }, [dragState]);

  const fetchBoard = useCallback(async (dateStr: string): Promise<void> => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const response = await fetch(
        `/api/admin/live-board?date=${encodeURIComponent(dateStr)}`,
        { cache: "no-store" },
      );
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể tải sơ đồ điều hành.";
        setErrorMsg(msg);
        return;
      }
      setBoard(json as AdminLiveBoardResponseDto);
    } catch {
      setErrorMsg("Mất kết nối máy chủ khi tải sơ đồ điều hành.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  function handleChangeDate(nextDate: string): void {
    setSelectedDate(nextDate);
    setSelectedSlotsByCourt({});
    setActiveBookingId(null);
    setBannerMsg(null);
    setErrorMsg(null);
    void fetchBoard(nextDate);
  }

  // Tìm booking đang mở trên Drawer từ dữ liệu live mới nhất
  const activeBookingContext = useMemo(() => {
    if (!activeBookingId) return null;
    for (const court of board.courts) {
      const found = court.bookings.find((b) => b.bookingId === activeBookingId);
      if (found) return { court, booking: found };
    }
    return null;
  }, [board.courts, activeBookingId]);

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
        return { ...prev, [courtId]: [...current, slotIndex].sort((a, b) => a - b) };
      }
      if (!exists) return prev;
      const filtered = current.filter((idx) => idx !== slotIndex);
      if (filtered.length === 0) {
        const next = { ...prev };
        delete next[courtId];
        return next;
      }
      return { ...prev, [courtId]: filtered };
    });
  }

  function handleEmptySlotMouseDown(
    court: AdminLiveBoardCourtDto,
    slotIndex: number,
  ): void {
    if (court.status !== "ACTIVE") return;
    setActiveBookingId(null);
    setErrorMsg(null);
    setBannerMsg(null);
    const current = selectedSlotsByCourt[court.id] ?? [];
    const nextMode: "select" | "deselect" = current.includes(slotIndex)
      ? "deselect"
      : "select";
    applySlotMode(court.id, slotIndex, nextMode);
    setDragState({ courtId: court.id, mode: nextMode });
  }

  function handleEmptySlotMouseEnter(
    court: AdminLiveBoardCourtDto,
    slotIndex: number,
  ): void {
    if (!dragState || dragState.courtId !== court.id) return;
    const slot = HALF_HOUR_SLOTS[slotIndex];
    if (!slot || findBookingAtSlot(court, slot)) return;
    applySlotMode(court.id, slotIndex, dragState.mode);
  }

  // Các khung giờ trống đã chọn kèm tính giá động 3 khung (Thường / Vàng / Cuối tuần)
  const selectedNewItems = useMemo(() => {
    const items: Array<{
      key: string;
      court: AdminLiveBoardCourtDto;
      startTime: string;
      endTime: string;
      durationHours: number;
      priceVnd: number;
      breakdownLabel: string;
    }> = [];

    for (const court of board.courts) {
      const indices = selectedSlotsByCourt[court.id];
      if (!indices || indices.length === 0) continue;
      for (const range of mergeContiguousIndices(indices)) {
        const startSlot = HALF_HOUR_SLOTS[range.startIndex];
        if (!startSlot) continue;
        const durationMinutes =
          (range.endIndex - range.startIndex + 1) * SLOT_DURATION_MINUTES;
        const endTime = formatMinutesToTime(
          parseTimeToMinutes(startSlot) + durationMinutes,
        );
        const calc = calculateDynamicCourtPrice(
          selectedDate,
          startSlot,
          endTime,
          court,
        );
        items.push({
          key: `${court.id}:${startSlot}-${endTime}`,
          court,
          startTime: startSlot,
          endTime,
          durationHours: durationMinutes / 60,
          priceVnd: calc.totalPriceVnd,
          breakdownLabel: calc.summaryLabel,
        });
      }
    }
    return items;
  }, [board.courts, selectedSlotsByCourt, selectedDate]);

  const totalNewBookingVnd = useMemo(
    () => selectedNewItems.reduce((sum, i) => sum + i.priceVnd, 0),
    [selectedNewItems],
  );

  // Thống kê nhanh trong ngày trên Sơ đồ Điều hành
  const dayStats = useMemo(() => {
    let pending = 0;
    let playing = 0;
    let confirmed = 0;
    let completed = 0;
    for (const c of board.courts) {
      for (const b of c.bookings) {
        if (b.status === "PENDING") pending += 1;
        else if (b.status === "COMPLETED") completed += 1;
        else if (b.checkedInAt) playing += 1;
        else confirmed += 1;
      }
    }
    return { pending, playing, confirmed, completed };
  }, [board.courts]);

  /**
   * Tạo nhanh khách vãng lai (Tên + SĐT) ngay tại quầy lễ tân.
   */
  async function handleCreateWalkIn(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    setIsCreatingWalkIn(true);
    setErrorMsg(null);
    try {
      const response = await fetch("/api/admin/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: walkInName.trim(),
          phone: walkInPhone.trim(),
        }),
      });
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể tạo khách hàng mới.";
        setErrorMsg(msg);
        return;
      }
      const res = json as { message: string; customer: AdminCustomerCrmDto };
      onCustomerCreated(res.customer);
      setSelectedCustomerId(res.customer.id);
      setWalkInName("");
      setWalkInPhone("");
      setShowQuickCustomer(false);
      setBannerMsg(res.message);
    } catch {
      setErrorMsg("Mất kết nối khi tạo khách hàng mới.");
    } finally {
      setIsCreatingWalkIn(false);
    }
  }

  /**
   * Tạo & chốt lịch trực tiếp tại quầy (CONFIRMED ngay).
   */
  async function handleCreateCounterBooking(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    if (selectedNewItems.length === 0 || !selectedCustomerId) return;
    setIsCreatingBooking(true);
    setErrorMsg(null);
    setBannerMsg(null);

    try {
      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: selectedCustomerId,
          bookingType: "SINGLE",
          bookingDate: selectedDate,
          paymentMethod,
          adminMode: true,
          adminInitialPaymentStatus: initialPayStatus,
          items: selectedNewItems.map((i) => ({
            courtId: i.court.id,
            startTime: i.startTime,
            endTime: i.endTime,
          })),
          openForGuests: false,
        }),
      });
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể tạo lịch tại quầy.";
        setErrorMsg(msg);
        return;
      }

      const res = json as { message: string; bookings: Array<{ id: string }> };
      setSelectedSlotsByCourt({});
      setBannerMsg(res.message);
      await fetchBoard(selectedDate);
      if (res.bookings[0]?.id) {
        setActiveBookingId(res.bookings[0].id);
      }
      await onDataMutated();
    } catch {
      setErrorMsg("Mất kết nối khi tạo lịch tại quầy.");
    } finally {
      setIsCreatingBooking(false);
    }
  }

  async function handleCheckInAction(
    bookingId: string,
    action: "CHECK_IN" | "COMPLETE" | "UNDO_CHECK_IN",
  ): Promise<void> {
    setBusyAction(action);
    setErrorMsg(null);
    try {
      const response = await fetch(`/api/admin/bookings/${bookingId}/checkin`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể cập nhật check-in.";
        setErrorMsg(msg);
        return;
      }
      const res = json as { message: string };
      setBannerMsg(res.message);
      await fetchBoard(selectedDate);
      await onDataMutated();
    } catch {
      setErrorMsg("Mất kết nối khi thao tác Check-in.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDrawerReview(
    bookingId: string,
    decision: "APPROVE_PAID" | "APPROVE_DEPOSIT" | "APPROVE_COUNTER" | "REJECT",
  ): Promise<void> {
    setBusyAction(decision);
    setErrorMsg(null);
    try {
      const response = await fetch(`/api/admin/bookings/${bookingId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, applyToGroup: true }),
      });
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể duyệt đơn.";
        setErrorMsg(msg);
        return;
      }
      const res = json as { message: string };
      setBannerMsg(res.message);
      if (decision === "REJECT") {
        setActiveBookingId(null);
      }
      await fetchBoard(selectedDate);
      await onDataMutated();
    } catch {
      setErrorMsg("Mất kết nối khi xử lý duyệt đơn.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAdminCancelBooking(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    if (!activeBookingContext) return;
    const b = activeBookingContext.booking;

    setBusyAction("CANCEL");
    setErrorMsg(null);
    setBannerMsg(null);

    try {
      const response = await fetch(`/api/admin/bookings/${b.bookingId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cancelReason: adminCancelReason.trim(),
          refundPolicy,
          deductReliability: b.status === "CONFIRMED" ? deductReliability : false,
        }),
      });
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể hủy lượt đặt sân này.";
        setErrorMsg(msg);
        return;
      }

      const res = json as {
        message: string;
        bookingId: string;
        wasConfirmed: boolean;
        customerId: string;
        customerName: string;
        courtName: string;
        bookingDate: string;
        startTime: string;
        endTime: string;
        isSuddenCancellation: boolean;
      };

      setBannerMsg(res.message);
      setShowCancelForm(false);
      setActiveBookingId(null);
      setAiRescueResult(null);

      // Nếu là đơn đã chốt sân -> mở ngay gợi ý gọi Luồng AI #2 tìm người lấp trống khung giờ vừa hủy!
      if (res.wasConfirmed) {
        setRescueTarget({
          bookingId: res.bookingId,
          customerId: res.customerId,
          customerName: res.customerName,
          courtName: res.courtName,
          bookingDate: res.bookingDate,
          startTime: res.startTime,
          endTime: res.endTime,
          cancelReason: adminCancelReason.trim(),
          isSuddenCancellation: res.isSuddenCancellation,
        });
      }

      await fetchBoard(selectedDate);
      await onDataMutated();
    } catch {
      setErrorMsg("Mất kết nối máy chủ khi hủy sân.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRunAiSlotRescue(): Promise<void> {
    if (!rescueTarget) return;
    setIsRunningAiRescue(true);
    setErrorMsg(null);
    try {
      const response = await fetch("/api/ai/cancellation-recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          triggerType: "BOOKING_CANCELLED",
          bookingId: rescueTarget.bookingId,
          cancelledByUserId: rescueTarget.customerId,
          cancelReason: rescueTarget.cancelReason,
          isSuddenCancellation: true,
        }),
      });
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể chạy AI tìm người lấp trống lúc này.";
        setErrorMsg(msg);
        return;
      }
      setAiRescueResult(json as LiveRecoveryResult);
    } catch {
      setErrorMsg("Mất kết nối khi gọi AI cứu kèo lấp trống.");
    } finally {
      setIsRunningAiRescue(false);
    }
  }

  async function handleApplyAiRebook(proposal: AiRecoveryProposal): Promise<void> {
    if (!aiRescueResult?.bookingId) return;
    setBusyAction(`rebook-${proposal.rank}`);
    setErrorMsg(null);
    try {
      const response = await fetch("/api/ai/cancellation-recovery/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recoveryAction: proposal.recoveryAction,
          candidateUserId: proposal.candidate.userId,
          bookingId: aiRescueResult.bookingId,
          discountPercent: proposal.suggestedDiscountPercent,
        }),
      });
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể chuyển suất sân cho ứng viên này.";
        setErrorMsg(msg);
        return;
      }
      const res = json as { message: string; newBookingId?: string };
      setBannerMsg(res.message);
      setRescueTarget(null);
      setAiRescueResult(null);
      await fetchBoard(selectedDate);
      if (res.newBookingId) {
        setActiveBookingId(res.newBookingId);
      }
      await onDataMutated();
    } catch {
      setErrorMsg("Lỗi kết nối khi chốt điều phối lấp trống.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDrawerPosAdjust(
    bookingId: string,
    service: ServiceItemDto,
    nextQty: number,
  ): Promise<void> {
    if (nextQty < 0) return;
    setBusyAction(`pos-${service.id}`);
    setErrorMsg(null);
    try {
      const response = await fetch(`/api/bookings/${bookingId}/services`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ serviceItemId: service.id, quantity: nextQty }),
      });
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể cập nhật Cầu/Nước.";
        setErrorMsg(msg);
        return;
      }
      await fetchBoard(selectedDate);
      await onDataMutated();
    } catch {
      setErrorMsg("Mất kết nối khi ghi dịch vụ POS.");
    } finally {
      setBusyAction(null);
    }
  }

  const isSelectedWeekend = isWeekendDateString(selectedDate);

  return (
    <div className="space-y-4 select-none">
      {/* Thanh điều khiển ngày + đếm nhanh trạng thái sân */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => handleChangeDate(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-slate-900"
            />
            {[
              { label: "Hôm nay", offset: 0 },
              { label: "Ngày mai", offset: 1 },
              { label: "Ngày kia", offset: 2 },
            ].map((item) => {
              const target = shiftDate(initialDate, item.offset);
              const active = selectedDate === target;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => handleChangeDate(target)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                    active
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-emerald-50"
                  }`}
                >
                  {item.label} ({formatDateVi(target).slice(0, 5)})
                </button>
              );
            })}
            <span
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                isSelectedWeekend
                  ? "bg-purple-100 text-purple-800"
                  : "bg-slate-100 text-slate-700"
              }`}
            >
              {isSelectedWeekend ? "Áp dụng giá Cuối tuần (T7–CN)" : "Ngày thường (Giờ vàng từ 17:00)"}
            </span>
            {isLoading && (
              <span className="text-xs font-semibold text-emerald-700">Đang đồng bộ...</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
            <span className="rounded-lg border border-amber-300 bg-amber-100 px-2.5 py-1 text-amber-900">
              Chờ duyệt: {dayStats.pending}
            </span>
            <span className="rounded-lg border border-indigo-300 bg-indigo-100 px-2.5 py-1 text-indigo-900">
              Đã chốt: {dayStats.confirmed}
            </span>
            <span className="rounded-lg border border-teal-400 bg-teal-100 px-2.5 py-1 text-teal-900">
              Đang chơi (Check-in): {dayStats.playing}
            </span>
            <span className="rounded-lg border border-emerald-300 bg-emerald-100 px-2.5 py-1 text-emerald-900">
              Hoàn tất: {dayStats.completed}
            </span>
          </div>
        </div>
      </section>

      {bannerMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 select-text">
          {bannerMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700 select-text">
          {errorMsg}
        </div>
      )}

      {/* Khối AI #2 cứu kèo lấp trống ngay trên Sơ đồ Điều hành khi lễ tân vừa hủy sân khách gọi điện */}
      {rescueTarget && (
        <section className="rounded-2xl border-2 border-amber-300 bg-gradient-to-r from-amber-50 via-white to-emerald-50/70 p-4 shadow-sm select-text">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white shadow-xs">
                <Bot className="h-4 w-4" />
              </span>
              <div>
                <p className="text-xs font-extrabold text-amber-950">
                  Suất {rescueTarget.courtName} ({rescueTarget.startTime}–{rescueTarget.endTime} ·{" "}
                  {formatDateVi(rescueTarget.bookingDate)}) vừa trống đột xuất!
                </p>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  Chạy <strong>AI Điều phối lấp trống (#2)</strong> để tìm ngay 3 người chơi rảnh
                  lịch cùng môn, soạn sẵn tin nhắn Zalo kèm ưu đãi giờ chót và chuyển suất 1 chạm.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={isRunningAiRescue}
                onClick={() => void handleRunAiSlotRescue()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-600 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {isRunningAiRescue ? "AI đang tìm khách..." : "Chạy AI tìm người lấp trống"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRescueTarget(null);
                  setAiRescueResult(null);
                }}
                className="rounded-xl border border-slate-300 bg-white p-2 text-slate-500 hover:bg-slate-50"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {aiRescueResult && (
            <div className="mt-4 space-y-3 border-t border-amber-200/70 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <p className="font-semibold text-slate-800">{aiRescueResult.summary}</p>
                <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-700">
                  {aiRescueResult.skillUsed.id} · {aiRescueResult.modelUsed}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {aiRescueResult.proposals.map((prop) => (
                  <div
                    key={`${prop.rank}-${prop.candidate.userId}`}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3 text-xs"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900">
                          #{prop.rank} {prop.candidate.fullName}
                        </span>
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                          {Math.round(prop.suitabilityScore)}/100
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        SĐT: <strong>{prop.candidate.phone ?? "Chưa có"}</strong> · Trình{" "}
                        {prop.candidate.skillLevel.toFixed(1)} · Uy tín{" "}
                        {prop.candidate.reliabilityScore}/100
                      </p>
                      <p className="text-[11px] font-semibold text-emerald-700">
                        Giá đề xuất: {formatVnd(prop.estimatedFeeVnd)}{" "}
                        {prop.suggestedDiscountPercent > 0 &&
                          `(-${prop.suggestedDiscountPercent}%)`}
                      </p>
                      <p className="text-[11px] italic text-slate-600">“{prop.inviteMessageVi}”</p>
                    </div>
                    <div className="mt-2.5 flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(prop.inviteMessageVi);
                          setCopiedInviteRank(prop.rank);
                          setTimeout(() => setCopiedInviteRank(null), 2000);
                        }}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Copy className="h-3 w-3" />
                        {copiedInviteRank === prop.rank ? "Đã copy!" : "Copy Zalo"}
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleApplyAiRebook(prop)}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-600 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        Chuyển suất
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Bố cục chính 2 cột: Lưới Điều hành Sân (8) + Ngăn kéo Check-in/POS/Đặt nhanh (4) */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <section className="xl:col-span-8 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-bold text-slate-900">
              Sơ đồ Điều hành Sân ngày {formatDateVi(selectedDate)}
            </p>
            <span className="text-xs text-slate-500">
              Click <strong>ô đã đặt/chờ duyệt</strong> để Check-in, Duyệt QR &amp; POS · Click{" "}
              <strong>ô trống</strong> để tạo lịch tại quầy
            </span>
          </div>

          <div className="smartcourt-scroll overflow-x-auto">
            <div style={{ width: `${208 + 48 + TIMELINE_WIDTH_PX}px` }}>
              {/* Hàng thước kẻ thời gian 35 mốc */}
              <div className="flex border-b border-slate-200 bg-slate-50">
                <div className="sticky left-0 z-20 flex w-52 shrink-0 items-center border-r border-slate-200 bg-slate-100 px-3 text-xs font-bold uppercase text-slate-600">
                  Sân / Bảng giá
                </div>
                <div className="pl-6 pr-6">
                  <div className="relative h-11" style={{ width: `${TIMELINE_WIDTH_PX}px` }}>
                    {TIMELINE_TICKS.map((tick, idx) => {
                      const isFullHour = tick.endsWith(":00");
                      const isPeakZone = !isSelectedWeekend && tick >= "17:00";
                      return (
                        <div
                          key={tick}
                          style={{ left: `${idx * SLOT_WIDTH_PX}px` }}
                          className="absolute inset-y-0 flex -translate-x-1/2 flex-col items-center justify-end"
                        >
                          {tick === "17:00" && !isSelectedWeekend && (
                            <span className="mb-0.5 rounded bg-amber-100 px-1 text-[8px] font-extrabold text-amber-800">
                              VÀNG
                            </span>
                          )}
                          <span
                            className={`font-mono text-[10px] leading-none ${
                              isPeakZone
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

              {/* Toàn bộ 8 Hàng Sân */}
              {board.courts.map((court) => {
                const selectedSet = new Set(selectedSlotsByCourt[court.id] ?? []);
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
                    <div className="sticky left-0 z-10 flex w-52 shrink-0 items-center gap-2 border-r border-slate-200 bg-white px-2.5 py-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={visual.imageSrc}
                        alt={court.name}
                        className="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-slate-200"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-slate-900 leading-snug">
                          {court.name.split("—")[0]?.trim() || court.name}
                        </p>
                        <p className="mt-0.5 text-[10px] text-slate-500">
                          <strong>{Math.round(court.pricePerHour / 1000)}k</strong> ·{" "}
                          <strong className="text-amber-700">
                            {Math.round(court.peakPricePerHour / 1000)}k
                          </strong>{" "}
                          ·{" "}
                          <strong className="text-purple-700">
                            {Math.round(court.weekendPricePerHour / 1000)}k
                          </strong>
                        </p>
                      </div>
                    </div>

                    <div className="pl-6 pr-6 bg-slate-50/30">
                      <div className="flex" style={{ width: `${TIMELINE_WIDTH_PX}px` }}>
                        {HALF_HOUR_SLOTS.map((slot, slotIdx) => {
                          const booked = findBookingAtSlot(court, slot);
                          const endsOnFullHour = slotIdx % 2 === 1;
                          const cellBorder = `${
                            slotIdx === 0 ? "border-l border-slate-300" : ""
                          } ${
                            endsOnFullHour
                              ? "border-r border-slate-300"
                              : "border-r border-dashed border-slate-200"
                          }`;

                          if (booked) {
                            const prevSlot = HALF_HOUR_SLOTS[slotIdx - 1];
                            const nextSlot = HALF_HOUR_SLOTS[slotIdx + 1];
                            const sameLeft = Boolean(
                              prevSlot &&
                                findBookingAtSlot(court, prevSlot)?.bookingId ===
                                  booked.bookingId,
                            );
                            const sameRight = Boolean(
                              nextSlot &&
                                findBookingAtSlot(court, nextSlot)?.bookingId ===
                                  booked.bookingId,
                            );
                            const isInspecting = activeBookingId === booked.bookingId;
                            const isPending = booked.status === "PENDING";
                            const isCompleted = booked.status === "COMPLETED";
                            const isPlaying = !isPending && !isCompleted && Boolean(booked.checkedInAt);

                            const colorClass = isPending
                              ? "border-amber-500 bg-amber-100 text-amber-950 hover:bg-amber-200"
                              : isCompleted
                                ? "border-emerald-600 bg-emerald-100 text-emerald-900 hover:bg-emerald-200"
                                : isPlaying
                                  ? "border-teal-600 bg-teal-600 text-white hover:bg-teal-700"
                                  : "border-indigo-500 bg-indigo-100 text-indigo-950 hover:bg-indigo-200";

                            const shortName =
                              booked.customerName.trim().split(" ").slice(-1)[0] ?? "Khách";

                            return (
                              <div
                                key={slot}
                                style={{ width: `${SLOT_WIDTH_PX}px` }}
                                className={`shrink-0 py-1 ${sameLeft ? "pl-0" : "pl-1"} ${
                                  sameRight ? "pr-0" : "pr-1"
                                } ${cellBorder}`}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedSlotsByCourt({});
                                    setActiveBookingId(booked.bookingId);
                                    setShowCancelForm(false);
                                    setRefundPolicy(
                                      booked.paidAmountVnd > 0 ? "FORFEIT_DEPOSIT" : "NO_CHARGE",
                                    );
                                    setBannerMsg(null);
                                    setErrorMsg(null);
                                  }}
                                  title={`${booked.customerName} (${booked.startTime}–${booked.endTime}) · ${formatVnd(booked.grandTotalVnd)} — Click để mở Check-in / POS / Duyệt`}
                                  className={`flex h-12 w-full items-center justify-center border-y text-[10px] font-bold transition ${
                                    sameLeft ? "rounded-l-none border-l-0" : "rounded-l-md border-l"
                                  } ${
                                    sameRight
                                      ? "rounded-r-none border-r-0"
                                      : "rounded-r-md border-r"
                                  } ${colorClass} ${
                                    isInspecting ? "ring-2 ring-slate-900 ring-offset-1" : ""
                                  }`}
                                >
                                  {!sameLeft ? (
                                    <span className="truncate px-0.5">
                                      {isPending
                                        ? "⏳"
                                        : isPlaying
                                          ? "▶"
                                          : isCompleted
                                            ? "✓"
                                            : ""}
                                      {shortName}
                                    </span>
                                  ) : booked.serviceTotalVnd > 0 && !sameRight ? (
                                    <span className="text-[9px]">🥤</span>
                                  ) : (
                                    ""
                                  )}
                                </button>
                              </div>
                            );
                          }

                          const isSelected = selectedSet.has(slotIdx);
                          const hasLeft = isSelected && selectedSet.has(slotIdx - 1);
                          const hasRight = isSelected && selectedSet.has(slotIdx + 1);
                          const isPeakSlot =
                            !isSelectedWeekend && slot >= court.peakStartTime;

                          return (
                            <div
                              key={slot}
                              style={{ width: `${SLOT_WIDTH_PX}px` }}
                              className={`shrink-0 ${
                                isSelected
                                  ? `py-1 ${hasLeft ? "pl-0" : "pl-1"} ${
                                      hasRight ? "pr-0" : "pr-1"
                                    }`
                                  : "p-1"
                              } ${cellBorder}`}
                            >
                              <button
                                type="button"
                                disabled={court.status !== "ACTIVE"}
                                onMouseDown={() => handleEmptySlotMouseDown(court, slotIdx)}
                                onMouseEnter={() => handleEmptySlotMouseEnter(court, slotIdx)}
                                title={`${court.name} · Trống ${slot} (${
                                  isSelectedWeekend
                                    ? `Cuối tuần ${Math.round(court.weekendPricePerHour / 1000)}k/h`
                                    : isPeakSlot
                                      ? `Giờ vàng ${Math.round(court.peakPricePerHour / 1000)}k/h`
                                      : `Giờ thường ${Math.round(court.pricePerHour / 1000)}k/h`
                                })`}
                                className={`h-12 w-full text-[11px] font-semibold transition ${
                                  isSelected
                                    ? `${hasLeft ? "rounded-l-none border-l-0" : "rounded-l-md border-l"} ${
                                        hasRight
                                          ? "rounded-r-none border-r-0"
                                          : "rounded-r-md border-r"
                                      } border-y border-emerald-700 bg-emerald-600 text-white`
                                    : isPeakSlot
                                      ? "rounded-md border border-amber-200/80 bg-amber-50/30 hover:border-emerald-400 hover:bg-emerald-50"
                                      : "rounded-md border border-slate-200 bg-white hover:border-emerald-400 hover:bg-emerald-50"
                                }`}
                              >
                                {isSelected && !hasLeft ? "+" : ""}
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

        {/* ==================== NGĂN KÉO ĐIỀU HÀNH BÊN PHẢI ==================== */}
        <aside className="xl:col-span-4 select-text">
          <div className="sticky top-20 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            {activeBookingContext ? (
              /* MODE A: ĐANG XEM 1 LƯỢT SÂN CỤ THỂ -> CHECK-IN / DUYỆT QR / POS / THU TIỀN */
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-slate-500">
                        {activeBookingContext.booking.invoiceCode}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          activeBookingContext.booking.status === "PENDING"
                            ? "bg-amber-100 text-amber-900"
                            : activeBookingContext.booking.status === "COMPLETED"
                              ? "bg-emerald-100 text-emerald-800"
                              : activeBookingContext.booking.checkedInAt
                                ? "bg-teal-600 text-white"
                                : "bg-indigo-100 text-indigo-800"
                        }`}
                      >
                        {activeBookingContext.booking.status === "PENDING"
                          ? "Chờ duyệt"
                          : activeBookingContext.booking.status === "COMPLETED"
                            ? "Đã hoàn tất"
                            : activeBookingContext.booking.checkedInAt
                              ? `Đang chơi (${formatTimeVi(activeBookingContext.booking.checkedInAt)})`
                              : "Chưa Check-in"}
                      </span>
                    </div>
                    <h3 className="mt-1 text-base font-bold text-slate-900">
                      {activeBookingContext.booking.customerName}
                    </h3>
                    <p className="text-xs text-slate-600">
                      {activeBookingContext.booking.customerPhone ? (
                        <a
                          href={`tel:${activeBookingContext.booking.customerPhone}`}
                          className="font-semibold text-emerald-700 hover:underline"
                        >
                          📞 {activeBookingContext.booking.customerPhone}
                        </a>
                      ) : (
                        "Chưa có SĐT"
                      )}{" "}
                      · {activeBookingContext.court.name.split("—")[0]?.trim()} (
                      <strong>
                        {activeBookingContext.booking.startTime}–
                        {activeBookingContext.booking.endTime}
                      </strong>
                      )
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveBookingId(null)}
                    className="rounded-lg px-2 py-1 text-xs font-bold text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    ✕
                  </button>
                </div>

                {/* Nếu đơn đang PENDING -> Hiện ảnh biên lai & nút duyệt ngay tại lưới */}
                {activeBookingContext.booking.status === "PENDING" && (
                  <div className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs">
                    <p className="font-bold text-amber-950">
                      ⏳ Đơn đang chờ Chủ sân duyệt ({activeBookingContext.booking.paymentMethod})
                    </p>
                    {activeBookingContext.booking.paymentProofNote && (
                      <p className="text-amber-900">
                        Ghi chú: <em>{activeBookingContext.booking.paymentProofNote}</em>
                      </p>
                    )}
                    {activeBookingContext.booking.paymentProofImage && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={activeBookingContext.booking.paymentProofImage}
                        alt="Biên lai VietQR"
                        onClick={() =>
                          setZoomedProof(activeBookingContext.booking.paymentProofImage)
                        }
                        className="max-h-36 w-full cursor-pointer rounded-lg border border-amber-200 bg-white object-contain"
                      />
                    )}
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          void handleDrawerReview(
                            activeBookingContext.booking.bookingId,
                            "APPROVE_PAID",
                          )
                        }
                        className="rounded-lg bg-emerald-600 px-2.5 py-2 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        ✓ Duyệt thu 100%
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          void handleDrawerReview(
                            activeBookingContext.booking.bookingId,
                            "APPROVE_DEPOSIT",
                          )
                        }
                        className="rounded-lg bg-teal-600 px-2.5 py-2 text-[11px] font-bold text-white hover:bg-teal-700 disabled:opacity-50"
                      >
                        ✓ Duyệt cọc 50%
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          void handleDrawerReview(
                            activeBookingContext.booking.bookingId,
                            "APPROVE_COUNTER",
                          )
                        }
                        className="rounded-lg border border-sky-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-sky-900 hover:bg-sky-50"
                      >
                        ✓ Chốt thu tại sân
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          void handleDrawerReview(
                            activeBookingContext.booking.bookingId,
                            "REJECT",
                          )
                        }
                        className="rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-600 hover:text-white"
                      >
                        ✕ Từ chối &amp; Nhả
                      </button>
                    </div>
                  </div>
                )}

                {/* Nút Check-in nhận sân & Hoàn tất buổi chơi */}
                {activeBookingContext.booking.status === "CONFIRMED" && (
                  <div className="grid grid-cols-2 gap-2">
                    {!activeBookingContext.booking.checkedInAt ? (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          void handleCheckInAction(
                            activeBookingContext.booking.bookingId,
                            "CHECK_IN",
                          )
                        }
                        className="col-span-2 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-teal-700 disabled:opacity-50"
                      >
                        ▶ Check-in nhận sân (Bắt đầu chơi)
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() =>
                            void handleCheckInAction(
                              activeBookingContext.booking.bookingId,
                              "COMPLETE",
                            )
                          }
                          className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          ✓ Hoàn tất buổi chơi
                        </button>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() =>
                            void handleCheckInAction(
                              activeBookingContext.booking.bookingId,
                              "UNDO_CHECK_IN",
                            )
                          }
                          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Hủy check-in
                        </button>
                      </>
                    )}
                  </div>
                )}

                {/* POS Gọi Cầu / Nước nhanh ngay tại sân */}
                {activeBookingContext.booking.status !== "PENDING" && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                        Gọi nhanh Cầu / Nước vào sân này
                      </p>
                      {onOpenMenuConfig && (
                        <button
                          type="button"
                          onClick={onOpenMenuConfig}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:underline"
                        >
                          <Plus className="h-3 w-3" />
                          Quản lý Menu
                        </button>
                      )}
                    </div>
                    <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                      {services.map((svc) => {
                        const line = activeBookingContext.booking.serviceItems.find(
                          (x) => x.serviceItemId === svc.id,
                        );
                        const qty = line?.quantity ?? 0;
                        const isBusy = busyAction === `pos-${svc.id}`;
                        return (
                          <div
                            key={svc.id}
                            className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-xs ${
                              qty > 0
                                ? "border-sky-300 bg-sky-50/70"
                                : "border-slate-200 bg-white"
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-slate-900">
                                {svc.name}
                              </p>
                              <p className="text-[10px] text-slate-500">
                                {Math.round(svc.unitPrice / 1000)}k/{svc.unit}
                              </p>
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={qty === 0 || isBusy}
                                onClick={() =>
                                  void handleDrawerPosAdjust(
                                    activeBookingContext.booking.bookingId,
                                    svc,
                                    qty - 1,
                                  )
                                }
                                className="flex h-6 w-6 items-center justify-center rounded border border-slate-300 bg-white font-bold text-slate-700 disabled:opacity-40"
                              >
                                −
                              </button>
                              <span className="w-6 text-center font-mono text-xs font-bold">
                                {isBusy ? "…" : qty}
                              </span>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleDrawerPosAdjust(
                                    activeBookingContext.booking.bookingId,
                                    svc,
                                    qty + 1,
                                  )
                                }
                                className="flex h-6 w-6 items-center justify-center rounded bg-emerald-600 font-bold text-white"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Tổng kết Bill & nút thu nốt / In Bill */}
                <div className="space-y-1.5 rounded-xl bg-slate-900 p-3.5 text-xs text-white">
                  <div className="flex justify-between text-slate-300">
                    <span>Tiền sân:</span>
                    <span>{formatVnd(activeBookingContext.booking.courtTotalVnd)}</span>
                  </div>
                  <div className="flex justify-between text-sky-300">
                    <span>Cầu / Nước (POS):</span>
                    <span>{formatVnd(activeBookingContext.booking.serviceTotalVnd)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-300">
                    <span>Đã thu / Đã cọc:</span>
                    <span>− {formatVnd(activeBookingContext.booking.paidAmountVnd)}</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-700 pt-1.5 text-sm font-bold">
                    <span>CÒN PHẢI THU:</span>
                    <span className="text-emerald-400">
                      {formatVnd(activeBookingContext.booking.remainingAmountVnd)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {activeBookingContext.booking.paymentStatus !== "PAID" &&
                    activeBookingContext.booking.status !== "PENDING" && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          void handleDrawerReview(
                            activeBookingContext.booking.bookingId,
                            "APPROVE_PAID",
                          )
                        }
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Thu đủ tiền
                      </button>
                    )}
                  <Link
                    href={`/invoice/${activeBookingContext.booking.bookingId}`}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-700 ${
                      activeBookingContext.booking.paymentStatus === "PAID" ||
                      activeBookingContext.booking.status === "PENDING"
                        ? "col-span-2"
                        : ""
                    }`}
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Mở &amp; In Bill
                  </Link>
                </div>

                {/* Hủy sân khẩn cấp khi khách gọi điện báo hủy (ngay cả khi đã chốt / đã đặt cọc) */}
                {(activeBookingContext.booking.status === "CONFIRMED" ||
                  activeBookingContext.booking.status === "PENDING") && (
                  <div className="border-t border-slate-100 pt-3">
                    {!showCancelForm ? (
                      <button
                        type="button"
                        onClick={() => {
                          setShowCancelForm(true);
                          setRefundPolicy(
                            activeBookingContext.booking.paidAmountVnd > 0
                              ? "FORFEIT_DEPOSIT"
                              : "NO_CHARGE",
                          );
                        }}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-600 hover:text-white"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Hủy sân (Khách gọi điện báo hủy)
                      </button>
                    ) : (
                      <form
                        onSubmit={handleAdminCancelBooking}
                        className="space-y-3 rounded-xl border-2 border-rose-200 bg-rose-50/50 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <p className="font-extrabold text-rose-900">
                            Xác nhận Hủy sân &amp; Xử lý tiền cọc
                          </p>
                          <button
                            type="button"
                            onClick={() => setShowCancelForm(false)}
                            className="text-slate-500 hover:text-slate-800"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-slate-700">
                            Chính sách tiền cọc / đã thu (
                            {formatVnd(activeBookingContext.booking.paidAmountVnd)})
                          </label>
                          <div className="space-y-1.5">
                            {(
                              [
                                {
                                  id: "FORFEIT_DEPOSIT",
                                  label: "Giữ cọc (Hủy sát giờ)",
                                  desc: "Giữ nguyên số tiền đã thu/cọc theo quy định sân",
                                },
                                {
                                  id: "REFUND_CUSTOMER",
                                  label: "Hoàn tiền / Bảo lưu cọc",
                                  desc: "Đưa số tiền đã thu về 0đ (hoàn hoặc đổi buổi)",
                                },
                                {
                                  id: "NO_CHARGE",
                                  label: "Hủy miễn phí",
                                  desc: "Áp dụng cho đơn chưa thu tiền / hủy sớm",
                                },
                              ] as const
                            ).map((opt) => (
                              <label
                                key={opt.id}
                                className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 transition ${
                                  refundPolicy === opt.id
                                    ? "border-rose-400 bg-white shadow-2xs"
                                    : "border-slate-200 bg-white/60 hover:bg-white"
                                }`}
                              >
                                <input
                                  type="radio"
                                  name="refundPolicy"
                                  checked={refundPolicy === opt.id}
                                  onChange={() => setRefundPolicy(opt.id)}
                                  className="mt-0.5 accent-rose-600"
                                />
                                <span>
                                  <strong className="block text-slate-900">{opt.label}</strong>
                                  <span className="text-[10px] text-slate-500">{opt.desc}</span>
                                </span>
                              </label>
                            ))}
                          </div>
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-slate-700">
                            Lý do hủy sân
                          </label>
                          <input
                            type="text"
                            required
                            minLength={3}
                            value={adminCancelReason}
                            onChange={(e) => setAdminCancelReason(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                          />
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {ADMIN_CANCEL_QUICK_REASONS.map((r) => (
                              <button
                                key={r}
                                type="button"
                                onClick={() => setAdminCancelReason(r)}
                                className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] text-slate-600 hover:border-rose-300 hover:text-rose-700"
                              >
                                {r}
                              </button>
                            ))}
                          </div>
                        </div>

                        {activeBookingContext.booking.status === "CONFIRMED" && (
                          <label className="flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-slate-700">
                            <input
                              type="checkbox"
                              checked={deductReliability}
                              onChange={(e) => setDeductReliability(e.target.checked)}
                              className="h-3.5 w-3.5 accent-rose-600"
                            />
                            Trừ 10 điểm uy tín của khách (hủy sát giờ)
                          </label>
                        )}

                        <button
                          type="submit"
                          disabled={busyAction !== null}
                          className="w-full rounded-xl bg-rose-600 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-rose-700 disabled:opacity-50"
                        >
                          {busyAction === "CANCEL"
                            ? "Đang hủy & nhả ô sân..."
                            : "Xác nhận Hủy sân & Nhả khung giờ trống"}
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </div>
            ) : selectedNewItems.length > 0 ? (
              /* MODE B: ĐANG CHỌN Ô TRỐNG -> ĐẶT NHANH TẠI QUẦY + TẠO NHANH KHÁCH VÃNG LAI */
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <h3 className="text-sm font-bold text-slate-900">
                    Tạo lịch nhanh tại quầy ({selectedNewItems.length} khung)
                  </h3>
                  <button
                    type="button"
                    onClick={() => setSelectedSlotsByCourt({})}
                    className="text-xs font-semibold text-rose-600 hover:underline"
                  >
                    Bỏ chọn
                  </button>
                </div>

                {/* Chọn khách hàng hoặc tạo nhanh khách vãng lai bằng Tên + SĐT */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700">Khách hàng</label>
                    <button
                      type="button"
                      onClick={() => setShowQuickCustomer((prev) => !prev)}
                      className="text-[11px] font-bold text-emerald-700 hover:underline"
                    >
                      {showQuickCustomer ? "Đóng form" : "+ Khách mới (Tên + SĐT)"}
                    </button>
                  </div>

                  {showQuickCustomer ? (
                    <form
                      onSubmit={handleCreateWalkIn}
                      className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs"
                    >
                      <p className="font-bold text-emerald-900">
                        Tạo nhanh khách vãng lai / gọi điện
                      </p>
                      <input
                        type="text"
                        required
                        value={walkInName}
                        onChange={(e) => setWalkInName(e.target.value)}
                        placeholder="Họ tên (VD: Anh Hùng - Đội Cầu Giấy)"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      />
                      <input
                        type="tel"
                        required
                        value={walkInPhone}
                        onChange={(e) => setWalkInPhone(e.target.value)}
                        placeholder="Số điện thoại (VD: 0912345678)"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      />
                      <button
                        type="submit"
                        disabled={isCreatingWalkIn}
                        className="w-full rounded-lg bg-emerald-600 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {isCreatingWalkIn ? "Đang lưu..." : "Lưu & Chọn khách này"}
                      </button>
                    </form>
                  ) : (
                    <select
                      value={selectedCustomerId}
                      onChange={(e) => setSelectedCustomerId(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900"
                    >
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.fullName} {c.phone ? `— ${c.phone}` : ""}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Danh sách khung giờ kèm phân tách giá Giờ thường / Giờ vàng */}
                <form onSubmit={handleCreateCounterBooking} className="space-y-3">
                  <div className="max-h-36 space-y-1.5 overflow-y-auto text-xs">
                    {selectedNewItems.map((item) => (
                      <div
                        key={item.key}
                        className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2"
                      >
                        <div className="flex justify-between font-bold text-slate-900">
                          <span>{item.court.name.split("—")[0]?.trim()}</span>
                          <span>{formatVnd(item.priceVnd)}</span>
                        </div>
                        <p className="text-[11px] text-slate-600">
                          {item.startTime}–{item.endTime} ·{" "}
                          <span className="font-semibold text-amber-800">
                            {item.breakdownLabel}
                          </span>
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Chọn hình thức thu tiền hộ khách */}
                  <div className="space-y-1.5">
                    <p className="text-xs font-bold text-slate-700">Hình thức thu tiền</p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {ADMIN_PAYMENT_METHODS.map((pm) => (
                        <button
                          key={pm.value}
                          type="button"
                          onClick={() => {
                            setPaymentMethod(pm.value);
                            if (pm.value === "PAY_AT_COUNTER") setInitialPayStatus("UNPAID");
                            else if (pm.value === "VIETQR_DEPOSIT_50")
                              setInitialPayStatus("DEPOSITED");
                            else setInitialPayStatus("PAID");
                          }}
                          className={`rounded-lg border px-2 py-1.5 text-xs font-bold ${
                            paymentMethod === pm.value
                              ? "border-emerald-600 bg-emerald-600 text-white"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          {pm.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 pt-1">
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
                          onClick={() => setInitialPayStatus(st.val)}
                          className={`rounded-lg border py-1 text-[11px] font-semibold ${
                            initialPayStatus === st.val
                              ? "border-slate-900 bg-slate-900 text-white"
                              : "border-slate-200 bg-slate-50 text-slate-600"
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded-xl bg-slate-900 px-3.5 py-2.5 text-white">
                    <span className="text-xs text-slate-300">Tổng tiền sân:</span>
                    <strong className="text-base font-extrabold text-emerald-400">
                      {formatVnd(totalNewBookingVnd)}
                    </strong>
                  </div>

                  <button
                    type="submit"
                    disabled={isCreatingBooking || !selectedCustomerId}
                    className="w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {isCreatingBooking
                      ? "Đang chốt lịch..."
                      : "✓ Tạo & Chốt sân ngay tại quầy"}
                  </button>
                </form>
              </div>
            ) : (
              /* MODE C: HƯỚNG DẪN NHANH KHI CHƯA CLICK Ô NÀO */
              <div className="py-8 text-center text-xs text-slate-600">
                <p className="text-2xl">🏸</p>
                <p className="mt-2 text-sm font-bold text-slate-900">
                  Màn hình Điều hành Lễ tân
                </p>
                <p className="mt-1.5 leading-relaxed">
                  • <strong>Click vào 1 ô đã đặt / chờ duyệt</strong> trên lưới để{" "}
                  <strong>Check-in nhận sân</strong>, duyệt biên lai QR, bấm <strong>+ Cầu/Nước</strong>{" "}
                  hoặc In Bill ngay.
                  <br />• <strong>Click / kéo trên ô trống</strong> để đặt sân hộ khách vãng lai
                  và chốt ngay tại quầy.
                </p>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Modal phóng to ảnh chuyển khoản */}
      {zoomedProof && (
        <div
          onClick={() => setZoomedProof(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] max-w-xl rounded-2xl bg-white p-3"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={zoomedProof}
              alt="Ảnh biên lai phóng to"
              className="max-h-[80vh] w-full rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
