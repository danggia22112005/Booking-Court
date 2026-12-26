"use client";

import {
  Activity,
  Award,
  BarChart3,
  Clock,
  Copy,
  CreditCard,
  Download,
  Flame,
  ShoppingBag,
  Star,
  TrendingUp,
} from "lucide-react";
import { useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  AdminAnalyticsDto,
  AdminCourtDto,
  AdminOverviewResponseDto,
  DailyRevenuePointDto,
} from "@/schemas/pos-admin.schema";

interface AdminAnalyticsChartsProps {
  overview: AdminOverviewResponseDto;
  fromDate: string;
  toDate: string;
  onFromDateChange: (val: string) => void;
  onToDateChange: (val: string) => void;
  onApplyDateFilter: () => void;
  onResetDateFilter: () => void;
  onCopyZaloShiftReport: () => void;
  copiedShiftReport: boolean;
}

const SPORT_COLORS: Record<"BADMINTON" | "PICKLEBALL", string> = {
  BADMINTON: "#10b981",
  PICKLEBALL: "#0ea5e9",
};

const PAYMENT_COLORS = ["#10b981", "#0ea5e9", "#6366f1", "#f59e0b", "#ec4899"] as const;

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)} VNĐ`;
}

function formatCompactVnd(amount: number): string {
  if (amount >= 1_000_000) {
    return `${(amount / 1_000_000).toFixed(1).replace(".0", "")}tr`;
  }
  if (amount >= 1_000) {
    return `${Math.round(amount / 1_000)}k`;
  }
  return `${amount}`;
}

function formatShortDate(dateStr: string): string {
  const [, mm, dd] = dateStr.split("-");
  if (!mm || !dd) return dateStr;
  return `${dd}/${mm}`;
}

function getHeatCellStyle(count: number, maxCell: number): string {
  if (count <= 0) return "bg-slate-100 text-slate-300";
  const ratio = count / Math.max(1, maxCell);
  if (ratio >= 0.8) return "bg-emerald-600 text-white font-bold shadow-xs";
  if (ratio >= 0.5) return "bg-emerald-400 text-emerald-950 font-semibold";
  if (ratio >= 0.25) return "bg-emerald-200 text-emerald-900 font-medium";
  return "bg-emerald-100 text-emerald-800";
}

/**
 * Biểu đồ thu gọn hiển thị ngay tại Tab Tổng quan (Overview) của Cổng Chủ sân.
 */
export function AdminOverviewMiniChart({
  dailyRevenue,
  analytics,
  onOpenFullAnalytics,
}: {
  dailyRevenue: DailyRevenuePointDto[];
  analytics: AdminAnalyticsDto;
  onOpenFullAnalytics: () => void;
}) {
  const chartData = dailyRevenue.slice(-14).map((d) => ({
    ...d,
    label: formatShortDate(d.date),
  }));

  const badminton = analytics.sportBreakdown.find((s) => s.sportType === "BADMINTON");
  const pickleball = analytics.sportBreakdown.find((s) => s.sportType === "PICKLEBALL");
  const totalSportRev = (badminton?.revenueVnd ?? 0) + (pickleball?.revenueVnd ?? 0);
  const badPct = totalSportRev > 0 ? Math.round(((badminton?.revenueVnd ?? 0) / totalSportRev) * 100) : 50;
  const pickPct = 100 - badPct;

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs xl:col-span-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <TrendingUp className="h-4 w-4 text-emerald-600" />
              Xu hướng doanh thu 14 ngày gần nhất
            </h3>
            <p className="text-[11px] text-slate-500">
              Tách biệt Tiền thuê sân (xanh ngọc) &amp; Doanh thu Quầy POS (xanh dương)
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenFullAnalytics}
            className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-emerald-600 hover:text-white"
          >
            Xem Thống kê chuyên sâu →
          </button>
        </div>

        {chartData.length === 0 ? (
          <div className="flex h-52 items-center justify-center rounded-xl bg-slate-50 text-xs text-slate-500">
            Chưa có dữ liệu doanh thu đã chốt.
          </div>
        ) : (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="miniCourtGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="miniServiceGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0ea5e9" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
                <YAxis
                  tickFormatter={(v: number) => formatCompactVnd(v)}
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => [
                    formatVnd(Number(value ?? 0)),
                    name === "courtRevenueVnd" ? "Tiền thuê sân" : "Dịch vụ Cầu/Nước",
                  ]}
                  contentStyle={{
                    borderRadius: "12px",
                    border: "1px solid #e2e8f0",
                    fontSize: "12px",
                    boxShadow: "0 10px 25px -5px rgba(15, 23, 42, 0.1)",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="courtRevenueVnd"
                  stackId="1"
                  stroke="#10b981"
                  strokeWidth={2.2}
                  fill="url(#miniCourtGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="serviceRevenueVnd"
                  stackId="1"
                  stroke="#0ea5e9"
                  strokeWidth={2.2}
                  fill="url(#miniServiceGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Thẻ tỷ trọng 2 môn + Hiệu suất nhanh */}
      <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs xl:col-span-4">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Award className="h-4 w-4 text-teal-600" />
            Tỷ trọng Cầu lông vs Pickleball
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Cụm 8 sân (4 Cầu lông + 4 Pickleball) · {analytics.totalHoursBooked}h đã khai thác
          </p>

          <div className="mt-4 space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-emerald-700">Cầu lông (4 sân)</span>
                <span className="tabular-nums text-slate-900">
                  {badPct}% · {formatCompactVnd(badminton?.revenueVnd ?? 0)}
                </span>
              </div>
              <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-slate-100">
                <div
                  style={{ width: `${badPct}%` }}
                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-400"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-sky-700">Pickleball (4 sân)</span>
                <span className="tabular-nums text-slate-900">
                  {pickPct}% · {formatCompactVnd(pickleball?.revenueVnd ?? 0)}
                </span>
              </div>
              <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-slate-100">
                <div
                  style={{ width: `${pickPct}%` }}
                  className="h-full rounded-full bg-gradient-to-r from-sky-500 to-teal-400"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-4">
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Giá trị đơn TB
            </p>
            <p className="mt-1 text-sm font-extrabold tabular-nums text-slate-900">
              {formatCompactVnd(analytics.avgOrderValueVnd)}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Tỷ lệ hủy đơn
            </p>
            <p className="mt-1 text-sm font-extrabold tabular-nums text-slate-900">
              {analytics.cancellationRatePercent}%
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Dashboard Thống kê & Phân tích Kinh doanh toàn diện cho Cổng Chủ sân (Tab Báo cáo Doanh thu).
 */
export function AdminAnalyticsCharts({
  overview,
  fromDate,
  toDate,
  onFromDateChange,
  onToDateChange,
  onApplyDateFilter,
  onResetDateFilter,
  onCopyZaloShiftReport,
  copiedShiftReport,
}: AdminAnalyticsChartsProps) {
  const [chartMode, setChartMode] = useState<"AREA" | "BAR">("AREA");

  const { summary, analytics, dailyRevenue, courts } = overview;
  const chartData = dailyRevenue.map((d) => ({
    ...d,
    label: formatShortDate(d.date),
  }));

  const posSharePercent =
    summary.grandTotalRevenueVnd > 0
      ? Number(((summary.totalServiceRevenueVnd / summary.grandTotalRevenueVnd) * 100).toFixed(1))
      : 0;

  const maxCourtRevenue = Math.max(
    1,
    ...analytics.courtPerformance.map((c) => c.totalRevenueVnd),
  );
  const maxServiceRev = Math.max(
    1,
    ...analytics.topServices.map((s) => s.revenueVnd),
  );

  // Tìm ô heatmap lớn nhất để chuẩn hóa thang màu
  let maxHeatCell = 1;
  for (const row of analytics.hourlyHeatmap) {
    for (const val of Object.values(row.byCourt)) {
      if (val > maxHeatCell) maxHeatCell = val;
    }
  }

  const exportUrl = (() => {
    const params = new URLSearchParams();
    if (fromDate) params.set("fromDate", fromDate);
    if (toDate) params.set("toDate", toDate);
    const qs = params.toString();
    return qs ? `/api/admin/reports/export?${qs}` : "/api/admin/reports/export";
  })();

  const orderedCourts: AdminCourtDto[] = [...courts].sort((a, b) =>
    a.name.localeCompare(b.name),
  );

  return (
    <div className="space-y-6">
      {/* Thanh công cụ lọc thời gian + Xuất Excel + Chốt ca Zalo */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
            <span className="font-semibold text-slate-500">Từ:</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => onFromDateChange(e.target.value)}
              className="bg-transparent font-semibold text-slate-800 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
            <span className="font-semibold text-slate-500">Đến:</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => onToDateChange(e.target.value)}
              className="bg-transparent font-semibold text-slate-800 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={onApplyDateFilter}
            className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-emerald-600"
          >
            Lọc thống kê
          </button>
          {(fromDate || toDate) && (
            <button
              type="button"
              onClick={onResetDateFilter}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Xem tất cả
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={exportUrl}
            download
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-600 hover:text-white"
          >
            <Download className="h-3.5 w-3.5" />
            Xuất Excel (.csv)
          </a>
          <button
            type="button"
            onClick={onCopyZaloShiftReport}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-emerald-600"
          >
            <Copy className="h-3.5 w-3.5" />
            {copiedShiftReport ? "Đã copy gửi Zalo!" : "Copy Chốt ca Zalo"}
          </button>
        </div>
      </section>

      {/* 4 Thẻ KPI Điều hành cao cấp */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="relative overflow-hidden rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-white via-white to-emerald-50/60 p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500">Tổng Doanh thu đã chốt</p>
              <p className="mt-2 text-2xl font-extrabold tracking-tight tabular-nums text-emerald-700">
                {formatVnd(summary.grandTotalRevenueVnd)}
              </p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <TrendingUp className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-2.5 text-[11px] font-medium text-slate-600">
            Tiền sân <strong>{formatCompactVnd(summary.totalCourtRevenueVnd)}</strong> · POS{" "}
            <strong className="text-sky-700">{formatCompactVnd(summary.totalServiceRevenueVnd)}</strong>
          </p>
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500">Tổng giờ sân khai thác</p>
              <p className="mt-2 text-2xl font-extrabold tracking-tight tabular-nums text-slate-900">
                {analytics.totalHoursBooked} <span className="text-sm font-bold text-slate-500">giờ</span>
              </p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Clock className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-2.5 text-[11px] font-medium text-slate-600">
            Trên <strong>{summary.totalBookings}</strong> lượt chốt · Trung bình{" "}
            <strong>{formatCompactVnd(analytics.avgOrderValueVnd)}</strong>/đơn
          </p>
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-sky-200/80 bg-gradient-to-br from-white via-white to-sky-50/50 p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500">Tỷ trọng Dịch vụ POS</p>
              <p className="mt-2 text-2xl font-extrabold tracking-tight tabular-nums text-sky-700">
                {posSharePercent}%
              </p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
              <ShoppingBag className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-2.5 text-[11px] font-medium text-slate-600">
            Cầu/Nước/Thuê vợt mang về <strong>{formatVnd(summary.totalServiceRevenueVnd)}</strong>
          </p>
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500">Tỷ lệ hoàn tất &amp; Hủy đơn</p>
              <p className="mt-2 text-2xl font-extrabold tracking-tight tabular-nums text-slate-900">
                {Number((100 - analytics.cancellationRatePercent).toFixed(1))}%
              </p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Activity className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-2.5 text-[11px] font-medium text-slate-600">
            Tỷ lệ hủy: <strong className="text-rose-600">{analytics.cancellationRatePercent}%</strong> · Thu đủ:{" "}
            <strong>{summary.paidBookingsCount}</strong> đơn
          </p>
        </div>
      </section>

      {/* Biểu đồ chính: Doanh thu theo ngày (AreaChart / BarChart chuyển đổi 1-click) */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <BarChart3 className="h-4 w-4 text-emerald-600" />
              Biểu đồ Doanh thu theo ngày (Tiền thuê sân vs Dịch vụ POS)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Di chuột vào từng điểm để xem chi tiết Tiền sân, Cầu/Nước và tổng số lượt chơi trong ngày
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-3 text-xs font-semibold">
              <span className="inline-flex items-center gap-1.5 text-emerald-700">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                Tiền sân
              </span>
              <span className="inline-flex items-center gap-1.5 text-sky-700">
                <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
                Cầu / Nước POS
              </span>
            </div>

            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setChartMode("AREA")}
                className={`rounded-lg px-3 py-1 transition ${
                  chartMode === "AREA"
                    ? "bg-white text-emerald-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Miền mượt
              </button>
              <button
                type="button"
                onClick={() => setChartMode("BAR")}
                className={`rounded-lg px-3 py-1 transition ${
                  chartMode === "BAR"
                    ? "bg-white text-emerald-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Cột chồng
              </button>
            </div>
          </div>
        </div>

        {chartData.length === 0 ? (
          <div className="flex h-72 items-center justify-center rounded-xl bg-slate-50 text-sm text-slate-500">
            Chưa có dữ liệu doanh thu đã chốt trong khoảng thời gian đã chọn.
          </div>
        ) : (
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {chartMode === "AREA" ? (
                <AreaChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                  <defs>
                    <linearGradient id="courtAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="posAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0ea5e9" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 12, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v: number) => formatCompactVnd(v)}
                    tick={{ fontSize: 12, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      formatVnd(Number(value ?? 0)),
                      name === "courtRevenueVnd" ? "Tiền thuê sân" : "Dịch vụ Cầu/Nước",
                    ]}
                    labelFormatter={(label) => `Ngày ${String(label)}`}
                    contentStyle={{
                      borderRadius: "14px",
                      border: "1px solid #e2e8f0",
                      fontSize: "12px",
                      boxShadow: "0 12px 30px -8px rgba(15, 23, 42, 0.14)",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="courtRevenueVnd"
                    stackId="rev"
                    stroke="#10b981"
                    strokeWidth={2.5}
                    fill="url(#courtAreaGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="serviceRevenueVnd"
                    stackId="rev"
                    stroke="#0ea5e9"
                    strokeWidth={2.5}
                    fill="url(#posAreaGrad)"
                  />
                </AreaChart>
              ) : (
                <BarChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 12, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v: number) => formatCompactVnd(v)}
                    tick={{ fontSize: 12, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      formatVnd(Number(value ?? 0)),
                      name === "courtRevenueVnd" ? "Tiền thuê sân" : "Dịch vụ Cầu/Nước",
                    ]}
                    labelFormatter={(label) => `Ngày ${String(label)}`}
                    contentStyle={{
                      borderRadius: "14px",
                      border: "1px solid #e2e8f0",
                      fontSize: "12px",
                      boxShadow: "0 12px 30px -8px rgba(15, 23, 42, 0.14)",
                    }}
                  />
                  <Bar
                    dataKey="courtRevenueVnd"
                    stackId="rev"
                    fill="#10b981"
                    radius={[0, 0, 6, 6]}
                    maxBarSize={42}
                  />
                  <Bar
                    dataKey="serviceRevenueVnd"
                    stackId="rev"
                    fill="#0ea5e9"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={42}
                  />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Hàng 2 Donut Charts: Cơ cấu Môn thể thao & Cơ cấu Thanh toán */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Donut 1: Cầu lông vs Pickleball */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Award className="h-4 w-4 text-emerald-600" />
            Cơ cấu Doanh thu theo Môn thể thao (8 Sân)
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            So sánh đóng góp giữa 4 sân Cầu lông và 4 sân Pickleball
          </p>

          <div className="mt-4 grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={analytics.sportBreakdown}
                    dataKey="revenueVnd"
                    nameKey="label"
                    innerRadius={52}
                    outerRadius={80}
                    paddingAngle={4}
                  >
                    {analytics.sportBreakdown.map((entry) => (
                      <Cell
                        key={entry.sportType}
                        fill={SPORT_COLORS[entry.sportType]}
                        stroke="none"
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(val: unknown) => formatVnd(Number(val ?? 0))}
                    contentStyle={{ borderRadius: "12px", fontSize: "12px" }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="space-y-3">
              {analytics.sportBreakdown.map((item) => (
                <div
                  key={item.sportType}
                  className="rounded-xl border border-slate-100 bg-slate-50/80 p-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-900">
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ backgroundColor: SPORT_COLORS[item.sportType] }}
                      />
                      {item.label}
                    </span>
                    <span className="text-xs font-extrabold tabular-nums text-emerald-700">
                      {formatVnd(item.revenueVnd)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {item.bookingsCount} lượt · {item.hoursBooked} giờ chơi · POS{" "}
                    {formatCompactVnd(item.serviceRevenueVnd)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Donut 2: Phương thức Thanh toán */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <CreditCard className="h-4 w-4 text-indigo-600" />
            Cơ cấu Hình thức Thanh toán
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Tỷ lệ khách chuyển khoản VietQR 100%, cọc 50% và thu tại quầy
          </p>

          <div className="mt-4 grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={analytics.paymentMix}
                    dataKey="revenueVnd"
                    nameKey="label"
                    innerRadius={52}
                    outerRadius={80}
                    paddingAngle={4}
                  >
                    {analytics.paymentMix.map((entry, idx) => (
                      <Cell
                        key={entry.method}
                        fill={PAYMENT_COLORS[idx % PAYMENT_COLORS.length]}
                        stroke="none"
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(val: unknown) => formatVnd(Number(val ?? 0))}
                    contentStyle={{ borderRadius: "12px", fontSize: "12px" }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="space-y-2">
              {analytics.paymentMix.map((pm, idx) => (
                <div
                  key={pm.method}
                  className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2 text-xs"
                >
                  <span className="inline-flex items-center gap-2 font-semibold text-slate-700">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor: PAYMENT_COLORS[idx % PAYMENT_COLORS.length],
                      }}
                    />
                    <span className="truncate">{pm.label}</span>
                  </span>
                  <span className="ml-2 shrink-0 font-bold tabular-nums text-slate-900">
                    {formatCompactVnd(pm.revenueVnd)}{" "}
                    <span className="text-[10px] font-medium text-slate-500">
                      ({pm.bookingsCount})
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Bản đồ nhiệt Khung giờ Vàng (Heatmap 05:00 -> 21:00 × 8 Sân) */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Flame className="h-4 w-4 text-amber-500" />
              Bản đồ nhiệt Mật độ Đặt sân theo Khung giờ (8 Sân × 05:00–22:00)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Nhận diện tức thì khung giờ vàng đông khách (xanh đậm) và các khung giờ thấp điểm cần tung khuyến mãi
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
            <span>Thấp</span>
            <span className="h-3.5 w-3.5 rounded bg-slate-100" />
            <span className="h-3.5 w-3.5 rounded bg-emerald-100" />
            <span className="h-3.5 w-3.5 rounded bg-emerald-300" />
            <span className="h-3.5 w-3.5 rounded bg-emerald-600" />
            <span>Cao điểm</span>
          </div>
        </div>

        <div className="smartcourt-scroll overflow-x-auto">
          <table className="w-full min-w-[760px] border-separate border-spacing-1 text-[11px]">
            <thead>
              <tr>
                <th className="w-36 rounded-lg bg-slate-100 px-2.5 py-2 text-left font-bold text-slate-700">
                  Sân / Giờ
                </th>
                {analytics.hourlyHeatmap.map((row) => (
                  <th
                    key={row.hour}
                    className={`rounded-lg px-1 py-1.5 text-center font-mono text-[10px] font-bold ${
                      row.hour >= "17:00"
                        ? "bg-amber-50 text-amber-800"
                        : "bg-slate-50 text-slate-600"
                    }`}
                  >
                    {row.hour.slice(0, 2)}h
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {orderedCourts.map((court) => (
                <tr key={court.id}>
                  <td className="rounded-lg bg-slate-50 px-2.5 py-2 font-semibold text-slate-800">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          court.sportType === "PICKLEBALL" ? "bg-sky-500" : "bg-emerald-500"
                        }`}
                      />
                      <span className="truncate">{court.name.split("—")[0]?.trim()}</span>
                    </div>
                  </td>
                  {analytics.hourlyHeatmap.map((row) => {
                    const count = row.byCourt[court.id] ?? 0;
                    return (
                      <td key={`${court.id}-${row.hour}`} className="p-0">
                        <div
                          title={`${court.name} · ${row.hour}: ${count} lượt đặt`}
                          className={`flex h-7 items-center justify-center rounded-md text-[10px] tabular-nums transition ${getHeatCellStyle(
                            count,
                            maxHeatCell,
                          )}`}
                        >
                          {count > 0 ? count : "·"}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Hàng Xếp hạng Hiệu suất 8 Sân + Top Mặt hàng POS bán chạy */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs lg:col-span-7">
          <h3 className="text-sm font-bold text-slate-900">
            Xếp hạng Hiệu suất Khai thác 8 Sân
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Tổng hợp doanh thu, số giờ đã chơi và điểm đánh giá trung bình theo từng sân
          </p>

          <div className="mt-4 space-y-3">
            {analytics.courtPerformance.map((cp, index) => {
              const barPct = Math.max(
                4,
                Math.round((cp.totalRevenueVnd / maxCourtRevenue) * 100),
              );
              return (
                <div key={cp.courtId} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-extrabold ${
                          index === 0
                            ? "bg-amber-400 text-slate-950"
                            : index === 1
                              ? "bg-slate-300 text-slate-900"
                              : index === 2
                                ? "bg-amber-700/20 text-amber-900"
                                : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {index + 1}
                      </span>
                      <span className="truncate font-bold text-slate-900">{cp.courtName}</span>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          cp.sportType === "PICKLEBALL"
                            ? "bg-sky-50 text-sky-700"
                            : "bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {cp.sportType === "PICKLEBALL" ? "Pickleball" : "Cầu lông"}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5">
                      <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-amber-600">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                        {cp.avgRating.toFixed(1)}
                      </span>
                      <span className="font-extrabold tabular-nums text-slate-900">
                        {formatVnd(cp.totalRevenueVnd)}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <div
                        style={{ width: `${barPct}%` }}
                        className={`h-full rounded-full ${
                          cp.sportType === "PICKLEBALL"
                            ? "bg-gradient-to-r from-sky-500 to-teal-400"
                            : "bg-gradient-to-r from-emerald-600 to-emerald-400"
                        }`}
                      />
                    </div>
                    <span className="w-24 shrink-0 text-right text-[10px] font-medium text-slate-500">
                      {cp.bookingsCount} lượt · {cp.hoursBooked}h
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Top POS bán chạy */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs lg:col-span-5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <ShoppingBag className="h-4 w-4 text-sky-600" />
            Top Mặt hàng POS Bán chạy
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Ống cầu, nước uống &amp; thuê vợt mang lại doanh thu cao nhất
          </p>

          {analytics.topServices.length === 0 ? (
            <p className="mt-8 text-center text-xs text-slate-500">
              Chưa có dữ liệu dịch vụ POS trong giai đoạn lọc.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {analytics.topServices.map((svc) => {
                const widthPct = Math.max(
                  6,
                  Math.round((svc.revenueVnd / maxServiceRev) * 100),
                );
                return (
                  <div key={svc.serviceItemId} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="truncate font-semibold text-slate-800">{svc.name}</span>
                      <span className="ml-2 shrink-0 font-bold tabular-nums text-sky-700">
                        {formatVnd(svc.revenueVnd)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div
                          style={{ width: `${widthPct}%` }}
                          className="h-full rounded-full bg-gradient-to-r from-sky-500 to-indigo-500"
                        />
                      </div>
                      <span className="w-16 shrink-0 text-right text-[10px] font-semibold text-slate-500">
                        {svc.quantitySold} {svc.unit}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
