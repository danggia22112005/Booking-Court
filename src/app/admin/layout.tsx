import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getCurrentSessionUser, isAdminRole } from "@/lib/auth";

/**
 * Cổng kiểm tra quyền Quản trị / Chủ sân trước khi hiển thị bất kỳ trang nào thuộc /admin/**.
 * Tách biệt hoàn toàn khỏi giao diện Khách hàng.
 */
async function AdminAuthGate({ children }: { children: React.ReactNode }) {
  await connection();
  const user = await getCurrentSessionUser();

  if (!user || !isAdminRole(user.role)) {
    redirect("/login?next=/admin");
  }

  return <>{children}</>;
}

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-slate-200">
          <div className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900 px-6 py-4 text-sm font-medium shadow-xl">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-emerald-400 border-t-transparent" />
            Đang xác thực quyền Cổng Chủ sân (Admin)...
          </div>
        </div>
      }
    >
      <AdminAuthGate>{children}</AdminAuthGate>
    </Suspense>
  );
}
