"use client";

import { Building2, CheckCircle2, Landmark, QrCode, Save, ShieldCheck } from "lucide-react";
import { useState } from "react";
import {
  type ClubSettingDto,
  SUPPORTED_VIETQR_BANKS,
} from "@/schemas/settings-profile.schema";

interface AdminClubSettingsPanelProps {
  initialSettings: ClubSettingDto;
  onSaved?: (next: ClubSettingDto) => void;
}

/**
 * Trang Cài đặt Cụm sân & Tài khoản VietQR động ngay trong Cổng Chủ sân (/admin).
 * Cho phép xem trước mã VietQR trực tiếp theo thời gian thực trước khi bấm Lưu lên Neon.
 */
export function AdminClubSettingsPanel({
  initialSettings,
  onSaved,
}: AdminClubSettingsPanelProps) {
  const [clubName, setClubName] = useState(initialSettings.clubName);
  const [clubAddress, setClubAddress] = useState(initialSettings.clubAddress);
  const [hotline, setHotline] = useState(initialSettings.hotline);
  const [bankCode, setBankCode] = useState(initialSettings.bankCode);
  const [bankName, setBankName] = useState(initialSettings.bankName);
  const [bankAccountNumber, setBankAccountNumber] = useState(
    initialSettings.bankAccountNumber,
  );
  const [bankAccountName, setBankAccountName] = useState(initialSettings.bankAccountName);
  const [holdMinutes, setHoldMinutes] = useState(initialSettings.holdMinutes);
  const [defaultDepositPercent, setDefaultDepositPercent] = useState(
    initialSettings.defaultDepositPercent,
  );

  const [isSaving, setIsSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const previewQrUrl = `https://img.vietqr.io/image/${encodeURIComponent(
    bankCode || "MB",
  )}-${encodeURIComponent(bankAccountNumber || "0969926777")}-compact2.png?amount=200000&addInfo=${encodeURIComponent(
    "THANHTOAN HD-DEMO2026",
  )}&accountName=${encodeURIComponent(bankAccountName || "SMARTCOURT")}`;

  function handleSelectBank(code: string): void {
    setBankCode(code);
    const found = SUPPORTED_VIETQR_BANKS.find((b) => b.code === code);
    if (found) {
      setBankName(found.name);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setIsSaving(true);
    setSuccessMsg(null);
    setErrorMsg(null);

    try {
      const response = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clubName: clubName.trim(),
          clubAddress: clubAddress.trim(),
          hotline: hotline.trim(),
          bankCode: bankCode.trim(),
          bankName: bankName.trim(),
          bankAccountNumber: bankAccountNumber.trim(),
          bankAccountName: bankAccountName.trim(),
          holdMinutes,
          defaultDepositPercent,
        }),
      });

      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể lưu cài đặt cụm sân.";
        setErrorMsg(msg);
        return;
      }

      const data = json as { message: string; settings: ClubSettingDto };
      setSuccessMsg(data.message);
      onSaved?.(data.settings);
    } catch {
      setErrorMsg("Lỗi kết nối máy chủ khi lưu cài đặt.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <form
        onSubmit={handleSubmit}
        className="space-y-6 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs lg:col-span-7"
      >
        <div className="border-b border-slate-100 pb-4">
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Building2 className="h-4 w-4 text-emerald-600" />
            Thông tin Cụm sân &amp; Tài khoản VietQR nhận tiền
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Thay đổi tại đây sẽ áp dụng ngay lập tức cho mọi mã VietQR động trên Hóa đơn khách hàng
            và phiếu in Bill tại quầy.
          </p>
        </div>

        {successMsg && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {successMsg}
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Tên cụm sân / CLB
            </label>
            <input
              type="text"
              required
              value={clubName}
              onChange={(e) => setClubName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Hotline đặt sân / Zalo
            </label>
            <input
              type="text"
              required
              value={hotline}
              onChange={(e) => setHotline(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Địa chỉ cụm sân
            </label>
            <input
              type="text"
              required
              value={clubAddress}
              onChange={(e) => setClubAddress(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border border-emerald-200/70 bg-emerald-50/40 p-4">
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-emerald-900">
            <Landmark className="h-4 w-4 text-emerald-600" />
            Tài khoản Ngân hàng sinh mã VietQR tự động
          </p>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Ngân hàng (Napas 247)
              </label>
              <select
                value={bankCode}
                onChange={(e) => handleSelectBank(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
              >
                {SUPPORTED_VIETQR_BANKS.map((bank) => (
                  <option key={bank.code} value={bank.code}>
                    {bank.code} — {bank.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Số tài khoản nhận tiền
              </label>
              <input
                type="text"
                required
                value={bankAccountNumber}
                onChange={(e) => setBankAccountNumber(e.target.value.replace(/\s+/g, ""))}
                placeholder="VD: 0969926777"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm font-bold text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Tên Chủ tài khoản (Không dấu IN HOA)
              </label>
              <input
                type="text"
                required
                value={bankAccountName}
                onChange={(e) => setBankAccountName(e.target.value.toUpperCase())}
                placeholder="VD: SMARTCOURT KHANH VIET"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-bold uppercase text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Thời gian giữ chỗ VietQR (phút)
            </label>
            <input
              type="number"
              min={5}
              max={60}
              value={holdMinutes}
              onChange={(e) => setHoldMinutes(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Tỷ lệ đặt cọc mặc định (%)
            </label>
            <input
              type="number"
              min={20}
              max={100}
              step={10}
              value={defaultDepositPercent}
              onChange={(e) => setDefaultDepositPercent(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-slate-900"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {isSaving ? "Đang lưu cấu hình..." : "Lưu cấu hình Cụm sân & VietQR"}
        </button>
      </form>

      {/* Xem trước mã VietQR trực tiếp */}
      <aside className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs lg:col-span-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <QrCode className="h-4 w-4 text-emerald-600" />
              Xem trước Mã VietQR trực tiếp
            </h3>
            <p className="text-[11px] text-slate-500">
              Thử quét bằng app ngân hàng để kiểm tra đúng STK trước khi lưu
            </p>
          </div>
          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
            Live Preview
          </span>
        </div>

        <div className="mt-5 flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50/70 p-5 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewQrUrl}
            alt="Xem trước VietQR"
            className="min-h-[260px] w-60 rounded-xl border border-slate-200 bg-white object-contain p-2 shadow-sm"
          />
          <div className="mt-4 w-full space-y-1.5 rounded-xl bg-white p-3.5 text-left text-xs shadow-2xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Ngân hàng:</span>
              <strong className="text-slate-900">{bankName}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Số tài khoản:</span>
              <strong className="font-mono text-emerald-700">{bankAccountNumber}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Chủ tài khoản:</span>
              <strong className="text-slate-900">{bankAccountName}</strong>
            </div>
            <div className="flex justify-between border-t border-slate-100 pt-1.5">
              <span className="text-slate-500">Số tiền mẫu:</span>
              <strong className="text-emerald-700">200.000 VNĐ</strong>
            </div>
          </div>
          <p className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            Lưu an toàn trên PostgreSQL (Neon) · Chỉ Chủ sân được chỉnh sửa
          </p>
        </div>
      </aside>
    </div>
  );
}
