import { connection, NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { createServiceItemSchema } from "@/schemas/pos-admin.schema";

/**
 * GET /api/services
 * Lấy danh mục mặt hàng dịch vụ bán kèm tại quầy sân (Ống cầu, Nước uống, Thuê vợt, Phụ kiện).
 */
export async function GET(): Promise<NextResponse> {
  await connection();

  try {
    const services = await prisma.serviceItem.findMany({
      where: { isActive: true },
      orderBy: [{ category: "asc" }, { unitPrice: "asc" }],
      select: {
        id: true,
        name: true,
        category: true,
        unit: true,
        unitPrice: true,
        stockQuantity: true,
        isActive: true,
      },
    });

    return NextResponse.json({ services }, { status: 200 });
  } catch (error: unknown) {
    console.error("[GET /api/services] Lỗi truy vấn danh mục dịch vụ:", error);
    return NextResponse.json(
      { error: "Không thể tải danh mục dịch vụ quầy sân." },
      { status: 500 },
    );
  }
}

/**
 * POST /api/services
 * Cho phép Admin thêm nhanh 1 mặt hàng mới vào menu POS quầy sân.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireAdminUser();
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

  const parsed = createServiceItemSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Thông tin mặt hàng dịch vụ chưa hợp lệ.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  try {
    const created = await prisma.serviceItem.create({
      data: parsed.data,
      select: {
        id: true,
        name: true,
        category: true,
        unit: true,
        unitPrice: true,
        stockQuantity: true,
        isActive: true,
      },
    });

    return NextResponse.json({ success: true, service: created }, { status: 201 });
  } catch (error: unknown) {
    console.error("[POST /api/services] Lỗi tạo mặt hàng:", error);
    return NextResponse.json(
      { error: "Không thể thêm mặt hàng mới (có thể tên mặt hàng đã tồn tại)." },
      { status: 409 },
    );
  }
}
