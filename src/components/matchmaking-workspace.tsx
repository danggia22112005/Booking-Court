"use client";

import Link from "next/link";
import { useState } from "react";
import type {
  MatchmakingApiResponse,
  MatchmakingProposal,
} from "@/schemas/matchmaking.schema";

export interface DemoPlayerOption {
  id: string;
  fullName: string;
  preferredSport: "BADMINTON" | "PICKLEBALL" | "BOTH";
  skillLevel: number;
  preferredDistrict: string | null;
  reliabilityScore: number;
}

interface ConfirmSuccessPayload {
  actionType: "JOIN_MATCH" | "CREATE_BOOKING_AND_MATCH";
  participantId: string;
  joinedAt: string;
  message: string;
  booking: {
    id: string;
    bookingDate: string;
    startTime: string;
    endTime: string;
    totalPrice: number;
    status: string;
    court: {
      id: string;
      name: string;
      district: string;
      address: string;
    };
  } | null;
  matchRequest: {
    id: string;
    status: string;
    currentPlayers: number;
    maxPlayers: number;
    feePerPlayer: number;
    preferredDate: string;
    startTime: string;
    endTime: string;
    district: string;
  };
}

interface MatchmakingWorkspaceProps {
  players: DemoPlayerOption[];
  initialUserId?: string;
  defaultDate: string;
  stats: {
    openMatchCount: number;
    activeCourtCount: number;
    playerCount: number;
  };
}

const DISTRICTS = ["", "Cầu Giấy", "Thanh Xuân", "Đống Đa", "Tây Hồ", "Hai Bà Trưng"];

