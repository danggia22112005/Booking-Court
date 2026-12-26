"use client";

import {
  BarChart3,
  CalendarRange,
  CheckCircle2,
  ExternalLink,
  Grid3X3,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  Settings,
  ShoppingBag,
  Tags,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { AdminAiCopilot } from "@/components/admin-ai-copilot";
import {
  AdminAnalyticsCharts,
  AdminOverviewMiniChart,
} from "@/components/admin-analytics-charts";
import { AdminClubSettingsPanel } from "@/components/admin-club-settings-panel";
import { AdminCustomersCrm } from "@/components/admin-customers-crm";
import { AdminLiveCourtBoard } from "@/components/admin-live-court-board";
import { MonthlyBookingPanel } from "@/components/monthly-booking-panel";
import { getCourtVisualMeta } from "@/lib/court-visuals";
import type { SessionUserDto } from "@/schemas/auth.schema";
import type { PaymentMethodType } from "@/schemas/booking.schema";
import type {
  AdminCustomerCrmDto,
  AdminLiveBoardResponseDto,
} from "@/schemas/notification-crm.schema";
import type {
  AdminBookingRowDto,
  AdminCourtDto,
  AdminOverviewResponseDto,
  ServiceItemDto,
} from "@/schemas/pos-admin.schema";

export type AdminPortalTab =
  | "overview"
  | "live-board"
  | "approvals"
  | "counter-booking"
  | "customers"
  | "revenue"
  | "config";

interface AdminPosWorkspaceProps {
  adminUser: SessionUserDto | null;
  initialData: AdminOverviewResponseDto;
  initialTab?: AdminPortalTab;
  todayDate: string;
  initialLiveBoard: AdminLiveBoardResponseDto;
  initialCustomers: AdminCustomerCrmDto[];
}

const CATEGORY_LABELS: Record<ServiceItemDto["category"], string> = {
  SHUTTLECOCK: "Ống cầu & Bóng",
  DRINK: "Nước uống lạnh",
  RENTAL: "Thuê vợt",
  OTHER: "Phụ kiện khác",
};

const PAYMENT_METHOD_LABELS: Record<PaymentMethodType, string> = {
  VIETQR_FULL: "VietQR 100%",
  VIETQR_DEPOSIT_50: "Cọc 50% VietQR",
  PAY_AT_COUNTER: "Tại quầy",
  CASH: "Tiền mặt",
};

const PAYMENT_BADGE: Record<
  AdminBookingRowDto["paymentStatus"],
  { label: string; className: string }
> = {
  PAID: {
    label: "Đã thu đủ 100%",
    className: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  DEPOSITED: {
    label: "Đã cọc 50%",
    className: "bg-teal-100 text-teal-800 border-teal-200",
  },
  PENDING_APPROVAL: {
    label: "Đã gửi ảnh QR · Chờ duyệt",
    className: "bg-amber-100 text-amber-900 border-amber-300",
  },
  UNPAID: {
    label: "Chưa thu",
    className: "bg-slate-100 text-slate-700 border-slate-200",
  },
  REJECTED: {
    label: "Đã từ chối",
    className: "bg-rose-100 text-rose-700 border-rose-200",
  },
};

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)} VNĐ`;
}

function formatDateVi(dateStr: string): string {
  const [yyyy, mm, dd] = dateStr.split("-");
  if (!yyyy || !mm || !dd) return dateStr;
  return `${dd}/${mm}/${yyyy}`;
}

export function AdminPosWorkspace({
  adminUser,
  initialData,
  initialTab = "overview",
  todayDate,
  initialLiveBoard,
  initialCustomers,
}: AdminPosWorkspaceProps) {
  const [overview, setOverview] = useState<AdminOverviewResponseDto>(initialData);
  const [crmCustomers, setCrmCustomers] = useState<AdminCustomerCrmDto[]>(initialCustomers);
  const [monthlyCustomerId, setMonthlyCustomerId] = useState<string>(
    initialCustomers[0]?.id ?? "",
  );
  const [activeTab, setActiveTab] = useState<AdminPortalTab>(initialTab);
  const [configSubTab, setConfigSubTab] = useState<"courts" | "menu" | "vietqr">("courts");
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [zoomedProofImage, setZoomedProofImage] = useState<string | null>(null);

  // Bộ lọc Lịch sử Hóa đơn & Báo cáo
  const [search, setSearch] = useState<string>("");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [paymentFilter, setPaymentFilter] = useState<string>("");
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  const [reviewingBookingId, setReviewingBookingId] = useState<string | null>(null);
  const [copiedShiftReport, setCopiedShiftReport] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Form thêm mặt hàng dịch vụ mới vào Menu Quầy (nằm gọn trong tab Cấu hình Sân, Menu & VietQR)
  const [newServiceName, setNewServiceName] = useState<string>("");
  const [newServiceCategory, setNewServiceCategory] =
    useState<ServiceItemDto["category"]>("DRINK");
  const [newServiceUnit, setNewServiceUnit] = useState<string>("Chai");
  const [newServicePrice, setNewServicePrice] = useState<number>(15000);
  const [isCreatingService, setIsCreatingService] = useState<boolean>(false);

  // Chỉnh bảng giá 3 khung (Giờ thường / Giờ vàng / Cuối tuần / Mốc giờ vàng) tại Tab Sân bãi
  const [courtPriceDrafts, setCourtPriceDrafts] = useState<
    Record<
      string,
      {
        pricePerHour: number;
        peakPricePerHour: number;
        weekendPricePerHour: number;
        peakStartTime: string;
      }
    >
  >(() => {
    const map: Record<
      string,
      {
        pricePerHour: number;
        peakPricePerHour: number;
        weekendPricePerHour: number;
        peakStartTime: string;
      }
    > = {};
    for (const c of initialData.courts) {
      map[c.id] = {
        pricePerHour: c.pricePerHour,
        peakPricePerHour: c.peakPricePerHour,
        weekendPricePerHour: c.weekendPricePerHour,
        peakStartTime: c.peakStartTime,
      };
    }
    return map;
  });
  const [savingCourtId, setSavingCourtId] = useState<string | null>(null);

  // Gom các đơn chờ duyệt theo recurringGroupId để Chủ sân nhìn gọn 1 thẻ / 1 gói tháng và bấm duyệt 1 lần
  const groupedPendingCards = useMemo(() => {
    const seenGroups = new Set<string>();
    const cards: Array<{
      primary: AdminBookingRowDto;
      sessions: AdminBookingRowDto[];
      groupTotalVnd: number;
      groupDepositVnd: number;
    }> = [];

    for (const item of overview.pendingQueue) {
      if (item.recurringGroupId) {
        if (seenGroups.has(item.recurringGroupId)) continue;
        seenGroups.add(item.recurringGroupId);
        const groupRows = overview.pendingQueue.filter(
          (b) => b.recurringGroupId === item.recurringGroupId,
        );
        cards.push({
          primary: item,
          sessions: groupRows,
          groupTotalVnd: groupRows.reduce((s, r) => s + r.grandTotalVnd, 0),
          groupDepositVnd: groupRows.reduce(
            (s, r) => s + (r.depositAmountVnd > 0 ? r.depositAmountVnd : r.courtTotalVnd),
            0,
          ),
        });
      } else {
        cards.push({
          primary: item,
          sessions: [item],
          groupTotalVnd: item.grandTotalVnd,
          groupDepositVnd:
            item.depositAmountVnd > 0 ? item.depositAmountVnd : item.courtTotalVnd,
        });
      }
    }
    return cards;
  }, [overview.pendingQueue]);

  const refreshOverview = useCallback(
    async (overrides?: {
      search?: string;
      fromDate?: string;
      toDate?: string;
      paymentStatus?: string;
    }): Promise<void> => {
      setIsRefreshing(true);
      setErrorMsg(null);
      try {
        const params = new URLSearchParams();
        const s = overrides?.search ?? search;
        const fd = overrides?.fromDate ?? fromDate;
        const td = overrides?.toDate ?? toDate;
        const ps = overrides?.paymentStatus ?? paymentFilter;

        if (s.trim()) params.set("search", s.trim());
        if (fd) params.set("fromDate", fd);
        if (td) params.set("toDate", td);
        if (ps) params.set("paymentStatus", ps);

        const response = await fetch(`/api/admin/overview?${params.toString()}`, {
          cache: "no-store",
        });
        const json: unknown = await response.json();
        if (!response.ok) {
          const msg =
            typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
              ? json.error
              : "Không thể tải dữ liệu quản trị.";
          setErrorMsg(msg);
          return;
        }
        setOverview(json as AdminOverviewResponseDto);
      } catch {
        setErrorMsg("Mất kết nối máy chủ khi tải dữ liệu quản trị.");
      } finally {
        setIsRefreshing(false);
      }
    },
    [search, fromDate, toDate, paymentFilter],
  );

  /**
   * Duyệt chốt đơn (100% / Cọc 50% / Thu tại quầy) hoặc Từ chối & Nhả sân ngay.
   */
  async function handleReviewBooking(
    bookingId: string,
    decision: "APPROVE_PAID" | "APPROVE_DEPOSIT" | "APPROVE_COUNTER" | "REJECT",
    applyToGroup = true,
  ): Promise<void> {
    setReviewingBookingId(bookingId);
    setErrorMsg(null);
    setStatusMessage(null);

    try {
      const response = await fetch(`/api/admin/bookings/${bookingId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          applyToGroup,
        }),
      });
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể xử lý duyệt đơn này.";
        setErrorMsg(msg);
        return;
      }

      const res = json as { message: string };
      setStatusMessage(res.message);
      await refreshOverview();
    } catch {
      setErrorMsg("Mất kết nối khi duyệt đơn đặt sân.");
    } finally {
      setReviewingBookingId(null);
    }
  }

  async function handleCreateServiceItem(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    setIsCreatingService(true);
    setErrorMsg(null);
    setStatusMessage(null);

    try {
      const response = await fetch("/api/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newServiceName.trim(),
          category: newServiceCategory,
          unit: newServiceUnit.trim(),
          unitPrice: newServicePrice,
        }),
      });

      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể thêm mặt hàng mới.";
        setErrorMsg(msg);
        return;
      }

      setNewServiceName("");
      setStatusMessage("Đã thêm mặt hàng mới vào Menu Quầy POS!");
      await refreshOverview();
    } catch {
      setErrorMsg("Mất kết nối khi thêm mặt hàng mới.");
    } finally {
      setIsCreatingService(false);
    }
  }

  async function handleUpdateCourt(
    court: AdminCourtDto,
    updates: {
      pricePerHour?: number;
      peakPricePerHour?: number;
      weekendPricePerHour?: number;
      peakStartTime?: string;
      status?: "ACTIVE" | "MAINTENANCE";
    },
  ): Promise<void> {
    setSavingCourtId(court.id);
    setErrorMsg(null);
    setStatusMessage(null);

    try {
      const response = await fetch("/api/admin/courts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courtId: court.id,
          ...updates,
        }),
      });

      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể cập nhật sân.";
        setErrorMsg(msg);
        return;
      }

      setStatusMessage(`Đã lưu thay đổi cho ${court.name}.`);
      await refreshOverview();
    } catch {
      setErrorMsg("Mất kết nối khi lưu cấu hình sân.");
    } finally {
      setSavingCourtId(null);
    }
  }

  async function handleCopyZaloShiftReport(): Promise<void> {
    const lines = [
      `📊 BÁO CÁO CHỐT CA SMARTCOURT (${formatDateVi(todayDate)})`,
      `• Lượt sân đã chốt: ${overview.summary.totalBookings} lượt (Thu đủ: ${overview.summary.paidBookingsCount} | Cọc 50%: ${overview.summary.depositedBookingsCount} | Chưa thu: ${overview.summary.unpaidBookingsCount})`,
      `• Tiền thuê sân: ${formatVnd(overview.summary.totalCourtRevenueVnd)}`,
      `• Doanh thu POS (Cầu/Nước/Vợt): ${formatVnd(overview.summary.totalServiceRevenueVnd)}`,
      `👉 TỔNG DOANH THU: ${formatVnd(overview.summary.grandTotalRevenueVnd)}`,
      `• Đơn đang chờ duyệt VietQR: ${groupedPendingCards.length} đơn`,
      `👤 Người lập báo cáo: ${adminUser?.fullName ?? "Quản trị viên"}`,
    ];

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedShiftReport(true);
      setStatusMessage("Đã sao chép Báo cáo Chốt ca chuẩn định dạng gửi Zalo!");
      setTimeout(() => setCopiedShiftReport(false), 2500);
    } catch {
      setErrorMsg("Trình duyệt không cấp quyền sao chép clipboard.");
    }
  }

  async function handleLogout(): Promise<void> {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/login");
  }

  const groupedServices = useMemo(() => {
    const groups: Record<ServiceItemDto["category"], ServiceItemDto[]> = {
      SHUTTLECOCK: [],
      DRINK: [],
      RENTAL: [],
      OTHER: [],
    };
    for (const s of overview.services) {
      groups[s.category].push(s);
    }
    return groups;
  }, [overview.services]);

  const sidebarItems: ReadonlyArray<{
    id: AdminPortalTab;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = [
    { id: "overview", label: "Tổng quan & AI Cố vấn", icon: LayoutDashboard },
    { id: "live-board", label: "Điều hành Sân & Quầy POS", icon: Grid3X3 },
    {
      id: "approvals",
      label: "Duyệt đơn VietQR",
      icon: CheckCircle2,
      badge: groupedPendingCards.length,
    },
    { id: "counter-booking", label: "Đặt lịch tháng", icon: CalendarRange },
    { id: "customers", label: "Khách hàng (CRM)", icon: Users },
    { id: "revenue", label: "Thống kê & Lịch sử Bill", icon: BarChart3 },
    { id: "config", label: "Cấu hình Sân, Menu & QR", icon: Settings },
  ];

  const activeTitle =
    sidebarItems.find((item) => item.id === activeTab)?.label ?? "Cổng Quản trị Chủ sân";

  return (
    <div className="smartcourt-canvas flex min-h-screen text-slate-900">
      {/* ==================== SIDEBAR TỐI TÁCH BIỆT HOÀN TOÀN (CỔNG CHỦ SÂN) ==================== */}
      <aside
        className={`${
          mobileMenuOpen ? "fixed inset-y-0 left-0 z-50 flex shadow-2xl" : "hidden"
        } w-64 shrink-0 flex-col bg-slate-950 text-slate-100 lg:sticky lg:top-0 lg:flex lg:h-screen`}
      >
        <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-500 text-sm font-extrabold text-slate-950 shadow-sm">
              SC
            </div>
            <div>
              <p className="text-sm font-extrabold tracking-tight text-white">
                SmartCourt Manager
              </p>
              <p className="text-[11px] font-medium text-emerald-400">
                {overview.courts.length} Sân · Quản trị Chủ sân
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Đóng menu"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          <p className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Nghiệp vụ Chủ sân (Alobo)
          </p>
          {sidebarItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold transition ${
                  isActive
                    ? "bg-gradient-to-r from-emerald-500 to-teal-400 text-slate-950 shadow-sm"
                    : "text-slate-300 hover:bg-slate-900 hover:text-white"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? "text-slate-950" : "text-slate-400"
                    }`}
                  />
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                      isActive
                        ? "bg-slate-950 text-emerald-400"
                        : "bg-amber-500 text-slate-950"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Chân Sidebar: Hồ sơ Chủ sân + Chuyển sang giao diện Khách + Đăng xuất */}
        <div className="space-y-2.5 border-t border-slate-800/80 p-4">
          {adminUser && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/90 px-3 py-2.5">
              <p className="truncate text-xs font-bold text-white">{adminUser.fullName}</p>
              <p className="truncate text-[10px] text-slate-400">{adminUser.email}</p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <Link
              href="/booking"
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 text-[11px] font-semibold text-slate-200 transition hover:border-emerald-500 hover:text-emerald-300"
            >
              Trang Khách
              <ExternalLink className="h-3 w-3" />
            </Link>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-rose-900/60 bg-rose-950/50 px-2.5 py-2 text-[11px] font-semibold text-rose-300 transition hover:bg-rose-600 hover:text-white"
            >
              <LogOut className="h-3 w-3" />
              Đăng xuất
            </button>
          </div>
        </div>
      </aside>

      {/* Lớp nền mờ khi mở Sidebar trên màn hình nhỏ */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs lg:hidden"
        />
      )}

      {/* ==================== KHU VỰC NỘI DUNG CHÍNH CỔNG CHỦ SÂN ==================== */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar riêng của Cổng Chủ sân */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-slate-200/80 bg-white/90 px-4 py-3.5 backdrop-blur-xl sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 lg:hidden"
            >
              <Menu className="h-4 w-4" />
              Menu
            </button>
            <div>
              <h1 className="text-base font-extrabold text-slate-900 sm:text-lg">
                {activeTitle}
              </h1>
              <p className="text-[11px] text-slate-500">
                {overview.clubSettings.clubName} · {overview.courts.length} Sân hoạt động · Đồng bộ
                Neon real-time
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {groupedPendingCards.length > 0 && activeTab !== "approvals" && (
              <button
                type="button"
                onClick={() => setActiveTab("approvals")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 transition hover:bg-amber-100"
              >
                <span className="h-2 w-2 animate-pulse rounded-full bg-amber-500" />
                {groupedPendingCards.length} đơn chờ duyệt
              </button>
            )}
            <button
              type="button"
              disabled={isRefreshing}
              onClick={() => void refreshOverview()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
              {isRefreshing ? "Đang tải..." : "Làm mới"}
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Đăng xuất Cổng Chủ sân"
              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50/80 px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-600 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Đăng xuất</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 p-4 sm:p-6">
          {statusMessage && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
              {statusMessage}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
              {errorMsg}
            </div>
          )}

          {/* ==================== TAB 1: TỔNG QUAN & AI CỐ VẤN ==================== */}
          {activeTab === "overview" && (
            <div className="space-y-6">
              {/* 4 Thẻ KPI hiện đại */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-white via-white to-emerald-50/60 p-5 shadow-xs">
                  <div className="flex items-start justify-between">
                    <p className="text-xs font-semibold text-slate-500">
                      Tổng doanh thu đã chốt
                    </p>
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                      <TrendingUp className="h-4 w-4" />
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-extrabold tabular-nums text-emerald-700">
                    {formatVnd(overview.summary.grandTotalRevenueVnd)}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {overview.summary.totalBookings} lượt chốt · {overview.analytics.totalHoursBooked}h khai thác
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
                  <div className="flex items-start justify-between">
                    <p className="text-xs font-semibold text-slate-500">Doanh thu Tiền sân</p>
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                      <Grid3X3 className="h-4 w-4" />
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-extrabold tabular-nums text-slate-900">
                    {formatVnd(overview.summary.totalCourtRevenueVnd)}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Thu đủ: {overview.summary.paidBookingsCount} · Cọc 50%:{" "}
                    {overview.summary.depositedBookingsCount}
                  </p>
                </div>

                <div className="rounded-2xl border border-sky-200/80 bg-gradient-to-br from-white via-white to-sky-50/50 p-5 shadow-xs">
                  <div className="flex items-start justify-between">
                    <p className="text-xs font-semibold text-slate-500">
                      Doanh thu POS (Cầu / Nước)
                    </p>
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
                      <ShoppingBag className="h-4 w-4" />
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-extrabold tabular-nums text-sky-700">
                    {formatVnd(overview.summary.totalServiceRevenueVnd)}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {overview.services.length} mặt hàng đang bán tại quầy
                  </p>
                </div>

                <div className="rounded-2xl border border-amber-300 bg-gradient-to-br from-amber-50/90 to-white p-5 shadow-xs">
                  <div className="flex items-start justify-between">
                    <p className="text-xs font-semibold text-amber-900">
                      Hàng đợi duyệt VietQR
                    </p>
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                      <CheckCircle2 className="h-4 w-4" />
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-extrabold tabular-nums text-amber-900">
                    {groupedPendingCards.length} đơn cần duyệt
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("approvals")}
                    className="mt-1.5 text-xs font-bold text-amber-800 underline hover:text-amber-950"
                  >
                    Mở hàng đợi duyệt đơn →
                  </button>
                </div>
              </div>

              {/* Biểu đồ xu hướng doanh thu 14 ngày & tỷ trọng 2 môn ngay tại Tổng quan */}
              <AdminOverviewMiniChart
                dailyRevenue={overview.dailyRevenue}
                analytics={overview.analytics}
                onOpenFullAnalytics={() => setActiveTab("revenue")}
              />

              {/* Lối tắt nghiệp vụ nhanh */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <button
                  type="button"
                  onClick={() => setActiveTab("approvals")}
                  className="group rounded-2xl border border-amber-200 bg-white p-4 text-left shadow-xs transition hover:border-amber-400 hover:shadow-md"
                >
                  <p className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <CheckCircle2 className="h-4 w-4 text-amber-600" />
                    Duyệt ảnh chuyển khoản VietQR ({groupedPendingCards.length})
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    Đối chiếu ảnh chụp biên lai khách gửi lên, duyệt chốt sân hoặc từ chối nhả ô
                    ngay lập tức.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("live-board")}
                  className="group rounded-2xl border border-emerald-200 bg-white p-4 text-left shadow-xs transition hover:border-emerald-400 hover:shadow-md"
                >
                  <p className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Grid3X3 className="h-4 w-4 text-emerald-600" />
                    Sơ đồ Điều hành {overview.courts.length} Sân (Check-in &amp; POS)
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    Bấm thẳng vào ô sân để Check-in nhận sân, duyệt QR, gọi Cầu/Nước hoặc tạo lịch
                    khách vãng lai ngay tại quầy.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("config");
                    setConfigSubTab("vietqr");
                  }}
                  className="group rounded-2xl border border-sky-200 bg-white p-4 text-left shadow-xs transition hover:border-sky-400 hover:shadow-md"
                >
                  <p className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Settings className="h-4 w-4 text-sky-600" />
                    Cấu hình Sân, Menu &amp; VietQR
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    Đổi STK nhận tiền {overview.clubSettings.bankCode} ({overview.clubSettings.bankAccountNumber}), bảng giá 3 khung 8 sân &amp; menu nước uống.
                  </p>
                </button>
              </div>

              {/* Luồng AI #3: AI Cố vấn Chủ sân */}
              <AdminAiCopilot />
            </div>
          )}

          {/* ==================== TAB 1B: SƠ ĐỒ ĐIỀU HÀNH SÂN & QUẦY POS (HỢP NHẤT) ==================== */}
          {activeTab === "live-board" && (
            <AdminLiveCourtBoard
              initialDate={todayDate}
              initialBoard={initialLiveBoard}
              services={overview.services}
              customers={crmCustomers}
              onDataMutated={refreshOverview}
              onOpenMenuConfig={() => {
                setActiveTab("config");
                setConfigSubTab("menu");
              }}
              onCustomerCreated={(newCustomer) => {
                setCrmCustomers((prev) =>
                  prev.some((c) => c.id === newCustomer.id)
                    ? prev
                    : [newCustomer, ...prev],
                );
              }}
            />
          )}

          {/* ==================== TAB 2: HÀNG ĐỢI DUYỆT ĐƠN VIETQR & GIỮ CHỖ ==================== */}
          {activeTab === "approvals" && (
            <section className="space-y-4">
              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-950">
                <p className="text-sm font-bold">
                  Hàng đợi Duyệt đơn đặt sân &amp; Đối chiếu minh chứng VietQR
                </p>
                <p className="mt-1 leading-relaxed">
                  Mọi đơn khách đặt từ Giao diện Khách hàng (ngày lẻ hoặc gói tháng) đều ở trạng
                  thái <strong>Giữ chỗ / Chờ duyệt</strong> tại đây cho tới khi Chủ sân bấm{" "}
                  <strong>Duyệt chốt đơn</strong> hoặc <strong>Từ chối &amp; Nhả sân</strong>.
                </p>
              </div>

              {groupedPendingCards.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
                  <p className="text-base font-bold text-slate-800">
                    🎉 Hiện không có đơn nào đang chờ duyệt!
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Khi khách hàng đặt sân mới hoặc gửi ảnh chuyển khoản VietQR từ Cổng Khách hàng,
                    đơn sẽ xuất hiện ngay tại đây.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {groupedPendingCards.map((card) => {
                    const b = card.primary;
                    const isGroup = card.sessions.length > 1;
                    const isBusy = reviewingBookingId === b.id;
                    const hasProof = b.paymentStatus === "PENDING_APPROVAL";

                    return (
                      <article
                        key={b.id}
                        className={`flex flex-col justify-between rounded-2xl border-2 bg-white p-5 shadow-xs ${
                          hasProof ? "border-amber-400" : "border-slate-200"
                        }`}
                      >
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-xs font-bold text-slate-500">
                                  {b.invoiceCode}
                                </span>
                                <span
                                  className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                                    hasProof
                                      ? "border-amber-300 bg-amber-100 text-amber-900"
                                      : "border-slate-300 bg-slate-100 text-slate-700"
                                  }`}
                                >
                                  {hasProof
                                    ? "Đã gửi minh chứng QR"
                                    : b.paymentMethod === "PAY_AT_COUNTER"
                                      ? "Chờ duyệt (Thanh toán tại quầy)"
                                      : "Đang giữ chỗ 15p (Chưa tải ảnh)"}
                                </span>
                                <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                                  {PAYMENT_METHOD_LABELS[b.paymentMethod]}
                                </span>
                                {isGroup && (
                                  <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                    Gói {card.sessions.length} buổi
                                  </span>
                                )}
                              </div>

                              <h3 className="mt-1.5 text-base font-bold text-slate-900">
                                {b.customerName}{" "}
                                {b.customerPhone && (
                                  <span className="text-xs font-medium text-slate-500">
                                    ({b.customerPhone})
                                  </span>
                                )}
                              </h3>
                              <p className="text-xs text-slate-600">
                                {b.courtName} ·{" "}
                                <strong>{formatDateVi(b.bookingDate)}</strong> ({b.startTime}–
                                {b.endTime})
                                {isGroup && ` và ${card.sessions.length - 1} buổi khác`}
                              </p>
                            </div>

                            <div className="text-right">
                              <p className="text-base font-extrabold text-emerald-700">
                                {formatVnd(card.groupTotalVnd)}
                              </p>
                              {b.paymentMethod === "VIETQR_DEPOSIT_50" && (
                                <p className="text-[11px] font-bold text-amber-800">
                                  Cọc 50%: {formatVnd(card.groupDepositVnd)}
                                </p>
                              )}
                            </div>
                          </div>

                          {/* Danh sách buổi nếu là gói tháng / nhiều sân */}
                          {isGroup && (
                            <div className="max-h-28 space-y-1 overflow-y-auto rounded-xl bg-slate-50 p-2.5 text-[11px]">
                              {card.sessions.map((s, idx) => (
                                <div key={s.id} className="flex justify-between text-slate-700">
                                  <span>
                                    #{idx + 1} {formatDateVi(s.bookingDate)} · {s.startTime}–
                                    {s.endTime} ({s.courtName.split("—")[0]?.trim()})
                                  </span>
                                  <span className="font-semibold">
                                    {formatVnd(s.courtTotalVnd)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Ghi chú & Ảnh chụp biên lai chuyển khoản khách đã gửi */}
                          {b.paymentProofNote && (
                            <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-950">
                              <strong>Ghi chú khách gửi:</strong> {b.paymentProofNote}
                            </div>
                          )}

                          {b.paymentProofImage && (
                            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2">
                              <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-600">
                                <span>Ảnh biên lai chuyển khoản khách tải lên:</span>
                                <button
                                  type="button"
                                  onClick={() => setZoomedProofImage(b.paymentProofImage)}
                                  className="text-emerald-700 hover:underline"
                                >
                                  Phóng to ↗
                                </button>
                              </div>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={b.paymentProofImage}
                                alt="Biên lai chuyển khoản"
                                onClick={() => setZoomedProofImage(b.paymentProofImage)}
                                className="max-h-48 w-full cursor-pointer rounded-lg object-contain bg-white"
                              />
                            </div>
                          )}
                        </div>

                        {/* Nút hành động duyệt / từ chối */}
                        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleReviewBooking(b.id, "APPROVE_PAID", true)}
                            className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {isBusy
                              ? "Đang duyệt..."
                              : isGroup
                                ? `✓ Duyệt thu 100% (${card.sessions.length} buổi)`
                                : "✓ Duyệt thu 100%"}
                          </button>

                          {b.paymentMethod === "VIETQR_DEPOSIT_50" && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleReviewBooking(b.id, "APPROVE_DEPOSIT", true)
                              }
                              className="rounded-xl border border-teal-300 bg-teal-50 px-3 py-2 text-xs font-bold text-teal-900 hover:bg-teal-100 disabled:opacity-50"
                            >
                              ✓ Duyệt cọc 50%
                            </button>
                          )}

                          {b.paymentMethod === "PAY_AT_COUNTER" && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleReviewBooking(b.id, "APPROVE_COUNTER", true)
                              }
                              className="rounded-xl border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-900 hover:bg-sky-100 disabled:opacity-50"
                            >
                              ✓ Chốt sân (Thu tại quầy)
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleReviewBooking(b.id, "REJECT", true)}
                            className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-600 hover:text-white disabled:opacity-50"
                          >
                            ✕ Từ chối &amp; Nhả sân
                          </button>

                          <Link
                            href={`/invoice/${b.id}`}
                            className="ml-auto rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Xem Bill
                          </Link>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* ==================== TAB 3: ĐẶT LỊCH THÁNG TẠI QUẦY (ALOBO) ==================== */}
          {activeTab === "counter-booking" && (
            <div className="space-y-4">
              <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    Chọn khách hàng đặt gói lịch tháng cố định tại quầy
                  </p>
                  <p className="text-xs text-slate-500">
                    Chủ sân chọn hình thức thanh toán (Tiền mặt / VietQR / Cọc 50% / Ghi nợ) và chốt
                    ngay cả gói tháng.
                  </p>
                </div>
                <select
                  value={monthlyCustomerId}
                  onChange={(e) => setMonthlyCustomerId(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900 sm:w-80"
                >
                  {crmCustomers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} {c.phone ? `— ${c.phone}` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <MonthlyBookingPanel
                portalMode="ADMIN"
                initialDate={todayDate}
                selectedUserId={monthlyCustomerId}
                isAuthenticatedCustomer={true}
                onBookingCreated={() => void refreshOverview()}
              />
            </div>
          )}

          {/* ==================== TAB 3B: QUẢN LÝ KHÁCH HÀNG (CRM) ==================== */}
          {activeTab === "customers" && (
            <AdminCustomersCrm
              customers={crmCustomers}
              onCustomersUpdated={setCrmCustomers}
            />
          )}

          {/* ==================== TAB 5: THỐNG KÊ BI & LỊCH SỬ HÓA ĐƠN (HỢP NHẤT) ==================== */}
          {activeTab === "revenue" && (
            <div className="space-y-6">
              <AdminAnalyticsCharts
                overview={overview}
                fromDate={fromDate}
                toDate={toDate}
                onFromDateChange={setFromDate}
                onToDateChange={setToDate}
                onApplyDateFilter={() => void refreshOverview()}
                onResetDateFilter={() => {
                  setFromDate("");
                  setToDate("");
                  void refreshOverview({ fromDate: "", toDate: "" });
                }}
                onCopyZaloShiftReport={() => void handleCopyZaloShiftReport()}
                copiedShiftReport={copiedShiftReport}
              />

              {/* Lịch sử Hóa đơn / Tra cứu & In lại Bill (gọn gàng, không trùng nhập POS) */}
              <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
                <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Lịch sử Hóa đơn &amp; Tra cứu In lại Bill ({overview.bookings.length} đơn)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Để nhập thêm Cầu/Nước hoặc Hủy sân trực tiếp, thao tác nhanh trên{" "}
                      <button
                        type="button"
                        onClick={() => setActiveTab("live-board")}
                        className="font-bold text-emerald-700 hover:underline"
                      >
                        Điều hành Sân &amp; Quầy POS →
                      </button>
                    </p>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void refreshOverview();
                    }}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Tìm khách, SĐT, tên sân..."
                      className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                    />
                    <select
                      value={paymentFilter}
                      onChange={(e) => setPaymentFilter(e.target.value)}
                      className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    >
                      <option value="">Tất cả thanh toán</option>
                      <option value="PAID">Đã thu đủ</option>
                      <option value="DEPOSITED">Đã cọc 50%</option>
                      <option value="PENDING_APPROVAL">Chờ duyệt QR</option>
                      <option value="UNPAID">Chưa thu</option>
                    </select>
                    <button
                      type="submit"
                      className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-600"
                    >
                      Tìm
                    </button>
                  </form>
                </div>

                <div className="smartcourt-scroll overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full min-w-[720px] text-left text-xs">
                    <thead className="bg-slate-900 text-white">
                      <tr>
                        <th className="px-3.5 py-2.5">Mã Bill</th>
                        <th className="px-3.5 py-2.5">Khách hàng</th>
                        <th className="px-3.5 py-2.5">Sân &amp; Khung giờ</th>
                        <th className="px-3.5 py-2.5">Trạng thái</th>
                        <th className="px-3.5 py-2.5 text-right">Tổng Bill</th>
                        <th className="px-3.5 py-2.5 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {overview.bookings.slice(0, 30).map((b) => {
                        const isCancelled = b.status === "CANCELLED";
                        const payMeta = PAYMENT_BADGE[b.paymentStatus];
                        return (
                          <tr key={b.id} className="hover:bg-slate-50/80">
                            <td className="px-3.5 py-2.5 font-mono font-bold text-slate-600">
                              {b.invoiceCode}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <p className="font-bold text-slate-900">{b.customerName}</p>
                              <p className="text-[10px] text-slate-500">
                                {b.customerPhone ?? "—"}
                              </p>
                            </td>
                            <td className="px-3.5 py-2.5">
                              <p className="font-semibold text-slate-800">
                                {b.courtName.split("—")[0]?.trim()}
                              </p>
                              <p className="text-[10px] text-slate-500">
                                {formatDateVi(b.bookingDate)} · {b.startTime}–{b.endTime}
                              </p>
                            </td>
                            <td className="px-3.5 py-2.5">
                              <span
                                className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                  isCancelled
                                    ? "border-rose-200 bg-rose-50 text-rose-700"
                                    : payMeta.className
                                }`}
                              >
                                {isCancelled ? "Đã hủy" : payMeta.label}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-right">
                              <p className="font-extrabold tabular-nums text-emerald-700">
                                {formatVnd(b.grandTotalVnd)}
                              </p>
                              {b.serviceTotalVnd > 0 && (
                                <p className="text-[10px] font-medium text-sky-700">
                                  (gồm {formatVnd(b.serviceTotalVnd)} POS)
                                </p>
                              )}
                            </td>
                            <td className="px-3.5 py-2.5 text-right">
                              <Link
                                href={`/invoice/${b.id}`}
                                className="inline-flex rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-600"
                              >
                                Xem Bill
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* ==================== TAB 6: CẤU HÌNH SÂN, MENU QUẦY & VIETQR (HỢP NHẤT) ==================== */}
          {activeTab === "config" && (
            <div className="space-y-5">
              <div className="inline-flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs">
                {(
                  [
                    { id: "courts", label: "Bảng giá 8 Sân & Đánh giá", icon: Tags },
                    { id: "menu", label: `Menu Quầy POS (${overview.services.length} món)`, icon: ShoppingBag },
                    { id: "vietqr", label: "Cài đặt Cụm sân & VietQR", icon: Settings },
                  ] as const
                ).map((sub) => {
                  const Icon = sub.icon;
                  const active = configSubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setConfigSubTab(sub.id)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                        active
                          ? "bg-slate-900 text-white shadow-xs"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {sub.label}
                    </button>
                  );
                })}
              </div>

              {configSubTab === "courts" && (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Cấu hình Bảng giá động (Giờ thường · Giờ vàng · Cuối tuần) &amp; Bảo trì
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Khi khách đặt vắt qua mốc giờ vàng (VD: 16:00–18:00), hệ thống tự động tách
                    từng ô 30 phút để tính tiền chính xác.
                  </p>
                </div>
                <div className="space-y-3">
                  {overview.courts.map((court) => {
                    const draft = courtPriceDrafts[court.id] ?? {
                      pricePerHour: court.pricePerHour,
                      peakPricePerHour: court.peakPricePerHour,
                      weekendPricePerHour: court.weekendPricePerHour,
                      peakStartTime: court.peakStartTime,
                    };
                    const isSaving = savingCourtId === court.id;
                    const isActive = court.status === "ACTIVE";
                    const visual = getCourtVisualMeta(
                      court.name,
                      court.sportType,
                      court.isIndoor,
                    );

                    return (
                      <div
                        key={court.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={visual.imageSrc}
                              alt={court.name}
                              className="h-12 w-16 shrink-0 rounded-lg object-cover ring-1 ring-slate-200"
                            />
                            <div>
                              <p className="text-sm font-bold text-slate-900">{court.name}</p>
                              <p className="text-slate-500">
                                {court.openTime}–{court.closeTime} · Đang có {court.bookingsCount}{" "}
                                lượt đặt xác nhận
                              </p>
                            </div>
                          </div>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              isActive
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-rose-100 text-rose-700"
                            }`}
                          >
                            {isActive ? "Đang hoạt động" : "Đang bảo trì"}
                          </span>
                        </div>

                        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                              Giờ thường (T2–T6)
                            </label>
                            <input
                              type="number"
                              min={20000}
                              step={10000}
                              value={draft.pricePerHour}
                              onChange={(e) =>
                                setCourtPriceDrafts((prev) => ({
                                  ...prev,
                                  [court.id]: {
                                    ...draft,
                                    pricePerHour: Number(e.target.value),
                                  },
                                }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-900"
                            />
                          </div>

                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-amber-800">
                              Giờ vàng ({draft.peakStartTime}+)
                            </label>
                            <input
                              type="number"
                              min={20000}
                              step={10000}
                              value={draft.peakPricePerHour}
                              onChange={(e) =>
                                setCourtPriceDrafts((prev) => ({
                                  ...prev,
                                  [court.id]: {
                                    ...draft,
                                    peakPricePerHour: Number(e.target.value),
                                  },
                                }))
                              }
                              className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 font-semibold text-amber-900"
                            />
                          </div>

                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-purple-800">
                              Cuối tuần (T7–CN)
                            </label>
                            <input
                              type="number"
                              min={20000}
                              step={10000}
                              value={draft.weekendPricePerHour}
                              onChange={(e) =>
                                setCourtPriceDrafts((prev) => ({
                                  ...prev,
                                  [court.id]: {
                                    ...draft,
                                    weekendPricePerHour: Number(e.target.value),
                                  },
                                }))
                              }
                              className="w-full rounded-lg border border-purple-300 bg-white px-2.5 py-1.5 font-semibold text-purple-900"
                            />
                          </div>

                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                              Mốc giờ vàng
                            </label>
                            <select
                              value={draft.peakStartTime}
                              onChange={(e) =>
                                setCourtPriceDrafts((prev) => ({
                                  ...prev,
                                  [court.id]: {
                                    ...draft,
                                    peakStartTime: e.target.value,
                                  },
                                }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-semibold text-slate-900"
                            >
                              {["16:00", "16:30", "17:00", "17:30", "18:00"].map((t) => (
                                <option key={t} value={t}>
                                  Từ {t}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void handleUpdateCourt(court, draft)}
                            className="rounded-lg bg-slate-900 px-3.5 py-1.5 font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
                          >
                            {isSaving ? "Đang lưu..." : "Lưu bảng giá 3 khung"}
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() =>
                              void handleUpdateCourt(court, {
                                status: isActive ? "MAINTENANCE" : "ACTIVE",
                              })
                            }
                            className={`ml-auto rounded-lg border px-3 py-1.5 font-semibold ${
                              isActive
                                ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-600 hover:text-white"
                                : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white"
                            }`}
                          >
                            {isActive ? "Tạm khóa bảo trì" : "Mở hoạt động lại"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5">
                <h2 className="text-base font-bold text-slate-900">
                  Đánh giá 5 sao từ khách hàng ({overview.reviews.length})
                </h2>
                {overview.reviews.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    Chưa có đánh giá nào.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {overview.reviews.map((review) => (
                      <article
                        key={review.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-bold text-slate-900">{review.userName}</p>
                          <span className="font-bold text-amber-500">
                            {"★".repeat(review.rating)}
                            {"☆".repeat(5 - review.rating)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] font-medium text-emerald-700">
                          {review.courtName}
                        </p>
                        <p className="mt-1.5 leading-relaxed text-slate-700">
                          “{review.comment}”
                        </p>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
              )}

              {/* Sub-tab 2: Quản lý Danh mục Menu Quầy POS (Cầu, Nước, Thuê vợt) */}
              {configSubTab === "menu" && (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                  <form
                    onSubmit={handleCreateServiceItem}
                    className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5"
                  >
                    <div>
                      <h2 className="text-base font-bold text-slate-900">
                        Thêm mặt hàng mới vào Menu Quầy
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Món thêm mới sẽ hiển thị ngay trong ngăn kéo gọi nhanh trên Sơ đồ Điều hành
                        Sân và bảng giá trang chủ.
                      </p>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Tên mặt hàng
                      </label>
                      <input
                        type="text"
                        required
                        value={newServiceName}
                        onChange={(e) => setNewServiceName(e.target.value)}
                        placeholder="VD: Trà chanh ướp lạnh, Ống cầu Hải Yến..."
                        className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                          Nhóm dịch vụ
                        </label>
                        <select
                          value={newServiceCategory}
                          onChange={(e) =>
                            setNewServiceCategory(
                              e.target.value as ServiceItemDto["category"],
                            )
                          }
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                        >
                          <option value="SHUTTLECOCK">Ống cầu &amp; Bóng</option>
                          <option value="DRINK">Nước uống lạnh</option>
                          <option value="RENTAL">Thuê vợt</option>
                          <option value="OTHER">Phụ kiện khác</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                          Đơn vị tính
                        </label>
                        <input
                          type="text"
                          required
                          value={newServiceUnit}
                          onChange={(e) => setNewServiceUnit(e.target.value)}
                          placeholder="Chai / Ống / Cây"
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Đơn giá niêm yết (VNĐ)
                      </label>
                      <input
                        type="number"
                        required
                        min={1000}
                        step={1000}
                        value={newServicePrice}
                        onChange={(e) => setNewServicePrice(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-bold text-slate-900"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isCreatingService}
                      className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {isCreatingService ? "Đang lưu..." : "+ Lưu vào Menu Quầy POS"}
                    </button>
                  </form>

                  <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
                    <h2 className="text-base font-bold text-slate-900">
                      Danh mục đang bán tại quầy ({overview.services.length} mặt hàng)
                    </h2>
                    <div className="space-y-4">
                      {(["SHUTTLECOCK", "DRINK", "RENTAL", "OTHER"] as const).map((cat) => {
                        const items = groupedServices[cat];
                        if (items.length === 0) return null;
                        return (
                          <div key={cat} className="space-y-2">
                            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                              {CATEGORY_LABELS[cat]}
                            </p>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              {items.map((svc) => (
                                <div
                                  key={svc.id}
                                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                                >
                                  <div>
                                    <p className="font-bold text-slate-900">{svc.name}</p>
                                    <p className="text-[11px] text-slate-500">
                                      ĐVT: {svc.unit} · Tồn: {svc.stockQuantity}
                                    </p>
                                  </div>
                                  <span className="font-extrabold tabular-nums text-emerald-700">
                                    {formatVnd(svc.unitPrice)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                </div>
              )}

              {/* Sub-tab 3: Cài đặt Cụm sân & Tài khoản VietQR động */}
              {configSubTab === "vietqr" && (
                <AdminClubSettingsPanel
                  initialSettings={overview.clubSettings}
                  onSaved={(nextSettings) => {
                    setOverview((prev) => ({
                      ...prev,
                      clubSettings: nextSettings,
                    }));
                  }}
                />
              )}
            </div>
          )}
        </main>
      </div>

      {/* Modal phóng to ảnh minh chứng chuyển khoản VietQR */}
      {zoomedProofImage && (
        <div
          onClick={() => setZoomedProofImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] max-w-2xl overflow-hidden rounded-2xl bg-white p-3 shadow-2xl"
          >
            <div className="mb-2 flex items-center justify-between px-2">
              <p className="text-xs font-bold text-slate-800">
                Ảnh chụp biên lai chuyển khoản VietQR
              </p>
              <button
                type="button"
                onClick={() => setZoomedProofImage(null)}
                className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-200"
              >
                Đóng ✕
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={zoomedProofImage}
              alt="Ảnh biên lai phóng to"
              className="max-h-[80vh] w-full rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
