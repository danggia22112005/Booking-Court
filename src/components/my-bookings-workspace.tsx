"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import type {
  AiRecoveryProposal,
  MyBookingItemDto,
  MyBookingsResponseDto,
  MyJoinedMatchItemDto,
} from "@/schemas/cancellation.schema";
import type { ToolCallTrace } from "@/schemas/matchmaking.schema";

export interface MyBookingsPlayerOption {
  id: string;
  fullName: string;
  skillLevel: number;
  reliabilityScore: number;
  bookedCount: number;
  joinedCount: number;
}

interface RecoveryApiResponse {
  skillUsed: {
    id: string;
    name: string;
    filePath: string;
  };
  modelUsed: string;
  toolsCalled: ToolCallTrace[];
  triggerType: "BOOKING_CANCELLED" | "PARTICIPANT_WITHDREW";
  bookingId: string | null;
  matchRequestId: string | null;
  requiresUserConfirmation: true;
  status: "SUCCESS" | "NO_CANDIDATE_FOUND";
  summary: string;
  proposals: AiRecoveryProposal[];
}

interface ApplySuccessResult {
  message: string;
  candidateName: string;
  newBookingId?: string;
  participantId?: string;
}

interface CancelModalTarget {
  type: "BOOKING" | "MATCH";
  id: string;
  title: string;
  subtitle: string;
  isPending?: boolean;
}

interface MyBookingsWorkspaceProps {
  players: MyBookingsPlayerOption[];
  initialData: MyBookingsResponseDto;
  lockedToLoggedInCustomer?: boolean;
}

