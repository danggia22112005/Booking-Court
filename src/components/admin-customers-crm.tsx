"use client";

import { useMemo, useState } from "react";
import type { AdminCustomerCrmDto } from "@/schemas/notification-crm.schema";

interface AdminCustomersCrmProps {
  customers: AdminCustomerCrmDto[];
  onCustomersUpdated: (nextList: AdminCustomerCrmDto[]) => void;
}

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)} VNĐ`;
}

/**
 * Phân hệ CRM Quản lý Khách hàng dành riêng cho Chủ sân:
 * - Tìm nhanh theo tên / SĐT
 * - Tạo nhanh khách vãng lai tại quầy (Tên + SĐT)
 * - Xem lịch sử số lượt chơi, tổng chi tiêu, số lần hủy và điểm uy tín
 * - Khóa / mở khóa quyền đặt online đối với tài khoản hay bom sân.
 */
export function AdminCustomersCrm({
  customers,
  onCustomersUpdated,
}: AdminCustomersCrmProps) {
  const [search, setSearch] = useState<string>("");
  const [showCreateForm, setShowCreateForm] = useState<boolean>(false);
  const [fullName, setFullName] = useState<string>("");
  const [phone, setPhone] = useState<string>("");
  const [preferredSport, setPreferredSport] = useState<"BADMINTON" | "PICKLEBALL" | "BOTH">(
    "BADMINTON",
  );
  const [skillLevel, setSkillLevel] = useState<number>(2.5);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.fullName.toLowerCase().includes(q) ||
        (c.phone && c.phone.toLowerCase().includes(q)) ||
        c.email.toLowerCase().includes(q),
    );
  }, [customers, search]);

  const stats = useMemo(() => {
    const blockedCount = customers.filter((c) => c.isBlocked).length;
    const lowReliabilityCount = customers.filter((c) => c.reliabilityScore < 80).length;
    const vipCount = customers.filter((c) => c.totalBookingsCount >= 3).length;
    return { blockedCount, lowReliabilityCount, vipCount };
  }, [customers]);

  async function handleCreateCustomer(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    setIsSubmitting(true);
    setErrorMsg(null);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: phone.trim(),
          preferredSport,
          skillLevel,
        }),
      });
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể thêm khách hàng mới.";
        setErrorMsg(msg);
        return;
      }
      const res = json as {
        message: string;
        existed: boolean;
        customer: AdminCustomerCrmDto;
      };
      if (!res.existed) {
        onCustomersUpdated([res.customer, ...customers]);
      }
      setFullName("");
      setPhone("");
      setShowCreateForm(false);
      setMessage(res.message);
    } catch {
      setErrorMsg("Mất kết nối khi tạo khách hàng mới.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleToggleBlock(customer: AdminCustomerCrmDto): Promise<void> {
    setTogglingId(customer.id);
    setErrorMsg(null);
    setMessage(null);
    try {
      const response = await fetch(`/api/admin/customers/${customer.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isBlocked: !customer.isBlocked }),
      });
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể cập nhật trạng thái khách hàng.";
        setErrorMsg(msg);
        return;
      }
      const res = json as { message: string; isBlocked: boolean };
      onCustomersUpdated(
        customers.map((c) =>
          c.id === customer.id ? { ...c, isBlocked: res.isBlocked } : c,
        ),
      );
      setMessage(res.message);
    } catch {
      setErrorMsg("Mất kết nối khi cập nhật trạng thái khóa.");
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* 4 KPI khách hàng */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-semibold text-slate-500">Tổng khách hàng</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">{customers.length}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 shadow-xs">
          <p className="text-xs font-semibold text-emerald-800">Khách quen (≥ 3 lượt)</p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-700">{stats.vipCount}</p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 shadow-xs">
          <p className="text-xs font-semibold text-amber-800">Uy tín thấp (&lt; 80)</p>
          <p className="mt-1 text-2xl font-extrabold text-amber-800">
            {stats.lowReliabilityCount}
          </p>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-4 shadow-xs">
          <p className="text-xs font-semibold text-rose-800">Đang tạm khóa bom sân</p>
          <p className="mt-1 text-2xl font-extrabold text-rose-700">{stats.blockedCount}</p>
        </div>
      </div>

      {/* Thanh tìm kiếm & nút thêm khách mới */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm khách theo họ tên, số điện thoại hoặc email..."
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs text-slate-900 sm:max-w-md focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setShowCreateForm((prev) => !prev)}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700"
          >
            {showCreateForm ? "Đóng form" : "+ Thêm khách mới tại quầy"}
          </button>
        </div>

        {showCreateForm && (
          <form
            onSubmit={handleCreateCustomer}
            className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-xs sm:grid-cols-5"
          >
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Họ và tên khách *"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 sm:col-span-2"
            />
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Số điện thoại *"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2"
            />
            <select
              value={preferredSport}
              onChange={(e) =>
                setPreferredSport(e.target.value as "BADMINTON" | "PICKLEBALL" | "BOTH")
              }
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
            >
              <option value="BADMINTON">Cầu lông</option>
              <option value="PICKLEBALL">Pickleball</option>
              <option value="BOTH">Cả hai môn</option>
            </select>
            <div className="flex gap-2">
              <input
                type="number"
                min={1.0}
                max={5.0}
                step={0.1}
                value={skillLevel}
                onChange={(e) => setSkillLevel(Number(e.target.value))}
                title="Trình độ (1.0 - 5.0)"
                className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-2"
              />
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex-1 rounded-lg bg-slate-900 px-3 py-2 font-bold text-white hover:bg-emerald-600 disabled:opacity-50"
              >
                {isSubmitting ? "Lưu..." : "Lưu"}
              </button>
            </div>
          </form>
        )}
      </section>

      {message && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          {message}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
          {errorMsg}
        </div>
      )}

      {/* Bảng CRM khách hàng */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-900 text-white">
              <tr>
                <th className="px-4 py-3">Khách hàng</th>
                <th className="px-3 py-3">Liên hệ</th>
                <th className="px-3 py-3 text-center">Trình độ</th>
                <th className="px-3 py-3 text-center">Đã chơi / Hủy</th>
                <th className="px-3 py-3 text-right">Tổng chi tiêu</th>
                <th className="px-3 py-3 text-center">Uy tín</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((customer) => (
                <tr
                  key={customer.id}
                  className={customer.isBlocked ? "bg-rose-50/40" : "hover:bg-slate-50"}
                >
                  <td className="px-4 py-3">
                    <p className="font-bold text-slate-900">{customer.fullName}</p>
                    <p className="text-[11px] text-slate-500">
                      {customer.preferredSport === "PICKLEBALL"
                        ? "Pickleball"
                        : customer.preferredSport === "BOTH"
                          ? "Cầu lông & Pickleball"
                          : "Cầu lông"}
                      {customer.isBlocked && (
                        <span className="ml-2 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                          Đã khóa đặt online
                        </span>
                      )}
                    </p>
                  </td>
                  <td className="px-3 py-3 text-slate-700">
                    <p className="font-semibold">{customer.phone ?? "—"}</p>
                    <p className="text-[11px] text-slate-400">{customer.email}</p>
                  </td>
                  <td className="px-3 py-3 text-center font-bold text-emerald-700">
                    {customer.skillLevel.toFixed(1)}
                  </td>
                  <td className="px-3 py-3 text-center">
                    <span className="font-bold text-slate-900">
                      {customer.totalBookingsCount}
                    </span>
                    <span className="text-slate-400"> / </span>
                    <span
                      className={
                        customer.cancelledCount >= 2
                          ? "font-bold text-rose-600"
                          : "text-slate-600"
                      }
                    >
                      {customer.cancelledCount} hủy
                    </span>
                  </td>
                  <td className="px-3 py-3 text-right font-bold text-slate-900">
                    {formatVnd(customer.totalSpentVnd)}
                  </td>
                  <td className="px-3 py-3 text-center">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        customer.reliabilityScore >= 90
                          ? "bg-emerald-100 text-emerald-800"
                          : customer.reliabilityScore >= 75
                            ? "bg-amber-100 text-amber-800"
                            : "bg-rose-100 text-rose-700"
                      }`}
                    >
                      {customer.reliabilityScore}/100
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      disabled={togglingId === customer.id}
                      onClick={() => void handleToggleBlock(customer)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition disabled:opacity-50 ${
                        customer.isBlocked
                          ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-600 hover:text-white"
                          : "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-600 hover:text-white"
                      }`}
                    >
                      {customer.isBlocked ? "Mở khóa" : "Khóa bom sân"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
