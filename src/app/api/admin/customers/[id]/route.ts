import { UserRole } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { toggleCustomerBlockSchema } from "@/schemas/notification-crm.schema";

const userIdSchema = z.string().uuid("Mã khách hàng không hợp lệ");

/**
 * PATCH /api/admin/customers/[id]
 * Chủ sân bật / tắt trạng thái khóa đặt sân online (chống bom sân) cho tài khoản khách hàng.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const auth = await requireAdminUser();
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  const { id } = await context.params;
  const parsedId = userIdSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Mã khách hàng không hợp lệ." }, { status: 400 });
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

  const parsed = toggleCustomerBlockSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Trạng thái khóa không hợp lệ." }, { status: 400 });
  }

  try {
    const existing = await prisma.user.findUnique({
      where: { id: parsedId.data },
      select: { id: true, role: true, fullName: true },
    });

    if (!existing || existing.role !== UserRole.PLAYER) {
      return NextResponse.json(
        { error: "Không tìm thấy tài khoản khách hàng này." },
        { status: 404 },
      );
    }

    const updated = await prisma.user.update({
      where: { id: existing.id },
      data: { isBlocked: parsed.data.isBlocked },
      select: { id: true, fullName: true, isBlocked: true },
    });

    return NextResponse.json(
      {
        success: true,
        isBlocked: updated.isBlocked,
        message: updated.isBlocked
          ? `Đã tạm khóa quyền đặt sân online của ${updated.fullName} (chống bom sân).`
          : `Đã mở khóa quyền đặt sân online cho ${updated.fullName}.`,
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    console.error("[PATCH /api/admin/customers/[id]] Lỗi:", error);
    return NextResponse.json(
      { error: "Không thể cập nhật trạng thái khách hàng." },
      { status: 500 },
    );
  }
}