const QUICK_CANCEL_REASONS = [
  "Có việc họp đột xuất tại công ty không thể ra sân kịp",
  "Bị căng cơ nhẹ nên xin phép nghỉ buổi hôm nay",
  "Kẹt xe / mưa lớn không kịp di chuyển ra sân",
] as const;

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)} VNĐ`;
}

function formatDateVi(dateStr: string): string {
  const [yyyy, mm, dd] = dateStr.split("-");
  if (!yyyy || !mm || !dd) return dateStr;
  return `${dd}/${mm}/${yyyy}`;
}

function getReliabilityColor(score: number): string {
  if (score >= 90) return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (score >= 70) return "bg-sky-50 text-sky-700 border-sky-200";
  return "bg-rose-50 text-rose-700 border-rose-200";
}

function getScoreBadgeClasses(score: number): string {
  if (score >= 85) return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (score >= 70) return "bg-sky-50 text-sky-700 border-sky-200";
  return "bg-amber-50 text-amber-700 border-amber-200";
}

export function MyBookingsWorkspace({
  players,
  initialData,
  lockedToLoggedInCustomer = false,
}: MyBookingsWorkspaceProps) {
  const [selectedUserId, setSelectedUserId] = useState<string>(initialData.user.id);
  const [data, setData] = useState<MyBookingsResponseDto>(initialData);
  const [isLoadingData, setIsLoadingData] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<"BOOKINGS" | "MATCHES">("BOOKINGS");

  // Trạng thái hộp xác nhận hủy sân / rút kèo
  const [cancelTarget, setCancelTarget] = useState<CancelModalTarget | null>(null);
  const [cancelReason, setCancelReason] = useState<string>(QUICK_CANCEL_REASONS[0]);
  const [simulateSudden, setSimulateSudden] = useState<boolean>(true);
  const [isCancelling, setIsCancelling] = useState<boolean>(false);
  const [cancelBanner, setCancelBanner] = useState<{
    message: string;
    isSudden: boolean;
    reliabilityDelta: number;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Trạng thái Luồng AI #2: Điều phối lấp trống / Tìm người thế chỗ
  const [isRunningRecovery, setIsRunningRecovery] = useState<boolean>(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoveryResult, setRecoveryResult] = useState<RecoveryApiResponse | null>(null);
  const [copiedRank, setCopiedRank] = useState<number | null>(null);

  // Trạng thái nút xác nhận Human-in-the-loop trên thẻ đề xuất AI #2
  const [applyingRank, setApplyingRank] = useState<number | null>(null);
  const [appliedSuccess, setAppliedSuccess] = useState<{
    rank: number;
    result: ApplySuccessResult;
  } | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);

  // Trạng thái gửi đánh giá 5 sao cho lượt đặt sân (chống spam 1 lần/đơn)
  const [reviewBookingId, setReviewBookingId] = useState<string | null>(null);
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewComment, setReviewComment] = useState<string>("");
  const [isSubmittingReview, setIsSubmittingReview] = useState<boolean>(false);
  const [reviewFeedback, setReviewFeedback] = useState<string | null>(null);

  /**
   * Tải lại toàn bộ dữ liệu lịch sân, kèo vãng lai và điểm uy tín mới nhất từ Neon.
   */
  const refreshMyBookings = useCallback(async (userId: string): Promise<void> => {
    setIsLoadingData(true);
    setLoadError(null);
    try {
      const response = await fetch(
        `/api/my-bookings?userId=${encodeURIComponent(userId)}`,
        { cache: "no-store" },
      );
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể tải danh sách lịch cá nhân.";
        setLoadError(msg);
        return;
      }
      setData(json as MyBookingsResponseDto);
    } catch {
      setLoadError("Lỗi kết nối máy chủ khi tải lịch cá nhân.");
    } finally {
      setIsLoadingData(false);
    }
  }, []);

  function handleSwitchPlayer(nextUserId: string): void {
    setSelectedUserId(nextUserId);
    setCancelTarget(null);
    setCancelBanner(null);
    setActionError(null);
    setRecoveryResult(null);
    setRecoveryError(null);
    setAppliedSuccess(null);
    setApplyError(null);
    void refreshMyBookings(nextUserId);
  }

  /**
   * Gọi POST /api/ai/cancellation-recovery (READ-ONLY) để AI tìm tối đa 3 ứng viên lấp trống / thế chỗ.
   */
  async function triggerAiRecovery(params: {
    triggerType: "BOOKING_CANCELLED" | "PARTICIPANT_WITHDREW";
    bookingId?: string;
    matchRequestId?: string;
    cancelledByUserId: string;
    cancelReason: string;
    isSuddenCancellation: boolean;
  }): Promise<void> {
    setIsRunningRecovery(true);
    setRecoveryError(null);
    setRecoveryResult(null);
    setAppliedSuccess(null);
    setApplyError(null);

    try {
      const response = await fetch("/api/ai/cancellation-recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });

      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "AI điều phối lấp trống đang bận. Bạn có thể bấm thử lại.";
        setRecoveryError(msg);
        return;
      }

      setRecoveryResult(json as RecoveryApiResponse);
    } catch {
      setRecoveryError("Mất kết nối khi gọi AI điều phối lấp trống.");
    } finally {
      setIsRunningRecovery(false);
    }
  }

  /**
   * Xử lý xác nhận hủy sân (Booking) hoặc rút khỏi kèo vãng lai (MatchParticipant),
   * sau đó tự động gọi Luồng AI #2 tìm người lấp trống / thế chỗ!
   */
  async function handleSubmitCancel(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!cancelTarget) return;

    setIsCancelling(true);
    setActionError(null);
    setCancelBanner(null);

    try {
      const endpoint =
        cancelTarget.type === "BOOKING"
          ? "/api/bookings/cancel"
          : "/api/matches/withdraw";

      const payload =
        cancelTarget.type === "BOOKING"
          ? {
              bookingId: cancelTarget.id,
              userId: selectedUserId,
              cancelReason: cancelReason.trim(),
              simulateSudden: cancelTarget.isPending ? false : simulateSudden,
            }
          : {
              matchRequestId: cancelTarget.id,
              userId: selectedUserId,
              cancelReason: cancelReason.trim(),
              simulateSudden,
            };

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json: unknown = await response.json();

      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể thực hiện thao tác hủy lúc này.";
        setActionError(msg);
        return;
      }

      const resObj = json as {
        message: string;
        isSuddenCancellation: boolean;
        reliabilityDelta: number;
      };

      const targetSnapshot = cancelTarget;
      const reasonSnapshot = cancelReason.trim();

      setCancelTarget(null);
      setCancelBanner({
        message: resObj.message,
        isSudden: resObj.isSuddenCancellation,
        reliabilityDelta: resObj.reliabilityDelta,
      });

      await refreshMyBookings(selectedUserId);

      // Chỉ kích hoạt Luồng AI #2 với đơn ĐÃ CHỐT SÂN hoặc rút khỏi kèo (hủy đơn giữ chỗ PENDING chỉ nhả sân)
      if (!targetSnapshot.isPending) {
        await triggerAiRecovery({
          triggerType:
            targetSnapshot.type === "BOOKING"
              ? "BOOKING_CANCELLED"
              : "PARTICIPANT_WITHDREW",
          bookingId: targetSnapshot.type === "BOOKING" ? targetSnapshot.id : undefined,
          matchRequestId: targetSnapshot.type === "MATCH" ? targetSnapshot.id : undefined,
          cancelledByUserId: selectedUserId,
          cancelReason: reasonSnapshot,
          isSuddenCancellation: resObj.isSuddenCancellation,
        });
      }
    } catch {
      setActionError("Mất kết nối khi gửi yêu cầu hủy.");
    } finally {
      setIsCancelling(false);
    }
  }

  /**
   * Bước Human-in-the-loop: Bấm xác nhận điều phối lấp trống sân hoặc ghi danh người thế chỗ vào Neon.
   */
  async function handleApplyRecovery(proposal: AiRecoveryProposal): Promise<void> {
    if (!recoveryResult) return;

    setApplyingRank(proposal.rank);
    setApplyError(null);

    try {
      const response = await fetch("/api/ai/cancellation-recovery/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recoveryAction: proposal.recoveryAction,
          candidateUserId: proposal.candidate.userId,
          bookingId: recoveryResult.bookingId,
          matchRequestId: recoveryResult.matchRequestId,
          discountPercent: proposal.suggestedDiscountPercent,
        }),
      });

      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể xác nhận điều phối.";
        setApplyError(msg);
        return;
      }

      setAppliedSuccess({
        rank: proposal.rank,
        result: json as ApplySuccessResult,
      });

      await refreshMyBookings(selectedUserId);
    } catch {
      setApplyError("Lỗi kết nối khi xác nhận điều phối trên Neon.");
    } finally {
      setApplyingRank(null);
    }
  }

  async function handleCopyInvite(rank: number, text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRank(rank);
      setTimeout(() => setCopiedRank((prev) => (prev === rank ? null : prev)), 2000);
    } catch {
      // Bỏ qua nếu trình duyệt chặn quyền clipboard
    }
  }

  /**
   * Gửi đánh giá 5 sao cho lượt đặt sân qua POST /api/reviews.
   */
  async function handleSubmitReview(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!reviewBookingId) return;

    setIsSubmittingReview(true);
    setActionError(null);
    setReviewFeedback(null);

    try {
      const response = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: reviewBookingId,
          userId: selectedUserId,
          rating: reviewRating,
          comment: reviewComment.trim(),
        }),
      });

      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể gửi đánh giá lúc này.";
        setActionError(msg);
        return;
      }

      setReviewFeedback("Cảm ơn bạn đã gửi đánh giá 5 sao! Đánh giá đã được lưu trên Neon.");
      setReviewBookingId(null);
      setReviewComment("");
      setReviewRating(5);
      await refreshMyBookings(selectedUserId);
    } catch {
      setActionError("Mất kết nối khi gửi đánh giá.");
    } finally {
      setIsSubmittingReview(false);
    }
  }

  const confirmedBookingsCount = data.myBookedCourts.filter(
    (b) => b.status === "CONFIRMED",
  ).length;

  return (
    <div className="smartcourt-canvas min-h-screen">
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        {/* Khối thông tin cá nhân & điểm uy tín */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 border border-amber-200">
                Quản lý lịch &amp; Luồng AI #2: Điều phối hủy kèo đột xuất
              </span>
              <h1 className="mt-2 text-xl font-bold text-slate-900 sm:text-2xl">
                Lịch sân &amp; Kèo vãng lai của tôi
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Xem lại các lượt sân đã đặt, kèo vãng lai đã đăng ký. Khi hủy sát giờ (&lt; 6
                tiếng), hệ thống tự động gọi AI Agent tìm người lấp trống / thế chỗ phút chót theo
                nguyên tắc <strong className="text-slate-800">Human-in-the-loop</strong>.
              </p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              {lockedToLoggedInCustomer ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2 text-xs">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                    Tài khoản đang đăng nhập
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-slate-900">
                    {data.user.fullName}
                  </p>
                </div>
              ) : (
                <div className="sm:w-72">
                  <label
                    htmlFor="my-bookings-user"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500"
                  >
                    Đang xem tài khoản (Demo)
                  </label>
                  <select
                    id="my-bookings-user"
                    value={selectedUserId}
                    onChange={(e) => handleSwitchPlayer(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800 focus:border-emerald-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  >
                    {players.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName} ({p.bookedCount} sân · {p.joinedCount} kèo VL)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div
                className={`rounded-xl border px-4 py-2 text-center ${getReliabilityColor(
                  data.user.reliabilityScore,
                )}`}
              >
                <p className="text-[10px] font-semibold uppercase tracking-wide">Điểm uy tín</p>
                <p className="text-lg font-bold leading-tight">
                  {data.user.reliabilityScore}
                  <span className="text-xs font-medium">/100</span>
                </p>
              </div>
            </div>
          </div>

          {/* Thanh chuyển tab Sân đã đặt / Kèo vãng lai đã tham gia */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab("BOOKINGS")}
                className={`rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
                  activeTab === "BOOKINGS"
                    ? "bg-slate-900 text-white shadow-xs"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                Sân tôi đã đặt ({data.myBookedCourts.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("MATCHES")}
                className={`rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
                  activeTab === "MATCHES"
                    ? "bg-slate-900 text-white shadow-xs"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                Kèo vãng lai đã tham gia ({data.myJoinedMatches.length})
              </button>
            </div>

            <div className="flex items-center gap-3 text-xs text-slate-500">
              <span>
                Đang giữ lịch: <strong className="text-slate-800">{confirmedBookingsCount}</strong>
              </span>
              <span>
                Trình độ:{" "}
                <strong className="text-emerald-700">{data.user.skillLevel.toFixed(1)}</strong>
              </span>
              {isLoadingData && (
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
                  Đang đồng bộ...
                </span>
              )}
            </div>
          </div>
        </section>

        {loadError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {loadError}
          </div>
        )}

        {actionError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {actionError}
          </div>
        )}

        {reviewFeedback && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
            {reviewFeedback}
          </div>
        )}

        {/* Thông báo kết quả vừa hủy sân / rút kèo */}
        {cancelBanner && (
          <section
            className={`rounded-2xl border p-4 text-sm ${
              cancelBanner.isSudden
                ? "border-amber-300 bg-amber-50 text-amber-950"
                : "border-emerald-200 bg-emerald-50 text-emerald-900"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{cancelBanner.message}</p>
              {cancelBanner.reliabilityDelta < 0 && (
                <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-700">
                  {cancelBanner.reliabilityDelta} điểm uy tín
                </span>
              )}
            </div>
          </section>
        )}

        {/* Hộp xác nhận hủy sân / rút khỏi kèo (hiện ngay phía trên khi bấm Hủy) */}
        {cancelTarget && (
          <section className="rounded-2xl border-2 border-rose-300 bg-white p-5 shadow-md">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <span className="inline-block rounded-md bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                  {cancelTarget.type === "BOOKING"
                    ? "Xác nhận hủy lịch đặt sân"
                    : "Xác nhận rút khỏi kèo vãng lai"}
                </span>
                <h2 className="mt-1 text-base font-bold text-slate-900">
                  {cancelTarget.title}
                </h2>
                <p className="text-xs text-slate-500">{cancelTarget.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100"
              >
                Đóng ✕
              </button>
            </div>

            <form onSubmit={handleSubmitCancel} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="cancel-reason-input"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Lý do hủy / rút kèo
                </label>
                <input
                  id="cancel-reason-input"
                  type="text"
                  required
                  minLength={3}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {QUICK_CANCEL_REASONS.map((reason) => (
                    <button
                      key={reason}
                      type="button"
                      onClick={() => setCancelReason(reason)}
                      className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
                    >
                      {reason}
                    </button>
                  ))}
                </div>
              </div>

              {!cancelTarget.isPending && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950">
                  <input
                    type="checkbox"
                    checked={simulateSudden}
                    onChange={(e) => setSimulateSudden(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-amber-400 accent-amber-600"
                  />
                  <span>
                    <strong className="font-semibold">
                      Mô phỏng hủy đột xuất sát giờ (&lt; 6 tiếng)
                    </strong>{" "}
                    — Bật tùy chọn này khi demo đồ án để trải nghiệm ngay cơ chế trừ điểm uy tín và
                    đề xuất ưu đãi giờ chót từ AI Agent ngay cả với lịch ngày mai.
                  </span>
                </label>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCancelTarget(null)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Giữ lại lịch
                </button>
                <button
                  type="submit"
                  disabled={isCancelling}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-rose-700 disabled:bg-rose-400"
                >
                  {isCancelling ? (
                    <>
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                      {cancelTarget.isPending
                        ? "Đang hủy giữ chỗ..."
                        : "Đang hủy & gọi AI cứu kèo..."}
                    </>
                  ) : cancelTarget.isPending ? (
                    "Xác nhận hủy giữ chỗ & Nhả sân"
                  ) : (
                    "Xác nhận hủy & Chạy AI điều phối lấp trống"
                  )}
                </button>
              </div>
            </form>
          </section>
        )}

        {/* Khu vực Luồng AI #2: Điều phối lấp trống & Tìm người thế chỗ */}
        {isRunningRecovery && (
          <section className="rounded-2xl border border-amber-300 bg-amber-50/80 p-5">
            <div className="flex items-center gap-3">
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-amber-600 border-t-transparent" />
              <div>
                <p className="text-sm font-bold text-amber-950">
                  AI Agent đang kích hoạt Skill{" "}
                  <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">
                    xu-ly-huy-keo-dot-xuat
                  </code>
                </p>
                <p className="text-xs text-amber-800">
                  Đang gọi Function Calling (`queryReplacementCandidates`) tìm người chơi rảnh hoàn
                  toàn, hợp trình độ và uy tín cao trên Neon để lấp trống...
                </p>
              </div>
            </div>
          </section>
        )}

        {recoveryError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            <strong className="font-semibold">Lỗi AI điều phối:</strong> {recoveryError}
          </div>
        )}

        {recoveryResult && !isRunningRecovery && (
          <section className="space-y-4 rounded-2xl border-2 border-emerald-300 bg-white p-5 shadow-sm">
            {/* Bảng minh bạch AI Agent #2 */}
            <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-bold uppercase tracking-wide text-emerald-700">
                  Luồng AI #2 · Điều phối lấp trống lịch &amp; Cứu kèo phút chót
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800">
                    Skill: {recoveryResult.skillUsed.name} (
                    <code className="font-mono">{recoveryResult.skillUsed.id}</code>)
                  </span>
                  <span className="rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 font-mono text-slate-700">
                    {recoveryResult.skillUsed.filePath}
                  </span>
                  <span className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-mono text-indigo-700">
                    Model: {recoveryResult.modelUsed}
                  </span>
                </div>
              </div>

              <span className="inline-flex w-fit items-center rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                Human-in-the-loop · Chờ xác nhận điều phối
              </span>
            </div>

            {/* Nhật ký gọi Tool */}
            {recoveryResult.toolsCalled.length > 0 && (
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {recoveryResult.toolsCalled.map((tool, index) => (
                  <div
                    key={`${tool.toolName}-${index}`}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <code className="font-mono font-semibold text-emerald-700">
                        {index + 1}. {tool.toolName}()
                      </code>
                      <span className="rounded bg-white px-2 py-0.5 font-semibold text-slate-700">
                        {tool.resultCount} kết quả
                      </span>
                    </div>
                    <p className="mt-1 text-slate-600">{tool.summary}</p>
                  </div>
                ))}
              </div>
            )}

            <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3.5 text-sm font-medium text-slate-800">
              {recoveryResult.summary}
            </div>

            {applyError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                {applyError}
              </div>
            )}

            {appliedSuccess && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3.5 text-xs text-emerald-900">
                <p className="font-bold text-emerald-800">
                  Đã xác nhận điều phối thành công trên Neon!
                </p>
                <p className="mt-1">{appliedSuccess.result.message}</p>
              </div>
            )}

            {/* 3 Thẻ đề xuất ứng viên lấp trống / thế chỗ */}
            {recoveryResult.proposals.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                {recoveryResult.proposals.map((proposal) => {
                  const isApplying = applyingRank === proposal.rank;
                  const isApplied = appliedSuccess?.rank === proposal.rank;
                  const isRebook = proposal.recoveryAction === "REBOOK_SLOT_FOR_PLAYER";

                  return (
                    <article
                      key={`${proposal.rank}-${proposal.candidate.userId}`}
                      className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/40 p-4"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="inline-block rounded bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">
                              Ứng viên #{proposal.rank}
                            </span>
                            <h3 className="mt-1.5 text-sm font-bold text-slate-900">
                              {proposal.candidate.fullName}
                            </h3>
                            <p className="text-xs text-slate-500">
                              SĐT: {proposal.candidate.phone ?? "Chưa cập nhật"}
                            </p>
                          </div>

                          <div
                            className={`rounded-xl border px-2.5 py-1 text-center ${getScoreBadgeClasses(
                              proposal.suitabilityScore,
                            )}`}
                          >
                            <div className="text-base font-bold leading-none">
                              {Math.round(proposal.suitabilityScore)}
                              <span className="text-[11px] font-medium">/100</span>
                            </div>
                            <div className="mt-0.5 text-[9px] font-semibold uppercase">
                              Phù hợp
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                          <span className="rounded-md bg-white px-2 py-0.5 font-semibold text-slate-700 ring-1 ring-slate-200">
                            Trình {proposal.candidate.skillLevel.toFixed(1)}
                          </span>
                          <span className="rounded-md bg-white px-2 py-0.5 font-semibold text-emerald-700 ring-1 ring-emerald-200">
                            Uy tín {proposal.candidate.reliabilityScore}/100
                          </span>
                          {proposal.candidate.preferredDistrict && (
                            <span className="rounded-md bg-white px-2 py-0.5 text-slate-600 ring-1 ring-slate-200">
                              {proposal.candidate.preferredDistrict}
                            </span>
                          )}
                        </div>

                        <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600">
                              {isRebook ? "Giá chuyển suất sân:" : "Phí vãng lai:"}
                            </span>
                            <strong className="text-emerald-700">
                              {formatVnd(proposal.estimatedFeeVnd)}
                            </strong>
                          </div>
                          {proposal.suggestedDiscountPercent > 0 && (
                            <p className="mt-1 text-[11px] font-semibold text-amber-700">
                              Đã áp dụng đề xuất ưu đãi giờ chót -{proposal.suggestedDiscountPercent}%
                            </p>
                          )}
                        </div>

                        <p className="text-xs leading-relaxed text-slate-700">
                          <strong className="text-slate-900">Lý do AI chọn: </strong>
                          {proposal.reason}
                        </p>

                        {/* Mẫu tin nhắn mời tiếng Việt soạn sẵn */}
                        <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3 text-xs">
                          <div className="mb-1 flex items-center justify-between gap-2">
                            <span className="font-semibold text-sky-900">
                              Tin nhắn mời soạn sẵn:
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyInvite(proposal.rank, proposal.inviteMessageVi)
                              }
                              className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-sky-700 ring-1 ring-sky-200 hover:bg-sky-100"
                            >
                              {copiedRank === proposal.rank ? "Đã copy ✓" : "Copy tin nhắn"}
                            </button>
                          </div>
                          <p className="italic leading-relaxed text-slate-700">
                            “{proposal.inviteMessageVi}”
                          </p>
                        </div>

                        {proposal.warnings.length > 0 && (
                          <ul className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                            {proposal.warnings.map((w, idx) => (
                              <li key={idx}>• {w}</li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div className="mt-4 border-t border-slate-200 pt-3">
                        {isApplied ? (
                          <div className="rounded-xl bg-emerald-100 px-3 py-2 text-center text-xs font-bold text-emerald-800">
                            Đã xác nhận điều phối ✓
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={
                              isApplying ||
                              applyingRank !== null ||
                              appliedSuccess !== null
                            }
                            onClick={() => handleApplyRecovery(proposal)}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                          >
                            {isApplying ? (
                              <>
                                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                                Đang ghi lên Neon...
                              </>
                            ) : isRebook ? (
                              "Xác nhận chuyển suất sân này"
                            ) : (
                              "Xác nhận ghi danh thế chỗ"
                            )}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-slate-500">
                Hiện không có ứng viên nào trống lịch phù hợp trong khung giờ này.
              </p>
            )}
          </section>
        )}

        {/* Nội dung Tab 1: Sân tôi đã đặt */}
        {activeTab === "BOOKINGS" && (
          <section className="space-y-3">
            {data.myBookedCourts.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
                <p className="text-base font-semibold text-slate-800">
                  {data.user.fullName} chưa đặt lượt sân nào
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  Hãy chuyển sang trang Đặt sân để chọn khung giờ trên sơ đồ 8 sân hoặc đổi tài
                  khoản Demo ở góc trên.
                </p>
                <Link
                  href="/booking"
                  className="mt-4 inline-flex rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Đi tới Đặt sân →
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {data.myBookedCourts.map((booking: MyBookingItemDto) => {
                  const isCancelled = booking.status === "CANCELLED";
                  const isPending = booking.status === "PENDING";
                  const isCompleted = booking.status === "COMPLETED";

                  return (
                    <article
                      key={booking.id}
                      className={`flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-xs ${
                        isCancelled
                          ? "border-slate-200 opacity-80"
                          : isPending
                            ? "border-amber-300 bg-amber-50/20"
                            : "border-slate-200 hover:border-emerald-300"
                      }`}
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                                  booking.court.sportType === "PICKLEBALL"
                                    ? "bg-teal-50 text-teal-700"
                                    : "bg-indigo-50 text-indigo-700"
                                }`}
                              >
                                {booking.court.sportType === "PICKLEBALL"
                                  ? "Pickleball"
                                  : "Cầu lông"}
                              </span>
                              <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                                {booking.bookingType === "RECURRING"
                                  ? "Lịch cố định"
                                  : "Đặt ngày lẻ"}
                              </span>
                            </div>
                            <h3 className="mt-1.5 text-base font-bold text-slate-900">
                              {booking.court.name}
                            </h3>
                          </div>

                          <span
                            className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                              isCancelled
                                ? "bg-rose-100 text-rose-700"
                                : isPending
                                  ? "bg-amber-100 text-amber-900"
                                  : isCompleted
                                    ? "bg-sky-100 text-sky-800"
                                    : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            {isCancelled
                              ? "Đã hủy"
                              : isPending
                                ? booking.paymentStatus === "PENDING_APPROVAL"
                                  ? "Chờ Chủ sân duyệt"
                                  : "Đang giữ chỗ"
                                : isCompleted
                                  ? "Hoàn thành"
                                  : "Đã chốt sân"}
                          </span>
                        </div>

                        <div className="rounded-xl bg-slate-50 p-3 text-xs space-y-1 text-slate-700">
                          <p>
                            Ngày &amp; Giờ:{" "}
                            <strong className="text-slate-900">
                              {formatDateVi(booking.bookingDate)} · {booking.startTime} –{" "}
                              {booking.endTime}
                            </strong>
                          </p>
                          <p>
                            Tiền sân:{" "}
                            <strong>{formatVnd(booking.totalPrice)}</strong>
                            {booking.serviceTotal > 0 && (
                              <span className="text-sky-700 font-semibold">
                                {" "}
                                + Cầu/Nước: {formatVnd(booking.serviceTotal)}
                              </span>
                            )}
                          </p>
                          <p>
                            Tổng Bill:{" "}
                            <strong className="text-emerald-700">
                              {formatVnd(booking.totalPrice + booking.serviceTotal)}
                            </strong>{" "}
                            ·{" "}
                            <span className="font-semibold text-slate-600">
                              {booking.paymentStatus === "PAID"
                                ? "Đã thanh toán đủ"
                                : booking.paymentStatus === "DEPOSITED"
                                  ? `Đã cọc ${formatVnd(booking.paidAmount)}`
                                  : booking.paymentStatus === "PENDING_APPROVAL"
                                    ? "Đã gửi minh chứng QR"
                                    : booking.paymentStatus === "REJECTED"
                                      ? "Bị từ chối"
                                      : "Chưa thanh toán"}
                            </span>
                          </p>
                          {booking.cancelReason && (
                            <p className="text-rose-700">
                              Lý do hủy: <em>{booking.cancelReason}</em>
                            </p>
                          )}
                        </div>

                        {booking.matchRequest && (
                          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-xs text-amber-950">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold">
                                Kèo tuyển vãng lai ({booking.matchRequest.status})
                              </span>
                              <span className="font-semibold">
                                {booking.matchRequest.currentPlayers}/
                                {booking.matchRequest.maxPlayers} người ·{" "}
                                {formatVnd(booking.matchRequest.feePerPlayer)}/người
                              </span>
                            </div>
                            <p className="mt-1 text-[11px] text-amber-900">
                              Trình {booking.matchRequest.levelMin.toFixed(1)}–
                              {booking.matchRequest.levelMax.toFixed(1)} · Thành viên:{" "}
                              {booking.matchRequest.participantNames.join(", ")}
                            </p>
                          </div>
                        )}
                      </div>

                      {/* Form đánh giá 5 sao nội tuyến nếu người dùng đang mở đánh giá cho đơn này */}
                      {reviewBookingId === booking.id && (
                        <form
                          onSubmit={handleSubmitReview}
                          className="mt-3 space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-amber-900">
                              Đánh giá chất lượng sân:
                            </span>
                            <div className="flex gap-1">
                              {[1, 2, 3, 4, 5].map((star) => (
                                <button
                                  key={star}
                                  type="button"
                                  onClick={() => setReviewRating(star)}
                                  className={`text-base ${
                                    star <= reviewRating
                                      ? "text-amber-500"
                                      : "text-slate-300"
                                  }`}
                                >
                                  ★
                                </button>
                              ))}
                            </div>
                          </div>
                          <input
                            type="text"
                            required
                            minLength={3}
                            value={reviewComment}
                            onChange={(e) => setReviewComment(e.target.value)}
                            placeholder="Nhận xét về mặt sân, ánh sáng, phục vụ quầy..."
                            className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setReviewBookingId(null)}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-600"
                            >
                              Hủy
                            </button>
                            <button
                              type="submit"
                              disabled={isSubmittingReview}
                              className="rounded-lg bg-amber-600 px-3 py-1 font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                            >
                              {isSubmittingReview ? "Đang gửi..." : "Gửi đánh giá"}
                            </button>
                          </div>
                        </form>
                      )}

                      <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                        {!isCancelled ? (
                          <>
                            <Link
                              href={`/invoice/${booking.id}`}
                              className={`rounded-xl px-3 py-2 text-xs font-semibold text-white transition ${
                                isPending && booking.paymentStatus === "UNPAID"
                                  ? "bg-amber-500 hover:bg-amber-600"
                                  : "bg-slate-900 hover:bg-slate-700"
                              }`}
                            >
                              {isPending && booking.paymentStatus === "UNPAID"
                                ? "Quét VietQR & Gửi minh chứng →"
                                : "🖨️ Bill & VietQR"}
                            </Link>
                            {!isPending && !booking.hasReview ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setReviewBookingId(booking.id);
                                  setReviewRating(5);
                                  setReviewComment("");
                                }}
                                className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
                              >
                                ★ Đánh giá
                              </button>
                            ) : booking.hasReview ? (
                              <span className="rounded-xl bg-slate-100 px-2.5 py-2 text-[11px] font-semibold text-slate-500">
                                Đã đánh giá ✓
                              </span>
                            ) : null}
                            {!isCompleted && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCancelTarget({
                                    type: "BOOKING",
                                    id: booking.id,
                                    title: booking.court.name,
                                    subtitle: `${formatDateVi(booking.bookingDate)} · ${booking.startTime} – ${booking.endTime} (${formatVnd(booking.totalPrice)})`,
                                    isPending,
                                  });
                                  setActionError(null);
                                }}
                                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-600 hover:text-white"
                              >
                                {isPending ? "Hủy giữ chỗ" : "Hủy sân (AI lấp trống)"}
                              </button>
                            )}
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={isRunningRecovery}
                            onClick={() =>
                              void triggerAiRecovery({
                                triggerType: "BOOKING_CANCELLED",
                                bookingId: booking.id,
                                cancelledByUserId: selectedUserId,
                                cancelReason:
                                  booking.cancelReason ?? "Hủy đột xuất cần lấp trống",
                                isSuddenCancellation: true,
                              })
                            }
                            className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-600 hover:text-white disabled:opacity-50"
                          >
                            Gọi AI tìm người lấp trống suất này
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Nội dung Tab 2: Kèo vãng lai tôi đã tham gia */}
        {activeTab === "MATCHES" && (
          <section className="space-y-3">
            {data.myJoinedMatches.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
                <p className="text-base font-semibold text-slate-800">
                  {data.user.fullName} chưa đăng ký tham gia kèo vãng lai nào
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  Hãy sang trang Tìm vãng lai AI để chốt kèo phù hợp hoặc đổi sang tài khoản có sẵn
                  kèo vãng lai (VD: Đặng Quốc Huy, Đỗ Ngọc Mai, Lý Hồng Quân).
                </p>
                <Link
                  href="/matchmaking"
                  className="mt-4 inline-flex rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Đi tới Tìm vãng lai AI →
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {data.myJoinedMatches.map((match: MyJoinedMatchItemDto) => {
                  const canWithdraw =
                    match.status === "OPEN" || match.status === "MATCHED";

                  return (
                    <article
                      key={match.participantId}
                      className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs hover:border-emerald-300"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span
                              className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                                match.sportType === "PICKLEBALL"
                                  ? "bg-teal-50 text-teal-700"
                                  : "bg-indigo-50 text-indigo-700"
                              }`}
                            >
                              {match.sportType === "PICKLEBALL"
                                ? "Pickleball"
                                : "Cầu lông"}
                            </span>
                            <h3 className="mt-1.5 text-base font-bold text-slate-900">
                              {match.court.name}
                            </h3>
                            <p className="text-xs text-slate-500">
                              Chủ kèo: {match.creatorName} (Trình {match.creatorSkill.toFixed(1)})
                            </p>
                          </div>

                          <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                            {match.status}
                          </span>
                        </div>

                        <div className="rounded-xl bg-slate-50 p-3 text-xs space-y-1 text-slate-700">
                          <p>
                            Ngày &amp; Giờ:{" "}
                            <strong className="text-slate-900">
                              {formatDateVi(match.preferredDate)} · {match.startTime} –{" "}
                              {match.endTime}
                            </strong>
                          </p>
                          <p>
                            Sĩ số:{" "}
                            <strong>
                              {match.currentPlayers}/{match.maxPlayers}
                            </strong>{" "}
                            · Trình tuyển:{" "}
                            <strong>
                              {match.levelMin.toFixed(1)}–{match.levelMax.toFixed(1)}
                            </strong>
                          </p>
                          <p>
                            Phí vãng lai:{" "}
                            <strong className="text-emerald-700">
                              {formatVnd(match.feePerPlayer)}/người
                            </strong>
                          </p>
                          {match.note && (
                            <p className="pt-1 italic text-slate-500">“{match.note}”</p>
                          )}
                        </div>
                      </div>

                      <div className="mt-4 flex justify-end border-t border-slate-100 pt-3">
                        {canWithdraw && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelTarget({
                                type: "MATCH",
                                id: match.matchRequestId,
                                title: `Kèo vãng lai — ${match.court.name}`,
                                subtitle: `Chủ kèo ${match.creatorName} · ${formatDateVi(match.preferredDate)} (${match.startTime} – ${match.endTime})`,
                              });
                              setActionError(null);
                            }}
                            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-600 hover:text-white"
                          >
                            Rút khỏi kèo (AI tìm người thế chỗ)
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
