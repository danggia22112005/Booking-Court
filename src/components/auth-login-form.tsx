"use client";

import Link from "next/link";
import { useState } from "react";
import { CLUB_HERO_IMAGE } from "@/lib/court-visuals";

interface AuthLoginFormProps {
  nextPath?: string;
}

export function AuthLoginForm({ nextPath }: AuthLoginFormProps) {
  const [identifier, setIdentifier] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [demoLoadingRole, setDemoLoadingRole] = useState<"PLAYER" | "ADMIN" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isAdminDestination = Boolean(nextPath && nextPath.startsWith("/admin"));

  function resolveRedirect(defaultPath: string, role: string): string {
    if (nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")) {
      if (nextPath.startsWith("/admin") && role === "PLAYER") {
        return "/booking";
      }
      return nextPath;
    }
    return defaultPath;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setIsLoading(true);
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
            : "Đăng nhập không thành công.";
        setErrorMsg(msg);
        return;
      }

      const res = json as { redirectTo: string; user: { role: string } };
      window.location.assign(resolveRedirect(res.redirectTo, res.user.role));
    } catch {
      setErrorMsg("Mất kết nối tới máy chủ. Vui lòng thử lại.");
    } finally {
      setIsLoading(false);
    }
  }

  async function handleDemoLogin(demoRole: "PLAYER" | "ADMIN"): Promise<void> {
    setDemoLoadingRole(demoRole);
    setErrorMsg(null);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ demoRole }),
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

      const res = json as { redirectTo: string; user: { role: string } };
      window.location.assign(resolveRedirect(res.redirectTo, res.user.role));
    } catch {
      setErrorMsg("Mất kết nối tới máy chủ khi đăng nhập nhanh.");
    } finally {
      setDemoLoadingRole(null);
    }
  }

  return (
    <div className="min-h-[calc(100vh-61px)] bg-gradient-to-br from-slate-50 via-white to-emerald-50/40 px-4 py-10 sm:px-6">
      <div className="mx-auto grid max-w-5xl grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Cột trái: Form đăng nhập chính */}
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 lg:col-span-7">
          <div className="mb-6">
            <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
              SmartCourt AI · Đăng nhập hệ thống
            </span>
            <h1 className="mt-3 text-2xl font-bold text-slate-900">
              Chào mừng bạn quay lại!
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Đăng nhập bằng Email hoặc Số điện thoại để đặt sân ngày/tháng, gửi minh chứng VietQR
              hoặc vào Cổng Quản trị Chủ sân.
            </p>
          </div>

          {isAdminDestination && (
            <div className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
              <p className="font-bold">Yêu cầu quyền Quản trị / Chủ sân</p>
              <p className="mt-1 leading-relaxed">
                Bạn đang truy cập <strong>Cổng Quản trị Chủ sân (/admin)</strong>. Vui lòng đăng
                nhập bằng tài khoản Chủ sân hoặc bấm nút{" "}
                <strong>&quot;Vào nhanh Cổng Chủ sân (Admin)&quot;</strong> ở cột bên phải.
              </p>
            </div>
          )}

          {errorMsg && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-identifier"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                Email hoặc Số điện thoại
              </label>
              <input
                id="login-identifier"
                type="text"
                required
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="VD: chusan.smartcourt@bookingcourt.vn hoặc 0981000001"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                Mật khẩu
              </label>
              <input
                id="login-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Nhập mật khẩu tài khoản..."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
              <p className="mt-1.5 text-[11px] text-slate-500">
                Mật khẩu mặc định cho tài khoản mẫu trong DB:{" "}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-semibold text-slate-700">
                  BookingCourt@2026
                </code>
              </p>
            </div>

            <button
              type="submit"
              disabled={isLoading || demoLoadingRole !== null}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
            >
              {isLoading ? "Đang xác thực..." : "Đăng nhập"}
            </button>
          </form>

          <p className="mt-6 border-t border-slate-100 pt-5 text-center text-xs text-slate-600">
            Chưa có tài khoản đặt sân?{" "}
            <Link
              href="/register"
              className="font-bold text-emerald-700 hover:text-emerald-800 hover:underline"
            >
              Đăng ký Khách hàng mới ngay →
            </Link>
          </p>
        </section>

        {/* Cột phải: Phân tách 2 Cổng Demo 1-Click chuẩn bảo vệ đồ án */}
        <aside className="space-y-4 lg:col-span-5">
          <div className="rounded-3xl border border-emerald-200 bg-white p-6 shadow-sm">
            <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
              Cổng 1 · Dành cho Người chơi (Khách hàng)
            </span>
            <h2 className="mt-2 text-lg font-bold text-slate-900">
              Giao diện Khách hàng
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Đặt sân lưới ngày &amp; đặt lịch tháng cố định (chọn VietQR 100%, cọc 50% hoặc thanh
              toán tại quầy), tải ảnh minh chứng chuyển khoản chờ Chủ sân duyệt, tìm vãng lai bằng
              AI và theo dõi lịch cá nhân.
            </p>
            <button
              type="button"
              disabled={isLoading || demoLoadingRole !== null}
              onClick={() => void handleDemoLogin("PLAYER")}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
            >
              {demoLoadingRole === "PLAYER"
                ? "Đang vào Cổng Khách hàng..."
                : "Vào nhanh Khách hàng Demo →"}
            </button>
          </div>

          <div className="relative overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 p-6 text-slate-100 shadow-xl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={CLUB_HERO_IMAGE}
              alt="Cổng Quản trị Chủ sân SmartCourt"
              className="absolute inset-0 h-full w-full object-cover opacity-20"
            />
            <div className="relative z-10">
              <span className="inline-flex rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300 ring-1 ring-emerald-500/30">
                Cổng 2 · Dành cho Chủ sân / Thu ngân
              </span>
              <h2 className="mt-2 text-lg font-bold text-white">
                Cổng Quản trị Chủ sân (Admin)
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                Giao diện Sidebar tối tách biệt hoàn toàn: Sơ đồ Điều hành Sân Check-in trực tiếp,
                Duyệt ảnh VietQR từ khách, Tạo nhanh khách vãng lai, POS Cầu/Nước và AI Cố vấn
                Doanh thu.
              </p>
              <button
                type="button"
                disabled={isLoading || demoLoadingRole !== null}
                onClick={() => void handleDemoLogin("ADMIN")}
                className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-slate-950 shadow-xs transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {demoLoadingRole === "ADMIN"
                  ? "Đang vào Cổng Chủ sân..."
                  : "Vào nhanh Cổng Chủ sân (Admin) →"}
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
