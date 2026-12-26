"use client";

import { useState } from "react";
import type { AdminCopilotApiResponse } from "@/schemas/admin-copilot.schema";

const QUICK_ADMIN_QUESTIONS = [
  "Hôm nay tổng doanh thu bao nhiêu tiền? Tách rõ tiền sân và tiền cầu nước.",
  "Doanh thu tuần này bao nhiêu, sân nào có nhiều lượt đặt và doanh thu cao nhất?",
  "Hiện có đơn VietQR nào đang chờ duyệt hoặc chưa thu tiền không? Tổng tiền chưa thu là bao nhiêu?",
  "Mặt hàng cầu/nước nào bán chạy nhất, khách đánh giá sân thế nào và hôm nay khung giờ nào đang trống nhiều?",
] as const;

/**
 * Widget AI Cố vấn Chủ sân (Admin Business Copilot) gắn ngay trên /admin:
 * Chủ sân gõ câu hỏi tự nhiên (doanh thu hôm nay/tuần này, công nợ QR, giờ trống, đánh giá)
 * -> AI gọi 4 tool đọc dữ liệu thật trên Neon và trả lời tức thì kèm KPI + đề xuất hành động.
 */
export function AdminAiCopilot() {
  const [question, setQuestion] = useState<string>("");
  const [isAsking, setIsAsking] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<AdminCopilotApiResponse | null>(null);

  async function askCopilot(promptText: string): Promise<void> {
    const cleaned = promptText.trim();
    if (cleaned.length < 3) return;

    setQuestion(cleaned);
    setIsAsking(true);
    setErrorMsg(null);

    try {
      const response = await fetch("/api/ai/admin-copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: cleaned }),
      });

      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "AI Cố vấn Chủ sân đang bận. Vui lòng thử lại.";
        setErrorMsg(msg);
        return;
      }

      setResult(json as AdminCopilotApiResponse);
    } catch {
      setErrorMsg("Mất kết nối khi gọi AI Cố vấn Chủ sân.");
    } finally {
      setIsAsking(false);
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void askCopilot(question);
  }

  return (
    <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 p-5 text-white shadow-md">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300 ring-1 ring-emerald-400/30">
              Luồng AI #3 · AI Cố vấn Chủ sân (Admin Copilot)
            </span>
            <span className="text-[11px] text-slate-400">
              Tra cứu số liệu thật trên Neon · Không cần mở tab báo cáo
            </span>
          </div>
          <h2 className="mt-1.5 text-base font-bold text-white sm:text-lg">
            Hỏi nhanh doanh thu hôm nay, tuần này, đơn chờ duyệt &amp; tư vấn vận hành
          </h2>
        </div>

        {result && (
          <button
            type="button"
            onClick={() => setResult(null)}
            className="w-fit rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:bg-white/10"
          >
            Thu gọn kết quả
          </button>
        )}
      </div>

      {/* Ô nhập câu hỏi */}
      <form onSubmit={handleSubmit} className="mt-3.5 flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="VD: Hôm nay tổng thu được bao nhiêu tiền? Tuần này sân nào chạy nhất?"
          className="flex-1 rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-sm text-white placeholder:text-slate-400 focus:border-emerald-400 focus:bg-white/15 focus:outline-none"
        />
        <button
          type="submit"
          disabled={isAsking || question.trim().length < 3}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-emerald-800 disabled:text-emerald-200"
        >
          {isAsking ? (
            <>
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-950 border-t-transparent" />
              Đang truy vấn Neon...
            </>
          ) : (
            "Hỏi AI Cố vấn"
          )}
        </button>
      </form>

      {/* 4 câu hỏi gợi ý 1-click */}
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-medium text-slate-400">Hỏi nhanh:</span>
        {QUICK_ADMIN_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={isAsking}
            onClick={() => void askCopilot(q)}
            className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[11px] font-medium text-slate-200 transition hover:border-emerald-400/50 hover:bg-emerald-500/20 hover:text-emerald-200 disabled:opacity-50"
          >
            {q.length > 54 ? `${q.slice(0, 54)}...` : q}
          </button>
        ))}
      </div>

      {errorMsg && (
        <div className="mt-3 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* Kết quả phản hồi cấu trúc từ AI Cố vấn */}
      {result && !isAsking && (
        <div className="mt-4 space-y-4 rounded-2xl border border-white/15 bg-white/5 p-4">
          {/* Câu trả lời trọng tâm */}
          <div>
            <p className="text-base font-bold text-emerald-300">{result.headline}</p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-200 sm:text-sm">
              {result.answer}
            </p>
          </div>

          {/* Các thẻ số liệu KPI nổi bật */}
          {result.highlights.length > 0 && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {result.highlights.map((item, idx) => (
                <div
                  key={`${item.label}-${idx}`}
                  className="rounded-xl border border-white/10 bg-slate-950/50 p-3"
                >
                  <p className="text-[11px] font-medium text-slate-400">{item.label}</p>
                  <p className="mt-1 text-base font-extrabold text-white">{item.value}</p>
                  {item.subtext && (
                    <p className="mt-0.5 text-[11px] text-emerald-300/90">{item.subtext}</p>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Đề xuất hành động thực tiễn cho chủ sân */}
          {result.actionSuggestions.length > 0 && (
            <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 p-3 text-xs">
              <p className="font-bold text-emerald-300">Đề xuất hành động cho chủ sân:</p>
              <ul className="mt-1.5 space-y-1 text-slate-200">
                {result.actionSuggestions.map((s, idx) => (
                  <li key={idx}>• {s}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Dải minh bạch AI: Skill + Model + Tools SQL đã gọi */}
          <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3 text-[11px] text-slate-400">
            <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-emerald-300">
              Skill: {result.skillUsed.id}
            </span>
            <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-indigo-300">
              Model: {result.modelUsed}
            </span>
            {result.toolsCalled.map((t, idx) => (
              <span
                key={`${t.toolName}-${idx}`}
                title={t.summary}
                className="rounded bg-white/5 px-2 py-0.5 font-mono text-slate-300 ring-1 ring-white/10"
              >
                {t.toolName}() → {t.resultCount}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
