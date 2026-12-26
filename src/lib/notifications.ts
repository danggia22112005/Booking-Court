import { NotificationType, type Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { NotificationItemDto } from "@/schemas/notification-crm.schema";

type DbClient = Prisma.TransactionClient | typeof prisma;

/**
 * Ghi 1 thông báo mới vào bảng Notification (dùng được cả trong hoặc ngoài prisma.$transaction).
 */
export async function createUserNotification(
  db: DbClient,
  params: {
    userId: string;
    type: NotificationType;
    title: string;
    message: string;
    linkUrl?: string | null;
  },
): Promise<void> {
  await db.notification.create({
    data: {
      userId: params.userId,
      type: params.type,
      title: params.title,
      message: params.message,
      linkUrl: params.linkUrl ?? null,
    },
  });
}

/**
 * Tải 20 thông báo mới nhất và tổng số thông báo chưa đọc của người dùng.
 */
export async function loadUserNotifications(userId: string): Promise<{
  unreadCount: number;
  notifications: NotificationItemDto[];
}> {
  const [unreadCount, rows] = await Promise.all([
    prisma.notification.count({
      where: { userId, isRead: false },
    }),
    prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        type: true,
        title: true,
        message: true,
        linkUrl: true,
        isRead: true,
        createdAt: true,
      },
    }),
  ]);

  return {
    unreadCount,
    notifications: rows.map((r) => ({
      id: r.id,
      type: r.type,
      title: r.title,
      message: r.message,
      linkUrl: r.linkUrl,
      isRead: r.isRead,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}
