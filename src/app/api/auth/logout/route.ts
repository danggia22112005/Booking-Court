import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/lib/auth";

/**
 * POST /api/auth/logout
 * Xóa HTTP-only Cookie phiên đăng nhập hiện tại.
 */
export async function POST(): Promise<NextResponse> {
  await clearSessionCookie();
  return NextResponse.json(
    { success: true, message: "Đã đăng xuất thành công." },
    { status: 200 },
  );
}
