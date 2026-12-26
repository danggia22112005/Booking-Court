import { connection, NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import { loadAdminOverviewDto } from "@/lib/pos-queries";
import { adminOverviewQuerySchema } from "@/schemas/pos-admin.schema";

/**
 * GET /api/admin/overview?fromDate=&toDate=&paymentStatus=&search=
 * Trả về toàn bộ dữ liệu quản trị quầy sân, duyệt đơn VietQR, POS dịch vụ, báo cáo doanh thu và đánh giá 5 sao.
 * Bắt buộc phiên đăng nhập Chủ sân / Quản trị viên.
 */
export async function GET(request: Request): Promise<NextResponse> {
  await connection();

  const auth = await requireAdminUser();
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  const { searchParams } = new URL(request.url);
  const parsed = adminOverviewQuerySchema.safeParse({
    fromDate: searchParams.get("fromDate") || undefined,
    toDate: searchParams.get("toDate") || undefined,
    paymentStatus: searchParams.get("paymentStatus") || undefined,
    search: searchParams.get("search") || undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Tham số lọc báo cáo không hợp lệ.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  try {
    const overview = await loadAdminOverviewDto(parsed.data);
    return NextResponse.json(overview, { status: 200 });
  } catch (error: unknown) {
    console.error("[GET /api/admin/overview] Lỗi tải dữ liệu quản trị:", error);
    return NextResponse.json(
      { error: "Không thể tải dữ liệu quản trị từ Neon." },
      { status: 500 },
    );
  }
}
