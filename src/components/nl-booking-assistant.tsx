"use client";

import { Bot, CalendarCheck, ChevronDown, ChevronUp, Sparkles, Wand2 } from "lucide-react";
import { useState } from "react";
import { getCourtVisualMeta } from "@/lib/court-visuals";
import type { ToolCallTrace } from "@/schemas/matchmaking.schema";
import type { AiNlBookingProposal } from "@/schemas/settings-profile.schema";

interface NlBookingResponse {
  skillUsed: {
    id: string;
    name: string;
    filePath: string;
  };
  modelUsed: string;
  toolsCalled: ToolCallTrace[];
  requiresUserConfirmation: true;
  status: "SUCCESS" | "NO_SLOT_FOUND";
  summary: string;
  proposals: AiNlBookingProposal[];
}

interface NlBookingAssistantProps {
  selectedDate: string;
  onApplyProposal: (proposal: AiNlBookingProposal) => Promise<void>;
}

const QUICK_PROMPTS = [
  "Tìm 1 sân cầu lông tối mai từ 19h đến 21h",
  "Sân Pickleball trong nhà ngày mai buổi chiều 2 tiếng",
  "Cuối tuần này có sân cầu lông nào trống từ 08h đến 10h?",
] as const;

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)} VNĐ`;
}

function formatDateVi(dateStr: string): string {
  const [yyyy, mm, dd] = dateStr.split("-");
  if (!yyyy || !mm || !dd) return dateStr;
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Luồng AI #4: Trợ lý Đặt sân Nhanh bằng Ngôn ngữ Tự nhiên (Human-in-the-loop) nhúng trực tiếp tại /booking.
 * Bấm vào đề xuất sẽ tự động nhảy sang đúng ngày, bôi xanh khung giờ tương ứng trên sơ đồ 8 sân để khách kiểm tra và thanh toán!
 */
export function NlBookingAssistant({
  selectedDate,
  onApplyProposal,
}: NlBookingAssistantProps) {
  const [isExpanded, setIsExpanded] = useState<boolean>(true);
  const [prompt, setPrompt] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<NlBookingResponse | null>(null);
  const [applyingRank, setApplyingRank] = useState<number | null>(null);

  async function runSearch(inputPrompt: string): Promise<void> {
    const cleaned = inputPrompt.trim();
    if (cleaned.length < 5) {
      setError("Vui lòng nhập câu mô tả rõ hơn (ít nhất 5 ký tự).");
      return;
    }

    setIsLoading(true);
    setError(null);
    setResult(null);

    try {
      const response = await fetch("/api/ai/nl-booking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: cleaned,
          preferredDate: selectedDate,
        }),
      });
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể gọi Trợ lý AI tìm sân lúc này.";
        setError(msg);
        return;
      }
      setResult(json as NlBookingResponse);
    } catch {
      setError("Mất kết nối máy chủ khi hỏi Trợ lý AI.");
    } finally {
      setIsLoading(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await runSearch(prompt);
  }

  async function handleSelectProposal(proposal: AiNlBookingProposal): Promise<void> {
    setApplyingRank(proposal.rank);
    try {
      await onApplyProposal(proposal);
    } finally {
      setApplyingRank(null);
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-emerald-200/80 bg-gradient-to-r from-emerald-50/80 via-white to-sky-50/70 shadow-xs select-text">
      <div className="flex items-center justify-between gap-3 px-5 py-3.5">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-teal-500 text-white shadow-sm">
            <Bot className="h-4 w-4" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Trợ lý Đặt sân Nhanh bằng Tiếng Việt (AI Flow #4)
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                <Sparkles className="h-3 w-3" />
                Quét 8 sân thời gian thực
              </span>
            </div>
            <p className="text-[11px] text-slate-600">
              Nhập tự nhiên môn chơi, ngày &amp; khung giờ — AI tự tìm sân trống, tính giá 3 khung và chọn sẵn ô trên lưới giúp bạn
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
        >
          {isExpanded ? (
            <>
              Thu gọn <ChevronUp className="h-3.5 w-3.5" />
            </>
          ) : (
            <>
              Mở trợ lý AI <ChevronDown className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      </div>

      {isExpanded && (
        <div className="space-y-3 border-t border-emerald-100/80 px-5 py-4">
          <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder='VD: "Tìm 1 sân cầu lông tối mai từ 19h đến 21h" hoặc "Pickleball chiều thứ 7"...'
              className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
            <button
              type="submit"
              disabled={isLoading}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-600 disabled:opacity-50"
            >
              {isLoading ? (
                <>
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  Đang quét 8 sân...
                </>
              ) : (
                <>
                  <Wand2 className="h-3.5 w-3.5" />
                  AI tìm sân trống ngay
                </>
              )}
            </button>
          </form>

          {/* Gợi ý nhanh 1-click */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500">Thử nhanh:</span>
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={isLoading}
                onClick={() => {
                  setPrompt(q);
                  void runSearch(q);
                }}
                className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-medium text-slate-600 transition hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-800 disabled:opacity-50"
              >
                “{q}”
              </button>
            ))}
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          {result && (
            <div className="space-y-3 rounded-2xl border border-emerald-200/80 bg-white p-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <p className="text-xs font-semibold text-slate-800">{result.summary}</p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
                    Skill: {result.skillUsed.id}
                  </span>
                  <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-200">
                    {result.modelUsed}
                  </span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">
                    {result.toolsCalled.length} lần gọi tool
                  </span>
                </div>
              </div>

              {result.proposals.length > 0 ? (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  {result.proposals.map((p) => {
                    const visual = getCourtVisualMeta(p.courtName, p.sportType, true);
                    const isApplying = applyingRank === p.rank;
                    return (
                      <article
                        key={`${p.rank}-${p.courtId}-${p.bookingDate}-${p.startTime}`}
                        className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 transition hover:border-emerald-400 hover:bg-white"
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-center gap-2.5">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={visual.imageSrc}
                              alt={p.courtName}
                              className="h-12 w-16 shrink-0 rounded-xl object-cover ring-1 ring-slate-200"
                            />
                            <div className="min-w-0">
                              <span className="inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                #{p.rank} · {p.highlightTag}
                              </span>
                              <p className="mt-0.5 truncate text-xs font-extrabold text-slate-900">
                                {p.courtName}
                              </p>
                            </div>
                          </div>

                          <div className="rounded-xl bg-white p-2.5 text-[11px] ring-1 ring-slate-200/70">
                            <div className="flex justify-between font-bold text-slate-900">
                              <span>{formatDateVi(p.bookingDate)}</span>
                              <span className="text-emerald-700">
                                {p.startTime} – {p.endTime}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center justify-between text-slate-500">
                              <span>{p.pricingLabel}</span>
                              <strong className="text-xs text-slate-900">
                                {formatVnd(p.totalPriceVnd)}
                              </strong>
                            </div>
                          </div>

                          <p className="text-[11px] leading-relaxed text-slate-600">{p.reason}</p>
                        </div>

                        <button
                          type="button"
                          disabled={isApplying}
                          onClick={() => void handleSelectProposal(p)}
                          className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <CalendarCheck className="h-3.5 w-3.5" />
                          {isApplying ? "Đang chọn lên lưới..." : "Chọn khung giờ này lên lưới →"}
                        </button>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Chưa tìm thấy khung sân trống khớp 100% mô tả. Bạn có thể xem trực tiếp toàn bộ 8 sân trên lưới bên dưới.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
