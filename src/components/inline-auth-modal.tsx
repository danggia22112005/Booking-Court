"use client";

import { useState } from "react";
import type { SessionUserDto } from "@/schemas/auth.schema";

interface InlineAuthModalProps {
  isOpen: boolean;
  orderSummaryTitle: string;
  orderSummarySubtitle: string;
  onClose: () => void;
  onAuthenticated: (user: SessionUserDto) => Promise<void> | void;
}

/**
 * Hộp thoại Đăng nhập / Đăng ký nhanh ngay trên trang Đặt sân:
 * Giữ nguyên toàn bộ sân & khung giờ khách vừa chọn — đăng nhập xong tự động tiến thẳng sang bước tạo đơn & thanh toán VietQR!
 */
export function InlineAuthModal({
  isOpen,
  orderSummaryTitle,
  orderSummarySubtitle,
  onClose,
  onAuthenticated,
}: InlineAuthModalProps) {
  const [mode, setMode] = useState<"LOGIN" | "REGISTER">("LOGIN");
  const [identifier, setIdentifier] = useState<string>("");
  const [password, setPassword] = useState<string>("");

  // Form đăng ký nhanh
  const [fullName, setFullName] = useState<string>("");
  const [phone, setPhone] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [regPassword, setRegPassword] = useState<string>("");

  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  async function handleDemoCustomer(): Promise<void> {
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ demoRole: "PLAYER" }),
      });
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể đăng nhập tài khoản Demo.";
        setErrorMsg(msg);
        return;
      }
      const res = json as { user: SessionUserDto };
      await onAuthenticated(res.user);
    } catch {
      setErrorMsg("Mất kết nối máy chủ khi đăng nhập nhanh.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleLoginSubmit(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
        }),
      });
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Email/SĐT hoặc mật khẩu chưa chính xác.";
        setErrorMsg(msg);
        return;
      }
      const res = json as { user: SessionUserDto };
      await onAuthenticated(res.user);
    } catch {
      setErrorMsg("Mất kết nối khi xác thực tài khoản.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleRegisterSubmit(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: phone.trim(),
          email: email.trim(),
          password: regPassword,
          preferredSport: "BADMINTON",
          skillLevel: 2.5,
        }),
      });
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể đăng ký tài khoản.";
        setErrorMsg(msg);
        return;
      }
      const res = json as { user: SessionUserDto };
      await onAuthenticated(res.user);
    } catch {
      setErrorMsg("Mất kết nối khi đăng ký tài khoản.");
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs select-text"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Đầu modal giữ nguyên tóm tắt sân khách vừa chọn */}
        <div className="bg-slate-950 px-6 py-4 text-white">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="inline-flex rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                ✓ Đã giữ nguyên khung sân bạn chọn
              </span>
              <h2 className="mt-1.5 text-base font-bold text-white">
                Đăng nhập để chuyển thẳng sang Thanh toán
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-xs font-bold text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              ✕
            </button>
          </div>

          <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs">
            <p className="font-bold text-emerald-300">{orderSummaryTitle}</p>
            <p className="mt-0.5 text-[11px] text-slate-200">{orderSummarySubtitle}</p>
          </div>
        </div>

        <div className="space-y-4 p-6">
          {/* Nút 1-Click Demo Khách hàng (vào thẳng bước thanh toán VietQR) */}
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleDemoCustomer()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
          >
            {isBusy
              ? "Đang đăng nhập & chuyển sang thanh toán..."
              : "⚡ Dùng nhanh Khách Demo & Thanh toán ngay →"}
          </button>

          <div className="relative flex items-center justify-center">
            <div className="h-px w-full bg-slate-200" />
            <span className="bg-white px-3 text-[11px] font-semibold text-slate-400">
              hoặc tài khoản của bạn
            </span>
            <div className="h-px w-full bg-slate-200" />
          </div>

          {/* Chuyển Tab Đăng nhập / Đăng ký */}
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setMode("LOGIN");
                setErrorMsg(null);
              }}
              className={`rounded-lg py-1.5 transition ${
                mode === "LOGIN"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-500 hover:text-slate-900"
              }`}
            >
              Đăng nhập
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("REGISTER");
                setErrorMsg(null);
              }}
              className={`rounded-lg py-1.5 transition ${
                mode === "REGISTER"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-500 hover:text-slate-900"
              }`}
            >
              Đăng ký mới
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {errorMsg}
            </div>
          )}

          {mode === "LOGIN" ? (
            <form onSubmit={handleLoginSubmit} className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Email hoặc Số điện thoại
                </label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="VD: 0981000001 hoặc email@example.vn"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Mật khẩu</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu (Demo: BookingCourt@2026)"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={isBusy}
                className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-600 disabled:opacity-50"
              >
                {isBusy ? "Đang xử lý..." : "Đăng nhập & Thanh toán ngay →"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Họ tên *</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Nguyễn Minh Quân"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Số ĐT *</label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0912345678"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Email *</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="quan@example.vn"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Mật khẩu (≥ 6 ký tự) *
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <button
                type="submit"
                disabled={isBusy}
                className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-600 disabled:opacity-50"
              >
                {isBusy ? "Đang tạo tài khoản..." : "Tạo tài khoản & Thanh toán ngay →"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
