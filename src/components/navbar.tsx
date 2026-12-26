"use client";

import {
  Calendar,
  CalendarCheck,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Sparkles,
  User as UserIcon,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { NotificationBell } from "@/components/notification-bell";
import type { SessionUserDto } from "@/schemas/auth.schema";
import type { NotificationItemDto } from "@/schemas/notification-crm.schema";

const CUSTOMER_NAV_ITEMS = [
  { href: "/", label: "Trang chủ", icon: Home },
  { href: "/booking", label: "Đặt sân", icon: CalendarCheck },
  { href: "/matchmaking", label: "Tìm vãng lai AI", icon: Sparkles },
  { href: "/my-bookings", label: "Lịch của tôi", icon: Calendar },
] as const;

interface NavbarProps {
  initialUser: SessionUserDto | null;
  initialUnreadCount: number;
  initialNotifications: NotificationItemDto[];
}

/**
 * Thanh điều hướng hiện đại + Menu Mobile Responsive riêng cho Cổng Khách hàng.
 * Tự động ẩn hoàn toàn trên các tuyến /admin/** để Cổng Quản trị Chủ sân dùng Sidebar tối tách biệt.
 */
export function Navbar({
  initialUser,
  initialUnreadCount,
  initialNotifications,
}: NavbarProps) {
  const pathname = usePathname();
  const [user, setUser] = useState<SessionUserDto | null>(initialUser);
  const [isLoggingOut, setIsLoggingOut] = useState<boolean>(false);
  const [mobileOpen, setMobileOpen] = useState<boolean>(false);

  if (pathname.startsWith("/admin")) {
    return null;
  }

  const isAdmin = user?.role === "ADMIN" || user?.role === "COURT_OWNER";

  async function handleLogout(): Promise<void> {
    setIsLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setUser(null);
      window.location.assign("/");
    } finally {
      setIsLoggingOut(false);
    }
  }

  return (
    <header className="no-print sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Thương hiệu */}
        <Link href="/" className="flex shrink-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-sm font-extrabold text-white shadow-sm shadow-emerald-600/20">
            SC
          </div>
          <div>
            <p className="whitespace-nowrap text-sm font-extrabold tracking-tight text-slate-900 sm:text-base">
              SmartCourt AI
            </p>
            <p className="hidden whitespace-nowrap text-[11px] text-slate-500 2xl:block">
              8 Sân Cầu lông &amp; Pickleball · VietQR &amp; AI Agent
            </p>
          </div>
        </Link>

        {/* Điều hướng Desktop */}
        <nav
          aria-label="Điều hướng Khách hàng"
          className="hidden items-center gap-1 rounded-2xl border border-slate-200/70 bg-slate-100/80 p-1 md:flex"
        >
          {CUSTOMER_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.href === "/"
                ? pathname === "/"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-bold transition xl:px-3.5 xl:text-sm ${
                  isActive
                    ? "bg-emerald-600 text-white shadow-xs"
                    : "text-slate-600 hover:bg-white hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Chuông thông báo + Hồ sơ + Nút Menu Mobile */}
        <div className="flex items-center gap-2">
          {user ? (
            <>
              <NotificationBell
                initialUnreadCount={initialUnreadCount}
                initialNotifications={initialNotifications}
              />

              {isAdmin && (
                <Link
                  href="/admin"
                  className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-600 sm:inline-flex"
                >
                  <LayoutDashboard className="h-3.5 w-3.5" />
                  Cổng Chủ sân
                </Link>
              )}

              <Link
                href="/profile"
                title="Chỉnh sửa hồ sơ cá nhân & đổi mật khẩu"
                className="hidden shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 transition hover:border-emerald-300 hover:bg-emerald-50/50 xl:flex"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 text-[11px] font-bold text-white">
                  {user.fullName.charAt(0).toUpperCase()}
                </span>
                <div className="leading-tight">
                  <p className="max-w-[110px] truncate text-xs font-bold text-slate-900">
                    {user.fullName}
                  </p>
                  <p className="whitespace-nowrap text-[10px] font-medium text-slate-500">
                    {isAdmin ? "Chủ sân / Admin" : `Trình ${user.skillLevel.toFixed(1)} · Hồ sơ`}
                  </p>
                </div>
              </Link>

              <button
                type="button"
                disabled={isLoggingOut}
                onClick={() => void handleLogout()}
                className="hidden shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 sm:inline-flex"
              >
                <LogOut className="h-3.5 w-3.5" />
                {isLoggingOut ? "..." : "Đăng xuất"}
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="shrink-0 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
              >
                Đăng nhập
              </Link>
              <Link
                href="/register"
                className="hidden shrink-0 whitespace-nowrap rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700 sm:inline-flex"
              >
                Đăng ký
              </Link>
            </>
          )}

          {/* Nút mở menu trên điện thoại */}
          <button
            type="button"
            aria-label="Mở menu điều hướng"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 md:hidden"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Menu Mobile trượt xuống mượt mà */}
      {mobileOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-3 shadow-lg md:hidden">
          <nav className="space-y-1">
            {CUSTOMER_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.href === "/"
                  ? pathname === "/"
                  : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-bold ${
                    isActive
                      ? "bg-emerald-600 text-white"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}

            {user && (
              <>
                <Link
                  href="/profile"
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-100"
                >
                  <UserIcon className="h-4 w-4 text-emerald-600" />
                  Hồ sơ &amp; Đổi mật khẩu ({user.fullName})
                </Link>
                {isAdmin && (
                  <Link
                    href="/admin"
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl bg-slate-900 px-3.5 py-2.5 text-sm font-bold text-white"
                  >
                    <LayoutDashboard className="h-4 w-4 text-emerald-400" />
                    Mở Cổng Chủ sân (Admin)
                  </Link>
                )}
                <button
                  type="button"
                  disabled={isLoggingOut}
                  onClick={() => {
                    setMobileOpen(false);
                    void handleLogout();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-bold text-rose-600 hover:bg-rose-50"
                >
                  <LogOut className="h-4 w-4" />
                  Đăng xuất
                </button>
              </>
            )}
          </nav>
        </div>
      )}
    </header>
  );
}
