import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";
import { InvoiceBillView } from "@/components/invoice-bill-view";
import { getCurrentSessionUser, isAdminRole } from "@/lib/auth";
import { loadInvoiceDto } from "@/lib/pos-queries";

const uuidSchema = z.string().uuid();

async function InvoiceLoader({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();

  const { id: bookingId } = await params;
  const parsed = uuidSchema.safeParse(bookingId);
  const sessionUser = await getCurrentSessionUser();
  const isAdmin = isAdminRole(sessionUser?.role);

  if (!parsed.success) {
    return (
      <div className="mx-auto max-w-xl p-10 text-center">
        <p className="text-base font-bold text-rose-700">Mã hóa đơn không hợp lệ</p>
        <Link
          href={isAdmin ? "/admin" : "/booking"}
          className="mt-4 inline-flex rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
        >
          {isAdmin ? "Quay lại Cổng Chủ sân" : "Quay lại trang Đặt sân"}
        </Link>
      </div>
    );
  }

  const invoice = await loadInvoiceDto(parsed.data);
  if (!invoice) {
    return (
      <div className="mx-auto max-w-xl p-10 text-center">
        <p className="text-base font-bold text-slate-800">
          Không tìm thấy hóa đơn cho lượt đặt sân này
        </p>
        <Link
          href={isAdmin ? "/admin" : "/booking"}
          className="mt-4 inline-flex rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
        >
          {isAdmin ? "Quay lại Cổng Chủ sân" : "Quay lại trang Đặt sân"}
        </Link>
      </div>
    );
  }

  return (
    <InvoiceBillView
      initialInvoice={invoice}
      viewerRole={isAdmin ? "ADMIN" : "CUSTOMER"}
      isLoggedIn={Boolean(sessionUser)}
    />
  );
}

export default function InvoicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[70vh] items-center justify-center p-6">
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-4 text-sm font-medium text-slate-700 shadow-sm">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
            Đang tải chi tiết Bill hóa đơn từ Neon...
          </div>
        </div>
      }
    >
      <InvoiceLoader params={params} />
    </Suspense>
  );
}
