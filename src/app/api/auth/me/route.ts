import { connection, NextResponse } from "next/server";
import { getCurrentSessionUser } from "@/lib/auth";

/**
 * GET /api/auth/me
 * Trả về thông tin tài khoản hiện đang đăng nhập (hoặc null nếu là khách vãng lai chưa đăng nhập).
 */
export async function GET(): Promise<NextResponse> {
  await connection();

  try {
    const user = await getCurrentSessionUser();
    return NextResponse.json({ user }, { status: 200 });
  } catch (error: unknown) {
    console.error("[GET /api/auth/me] Lỗi kiểm tra phiên đăng nhập:", error);
    return NextResponse.json({ user: null }, { status: 200 });
  }
}
