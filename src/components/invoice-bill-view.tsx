"use client";

import {
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Landmark,
  Printer,
  QrCode,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { InvoiceDto } from "@/schemas/pos-admin.schema";

interface InvoiceBillViewProps {
  initialInvoice: InvoiceDto;
  viewerRole: "ADMIN" | "CUSTOMER";
  isLoggedIn: boolean;
}

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)} VNĐ`;
}

function formatDateVi(dateStr: string): string {
  const [yyyy, mm, dd] = dateStr.split("-");
  if (!yyyy || !mm || !dd) return dateStr;
  return `${dd}/${mm}/${yyyy}`;
}

function formatDateTimeVi(isoStr: string): string {
  const date = new Date(isoStr);
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

const PAYMENT_METHOD_LABEL: Record<InvoiceDto["paymentMethod"], string> = {
  VIETQR_FULL: "Chuyển khoản VietQR 100%",
  VIETQR_DEPOSIT_50: "Đặt cọc 50% qua VietQR",
  PAY_AT_COUNTER: "Thanh toán tại quầy",
  CASH: "Tiền mặt tại quầy",
};

const PAYMENT_STATUS_META: Record<
  InvoiceDto["paymentStatus"],
  { label: string; headerGradient: string; badgeClass: string }
> = {
  PAID: {
    label: "ĐÃ THANH TOÁN ĐỦ 100%",
    headerGradient: "from-emerald-700 via-emerald-600 to-teal-600",
    badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  DEPOSITED: {
    label: "ĐÃ DUYỆT CỌC 50% · CÒN LẠI THU TẠI SÂN",
    headerGradient: "from-teal-700 via-teal-600 to-emerald-600",
    badgeClass: "bg-teal-100 text-teal-800 border-teal-200",
  },
  PENDING_APPROVAL: {
    label: "ĐÃ GỬI MINH CHỨNG · CHỜ CHỦ SÂN DUYỆT",
    headerGradient: "from-amber-600 via-amber-500 to-orange-500",
    badgeClass: "bg-amber-100 text-amber-900 border-amber-300",
  },
  UNPAID: {
    label: "CHƯA THANH TOÁN · ĐANG GIỮ CHỖ",
    headerGradient: "from-slate-950 via-slate-900 to-emerald-950",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
  REJECTED: {
    label: "BỊ TỪ CHỐI · ĐÃ NHẢ SÂN",
    headerGradient: "from-rose-800 via-rose-700 to-rose-600",
    badgeClass: "bg-rose-100 text-rose-800 border-rose-200",
  },
};

/**
 * Nén ảnh biên lai chuyển khoản phía trình duyệt về JPEG gọn (< 200KB) trước khi gửi lên API.
 */
async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Không đọc được tệp hình ảnh."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Tệp tải lên không phải hình ảnh hợp lệ."));
      img.onload = () => {
        const maxWidth = 900;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Trình duyệt không hỗ trợ xử lý ảnh."));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function InvoiceBillView({
  initialInvoice,
  viewerRole,
  isLoggedIn,
}: InvoiceBillViewProps) {
  const isAdmin = viewerRole === "ADMIN";
  const [invoice, setInvoice] = useState<InvoiceDto>(initialInvoice);
  const [proofNote, setProofNote] = useState<string>(
    initialInvoice.paymentProofNote ?? "",
  );
  const [proofImageDraft, setProofImageDraft] = useState<string | null>(
    initialInvoice.paymentProofImage,
  );
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [isCompressing, setIsCompressing] = useState<boolean>(false);
  const [isUpdating, setIsUpdating] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(() => {
    if (
      initialInvoice.status === "PENDING" &&
      initialInvoice.paymentStatus === "UNPAID" &&
      initialInvoice.holdExpiresAt
    ) {
      return Math.max(
        0,
        Math.floor(
          (new Date(initialInvoice.holdExpiresAt).getTime() - Date.now()) / 1000,
        ),
      );
    }
    return null;
  });

  useEffect(() => {
    if (
      invoice.status !== "PENDING" ||
      invoice.paymentStatus !== "UNPAID" ||
      !invoice.holdExpiresAt
    ) {
      setRemainingSeconds(null);
      return;
    }

    const expiryMs = new Date(invoice.holdExpiresAt).getTime();
    const updateTick = (): void => {
      const secs = Math.max(0, Math.floor((expiryMs - Date.now()) / 1000));
      setRemainingSeconds(secs);
    };

    updateTick();
    const timer = window.setInterval(updateTick, 1000);
    return () => window.clearInterval(timer);
  }, [invoice.status, invoice.paymentStatus, invoice.holdExpiresAt]);

  const countdownLabel =
    remainingSeconds !== null
      ? `${String(Math.floor(remainingSeconds / 60)).padStart(2, "0")}:${String(
          remainingSeconds % 60,
        ).padStart(2, "0")}`
      : null;

  const statusMeta = PAYMENT_STATUS_META[invoice.paymentStatus];
  const isPendingHold = invoice.status === "PENDING";
  const isConfirmedDone =
    invoice.status === "CONFIRMED" || invoice.status === "COMPLETED";

  // Xác định bước hiện tại trên thanh tiến trình 3 bước
  const currentStep: 1 | 2 | 3 =
    invoice.status === "CANCELLED"
      ? 1
      : isConfirmedDone &&
          (invoice.paymentStatus === "PAID" || invoice.paymentStatus === "DEPOSITED")
        ? 3
        : invoice.paymentStatus === "PENDING_APPROVAL"
          ? 3
          : 2;

  async function handleCopyField(key: string, value: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(key);
      setTimeout(() => setCopiedField((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Bỏ qua nếu trình duyệt chặn clipboard
    }
  }

  async function handleSelectProofFile(
    event: React.ChangeEvent<HTMLInputElement>,
  ): Promise<void> {
    const file = event.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setIsCompressing(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setProofImageDraft(dataUrl);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Không thể xử lý ảnh chụp chuyển khoản.",
      );
    } finally {
      setIsCompressing(false);
    }
  }

  async function handleCustomerSubmitProof(): Promise<void> {
    setIsUpdating(true);
    setFeedback(null);
    setErrorMsg(null);

    try {
      const response = await fetch(`/api/bookings/${invoice.bookingId}/payment`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentStatus: "PENDING_APPROVAL",
          paymentProofNote:
            proofNote.trim() ||
            `Khách đã chuyển khoản VietQR (${invoice.bankInfo.transferContent})`,
          paymentProofImage: proofImageDraft ?? undefined,
          applyToGroup: true,
        }),
      });

      const data: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
            ? data.error
            : "Không thể gửi minh chứng chuyển khoản.";
        setErrorMsg(msg);
        return;
      }

      const res = data as {
        message: string;
        paymentStatus: InvoiceDto["paymentStatus"];
        paymentProofNote: string | null;
        paymentProofImage: string | null;
        holdExpiresAt: string | null;
      };

      setInvoice((prev) => ({
        ...prev,
        paymentStatus: res.paymentStatus,
        paymentProofNote: res.paymentProofNote,
        paymentProofImage: res.paymentProofImage,
        holdExpiresAt: res.holdExpiresAt,
      }));
      setFeedback(res.message);
    } catch {
      setErrorMsg("Mất kết nối máy chủ khi gửi minh chứng chuyển khoản.");
    } finally {
      setIsUpdating(false);
    }
  }

  async function handleAdminReview(
    decision: "APPROVE_PAID" | "APPROVE_DEPOSIT" | "APPROVE_COUNTER" | "REJECT",
  ): Promise<void> {
    setIsUpdating(true);
    setFeedback(null);
    setErrorMsg(null);

    try {
      const response = await fetch(`/api/admin/bookings/${invoice.bookingId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          applyToGroup: true,
          note: proofNote.trim() || undefined,
        }),
      });

      const data: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
            ? data.error
            : "Không thể xử lý duyệt đơn.";
        setErrorMsg(msg);
        return;
      }

      const res = data as {
        message: string;
        status: InvoiceDto["status"];
        paymentStatus: InvoiceDto["paymentStatus"];
      };

      setInvoice((prev) => {
        const nextPaid =
          res.paymentStatus === "PAID"
            ? prev.grandTotalVnd
            : res.paymentStatus === "DEPOSITED"
              ? prev.depositAmountVnd ||
                Math.round((prev.courtTotalVnd * 0.5) / 1000) * 1000
              : 0;
        return {
          ...prev,
          status: res.status,
          paymentStatus: res.paymentStatus,
          paidAmountVnd: nextPaid,
          remainingAmountVnd: Math.max(0, prev.grandTotalVnd - nextPaid),
          holdExpiresAt: null,
          paidAt:
            res.paymentStatus === "PAID" || res.paymentStatus === "DEPOSITED"
              ? new Date().toISOString()
              : prev.paidAt,
        };
      });
      setFeedback(res.message);
    } catch {
      setErrorMsg("Mất kết nối máy chủ khi duyệt đơn.");
    } finally {
      setIsUpdating(false);
    }
  }

  return (
    <div className="smartcourt-canvas min-h-screen px-4 py-7 sm:px-6">
      {/* Thanh điều hướng trên cùng */}
      <div className="no-print mx-auto mb-5 flex max-w-4xl flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin ? (
            <Link
              href="/admin?tab=live-board"
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-600"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Quay lại Điều hành Sân (Admin)
            </Link>
          ) : (
            <>
              <Link
                href="/booking"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white/90 px-3.5 py-2 text-xs font-bold text-slate-700 shadow-2xs backdrop-blur transition hover:bg-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Đặt thêm sân
              </Link>
              <Link
                href="/my-bookings"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white/90 px-3.5 py-2 text-xs font-bold text-slate-700 shadow-2xs backdrop-blur transition hover:bg-white"
              >
                <Calendar className="h-3.5 w-3.5 text-emerald-600" />
                Lịch của tôi
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-600"
        >
          <Printer className="h-3.5 w-3.5" />
          In Hóa Đơn (Bill)
        </button>
      </div>

      {/* Thanh tiến trình 3 bước chuẩn cổng thanh toán thương mại */}
      {invoice.status !== "CANCELLED" && (
        <div className="no-print mx-auto mb-5 max-w-4xl rounded-2xl border border-slate-200/80 bg-white/90 px-5 py-3.5 shadow-xs backdrop-blur-md">
          <div className="grid grid-cols-3 gap-2 text-xs">
            {[
              { step: 1, title: "1. Chọn sân & Giữ chỗ", done: true },
              {
                step: 2,
                title: "2. Chuyển khoản VietQR",
                done:
                  invoice.paymentStatus === "PENDING_APPROVAL" ||
                  invoice.paymentStatus === "DEPOSITED" ||
                  invoice.paymentStatus === "PAID",
              },
              {
                step: 3,
                title: "3. Chủ sân duyệt & Ra sân",
                done:
                  isConfirmedDone &&
                  (invoice.paymentStatus === "PAID" ||
                    invoice.paymentStatus === "DEPOSITED"),
              },
            ].map((s) => {
              const isActive = currentStep === s.step && !s.done;
              return (
                <div
                  key={s.step}
                  className={`flex items-center gap-2 rounded-xl px-3 py-2 font-bold transition ${
                    s.done
                      ? "bg-emerald-50 text-emerald-800"
                      : isActive
                        ? "bg-slate-900 text-white shadow-xs"
                        : "bg-slate-50 text-slate-400"
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold ${
                      s.done
                        ? "bg-emerald-600 text-white"
                        : isActive
                          ? "bg-emerald-400 text-slate-950"
                          : "bg-slate-200 text-slate-500"
                    }`}
                  >
                    {s.done ? "✓" : s.step}
                  </span>
                  <span className="truncate">{s.title}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Banner đếm ngược 15:00 giữ chỗ trực tiếp cho Khách hàng */}
      {!isAdmin && isPendingHold && invoice.paymentStatus === "UNPAID" && (
        <div
          className={`no-print mx-auto mb-5 max-w-4xl rounded-2xl border p-4 text-xs shadow-xs ${
            remainingSeconds !== null && remainingSeconds <= 180
              ? "border-rose-300 bg-rose-50 text-rose-950"
              : "border-amber-300/90 bg-gradient-to-r from-amber-50 via-white to-emerald-50/60 text-amber-950"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-extrabold">
              <Clock className="h-4 w-4 text-amber-600" />
              Đơn đang GIỮ CHỖ TẠM THỜI — Hoàn tất chuyển khoản để chốt sân
            </p>
            {countdownLabel && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 font-mono text-xs font-extrabold ${
                  remainingSeconds === 0
                    ? "bg-rose-600 text-white"
                    : remainingSeconds !== null && remainingSeconds <= 180
                      ? "bg-rose-100 text-rose-800 ring-1 ring-rose-300"
                      : "bg-slate-950 text-emerald-400"
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                {remainingSeconds === 0
                  ? "Hết hạn giữ chỗ — Vui lòng tải lại trang"
                  : `Còn ${countdownLabel} để gửi ảnh QR`}
              </span>
            )}
          </div>
          <p className="mt-1.5 leading-relaxed text-slate-700">
            {invoice.paymentMethod === "PAY_AT_COUNTER" ? (
              <>
                Bạn đã chọn <strong>Thanh toán tại quầy</strong>. Chủ sân sẽ xác nhận giữ lịch sớm
                nhất — hoặc bạn có thể quét VietQR bên dưới để được duyệt ngay lập tức.
              </>
            ) : (
              <>
                Quét mã VietQR hoặc bấm <strong>Copy 1 chạm</strong> đúng số tiền{" "}
                <strong className="text-emerald-700">
                  {formatVnd(invoice.qrTransferAmountVnd)}
                </strong>
                , sau đó tải ảnh biên lai &amp; bấm <strong>Gửi minh chứng chuyển khoản</strong>!
              </>
            )}
          </p>
        </div>
      )}

      {!isAdmin && invoice.paymentStatus === "PENDING_APPROVAL" && (
        <div className="no-print mx-auto mb-5 flex items-start gap-3 max-w-4xl rounded-2xl border border-emerald-300 bg-emerald-50/90 p-4 text-xs text-emerald-950 shadow-xs">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          <div>
            <p className="text-sm font-extrabold">
              Đã gửi minh chứng chuyển khoản — Đang chờ Chủ sân đối chiếu!
            </p>
            <p className="mt-1 leading-relaxed text-emerald-900">
              Khung giờ sân của bạn đã được khóa an toàn (không còn đếm ngược hết hạn 15 phút). Ngay
              khi Chủ sân bấm duyệt, hệ thống sẽ gửi thông báo trực tiếp tới biểu tượng Chuông 🔔
              của bạn.
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div className="no-print mx-auto mb-5 flex max-w-4xl items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {feedback}
        </div>
      )}

      {errorMsg && (
        <div className="no-print mx-auto mb-5 flex max-w-4xl items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700">
          <XCircle className="h-4 w-4 shrink-0" />
          {errorMsg}
        </div>
      )}

      {/* Tờ Hóa Đơn & Cổng Thanh Toán VietQR hiện đại */}
      <article className="print-bill-sheet mx-auto max-w-4xl overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-xl shadow-slate-900/5">
        {/* Header Gradient Cao cấp */}
        <div className={`bg-gradient-to-r ${statusMeta.headerGradient} px-6 py-6 text-white sm:px-8`}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-white/85">
                <Sparkles className="h-3.5 w-3.5" />
                SmartCourt Arena · Cầu Lông &amp; Pickleball
              </p>
              <h1 className="mt-1 text-xl font-extrabold tracking-tight sm:text-2xl">
                {invoice.groupSummary
                  ? `HÓA ĐƠN GÓI CỐ ĐỊNH (${invoice.groupSummary.sessionsCount} BUỔI)`
                  : "HÓA ĐƠN THANH TOÁN & VIETQR"}
              </h1>
              <p className="mt-1 text-xs text-white/85">{invoice.court.address}</p>
            </div>

            <div className="sm:text-right">
              <p className="font-mono text-base font-extrabold tracking-wider">
                {invoice.invoiceCode}
              </p>
              <span className="mt-1.5 inline-block rounded-full bg-white/20 px-3 py-1 text-[10px] font-extrabold backdrop-blur-md">
                {statusMeta.label}
              </span>
              <p className="mt-1 text-[11px] text-white/85">
                {PAYMENT_METHOD_LABEL[invoice.paymentMethod]}
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-6 p-6 sm:p-8">
          {/* KHU VỰC THANH TOÁN VIETQR 1 CHẠM (ĐƯA LÊN NỔI BẬT KHI CHƯA THANH TOÁN XONG) */}
          <section className="grid grid-cols-1 gap-6 rounded-3xl border border-slate-200/90 bg-gradient-to-br from-slate-50 via-white to-emerald-50/40 p-5 md:grid-cols-12">
            {/* Khung mã QR nền tối nổi bật */}
            <div className="flex flex-col items-center justify-center rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 p-5 text-white shadow-md md:col-span-5">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                <QrCode className="h-3.5 w-3.5" />
                Quét VietQR Napas 247
              </p>
              <div className="mt-3 rounded-2xl bg-white p-2.5 shadow-lg">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={invoice.vietQrUrl}
                  alt={`Mã VietQR thanh toán ${invoice.invoiceCode}`}
                  className="h-52 w-52 object-contain"
                />
              </div>
              <p className="mt-3 text-center text-xs font-extrabold tabular-nums text-emerald-400">
                {formatVnd(invoice.qrTransferAmountVnd)}
              </p>
              <p className="mt-0.5 text-center text-[10px] text-slate-300">
                {invoice.bankInfo.bankName}
              </p>
            </div>

            {/* Chi tiết chuyển khoản 1-click Copy + Tải ảnh minh chứng / Duyệt Admin */}
            <div className="flex flex-col justify-between space-y-4 md:col-span-7">
              <div className="space-y-2.5">
                <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-700">
                  <Landmark className="h-4 w-4 text-emerald-600" />
                  Thông tin chuyển khoản nhanh (Bấm để Copy)
                </p>

                <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3.5 text-xs shadow-2xs">
                  {[
                    {
                      key: "stk",
                      label: "Số tài khoản",
                      value: invoice.bankInfo.accountNumber,
                      display: `${invoice.bankInfo.accountNumber} (${invoice.bankInfo.bankName})`,
                      mono: true,
                    },
                    {
                      key: "owner",
                      label: "Chủ tài khoản",
                      value: invoice.bankInfo.accountName,
                      display: invoice.bankInfo.accountName,
                      mono: false,
                    },
                    {
                      key: "amount",
                      label: "Số tiền chính xác",
                      value: String(invoice.qrTransferAmountVnd),
                      display: formatVnd(invoice.qrTransferAmountVnd),
                      mono: true,
                    },
                    {
                      key: "memo",
                      label: "Nội dung CK",
                      value: invoice.bankInfo.transferContent,
                      display: invoice.bankInfo.transferContent,
                      mono: true,
                    },
                  ].map((row) => (
                    <div
                      key={row.key}
                      className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2 last:border-b-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold text-slate-400">{row.label}</p>
                        <p
                          className={`truncate font-bold text-slate-900 ${
                            row.mono ? "font-mono" : ""
                          } ${row.key === "amount" ? "text-emerald-700" : ""}`}
                        >
                          {row.display}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyField(row.key, row.value)}
                        className="no-print inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 transition hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-800"
                      >
                        {copiedField === row.key ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-600" />
                            Đã copy
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>
                  ))}
                </div>

                {invoice.approvedByName && invoice.approvedAt && (
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <ShieldCheck className="h-4 w-4" />
                    Đã duyệt bởi <strong>{invoice.approvedByName}</strong> lúc{" "}
                    {formatDateTimeVi(invoice.approvedAt)}
                  </p>
                )}

                {invoice.paymentProofNote && (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-950">
                    <strong>Ghi chú CK:</strong> <em>{invoice.paymentProofNote}</em>
                  </p>
                )}

                {(proofImageDraft ?? invoice.paymentProofImage) && (
                  <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                    <p className="mb-1.5 text-[11px] font-bold text-slate-600">
                      Ảnh biên lai chuyển khoản đính kèm:
                    </p>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={proofImageDraft ?? invoice.paymentProofImage ?? ""}
                      alt="Ảnh biên lai chuyển khoản VietQR"
                      className="max-h-52 w-full rounded-lg border border-slate-100 bg-slate-50 object-contain"
                    />
                  </div>
                )}
              </div>

              {/* Thao tác riêng theo vai trò (Khách tải biên lai vs Admin duyệt đơn) */}
              {invoice.status !== "CANCELLED" && (
                <div className="no-print space-y-3 border-t border-slate-200 pt-3">
                  {isAdmin ? (
                    <>
                      <input
                        id="admin-review-note"
                        type="text"
                        value={proofNote}
                        onChange={(e) => setProofNote(e.target.value)}
                        placeholder="Ghi chú duyệt thu ngân (VD: Đã nhận MB Bank / Thu tiền mặt)..."
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-2">
                        {invoice.paymentStatus !== "PAID" && (
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() => void handleAdminReview("APPROVE_PAID")}
                            className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {invoice.paymentStatus === "DEPOSITED"
                              ? `✓ Thu nốt (${formatVnd(invoice.remainingAmountVnd)})`
                              : "✓ Duyệt thu 100%"}
                          </button>
                        )}
                        {invoice.paymentStatus !== "PAID" &&
                          invoice.paymentStatus !== "DEPOSITED" && (
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => void handleAdminReview("APPROVE_DEPOSIT")}
                              className="rounded-xl border border-teal-300 bg-teal-50 px-3 py-2 text-xs font-bold text-teal-900 hover:bg-teal-100 disabled:opacity-50"
                            >
                              ✓ Duyệt cọc 50%
                            </button>
                          )}
                        {invoice.status === "PENDING" && (
                          <>
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => void handleAdminReview("APPROVE_COUNTER")}
                              className="rounded-xl border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-900 hover:bg-sky-100 disabled:opacity-50"
                            >
                              ✓ Chốt thu tại sân
                            </button>
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => void handleAdminReview("REJECT")}
                              className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-600 hover:text-white disabled:opacity-50"
                            >
                              ✕ Từ chối &amp; Nhả sân
                            </button>
                          </>
                        )}
                      </div>
                    </>
                  ) : (
                    invoice.paymentStatus !== "PAID" &&
                    invoice.paymentStatus !== "DEPOSITED" &&
                    (!isLoggedIn ? (
                      <Link
                        href={`/login?next=/invoice/${invoice.bookingId}`}
                        className="inline-flex w-full items-center justify-center rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-600"
                      >
                        Đăng nhập tài khoản để gửi ảnh biên lai chuyển khoản →
                      </Link>
                    ) : (
                      <div className="space-y-2.5">
                        <label
                          htmlFor="proof-file"
                          className="flex cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50/40 px-4 py-3 text-xs transition hover:border-emerald-500 hover:bg-emerald-50"
                        >
                          <UploadCloud className="h-5 w-5 shrink-0 text-emerald-600" />
                          <div className="min-w-0 flex-1">
                            <p className="font-bold text-slate-900">
                              {isCompressing
                                ? "Đang tối ưu kích thước ảnh..."
                                : proofImageDraft
                                  ? "Đã chọn ảnh biên lai ✓ (Bấm để đổi ảnh khác)"
                                  : "Tải ảnh chụp biên lai chuyển khoản (JPG / PNG)"}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Tự động nén gọn để Chủ sân duyệt nhanh trong vài giây
                            </p>
                          </div>
                          <input
                            id="proof-file"
                            type="file"
                            accept="image/*"
                            onChange={(e) => void handleSelectProofFile(e)}
                            className="hidden"
                          />
                        </label>

                        <input
                          id="proof-note-customer"
                          type="text"
                          value={proofNote}
                          onChange={(e) => setProofNote(e.target.value)}
                          placeholder="Ghi chú thêm (VD: Đã chuyển MB Bank lúc 19:05 — Nguyễn Văn A)"
                          className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                        />

                        <button
                          type="button"
                          disabled={isUpdating || isCompressing}
                          onClick={() => void handleCustomerSubmitProof()}
                          className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-500 px-4 py-3 text-xs font-extrabold text-white shadow-md shadow-emerald-600/20 transition hover:from-emerald-700 hover:to-teal-600 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          {isUpdating
                            ? "Đang gửi minh chứng lên hệ thống..."
                            : invoice.paymentStatus === "PENDING_APPROVAL"
                              ? "Cập nhật lại minh chứng chuyển khoản"
                              : "Tôi đã chuyển khoản — Gửi Chủ sân duyệt ngay"}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Thông tin khách hàng & sân */}
          <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-xs sm:grid-cols-2">
            <div className="space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Thông tin khách hàng
              </p>
              <p className="text-sm font-extrabold text-slate-900">
                {invoice.customer.fullName}
              </p>
              <p className="text-slate-600">
                SĐT: <strong>{invoice.customer.phone ?? "Chưa cập nhật"}</strong>
              </p>
              <p className="text-slate-600">Email: {invoice.customer.email}</p>
            </div>

            <div className="space-y-1 sm:text-right">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Thông tin lượt sân
              </p>
              <p className="text-sm font-extrabold text-emerald-700">{invoice.court.name}</p>
              <p className="text-slate-700">
                Ngày chơi: <strong>{formatDateVi(invoice.bookingDate)}</strong> ·{" "}
                <strong>
                  {invoice.startTime} – {invoice.endTime}
                </strong>{" "}
                ({invoice.durationHours}h)
              </p>
              <p className="text-slate-600">
                Trạng thái:{" "}
                <strong
                  className={
                    isConfirmedDone
                      ? "text-emerald-700"
                      : invoice.status === "PENDING"
                        ? "text-amber-700"
                        : "text-rose-700"
                  }
                >
                  {invoice.status === "CONFIRMED"
                    ? "Đã chốt sân"
                    : invoice.status === "COMPLETED"
                      ? "Hoàn thành"
                      : invoice.status === "PENDING"
                        ? "Đang giữ chỗ / Chờ duyệt"
                        : "Đã hủy"}
                </strong>
              </p>
            </div>
          </div>

          {/* Tóm tắt gói nhiều buổi nếu đặt tháng / nhiều sân */}
          {invoice.groupSummary && (
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-indigo-950">
                  Gói đặt gộp {invoice.groupSummary.sessionsCount} buổi (Thanh toán &amp; duyệt chung
                  1 lần)
                </p>
                <p className="font-extrabold tabular-nums text-indigo-900">
                  Tổng gói: {formatVnd(invoice.groupSummary.groupGrandTotalVnd)}
                </p>
              </div>
              <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {invoice.groupSummary.sessions.map((s, idx) => (
                  <div
                    key={s.bookingId}
                    className="flex items-center justify-between rounded-xl bg-white/85 px-3 py-1.5 text-[11px]"
                  >
                    <span>
                      <strong>#{idx + 1}</strong> {formatDateVi(s.bookingDate)} · {s.startTime}–
                      {s.endTime} ({s.courtName.split("—")[0]?.trim()})
                    </span>
                    <span className="font-bold tabular-nums text-slate-800">
                      {formatVnd(s.totalPriceVnd)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Bảng kê chi tiết Tiền sân + POS Dịch vụ */}
          <div className="overflow-hidden rounded-2xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900 text-white">
                <tr>
                  <th className="px-4 py-3 font-semibold">Hạng mục</th>
                  <th className="px-3 py-3 text-center font-semibold">SL</th>
                  <th className="px-3 py-3 text-right font-semibold">Đơn giá</th>
                  <th className="px-4 py-3 text-right font-semibold">Thành tiền</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr className="bg-white">
                  <td className="px-4 py-3">
                    <p className="font-bold text-slate-900">
                      Tiền thuê sân — {invoice.court.name}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {formatDateVi(invoice.bookingDate)} · {invoice.startTime}–
                      {invoice.endTime} ({invoice.pricingBreakdownLabel} ·{" "}
                      {invoice.bookingType === "RECURRING" ? "Lịch cố định" : "Đặt lẻ"})
                    </p>
                    {invoice.checkedInAt && (
                      <p className="mt-0.5 text-[11px] font-semibold text-teal-700">
                        ✓ Đã Check-in nhận sân lúc {formatDateTimeVi(invoice.checkedInAt)}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-3 text-center font-semibold text-slate-700">
                    {invoice.durationHours} giờ
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-slate-600">
                    {formatVnd(invoice.court.pricePerHour)}
                  </td>
                  <td className="px-4 py-3 text-right font-bold tabular-nums text-slate-900">
                    {formatVnd(invoice.courtTotalVnd)}
                  </td>
                </tr>

                {invoice.serviceItems.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-3 text-center italic text-slate-400">
                      Chưa có dịch vụ Cầu / Nước / Thuê vợt phát sinh trên lượt sân này.
                    </td>
                  </tr>
                ) : (
                  invoice.serviceItems.map((item) => (
                    <tr key={item.id} className="bg-slate-50/40">
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-slate-800">{item.serviceName}</p>
                        <p className="text-[11px] text-slate-500">Dịch vụ tại sân ({item.unit})</p>
                      </td>
                      <td className="px-3 py-2.5 text-center font-semibold text-slate-800">
                        {item.quantity} {item.unit}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">
                        {formatVnd(item.unitPrice)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums text-slate-900">
                        {formatVnd(item.lineTotal)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>

              <tfoot className="border-t-2 border-slate-200 bg-slate-50">
                <tr>
                  <td colSpan={3} className="px-4 py-2 text-right text-slate-600">
                    Tổng tiền buổi này (Sân + POS):
                  </td>
                  <td className="px-4 py-2 text-right font-bold tabular-nums text-slate-900">
                    {formatVnd(invoice.grandTotalVnd)}
                  </td>
                </tr>
                {invoice.paidAmountVnd > 0 && (
                  <tr>
                    <td colSpan={3} className="px-4 py-2 text-right text-emerald-700">
                      Đã thanh toán / Đã cọc:
                    </td>
                    <td className="px-4 py-2 text-right font-bold tabular-nums text-emerald-700">
                      − {formatVnd(invoice.paidAmountVnd)}
                    </td>
                  </tr>
                )}
                <tr className="border-t border-slate-200 bg-slate-950 text-white">
                  <td colSpan={3} className="px-4 py-3.5 text-right text-xs font-extrabold uppercase tracking-wide">
                    {invoice.paymentStatus === "PAID"
                      ? "ĐÃ HOÀN TẤT THANH TOÁN:"
                      : invoice.paymentMethod === "VIETQR_DEPOSIT_50" &&
                          (invoice.paymentStatus === "UNPAID" ||
                            invoice.paymentStatus === "PENDING_APPROVAL")
                        ? "SỐ TIỀN CẦN CHUYỂN CỌC 50% NGAY:"
                        : invoice.groupSummary &&
                            (invoice.paymentStatus === "UNPAID" ||
                              invoice.paymentStatus === "PENDING_APPROVAL")
                          ? `TỔNG CẦN CHUYỂN CẢ GÓI (${invoice.groupSummary.sessionsCount} BUỔI):`
                          : "SỐ TIỀN CẦN THANH TOÁN:"}
                  </td>
                  <td className="px-4 py-3.5 text-right text-lg font-extrabold tabular-nums text-emerald-400">
                    {invoice.paymentStatus === "PAID"
                      ? formatVnd(invoice.grandTotalVnd)
                      : formatVnd(invoice.qrTransferAmountVnd)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <footer className="border-t border-dashed border-slate-300 pt-4 text-center text-[11px] text-slate-500">
            Cảm ơn quý khách đã tin tưởng SmartCourt Arena · Mở cửa 05:00 – 22:00 mỗi ngày.
          </footer>
        </div>
      </article>
    </div>
  );
}
