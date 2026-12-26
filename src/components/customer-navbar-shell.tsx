import { connection } from "next/server";
import { Navbar } from "@/components/navbar";
import { getCurrentSessionUser } from "@/lib/auth";
import { loadUserNotifications } from "@/lib/notifications";

/**
 * Server Component đọc phiên đăng nhập hiện tại và danh sách thông báo cho Customer Navbar.
 * Luôn bọc trong <Suspense> tại RootLayout để tương thích hoàn toàn với Next.js 16 cacheComponents.
 */
export async function CustomerNavbarShell() {
  await connection();
  const user = await getCurrentSessionUser();
  const notificationData = user
    ? await loadUserNotifications(user.id)
    : { unreadCount: 0, notifications: [] };

  return (
    <Navbar
      initialUser={user}
      initialUnreadCount={notificationData.unreadCount}
      initialNotifications={notificationData.notifications}
    />
  );
}
