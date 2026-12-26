import type { Metadata } from "next";
import { Be_Vietnam_Pro, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { CustomerFooter } from "@/components/customer-footer";
import { CustomerNavbarShell } from "@/components/customer-navbar-shell";
import "./globals.css";

const beVietnamPro = Be_Vietnam_Pro({
  variable: "--font-be-vietnam",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "SmartCourt AI — Đặt Sân, VietQR & Tìm Vãng Lai Thông Minh",
  description:
    "Nền tảng đặt sân Cầu lông & Pickleball (lưới ngày & đặt tháng chuẩn Alobo) tách biệt Cổng Khách hàng và Cổng Quản trị Chủ sân tích hợp POS, VietQR & AI Agent.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="vi"
      className={`${beVietnamPro.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-slate-50 text-slate-900 flex flex-col">
        <Suspense fallback={null}>
          <CustomerNavbarShell />
        </Suspense>
        <div className="flex-1">{children}</div>
        <Suspense fallback={null}>
          <CustomerFooter />
        </Suspense>
      </body>
    </html>
  );
}
