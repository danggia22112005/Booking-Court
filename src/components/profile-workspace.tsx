"use client";

import {
  Award,
  Calendar,
  CheckCircle2,
  KeyRound,
  MapPin,
  Phone,
  Save,
  Shield,
  Star,
  User as UserIcon,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { SessionUserDto } from "@/schemas/auth.schema";

interface ProfileWorkspaceProps {
  initialUser: SessionUserDto;
  stats: {
    bookingsCount: number;
    joinedMatchesCount: number;
    reviewsCount: number;
  };
}

function getSkillLabel(level: number): string {
  if (level < 2.0) return "Mới bắt đầu (Beginner)";
  if (level < 3.0) return "Phong trào cơ bản";
  if (level < 3.8) return "Trung bình khá (Club)";
  if (level < 4.5) return "Khá giỏi (Advanced)";
  return "Bán chuyên / Thi đấu";
}

export function ProfileWorkspace({ initialUser, stats }: ProfileWorkspaceProps) {
  const router = useRouter();
  const [user, setUser] = useState<SessionUserDto>(initialUser);
  const [activeTab, setActiveTab] = useState<"INFO" | "PASSWORD">("INFO");

  // Form thông tin cá nhân
  const [fullName, setFullName] = useState(initialUser.fullName);
  const [phone, setPhone] = useState(initialUser.phone ?? "");
  const [preferredSport, setPreferredSport] = useState<"BADMINTON" | "PICKLEBALL" | "BOTH">(
    initialUser.preferredSport,
  );
  const [skillLevel, setSkillLevel] = useState<number>(initialUser.skillLevel);
  const [preferredDistrict, setPreferredDistrict] = useState(
    initialUser.preferredDistrict ?? "",
  );
  const [isSavingInfo, setIsSavingInfo] = useState(false);
  const [infoSuccess, setInfoSuccess] = useState<string | null>(null);
  const [infoError, setInfoError] = useState<string | null>(null);

  // Form đổi mật khẩu
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSavingPass, setIsSavingPass] = useState(false);
  const [passSuccess, setPassSuccess] = useState<string | null>(null);
  const [passError, setPassError] = useState<string | null>(null);

  async function handleSaveInfo(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setIsSavingInfo(true);
    setInfoSuccess(null);
    setInfoError(null);

    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "UPDATE_INFO",
          fullName: fullName.trim(),
          phone: phone.trim(),
          preferredSport,
          skillLevel,
          preferredDistrict: preferredDistrict.trim(),
        }),
      });
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể cập nhật thông tin hồ sơ.";
        setInfoError(msg);
        return;
      }

      const data = json as { message: string; user: SessionUserDto };
      setUser(data.user);
      setInfoSuccess(data.message);
      router.refresh();
    } catch {
      setInfoError("Lỗi kết nối máy chủ khi lưu hồ sơ.");
    } finally {
      setIsSavingInfo(false);
    }
  }

  async function handleChangePassword(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setIsSavingPass(true);
    setPassSuccess(null);
    setPassError(null);

    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "CHANGE_PASSWORD",
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      });
      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" && json !== null && "error" in json && typeof json.error === "string"
            ? json.error
            : "Không thể đổi mật khẩu.";
        setPassError(msg);
        return;
      }

      const data = json as { message: string };
      setPassSuccess(data.message);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch {
      setPassError("Lỗi kết nối máy chủ khi đổi mật khẩu.");
    } finally {
      setIsSavingPass(false);
    }
  }

  const reliabilityColor =
    user.reliabilityScore >= 90
      ? "text-emerald-600"
      : user.reliabilityScore >= 70
        ? "text-sky-600"
        : "text-rose-600";

  return (
    <div className="smartcourt-canvas min-h-screen py-8">
      <main className="mx-auto max-w-5xl space-y-6 px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
              <UserIcon className="h-3.5 w-3.5" />
              Hồ sơ Người chơi SmartCourt
            </span>
            <h1 className="mt-2 text-2xl font-extrabold text-slate-900">
              Quản lý tài khoản &amp; Trình độ thể thao
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Cập nhật trình độ thật giúp AI Ghép kèo vãng lai đề xuất đúng đối thủ cân sức nhất.
            </p>
          </div>
          <Link
            href="/booking"
            className="rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
          >
            Đặt sân ngay →
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Cột trái: Thẻ hồ sơ & chỉ số uy tín */}
          <aside className="space-y-4 lg:col-span-4">
            <div className="rounded-3xl border border-slate-200/90 bg-white p-6 text-center shadow-xs">
              <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-3xl bg-gradient-to-br from-emerald-500 to-teal-600 text-3xl font-extrabold text-white shadow-md">
                {user.fullName.charAt(0).toUpperCase()}
              </div>
              <h2 className="mt-4 text-lg font-extrabold text-slate-900">{user.fullName}</h2>
              <p className="text-xs text-slate-500">{user.email}</p>

              <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
                <Award className="h-3.5 w-3.5" />
                Trình độ {user.skillLevel.toFixed(1)} · {getSkillLabel(user.skillLevel)}
              </div>

              <div className="mt-5 rounded-2xl bg-slate-50 p-4">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                  <span className="inline-flex items-center gap-1">
                    <Shield className="h-3.5 w-3.5 text-emerald-600" />
                    Điểm uy tín sân
                  </span>
                  <span className={`text-sm font-extrabold ${reliabilityColor}`}>
                    {user.reliabilityScore}/100
                  </span>
                </div>
                <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-200">
                  <div
                    style={{ width: `${user.reliabilityScore}%` }}
                    className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400"
                  />
                </div>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-2xl bg-slate-50 p-2.5">
                  <Calendar className="mx-auto h-4 w-4 text-emerald-600" />
                  <p className="mt-1 text-base font-extrabold text-slate-900">
                    {stats.bookingsCount}
                  </p>
                  <p className="text-[10px] font-medium text-slate-500">Lượt đặt</p>
                </div>
                <div className="rounded-2xl bg-slate-50 p-2.5">
                  <Users className="mx-auto h-4 w-4 text-sky-600" />
                  <p className="mt-1 text-base font-extrabold text-slate-900">
                    {stats.joinedMatchesCount}
                  </p>
                  <p className="text-[10px] font-medium text-slate-500">Kèo vãng lai</p>
                </div>
                <div className="rounded-2xl bg-slate-50 p-2.5">
                  <Star className="mx-auto h-4 w-4 text-amber-500" />
                  <p className="mt-1 text-base font-extrabold text-slate-900">
                    {stats.reviewsCount}
                  </p>
                  <p className="text-[10px] font-medium text-slate-500">Đánh giá</p>
                </div>
              </div>
            </div>
          </aside>

          {/* Cột phải: Chỉnh sửa thông tin & Đổi mật khẩu */}
          <section className="rounded-3xl border border-slate-200/90 bg-white p-6 shadow-xs lg:col-span-8">
            <div className="mb-6 flex gap-2 border-b border-slate-100 pb-4">
              <button
                type="button"
                onClick={() => setActiveTab("INFO")}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                  activeTab === "INFO"
                    ? "bg-slate-900 text-white shadow-xs"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                <UserIcon className="h-3.5 w-3.5" />
                Thông tin cá nhân &amp; Trình độ
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("PASSWORD")}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                  activeTab === "PASSWORD"
                    ? "bg-slate-900 text-white shadow-xs"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" />
                Đổi mật khẩu
              </button>
            </div>

            {activeTab === "INFO" ? (
              <form onSubmit={handleSaveInfo} className="space-y-5">
                {infoSuccess && (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    {infoSuccess}
                  </div>
                )}
                {infoError && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
                    {infoError}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Họ và tên
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>

                  <div>
                    <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-700">
                      <Phone className="h-3.5 w-3.5 text-slate-400" />
                      Số điện thoại liên hệ
                    </label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="VD: 0981234567"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-700">
                      <MapPin className="h-3.5 w-3.5 text-slate-400" />
                      Khu vực hay chơi (Quận / Thành phố)
                    </label>
                    <input
                      type="text"
                      value={preferredDistrict}
                      onChange={(e) => setPreferredDistrict(e.target.value)}
                      placeholder="VD: Quận 1, Cầu Giấy, TP. Nha Trang..."
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>
                </div>

                {/* Chọn môn ưa thích */}
                <div>
                  <label className="mb-2 block text-xs font-semibold text-slate-700">
                    Môn thể thao ưa thích
                  </label>
                  <div className="grid grid-cols-3 gap-2.5">
                    {(
                      [
                        { value: "BADMINTON", label: "Cầu lông" },
                        { value: "PICKLEBALL", label: "Pickleball" },
                        { value: "BOTH", label: "Cả hai môn" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setPreferredSport(opt.value)}
                        className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                          preferredSport === opt.value
                            ? "border-emerald-500 bg-emerald-50 text-emerald-800 shadow-2xs"
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Thanh trượt trình độ 1.0 - 5.0 */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">
                      Trình độ tự đánh giá (1.0 – 5.0)
                    </span>
                    <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 font-extrabold text-white">
                      {skillLevel.toFixed(1)} · {getSkillLabel(skillLevel)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1.0}
                    max={5.0}
                    step={0.1}
                    value={skillLevel}
                    onChange={(e) => setSkillLevel(Number(e.target.value))}
                    className="mt-3 w-full accent-emerald-600"
                  />
                  <div className="mt-1 flex justify-between text-[10px] font-medium text-slate-400">
                    <span>1.0 Mới chơi</span>
                    <span>2.5 Phong trào</span>
                    <span>3.5 Khá CLB</span>
                    <span>5.0 Bán chuyên</span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSavingInfo}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  {isSavingInfo ? "Đang lưu..." : "Lưu thay đổi hồ sơ"}
                </button>
              </form>
            ) : (
              <form onSubmit={handleChangePassword} className="max-w-md space-y-4">
                {passSuccess && (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    {passSuccess}
                  </div>
                )}
                {passError && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
                    {passError}
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Mật khẩu hiện tại
                  </label>
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Mật khẩu mới (tối thiểu 6 ký tự)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Nhập lại mật khẩu mới
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSavingPass}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-600 disabled:opacity-50"
                >
                  <KeyRound className="h-4 w-4" />
                  {isSavingPass ? "Đang cập nhật..." : "Xác nhận đổi mật khẩu"}
                </button>
              </form>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
