import { BookingStatus, CourtStatus, MatchRequestStatus } from "@prisma/client";
import {
  ArrowRight,
  Bot,
  CalendarCheck,
  Clock,
  Coffee,
  MapPin,
  Phone,
  QrCode,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
  Wand2,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import {
  HomeCourtsGallery,
  type HomeCourtShowcaseItem,
} from "@/components/home-courts-gallery";
import {
  ACTIVE_OCCUPYING_STATUSES,
  getVietnamNowInfo,
  releaseExpiredPendingBookings,
} from "@/lib/booking-holds";
import { getClubSettings } from "@/lib/club-settings";
import {
  CLUB_HERO_IMAGE,
  CLUB_LOUNGE_IMAGE,
  getCourtVisualMeta,
} from "@/lib/court-visuals";
import { resolveCourtPricing } from "@/lib/pricing";
import { prisma } from "@/lib/prisma";
import { parseTimeToMinutes } from "@/schemas/booking.schema";

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)} VNĐ`;
}

function formatDateVi(dateStr: string): string {
  const [yyyy, mm, dd] = dateStr.split("-");
  if (!yyyy || !mm || !dd) return dateStr;
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Trang chủ Flagship (Cổng Khách hàng):
 * - Ảnh kiến trúc toàn cảnh + Glass Hero + Bộ đếm giờ trống live trên cụm 8 sân
 * - Bộ sưu tập 8 sân tương tác (4 Cầu lông + 4 Pickleball) với bộ lọc môn & bảng giá động 3 khung
 * - Bento Showcase 4 Trợ lý AI (Đặt sân Ngôn ngữ tự nhiên, Tìm vãng lai, Cứu kèo hủy sát giờ, Cố vấn Chủ sân)
 * - Quầy POS Lounge & Nước uống, Kèo vãng lai đang tuyển, Đánh giá 5 sao thực tế
 */
async function CustomerHomeContent() {
  await connection();
  await releaseExpiredPendingBookings();

  const vnNow = getVietnamNowInfo();
  const todayDate = new Date(`${vnNow.todayStr}T00:00:00.000Z`);

  const [clubSettings, courtsRaw, openMatchesRaw, servicesRaw, reviewsRaw] =
    await Promise.all([
      getClubSettings(),
      prisma.court.findMany({
        where: { status: CourtStatus.ACTIVE },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          sportType: true,
          district: true,
          address: true,
          pricePerHour: true,
          peakPricePerHour: true,
          weekendPricePerHour: true,
          peakStartTime: true,
          openTime: true,
          closeTime: true,
          isIndoor: true,
          bookings: {
            where: {
              bookingDate: todayDate,
              status: { in: ACTIVE_OCCUPYING_STATUSES },
            },
            select: {
              startTime: true,
              endTime: true,
              status: true,
            },
          },
        },
      }),
      prisma.matchRequest.findMany({
        where: {
          status: MatchRequestStatus.OPEN,
          booking: { status: BookingStatus.CONFIRMED },
        },
        orderBy: [{ preferredDate: "asc" }, { startTime: "asc" }],
        take: 4,
        select: {
          id: true,
          sportType: true,
          preferredDate: true,
          startTime: true,
          endTime: true,
          currentPlayers: true,
          maxPlayers: true,
          feePerPlayer: true,
          levelMin: true,
          levelMax: true,
          note: true,
          creator: { select: { fullName: true } },
          booking: {
            select: {
              court: { select: { name: true } },
            },
          },
        },
      }),
      prisma.serviceItem.findMany({
        where: { isActive: true },
        orderBy: [{ category: "asc" }, { unitPrice: "asc" }],
        take: 8,
        select: {
          id: true,
          name: true,
          category: true,
          unit: true,
          unitPrice: true,
        },
      }),
      prisma.review.findMany({
        orderBy: { createdAt: "desc" },
        take: 6,
        select: {
          id: true,
          rating: true,
          comment: true,
          createdAt: true,
          user: { select: { fullName: true } },
          court: { select: { name: true, sportType: true } },
        },
      }),
    ]);

  const effectiveStartMinutes = Math.max(
    5 * 60,
    Math.ceil(vnNow.currentMinutes / 30) * 30,
  );
  const closeMinutes = 22 * 60;

  let totalFreeHoursToday = 0;

  const courtsShowcase: HomeCourtShowcaseItem[] = courtsRaw.map((court) => {
    const pricing = resolveCourtPricing(court);
    const visual = getCourtVisualMeta(court.name, court.sportType, court.isIndoor);

    let freeHalfHours = 0;
    for (let m = effectiveStartMinutes; m < closeMinutes; m += 30) {
      const slotEnd = m + 30;
      const isBusy = court.bookings.some((b) => {
        const bs = parseTimeToMinutes(b.startTime);
        const be = parseTimeToMinutes(b.endTime);
        return bs < slotEnd && be > m;
      });
      if (!isBusy) freeHalfHours += 1;
    }

    const freeHoursToday = Number((freeHalfHours / 2).toFixed(1));
    totalFreeHoursToday += freeHoursToday;

    return {
      id: court.id,
      name: court.name,
      sportType: court.sportType,
      isIndoor: court.isIndoor,
      district: court.district,
      normalPricePerHour: pricing.normalPricePerHour,
      peakPricePerHour: pricing.peakPricePerHour,
      weekendPricePerHour: pricing.weekendPricePerHour,
      peakStartTime: pricing.peakStartTime,
      freeHoursToday,
      imageSrc: visual.imageSrc,
      imageAlt: visual.imageAlt,
      surfaceLabel: visual.surfaceLabel,
      badgeText: visual.badgeText,
      amenities: visual.amenities,
    };
  });

  const badmintonCount = courtsShowcase.filter((c) => c.sportType === "BADMINTON").length;
  const pickleballCount = courtsShowcase.filter((c) => c.sportType === "PICKLEBALL").length;
  const minCourtPrice =
    courtsShowcase.length > 0
      ? Math.min(...courtsShowcase.map((c) => c.normalPricePerHour))
      : 140000;
  const avgRating =
    reviewsRaw.length > 0
      ? (
          reviewsRaw.reduce((s, r) => s + r.rating, 0) / reviewsRaw.length
        ).toFixed(1)
      : "5.0";

  return (
    <div className="smartcourt-canvas min-h-screen">
      {/* ==================== HERO KIẾN TRÚC HIỆN ĐẠI ==================== */}
      <section className="relative overflow-hidden bg-slate-950 text-white">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={CLUB_HERO_IMAGE}
          alt="Toàn cảnh cụm sân SmartCourt Arena"
          className="absolute inset-0 h-full w-full object-cover opacity-45"
        />
        <div className="absolute inset-0 bg-gradient-to-br from-slate-950/92 via-slate-950/75 to-emerald-950/70" />
        <div className="pointer-events-none absolute -top-24 right-0 h-96 w-96 rounded-full bg-emerald-500/15 blur-3xl" />

        <div className="relative mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20 lg:py-24">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-7">
              <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-semibold text-emerald-200 backdrop-blur-md">
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                <span>{clubSettings.clubName}</span>
                <span className="text-emerald-400/60">·</span>
                <span>Mở cửa 05:00 – 22:00 mỗi ngày</span>
              </div>

              <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl lg:leading-[1.12]">
                Đặt Sân{" "}
                <span className="bg-gradient-to-r from-emerald-400 to-teal-300 bg-clip-text text-transparent">
                  Cầu Lông &amp; Pickleball
                </span>{" "}
                Chuẩn CLB Trong 30 Giây
              </h1>

              <p className="max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
                Cụm <strong className="text-white">{courtsShowcase.length} sân tiêu chuẩn</strong> (
                {badmintonCount} sân Cầu lông thảm BWF/Yonex &amp; {pickleballCount} sân Pickleball
                USAPA). Xem sơ đồ giờ trống theo thời gian thực, đặt gói cố định cả tháng Smart
                Swap, quét VietQR tự động và tìm kèo vãng lai đúng trình độ bằng AI.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href="/booking"
                  className="inline-flex items-center gap-2 rounded-2xl bg-emerald-500 px-6 py-3.5 text-sm font-extrabold text-slate-950 shadow-lg shadow-emerald-500/25 transition hover:bg-emerald-400"
                >
                  <CalendarCheck className="h-4 w-4" />
                  Đặt sân ngay (Sơ đồ {courtsShowcase.length} sân)
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/booking?mode=monthly"
                  className="inline-flex items-center gap-2 rounded-2xl border border-white/20 bg-white/10 px-5 py-3.5 text-sm font-bold text-white backdrop-blur-md transition hover:border-emerald-400/60 hover:bg-white/15"
                >
                  Đặt gói cố định tháng
                </Link>
                <Link
                  href="/matchmaking"
                  className="inline-flex items-center gap-2 rounded-2xl border border-sky-400/30 bg-sky-500/15 px-5 py-3.5 text-sm font-bold text-sky-100 backdrop-blur-md transition hover:bg-sky-500/25"
                >
                  <Sparkles className="h-4 w-4 text-sky-300" />
                  Tìm vãng lai AI ({openMatchesRaw.length})
                </Link>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-emerald-400" />
                  {clubSettings.clubAddress}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 text-emerald-400" />
                  Hotline: <strong className="text-white">{clubSettings.hotline}</strong>
                </span>
              </div>
            </div>

            {/* Thẻ trạng thái trực tuyến Glassmorphism bên phải */}
            <div className="lg:col-span-5">
              <div className="rounded-3xl border border-white/15 bg-slate-900/70 p-6 shadow-2xl backdrop-blur-xl">
                <div className="flex items-center justify-between border-b border-white/10 pb-4">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                      Trạng thái cụm sân trực tuyến
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-white">
                      Hôm nay · {formatDateVi(vnNow.todayStr)}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-300 ring-1 ring-emerald-400/30">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                    Đang mở cửa
                  </span>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-3">
                  <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                    <p className="text-[11px] text-slate-400">Tổng giờ trống hôm nay</p>
                    <p className="mt-1 text-2xl font-extrabold tabular-nums text-emerald-400">
                      {Number(totalFreeHoursToday.toFixed(1))}h
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      Trên {courtsShowcase.length} sân hoạt động
                    </p>
                  </div>

                  <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                    <p className="text-[11px] text-slate-400">Giá thuê sân chỉ từ</p>
                    <p className="mt-1 text-2xl font-extrabold tabular-nums text-white">
                      {Math.round(minCourtPrice / 1000)}k
                      <span className="text-xs font-semibold text-slate-400">/giờ</span>
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      Bảng giá 3 khung minh bạch
                    </p>
                  </div>

                  <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                    <p className="text-[11px] text-slate-400">Kèo vãng lai đang mở</p>
                    <p className="mt-1 text-2xl font-extrabold tabular-nums text-sky-400">
                      {openMatchesRaw.length} kèo
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-400">AI ghép đúng trình độ</p>
                  </div>

                  <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                    <p className="text-[11px] text-slate-400">Đánh giá người chơi</p>
                    <p className="mt-1 flex items-center gap-1 text-2xl font-extrabold tabular-nums text-amber-400">
                      {avgRating}
                      <Star className="h-5 w-5 fill-amber-400 text-amber-400" />
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      {reviewsRaw.length} nhận xét xác thực
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between rounded-2xl border border-emerald-400/20 bg-emerald-500/10 px-4 py-3 text-xs">
                  <span className="flex items-center gap-2 font-medium text-emerald-100">
                    <QrCode className="h-4 w-4 text-emerald-400" />
                    Chọn sân xong → Đăng nhập không mất sân → Quét VietQR ngay
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <main className="mx-auto max-w-7xl space-y-16 px-4 py-12 sm:px-6 sm:py-16">
        {/* ==================== GALLERY 8 SÂN TƯƠNG TÁC ==================== */}
        <section className="space-y-5">
          <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                <Zap className="h-3.5 w-3.5" />
                Hệ thống {courtsShowcase.length} sân tiêu chuẩn thi đấu
              </span>
              <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                {badmintonCount} Sân Cầu Lông &amp; {pickleballCount} Sân Pickleball Hiện Đại
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Mặt sân đạt chuẩn BWF &amp; USAPA, đèn LED chống chói, bảng giá 3 khung giờ minh
                bạch tự động tính chuẩn từng 30 phút.
              </p>
            </div>
          </div>

          <HomeCourtsGallery courts={courtsShowcase} />
        </section>

        {/* ==================== BENTO GRID: 4 TRỢ LÝ AI THÔNG MINH ==================== */}
        <section className="space-y-6">
          <div className="text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700 ring-1 ring-indigo-200">
              <Bot className="h-3.5 w-3.5" />
              Kiến trúc AI Agent Human-in-the-loop
            </span>
            <h2 className="mt-2 text-2xl font-extrabold text-slate-900 sm:text-3xl">
              Trải nghiệm Đặt sân Thông minh Khác biệt
            </h2>
            <p className="mx-auto mt-1 max-w-2xl text-sm text-slate-600">
              AI chỉ đọc dữ liệu thật từ Neon và đề xuất tối ưu — mọi quyết định chốt sân, ghép kèo
              và thanh toán đều do bạn xác nhận minh bạch.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Link
              href="/booking"
              className="group rounded-3xl border border-slate-200/90 bg-white p-6 shadow-xs transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 transition group-hover:bg-emerald-600 group-hover:text-white">
                <Wand2 className="h-5 w-5" />
              </span>
              <p className="mt-4 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                Luồng AI #4 · Mới
              </p>
              <h3 className="mt-1 text-base font-extrabold text-slate-900">
                Đặt sân bằng Tiếng Việt
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Nhắn tự nhiên “Tìm sân cầu lông tối mai 19h–21h” — AI tự quét 8 sân, tính giá động
                và tô sẵn khung giờ trên lưới.
              </p>
            </Link>

            <Link
              href="/matchmaking"
              className="group rounded-3xl border border-slate-200/90 bg-white p-6 shadow-xs transition hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-md"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-100 text-sky-700 transition group-hover:bg-sky-600 group-hover:text-white">
                <Users className="h-5 w-5" />
              </span>
              <p className="mt-4 text-[10px] font-bold uppercase tracking-wider text-sky-700">
                Luồng AI #1
              </p>
              <h3 className="mt-1 text-base font-extrabold text-slate-900">
                Ghép kèo Vãng lai đúng trình
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Chấm điểm độ lệch trình độ (1.0–5.0), khu vực và phí chia đầu người để gợi ý Top 3
                kèo cân sức nhất.
              </p>
            </Link>

            <Link
              href="/my-bookings"
              className="group rounded-3xl border border-slate-200/90 bg-white p-6 shadow-xs transition hover:-translate-y-0.5 hover:border-amber-300 hover:shadow-md"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 transition group-hover:bg-amber-500 group-hover:text-white">
                <ShieldCheck className="h-5 w-5" />
              </span>
              <p className="mt-4 text-[10px] font-bold uppercase tracking-wider text-amber-700">
                Luồng AI #2
              </p>
              <h3 className="mt-1 text-base font-extrabold text-slate-900">
                Cứu kèo &amp; Lấp trống phút chót
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Khi có hủy sát giờ (&lt; 6h), AI lập tức tìm 3 người rảnh lịch cùng trình kèm tin
                nhắn mời và ưu đãi giờ chót.
              </p>
            </Link>

            <Link
              href="/booking?mode=monthly"
              className="group rounded-3xl border border-slate-200/90 bg-white p-6 shadow-xs transition hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700 transition group-hover:bg-indigo-600 group-hover:text-white">
                <Clock className="h-5 w-5" />
              </span>
              <p className="mt-4 text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                Chuẩn Alobo Pro
              </p>
              <h3 className="mt-1 text-base font-extrabold text-slate-900">
                Đặt tháng Smart Swap
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Quét trọn gói T2–T4–T6 cả tháng; tự động ghép chuyển sân những ngày trùng để giữ đủ
                100% buổi chơi.
              </p>
            </Link>
          </div>
        </section>

        {/* ==================== KÈO VÃNG LAI ĐANG TUYỂN ==================== */}
        {openMatchesRaw.length > 0 && (
          <section className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-100 px-3 py-1 text-xs font-bold text-sky-800">
                  <Users className="h-3.5 w-3.5" />
                  Giao lưu mở rộng
                </span>
                <h2 className="mt-2 text-2xl font-extrabold text-slate-900">
                  Kèo Vãng lai Đang mở Tuyển người
                </h2>
              </div>
              <Link
                href="/matchmaking"
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-emerald-600"
              >
                Chạy AI chấm điểm ghép kèo
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
              {openMatchesRaw.map((m) => (
                <article
                  key={m.id}
                  className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-sky-300 hover:shadow-md"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          m.sportType === "PICKLEBALL"
                            ? "bg-sky-100 text-sky-800"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {m.sportType === "PICKLEBALL" ? "Pickleball" : "Cầu lông"}
                      </span>
                      <span className="text-xs font-extrabold text-emerald-700">
                        {formatVnd(m.feePerPlayer)}/người
                      </span>
                    </div>
                    <h3 className="mt-2.5 text-sm font-extrabold text-slate-900">
                      {m.booking.court.name}
                    </h3>
                    <p className="mt-1 text-xs font-semibold text-slate-700">
                      {formatDateVi(m.preferredDate.toISOString().slice(0, 10))} · {m.startTime}–
                      {m.endTime}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Chủ kèo: {m.creator.fullName} · Trình {Number(m.levelMin).toFixed(1)}–
                      {Number(m.levelMax).toFixed(1)}
                    </p>
                    {m.note && (
                      <p className="mt-2 line-clamp-2 text-[11px] italic text-slate-500">
                        “{m.note}”
                      </p>
                    )}
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                    <span className="rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800">
                      {m.currentPlayers}/{m.maxPlayers} người
                    </span>
                    <Link
                      href="/matchmaking"
                      className="text-xs font-bold text-emerald-700 hover:underline"
                    >
                      Tham gia ngay →
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* ==================== QUẦY POS LOUNGE & DỊCH VỤ ==================== */}
        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="grid grid-cols-1 lg:grid-cols-12">
            <div className="relative min-h-[260px] bg-slate-900 lg:col-span-5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={CLUB_LOUNGE_IMAGE}
                alt="Quầy dịch vụ Cầu, Nước và Lounge tại SmartCourt"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-transparent to-transparent" />
              <div className="absolute bottom-5 left-5 right-5 text-white">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-3 py-1 text-[10px] font-extrabold text-slate-950">
                  <Coffee className="h-3 w-3" />
                  POS Lounge &amp; Tiện ích tại sân
                </span>
                <p className="mt-2 text-lg font-extrabold">
                  Gọi cầu, nước lạnh &amp; thuê vợt cộng thẳng vào Bill VietQR
                </p>
              </div>
            </div>

            <div className="p-6 sm:p-8 lg:col-span-7">
              <h2 className="text-xl font-extrabold text-slate-900">
                Bảng giá Quầy Dịch vụ Niêm yết tại Sân
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Không cần trả lẻ từng chai nước — lễ tân ghi nhận trực tiếp trên sân và gộp chung 1
                hóa đơn VietQR khi bạn ra về.
              </p>

              <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {servicesRaw.map((svc) => (
                  <div
                    key={svc.id}
                    className="flex items-center justify-between rounded-2xl border border-slate-100 bg-slate-50/80 px-4 py-3 text-xs"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="truncate font-bold text-slate-900">{svc.name}</p>
                      <p className="text-[11px] text-slate-500">Đơn vị: {svc.unit}</p>
                    </div>
                    <span className="shrink-0 font-extrabold tabular-nums text-emerald-700">
                      {formatVnd(svc.unitPrice)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ==================== ĐÁNH GIÁ 5 SAO THỰC TẾ ==================== */}
        {reviewsRaw.length > 0 && (
          <section className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">
                  <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
                  Đánh giá xác thực sau buổi chơi
                </span>
                <h2 className="mt-2 text-2xl font-extrabold text-slate-900">
                  Cảm nhận từ Cộng đồng Người chơi
                </h2>
              </div>
              <p className="text-xs font-semibold text-slate-500">
                Điểm trung bình: <strong className="text-amber-600">{avgRating}/5.0 ★</strong>
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {reviewsRaw.map((rev) => (
                <article
                  key={rev.id}
                  className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-5 shadow-xs"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-0.5 text-amber-400">
                        {Array.from({ length: rev.rating }).map((_, idx) => (
                          <Star key={idx} className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                        ))}
                      </div>
                      <span className="text-[10px] font-semibold text-slate-400">
                        {formatDateVi(rev.createdAt.toISOString().slice(0, 10))}
                      </span>
                    </div>
                    <p className="mt-3 text-xs leading-relaxed text-slate-700">“{rev.comment}”</p>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[11px]">
                    <span className="font-bold text-slate-900">{rev.user.fullName}</span>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-600">
                      {rev.court.name.split("—")[0]?.trim()}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[75vh] items-center justify-center p-6">
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-4 text-sm font-medium text-slate-700 shadow-sm">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
            Đang tải không gian cụm 8 sân SmartCourt...
          </div>
        </div>
      }
    >
      <CustomerHomeContent />
    </Suspense>
  );
}
