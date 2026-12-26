"use client";

import Link from "next/link";
import { useState } from "react";

export function AuthRegisterForm() {
  const [fullName, setFullName] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [phone, setPhone] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [preferredSport, setPreferredSport] = useState<"BADMINTON" | "PICKLEBALL" | "BOTH">(
    "BADMINTON",
  );
  const [skillLevel, setSkillLevel] = useState<number>(2.5);
  const [preferredDistrict, setPreferredDistrict] = useState<string>("Cầu Giấy");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          password,
          preferredSport,
          skillLevel,
          preferredDistrict: preferredDistrict.trim() || undefined,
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

      window.location.assign("/booking");
    } catch {
      setErrorMsg("Mất kết nối tới máy chủ khi đăng ký tài khoản.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="min-h-[calc(100vh-61px)] bg-gradient-to-br from-slate-50 via-white to-emerald-50/40 px-4 py-10 sm:px-6">
      <div className="mx-auto max-w-xl rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
          SmartCourt AI · Tạo tài khoản Khách hàng
        </span>
        <h1 className="mt-3 text-2xl font-bold text-slate-900">
          Đăng ký tài khoản người chơi
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Lưu sẵn trình độ &amp; bộ môn yêu thích để đặt sân nhanh, thanh toán VietQR và ghép kèo
          vãng lai chuẩn xác bằng AI.
        </p>

        {errorMsg && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="reg-fullname"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Họ và tên *
              </label>
              <input
                id="reg-fullname"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="VD: Nguyễn Minh Quân"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="reg-phone"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Số điện thoại *
              </label>
              <input
                id="reg-phone"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="VD: 0912345678"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="reg-email"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Địa chỉ Email *
              </label>
              <input
                id="reg-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="quan.nguyen@example.vn"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="reg-password"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Mật khẩu (tối thiểu 6 ký tự) *
              </label>
              <input
                id="reg-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="reg-sport"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Môn ưa thích
              </label>
              <select
                id="reg-sport"
                value={preferredSport}
                onChange={(e) =>
                  setPreferredSport(e.target.value as "BADMINTON" | "PICKLEBALL" | "BOTH")
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900"
              >
                <option value="BADMINTON">Cầu lông</option>
                <option value="PICKLEBALL">Pickleball</option>
                <option value="BOTH">Cả hai môn</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="reg-skill"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Trình độ (1.0 – 5.0)
              </label>
              <input
                id="reg-skill"
                type="number"
                min={1.0}
                max={5.0}
                step={0.1}
                value={skillLevel}
                onChange={(e) => setSkillLevel(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="reg-district"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Khu vực
              </label>
              <input
                id="reg-district"
                type="text"
                value={preferredDistrict}
                onChange={(e) => setPreferredDistrict(e.target.value)}
                placeholder="VD: Cầu Giấy"
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex w-full items-center justify-center rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
          >
            {isSubmitting ? "Đang tạo tài khoản..." : "Tạo tài khoản & Bắt đầu đặt sân"}
          </button>
        </form>

        <p className="mt-6 border-t border-slate-100 pt-5 text-center text-xs text-slate-600">
          Đã có tài khoản?{" "}
          <Link
            href="/login"
            className="font-bold text-emerald-700 hover:text-emerald-800 hover:underline"
          >
            ← Quay lại Đăng nhập
          </Link>
        </p>
      </div>
    </div>
  );
}
