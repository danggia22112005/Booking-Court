import { connection, NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import { getTodayVietnamDateString } from "@/lib/gemini-tools";
import { loadAdminLiveBoardDto } from "@/lib/live-board-queries";
import { availabilityQuerySchema } from "@/schemas/booking.schema";

/**
 * GET /api/admin/live-board?date=YYYY-MM-DD
 * Trả về Sơ đồ Điều hành Sân trực tiếp cho Cổng Chủ sân (gồm Check-in, POS Cầu/Nước, duyệt QR).
 */
export async function GET(request: Request): Promise<NextResponse> {
  await connection();

  const auth = await requireAdminUser();
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  const { searchParams } = new URL(request.url);
  const parsed = availabilityQuerySchema.safeParse({
    date: searchParams.get("date") ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Tham số ngày không hợp lệ (định dạng YYYY-MM-DD)." },
      { status: 400 },
    );
  }

  try {
    const dateStr = parsed.data.date ?? getTodayVietnamDateString();
    const payload = await loadAdminLiveBoardDto(dateStr);
    return NextResponse.json(payload, { status: 200 });
  } catch (error: unknown) {
    console.error("[GET /api/admin/live-board] Lỗi tải sơ đồ điều hành:", error);
    return NextResponse.json(
      { error: "Không thể tải sơ đồ điều hành sân từ Neon." },
      { status: 500 },
    );
  }
}
