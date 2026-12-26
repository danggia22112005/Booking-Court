import { connection, NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/auth";
import { loadUserNotifications } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { markNotificationsReadSchema } from "@/schemas/notification-crm.schema";

/**
 * GET /api/notifications
 * Lấy danh sách thông báo mới nhất và số thông báo chưa đọc của người dùng đang đăng nhập.
 */
export async function GET(): Promise<NextResponse> {
  await connection();

  const auth = await requireSessionUser();
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  try {
    const data = await loadUserNotifications(auth.user.id);
    return NextResponse.json(data, { status: 200 });
  } catch (error: unknown) {
    console.error("[GET /api/notifications] Lỗi tải thông báo:", error);
    return NextResponse.json(
      { error: "Không thể tải danh sách thông báo lúc này." },
      { status: 500 },
    );
  }
}

/**
 * PATCH /api/notifications
 * Đánh dấu đã đọc 1 thông báo cụ thể hoặc toàn bộ thông báo của người dùng đang đăng nhập.
 */
export async function PATCH(request: Request): Promise<NextResponse> {
  const auth = await requireSessionUser();
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu gửi lên không phải JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = markNotificationsReadSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Tham số đánh dấu đã đọc không hợp lệ." },
      { status: 400 },
    );
  }

  try {
    if (parsed.data.markAll) {
      await prisma.notification.updateMany({
        where: { userId: auth.user.id, isRead: false },
        data: { isRead: true },
      });
    } else if (parsed.data.notificationId) {
      await prisma.notification.updateMany({
        where: { id: parsed.data.notificationId, userId: auth.user.id },
        data: { isRead: true },
      });
    }

    const updated = await loadUserNotifications(auth.user.id);
    return NextResponse.json({ success: true, ...updated }, { status: 200 });
  } catch (error: unknown) {
    console.error("[PATCH /api/notifications] Lỗi cập nhật thông báo:", error);
    return NextResponse.json(
      { error: "Không thể cập nhật trạng thái thông báo." },
      { status: 500 },
    );
  }
}
