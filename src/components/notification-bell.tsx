"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { NotificationItemDto } from "@/schemas/notification-crm.schema";

interface NotificationBellProps {
  initialUnreadCount: number;
  initialNotifications: NotificationItemDto[];
}

function formatShortTime(isoStr: string): string {
  const diffMs = Date.now() - new Date(isoStr).getTime();
  const diffMin = Math.max(1, Math.floor(diffMs / 60000));
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} giờ trước`;
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
  }).format(new Date(isoStr));
}

/**
 * Chuông Thông Báo (Notification Bell) cho Cổng Khách hàng:
 * Thông báo ngay khi Chủ sân duyệt đơn VietQR, từ chối hoặc có người vãng lai mới tham gia kèo.
 */
export function NotificationBell({
  initialUnreadCount,
  initialNotifications,
}: NotificationBellProps) {
  const [open, setOpen] = useState<boolean>(false);
  const [unreadCount, setUnreadCount] = useState<number>(initialUnreadCount);
  const [items, setItems] = useState<NotificationItemDto[]>(initialNotifications);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent): void {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleOutsideClick);
    }
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [open]);

  async function refreshNotifications(): Promise<void> {
    setIsLoading(true);
    try {
      const response = await fetch("/api/notifications", { cache: "no-store" });
      if (response.ok) {
        const data = (await response.json()) as {
          unreadCount: number;
          notifications: NotificationItemDto[];
        };
        setUnreadCount(data.unreadCount);
        setItems(data.notifications);
      }
    } finally {
      setIsLoading(false);
    }
  }

  async function handleMarkRead(params: {
    notificationId?: string;
    markAll?: boolean;
  }): Promise<void> {
    const response = await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
    if (response.ok) {
      const data = (await response.json()) as {
        unreadCount: number;
        notifications: NotificationItemDto[];
      };
      setUnreadCount(data.unreadCount);
      setItems(data.notifications);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label="Thông báo của tôi"
        onClick={() => {
          const nextOpen = !open;
          setOpen(nextOpen);
          if (nextOpen) {
            void refreshNotifications();
          }
        }}
        className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-base text-slate-700 transition hover:bg-slate-50"
      >
        🔔
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-extrabold text-white">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl sm:w-96 z-50">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="text-xs font-bold text-slate-900">
              Thông báo ({unreadCount} chưa đọc)
            </p>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void handleMarkRead({ markAll: true })}
                className="text-[11px] font-semibold text-emerald-700 hover:underline"
              >
                Đánh dấu đã đọc tất cả
              </button>
            )}
          </div>

          <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
            {isLoading && items.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">Đang tải thông báo...</p>
            ) : items.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                Bạn chưa có thông báo mới nào.
              </p>
            ) : (
              items.map((item) => {
                const icon =
                  item.type === "BOOKING_APPROVED"
                    ? "✅"
                    : item.type === "BOOKING_REJECTED"
                      ? "❌"
                      : item.type === "MATCH_JOINED"
                        ? "🤝"
                        : "📅";

                const content = (
                  <div
                    className={`flex gap-2.5 px-4 py-3 text-xs transition hover:bg-slate-50 ${
                      item.isRead ? "bg-white" : "bg-emerald-50/50"
                    }`}
                  >
                    <span className="mt-0.5 text-sm">{icon}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className={`font-bold ${
                            item.isRead ? "text-slate-800" : "text-slate-950"
                          }`}
                        >
                          {item.title}
                        </p>
                        {!item.isRead && (
                          <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-600" />
                        )}
                      </div>
                      <p className="mt-0.5 leading-relaxed text-slate-600">{item.message}</p>
                      <p className="mt-1 text-[10px] text-slate-400">
                        {formatShortTime(item.createdAt)}
                      </p>
                    </div>
                  </div>
                );

                return item.linkUrl ? (
                  <Link
                    key={item.id}
                    href={item.linkUrl}
                    onClick={() => {
                      if (!item.isRead) {
                        void handleMarkRead({ notificationId: item.id });
                      }
                      setOpen(false);
                    }}
                    className="block"
                  >
                    {content}
                  </Link>
                ) : (
                  <div
                    key={item.id}
                    onClick={() => {
                      if (!item.isRead) {
                        void handleMarkRead({ notificationId: item.id });
                      }
                    }}
                    className="cursor-pointer"
                  >
                    {content}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
