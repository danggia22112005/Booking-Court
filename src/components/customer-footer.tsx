"use client";

import { Clock, Landmark, MapPin, Phone } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * Chân trang hiện đại dành riêng cho Cổng Khách hàng (tự ẩn tại /admin và khi in Bill).
 */
export function CustomerFooter() {
  const pathname = usePathname();
  if (pathname.startsWith("/admin")) {
    return null;
  }

  return (
    <footer className="site-footer no-print border-t border-slate-800 bg-slate-950 text-slate-300">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
          <div className="space-y-3 md:col-span-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-500 text-sm font-extrabold text-slate-950 shadow-sm">
                SC
              </div>
              <div>
                <p className="text-base font-extrabold text-white">SmartCourt AI</p>
                <p className="text-xs font-semibold text-emerald-400">
                  Cụm 8 Sân Cầu Lông &amp; Pickleball Chuẩn Thi Đấu
                </p>
              </div>
            </div>
            <p className="max-w-md text-xs leading-relaxed text-slate-400">
              Nền tảng đặt sân trực tuyến minh bạch giờ trống trên 8 sân (4 Cầu lông + 4
              Pickleball), đặt gói cố định cả tháng Smart Swap, thanh toán VietQR tự động và hệ sinh
              thái 4 AI Agent theo chuẩn Human-in-the-loop.
            </p>
          </div>

          <div className="space-y-2.5 text-xs md:col-span-3">
            <p className="font-bold uppercase tracking-wider text-white">Dành cho Người chơi</p>
            <ul className="space-y-2 text-slate-400">
              <li>
                <Link href="/booking" className="transition hover:text-emerald-400">
                  Đặt lịch ngày (Sơ đồ 8 sân)
                </Link>
              </li>
              <li>
                <Link href="/booking?mode=monthly" className="transition hover:text-emerald-400">
                  Đặt gói cố định tháng (Smart Swap)
                </Link>
              </li>
              <li>
                <Link href="/matchmaking" className="transition hover:text-emerald-400">
                  Tìm kèo vãng lai bằng AI
                </Link>
              </li>
              <li>
                <Link href="/my-bookings" className="transition hover:text-emerald-400">
                  Lịch sân &amp; Hóa đơn của tôi
                </Link>
              </li>
              <li>
                <Link href="/profile" className="transition hover:text-emerald-400">
                  Hồ sơ cá nhân &amp; Trình độ
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5 text-xs md:col-span-4">
            <p className="font-bold uppercase tracking-wider text-white">Thông tin Cụm sân</p>
            <ul className="space-y-2 text-slate-400">
              <li className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>128 Nguyễn Văn Cừ, TP. Nha Trang, Khánh Hòa</span>
              </li>
              <li className="flex items-center gap-2">
                <Clock className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>Mở cửa: 05:00 – 22:00 (Thứ 2 – Chủ Nhật)</span>
              </li>
              <li className="flex items-center gap-2">
                <Phone className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>Hotline đặt sân &amp; hỗ trợ: 0969 926 777</span>
              </li>
              <li className="flex items-center gap-2">
                <Landmark className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>Thanh toán: VietQR 100% · Cọc 50% · Tại quầy</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-center justify-between gap-3 border-t border-slate-800 pt-5 text-[11px] text-slate-500 sm:flex-row">
          <p>© 2026 SmartCourt AI — Nền tảng Quản lý &amp; Đặt sân Thể thao Thế hệ mới.</p>
          <div className="flex items-center gap-4">
            <Link href="/login" className="transition hover:text-slate-300">
              Đăng nhập Khách hàng
            </Link>
            <span className="text-slate-700">·</span>
            <Link
              href="/login?next=/admin"
              className="font-semibold text-slate-400 transition hover:text-emerald-400"
            >
              Cổng Quản trị Chủ sân →
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
