"use client";

import { ArrowRight, Check, Clock, Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

export interface HomeCourtShowcaseItem {
  id: string;
  name: string;
  sportType: "BADMINTON" | "PICKLEBALL";
  isIndoor: boolean;
  district: string;
  normalPricePerHour: number;
  peakPricePerHour: number;
  weekendPricePerHour: number;
  peakStartTime: string;
  freeHoursToday: number;
  imageSrc: string;
  imageAlt: string;
  surfaceLabel: string;
  badgeText: string;
  amenities: readonly string[];
}

interface HomeCourtsGalleryProps {
  courts: HomeCourtShowcaseItem[];
}

function formatK(amount: number): string {
  return `${Math.round(amount / 1000)}k`;
}

/**
 * Bộ sưu tập 8 sân tương tác (4 Cầu lông + 4 Pickleball) trên Trang chủ Khách hàng
 * với bộ lọc môn mượt mà, ảnh kiến trúc sắc nét và bảng giá động 3 khung.
 */
export function HomeCourtsGallery({ courts }: HomeCourtsGalleryProps) {
  const [filter, setFilter] = useState<"ALL" | "BADMINTON" | "PICKLEBALL">("ALL");

  const badmintonCount = courts.filter((c) => c.sportType === "BADMINTON").length;
  const pickleballCount = courts.filter((c) => c.sportType === "PICKLEBALL").length;

  const visibleCourts =
    filter === "ALL" ? courts : courts.filter((c) => c.sportType === filter);

  return (
    <div className="space-y-6">
      {/* Thanh bộ lọc phân loại 8 sân */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200/80 bg-white p-1.5 shadow-2xs">
          {(
            [
              { id: "ALL", label: `Tất cả ${courts.length} sân` },
              { id: "BADMINTON", label: `Cầu lông (${badmintonCount})` },
              { id: "PICKLEBALL", label: `Pickleball (${pickleballCount})` },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                  active
                    ? "bg-slate-900 text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <Link
          href="/booking"
          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-600 hover:text-white"
        >
          Mở sơ đồ lịch trống {courts.length} sân
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Lưới thẻ sân 2 cột / 4 cột hiện đại */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
        {visibleCourts.map((court) => {
          const isPickleball = court.sportType === "PICKLEBALL";
          return (
            <article
              key={court.id}
              className="group flex flex-col overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-xs transition duration-300 hover:-translate-y-1 hover:border-emerald-300 hover:shadow-xl hover:shadow-emerald-950/5"
            >
              {/* Ảnh kiến trúc 16:9 tràn viền */}
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-900">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={court.imageSrc}
                  alt={court.imageAlt}
                  className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/15 to-transparent" />

                <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-full px-2.5 py-1 text-[10px] font-bold tracking-wide text-white shadow-xs backdrop-blur-md ${
                      isPickleball ? "bg-sky-600/90" : "bg-emerald-600/90"
                    }`}
                  >
                    {isPickleball ? "Pickleball" : "Cầu lông"}
                  </span>
                  <span className="rounded-full bg-slate-950/65 px-2.5 py-1 text-[10px] font-semibold text-white backdrop-blur-md">
                    {court.badgeText}
                  </span>
                </div>

                <div className="absolute right-3 bottom-3 left-3 flex items-end justify-between gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/95 px-2.5 py-1 text-[10px] font-bold text-slate-950 shadow-xs">
                    <Clock className="h-3 w-3" />
                    Còn {court.freeHoursToday}h trống hôm nay
                  </span>
                  <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-slate-800 backdrop-blur">
                    {court.isIndoor ? "Trong nhà" : "Mái che"}
                  </span>
                </div>
              </div>

              {/* Nội dung & Bảng giá động 3 khung */}
              <div className="flex flex-1 flex-col justify-between p-4">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 transition group-hover:text-emerald-700">
                    {court.name}
                  </h3>
                  <p className="mt-0.5 text-[11px] font-medium text-slate-500">
                    {court.surfaceLabel}
                  </p>

                  {/* 3 mức giá động gọn đẹp */}
                  <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-2xl bg-slate-50 p-2 text-center">
                    <div className="rounded-xl bg-white py-1.5 shadow-2xs">
                      <p className="text-[9px] font-semibold uppercase text-slate-400">Thường</p>
                      <p className="text-xs font-extrabold tabular-nums text-slate-900">
                        {formatK(court.normalPricePerHour)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-amber-50/90 py-1.5 shadow-2xs">
                      <p className="text-[9px] font-semibold uppercase text-amber-700">
                        Vàng {court.peakStartTime}+
                      </p>
                      <p className="text-xs font-extrabold tabular-nums text-amber-900">
                        {formatK(court.peakPricePerHour)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-indigo-50/90 py-1.5 shadow-2xs">
                      <p className="text-[9px] font-semibold uppercase text-indigo-700">T7–CN</p>
                      <p className="text-xs font-extrabold tabular-nums text-indigo-900">
                        {formatK(court.weekendPricePerHour)}
                      </p>
                    </div>
                  </div>

                  {/* Tiện ích nổi bật */}
                  <ul className="mt-3 space-y-1">
                    {court.amenities.slice(0, 2).map((item) => (
                      <li
                        key={item}
                        className="flex items-center gap-1.5 text-[11px] text-slate-600"
                      >
                        <Check className="h-3 w-3 shrink-0 text-emerald-600" />
                        <span className="truncate">{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  href={`/booking?sport=${court.sportType}`}
                  className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2.5 text-xs font-bold text-white transition group-hover:bg-emerald-600"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Đặt sân này ngay
                </Link>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
