import { connection } from "next/server";
import { Suspense } from "react";
import {
  AdminPosWorkspace,
  type AdminPortalTab,
} from "@/components/admin-pos-workspace";
import { getCurrentSessionUser } from "@/lib/auth";
import { getTodayVietnamDateString } from "@/lib/gemini-tools";
import {
  loadAdminCustomersCrmDto,
  loadAdminLiveBoardDto,
} from "@/lib/live-board-queries";
import { loadAdminOverviewDto } from "@/lib/pos-queries";

const VALID_TABS = new Set<AdminPortalTab>([
  "overview",
  "live-board",
  "approvals",
  "counter-booking",
  "customers",
  "revenue",
  "config",
]);

function resolveAdminTab(tab?: string, bookingId?: string): AdminPortalTab {
  if (bookingId || tab === "pos") return "live-board";
  if (tab === "courts" || tab === "settings") return "config";
  if (tab && VALID_TABS.has(tab as AdminPortalTab)) {
    return tab as AdminPortalTab;
  }
  return "overview";
}

async function AdminPosLoader({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; bookingId?: string }>;
}) {
  await connection();
  const { tab, bookingId } = await searchParams;
  const todayStr = getTodayVietnamDateString();

  const [adminUser, initialData, initialLiveBoard, initialCustomers] =
    await Promise.all([
      getCurrentSessionUser(),
      loadAdminOverviewDto(),
      loadAdminLiveBoardDto(todayStr),
      loadAdminCustomersCrmDto(),
    ]);

  const resolvedTab: AdminPortalTab = resolveAdminTab(tab, bookingId);

  return (
    <AdminPosWorkspace
      adminUser={adminUser}
      initialData={initialData}
      initialTab={resolvedTab}
      todayDate={todayStr}
      initialLiveBoard={initialLiveBoard}
      initialCustomers={initialCustomers}
    />
  );
}

export default function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; bookingId?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-4 text-sm font-medium text-slate-700 shadow-sm">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
            Đang tải Cổng Quản trị Chủ sân từ Neon...
          </div>
        </div>
      }
    >
      <AdminPosLoader searchParams={searchParams} />
    </Suspense>
  );
}