const QUICK_PROMPTS = [
  {
    label: "Pickleball tối mai (trình 3.0)",
    sportType: "PICKLEBALL" as const,
    skillLevel: 3.0,
    startTime: "19:00",
    endTime: "21:00",
    district: "Cầu Giấy",
    message:
      "Tối mai mình muốn tìm kèo vãng lai Pickleball khung 19:00-21:00, trình độ khoảng 3.0, phí dưới 100k.",
  },
  {
    label: "Cầu lông phong trào tối mai (trình 2.5)",
    sportType: "BADMINTON" as const,
    skillLevel: 2.5,
    startTime: "18:00",
    endTime: "20:00",
    district: "Cầu Giấy",
    message:
      "Tìm kèo vãng lai cầu lông phong trào nhẹ nhàng trình độ tầm 2.5 buổi tối.",
  },
  {
    label: "Pickleball người mới hôm nay (trình 1.8)",
    sportType: "PICKLEBALL" as const,
    skillLevel: 1.8,
    startTime: "19:30",
    endTime: "21:30",
    district: "Cầu Giấy",
    message:
      "Mình mới chơi Pickleball trình 1.8, tìm nhóm vãng lai thân thiện giao lưu cùng trình.",
  },
];

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)} VNĐ`;
}

function formatDateVi(dateStr: string): string {
  const [yyyy, mm, dd] = dateStr.split("-");
  if (!yyyy || !mm || !dd) return dateStr;
  return `${dd}/${mm}/${yyyy}`;
}

function describeSkillLevel(level: number): string {
  if (level < 2.0) return "Mới tập chơi";
  if (level < 2.8) return "Phong trào cơ bản";
  if (level < 3.5) return "Trung bình khá";
  if (level < 4.2) return "Khá / Đánh giải phong trào";
  return "Bán chuyên";
}

function getScoreBadgeClasses(score: number): string {
  if (score >= 85) {
    return "bg-emerald-50 text-emerald-700 border-emerald-200";
  }
  if (score >= 70) {
    return "bg-sky-50 text-sky-700 border-sky-200";
  }
  return "bg-amber-50 text-amber-700 border-amber-200";
}

export function MatchmakingWorkspace({
  players,
  initialUserId,
  defaultDate,
  stats,
}: MatchmakingWorkspaceProps) {
  const initialPlayer =
    (initialUserId ? players.find((p) => p.id === initialUserId) : undefined) ??
    players.find((p) => p.skillLevel === 3.0 && p.preferredDistrict === "Cầu Giấy") ??
    players[0];

  const [selectedUserId, setSelectedUserId] = useState<string>(initialPlayer?.id ?? "");
  const [sportType, setSportType] = useState<"PICKLEBALL" | "BADMINTON">("PICKLEBALL");
  const [skillLevel, setSkillLevel] = useState<number>(initialPlayer?.skillLevel ?? 3.0);
  const [preferredDate, setPreferredDate] = useState<string>(defaultDate);
  const [startTime, setStartTime] = useState<string>("19:00");
  const [endTime, setEndTime] = useState<string>("21:00");
  const [district, setDistrict] = useState<string>(initialPlayer?.preferredDistrict ?? "Cầu Giấy");
  const [message, setMessage] = useState<string>("");

  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<MatchmakingApiResponse | null>(null);

  const [confirmingRank, setConfirmingRank] = useState<number | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmedMap, setConfirmedMap] = useState<Record<number, ConfirmSuccessPayload>>({});

  const activePlayer = players.find((p) => p.id === selectedUserId) ?? null;

  function handlePlayerChange(nextUserId: string): void {
    setSelectedUserId(nextUserId);
    const chosen = players.find((p) => p.id === nextUserId);
    if (chosen) {
      setSkillLevel(chosen.skillLevel);
      if (chosen.preferredDistrict) {
        setDistrict(chosen.preferredDistrict);
      }
      if (chosen.preferredSport === "BADMINTON" || chosen.preferredSport === "PICKLEBALL") {
        setSportType(chosen.preferredSport);
      }
    }
  }

  function applyQuickPrompt(preset: (typeof QUICK_PROMPTS)[number]): void {
    setSportType(preset.sportType);
    setSkillLevel(preset.skillLevel);
    setPreferredDate(defaultDate);
    setStartTime(preset.startTime);
    setEndTime(preset.endTime);
    setDistrict(preset.district);
    setMessage(preset.message);
  }

  async function handleSearchSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setIsSearching(true);
    setSearchError(null);
    setConfirmError(null);
    setConfirmedMap({});

    try {
      const response = await fetch("/api/ai/matchmaking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: selectedUserId || undefined,
          sportType,
          skillLevel,
          preferredDate: preferredDate || undefined,
          startTime: startTime || undefined,
          endTime: endTime || undefined,
          district: district || undefined,
          message: message.trim() || undefined,
        }),
      });

      const data: unknown = await response.json();

      if (!response.ok) {
        const errMsg =
          typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
            ? data.error
            : "Không thể tìm kèo vãng lai với AI Agent. Vui lòng thử lại.";
        setSearchError(errMsg);
        setAiResult(null);
        return;
      }

      setAiResult(data as MatchmakingApiResponse);
    } catch {
      setSearchError("Lỗi kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại.");
      setAiResult(null);
    } finally {
      setIsSearching(false);
    }
  }

  /**
   * Human-in-the-loop: Bấm "Xác nhận chốt kèo" -> đăng ký vào MatchParticipant qua POST /api/bookings/confirm.
   */
  async function handleConfirmProposal(proposal: MatchmakingProposal): Promise<void> {
    if (!selectedUserId) {
      setConfirmError("Vui lòng chọn tài khoản người chơi trước khi xác nhận chốt kèo.");
      return;
    }

    setConfirmingRank(proposal.rank);
    setConfirmError(null);

    try {
      const { actionType, payload } = proposal.proposedAction;
      const response = await fetch("/api/bookings/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actionType,
          userId: selectedUserId,
          matchRequestId: payload.matchRequestId,
          courtId: payload.courtId,
          sportType: payload.sportType,
          bookingDate: payload.bookingDate,
          startTime: payload.startTime,
          endTime: payload.endTime,
          district: payload.district,
          levelMin: payload.levelMin,
          levelMax: payload.levelMax,
          feePerPlayer: payload.feePerPlayer,
        }),
      });

      const data: unknown = await response.json();

      if (!response.ok) {
        const errMsg =
          typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
            ? data.error
            : "Không thể xác nhận đăng ký vãng lai. Vui lòng thử lại.";
        setConfirmError(errMsg);
        return;
      }

      setConfirmedMap((prev) => ({
        ...prev,
        [proposal.rank]: data as ConfirmSuccessPayload,
      }));
    } catch {
      setConfirmError("Mất kết nối khi xác nhận chốt kèo. Vui lòng thử lại.");
    } finally {
      setConfirmingRank(null);
    }
  }

  return (
    <div className="smartcourt-canvas min-h-screen">
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        {/* Form nhập nhanh nhu cầu tìm vãng lai */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="mb-5 flex flex-col gap-3 border-b border-slate-100 pb-5 md:flex-row md:items-end md:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                  AI Agent Tìm Vãng Lai · {stats.openMatchCount} kèo đang tuyển
                </span>
                <Link
                  href="/booking"
                  className="text-xs font-semibold text-sky-700 hover:text-sky-800 hover:underline"
                >
                  Hoặc tự đặt sân trên sơ đồ 8 sân →
                </Link>
              </div>
              <h1 className="mt-2 text-xl font-bold text-slate-900 sm:text-2xl">
                Tìm kèo vãng lai đúng trình độ bằng AI
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                AI tra cứu các kèo vãng lai gắn trực tiếp với lịch sân thật trên Neon, chấm điểm độ
                lệch trình độ và chỉ ghi nhận vào danh sách{" "}
                <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs text-slate-800">
                  MatchParticipant
                </code>{" "}
                sau khi bạn bấm <strong className="text-slate-800">Xác nhận chốt kèo</strong>.
              </p>
            </div>

            <div className="w-full md:w-72">
              <label
                htmlFor="demo-player"
                className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500"
              >
                Tài khoản người chơi (Demo)
              </label>
              <select
                id="demo-player"
                value={selectedUserId}
                onChange={(e) => handlePlayerChange(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800 focus:border-emerald-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              >
                {players.map((player) => (
                  <option key={player.id} value={player.id}>
                    {player.fullName} — Trình {player.skillLevel.toFixed(1)} (Uy tín{" "}
                    {player.reliabilityScore})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <form onSubmit={handleSearchSubmit} className="space-y-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
              <div className="md:col-span-4">
                <label className="mb-1.5 block text-sm font-semibold text-slate-700">
                  Môn thể thao
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSportType("PICKLEBALL")}
                    className={`rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${
                      sportType === "PICKLEBALL"
                        ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    Pickleball
                  </button>
                  <button
                    type="button"
                    onClick={() => setSportType("BADMINTON")}
                    className={`rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${
                      sportType === "BADMINTON"
                        ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    Cầu lông
                  </button>
                </div>
              </div>

              <div className="md:col-span-8">
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="skill-range"
                    className="text-sm font-semibold text-slate-700"
                  >
                    Trình độ của bạn (thang 1.0 – 5.0)
                  </label>
                  <span className="rounded-lg bg-emerald-50 px-2.5 py-0.5 text-sm font-bold text-emerald-700">
                    {skillLevel.toFixed(1)} · {describeSkillLevel(skillLevel)}
                  </span>
                </div>
                <input
                  id="skill-range"
                  type="range"
                  min={1.0}
                  max={5.0}
                  step={0.1}
                  value={skillLevel}
                  onChange={(e) => setSkillLevel(Number(e.target.value))}
                  className="h-2.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-emerald-600"
                />
                <div className="mt-1 flex justify-between text-[11px] text-slate-400">
                  <span>1.0 Mới chơi</span>
                  <span>2.5 Cơ bản</span>
                  <span>3.5 Trung bình khá</span>
                  <span>5.0 Bán chuyên</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor="preferred-date"
                  className="mb-1.5 block text-sm font-semibold text-slate-700"
                >
                  Ngày chơi
                </label>
                <input
                  id="preferred-date"
                  type="date"
                  value={preferredDate}
                  onChange={(e) => setPreferredDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="start-time"
                  className="mb-1.5 block text-sm font-semibold text-slate-700"
                >
                  Giờ bắt đầu
                </label>
                <input
                  id="start-time"
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="end-time"
                  className="mb-1.5 block text-sm font-semibold text-slate-700"
                >
                  Giờ kết thúc
                </label>
                <input
                  id="end-time"
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="district"
                  className="mb-1.5 block text-sm font-semibold text-slate-700"
                >
                  Khu vực ưu tiên
                </label>
                <select
                  id="district"
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                >
                  {DISTRICTS.map((item) => (
                    <option key={item || "all"} value={item}>
                      {item || "Tất cả khu vực"}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="free-text"
                className="mb-1.5 block text-sm font-semibold text-slate-700"
              >
                Mô tả tự do cho AI (tùy chọn)
              </label>
              <textarea
                id="free-text"
                rows={2}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="VD: Mình muốn tìm kèo vãng lai Pickleball trong nhà tối mai, đánh vui vẻ phí dưới 100k/người..."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-500">Thử nhanh:</span>
                {QUICK_PROMPTS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => applyQuickPrompt(preset)}
                    className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col items-start justify-between gap-3 pt-1 sm:flex-row sm:items-center">
              <p className="text-xs text-slate-500">
                Đang tìm kèo cho:{" "}
                <span className="font-semibold text-slate-700">
                  {activePlayer?.fullName ?? "Chưa chọn người chơi"}
                </span>
              </p>

              <button
                type="submit"
                disabled={isSearching}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-emerald-400 sm:w-auto"
              >
                {isSearching ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    AI đang tra cứu Neon &amp; chấm điểm kèo...
                  </>
                ) : (
                  "Tìm kèo vãng lai với AI"
                )}
              </button>
            </div>
          </form>
        </section>

        {searchError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            <strong className="font-semibold">Không thể tìm kèo:</strong> {searchError}
          </div>
        )}

        {confirmError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            <strong className="font-semibold">Không thể chốt kèo:</strong> {confirmError}
          </div>
        )}

        {isSearching && (
          <section className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5">
            <div className="flex items-center gap-3">
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
              <div>
                <p className="text-sm font-semibold text-emerald-900">
                  AI Agent đang kích hoạt Skill{" "}
                  <code className="rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-xs">
                    ghep-keo-thong-minh
                  </code>
                </p>
                <p className="text-xs text-emerald-700">
                  Đang gọi Function Calling (`queryMatchRequests`, `queryFreeCourts`) đọc các kèo
                  tuyển vãng lai thực tế từ Neon...
                </p>
              </div>
            </div>
          </section>
        )}

        {aiResult && !isSearching && (
          <div className="space-y-6">
            {/* Bảng minh bạch hoạt động AI */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">
                    Minh bạch thực thi AI Agent
                  </h2>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800">
                      Skill: {aiResult.skillUsed.name} (
                      <code className="font-mono">{aiResult.skillUsed.id}</code>)
                    </span>
                    <span className="rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 font-mono text-slate-700">
                      {aiResult.skillUsed.filePath}
                    </span>
                    <span className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-mono text-indigo-700">
                      Model: {aiResult.modelUsed}
                    </span>
                  </div>
                </div>

                <span className="inline-flex w-fit items-center rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                  Chờ người dùng xác nhận (chưa ghi DB)
                </span>
              </div>

              <div className="mt-4">
                <p className="mb-2 text-xs font-semibold text-slate-600">
                  Các công cụ truy vấn Neon đã được AI gọi ({aiResult.toolsCalled.length} lượt):
                </p>
                {aiResult.toolsCalled.length === 0 ? (
                  <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                    AI chưa cần gọi công cụ truy vấn.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    {aiResult.toolsCalled.map((tool, index) => (
                      <div
                        key={`${tool.toolName}-${index}`}
                        className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <code className="font-mono font-semibold text-emerald-700">
                            {index + 1}. {tool.toolName}()
                          </code>
                          <span className="rounded-md bg-white px-2 py-0.5 font-semibold text-slate-700 shadow-xs">
                            {tool.resultCount} kết quả
                          </span>
                        </div>
                        <p className="mt-1 text-slate-600">{tool.summary}</p>
                        <p className="mt-1 truncate font-mono text-[11px] text-slate-400">
                          Tham số: {JSON.stringify(tool.args)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50/50 p-3.5 text-sm text-slate-800">
                <p className="font-medium">{aiResult.summary}</p>
                {aiResult.followUpQuestion && (
                  <p className="mt-1.5 text-xs font-semibold text-emerald-800">
                    Gợi ý bổ sung: {aiResult.followUpQuestion}
                  </p>
                )}
              </div>
            </section>

            {/* Lưới tối đa 3 thẻ đề xuất */}
            {aiResult.proposals.length > 0 ? (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold text-slate-900">
                    Kèo vãng lai đề xuất tốt nhất ({aiResult.proposals.length}/3)
                  </h2>
                  <span className="text-xs text-slate-500">
                    Xếp hạng theo điểm tương thích giảm dần
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                  {aiResult.proposals.map((proposal) => {
                    const confirmed = confirmedMap[proposal.rank];
                    const isConfirming = confirmingRank === proposal.rank;
                    const isExistingMatch = proposal.optionType === "JOIN_EXISTING_MATCH";

                    return (
                      <article
                        key={`${proposal.rank}-${proposal.matchRequestId ?? proposal.court?.courtId ?? "opt"}`}
                        className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-emerald-300 hover:shadow-md"
                      >
                        <div className="space-y-4">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="inline-block rounded-md bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">
                                Đề xuất #{proposal.rank}
                              </span>
                              <p className="mt-1.5 text-xs font-semibold uppercase tracking-wide text-emerald-700">
                                {isExistingMatch
                                  ? "Đăng ký vãng lai (Sân đã chốt)"
                                  : "Đặt sân trống & Mở kèo mới"}
                              </p>
                            </div>

                            <div
                              className={`rounded-xl border px-3 py-1.5 text-center ${getScoreBadgeClasses(
                                proposal.compatibilityScore,
                              )}`}
                            >
                              <div className="text-lg font-bold leading-none">
                                {Math.round(proposal.compatibilityScore)}
                                <span className="text-xs font-medium">/100</span>
                              </div>
                              <div className="mt-0.5 text-[10px] font-semibold uppercase">
                                Tương thích
                              </div>
                            </div>
                          </div>

                          {/* Thông tin nhóm tuyển vãng lai */}
                          <div className="rounded-xl border border-slate-100 bg-slate-50 p-3.5 text-xs">
                            <p className="font-semibold text-slate-800">
                              {proposal.opponent
                                ? `Chủ kèo: ${proposal.opponent.name}`
                                : "Tạo kèo mới theo trình độ của bạn"}
                            </p>
                            {proposal.opponent ? (
                              <div className="mt-1.5 space-y-1 text-slate-600">
                                <p>
                                  Trình độ tuyển:{" "}
                                  <strong className="text-slate-900">
                                    {proposal.opponent.levelMin.toFixed(1)} –{" "}
                                    {proposal.opponent.levelMax.toFixed(1)}
                                  </strong>{" "}
                                  (Chủ kèo {proposal.opponent.skillLevel.toFixed(1)})
                                </p>
                                <p>
                                  Độ lệch trình:{" "}
                                  <strong className="text-emerald-700">
                                    ±{proposal.skillGap.toFixed(2)}
                                  </strong>{" "}
                                  · {proposal.skillAssessment}
                                </p>
                                <p>
                                  Sĩ số:{" "}
                                  <strong>
                                    {proposal.opponent.currentPlayers}/
                                    {proposal.opponent.maxPlayers}
                                  </strong>{" "}
                                  · Uy tín chủ kèo:{" "}
                                  <strong>{proposal.opponent.reliabilityScore}/100</strong>
                                </p>
                                <p>
                                  Phí vãng lai:{" "}
                                  <strong className="text-emerald-700">
                                    {formatVnd(proposal.opponent.feePerPlayerVnd)}/người
                                  </strong>
                                </p>
                                {proposal.opponent.note && (
                                  <p className="pt-1 italic text-slate-500">
                                    “{proposal.opponent.note}”
                                  </p>
                                )}
                              </div>
                            ) : (
                              <p className="mt-1 text-slate-600">{proposal.skillAssessment}</p>
                            )}
                          </div>

                          {/* Thông tin sân gắn với Booking */}
                          {proposal.court && (
                            <div className="rounded-xl border border-slate-100 bg-white p-3.5 text-xs ring-1 ring-slate-100">
                              <div className="space-y-1 text-slate-600">
                                <p className="text-sm font-bold text-slate-900">
                                  {proposal.court.courtName}
                                </p>
                                <p className="text-slate-500">{proposal.court.address}</p>
                                <div className="flex flex-wrap gap-1.5 pt-1">
                                  <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                                    {formatDateVi(proposal.court.date)}
                                  </span>
                                  <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                                    {proposal.court.startTime} – {proposal.court.endTime}
                                  </span>
                                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
                                    {proposal.court.isIndoor ? "Trong nhà" : "Ngoài trời"}
                                  </span>
                                </div>
                              </div>
                            </div>
                          )}

                          <div className="text-xs leading-relaxed text-slate-700">
                            <span className="font-semibold text-slate-900">Lý do AI gợi ý: </span>
                            {proposal.reason}
                          </div>

                          {proposal.warnings.length > 0 && (
                            <ul className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                              {proposal.warnings.map((warning, idx) => (
                                <li key={idx}>• {warning}</li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="mt-5 border-t border-slate-100 pt-4">
                          {confirmed ? (
                            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                              <p className="font-bold text-emerald-800">
                                Đã ghi danh vào MatchParticipant!
                              </p>
                              <p className="mt-1">{confirmed.message}</p>
                              <p className="mt-1 font-mono text-[11px] text-emerald-700">
                                Trạng thái kèo: {confirmed.matchRequest.status} (
                                {confirmed.matchRequest.currentPlayers}/
                                {confirmed.matchRequest.maxPlayers})
                              </p>
                              <p className="font-mono text-[11px] text-emerald-700">
                                Mã đăng ký: {confirmed.participantId.slice(0, 8)}...
                              </p>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isConfirming || confirmingRank !== null}
                              onClick={() => handleConfirmProposal(proposal)}
                              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:bg-slate-400"
                            >
                              {isConfirming ? (
                                <>
                                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                                  Đang ghi MatchParticipant...
                                </>
                              ) : isExistingMatch ? (
                                "Xác nhận chốt kèo vãng lai"
                              ) : (
                                "Xác nhận đặt sân & mở kèo"
                              )}
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ) : (
              <section className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
                <p className="text-base font-semibold text-slate-800">
                  Chưa tìm thấy kèo vãng lai phù hợp
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  Bạn có thể thử nới rộng khung giờ, chọn ngày khác hoặc tự đặt sân mới ở tab{" "}
                  <Link href="/booking" className="font-semibold text-emerald-700 underline">
                    Đặt sân
                  </Link>
                  .
                </p>
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
