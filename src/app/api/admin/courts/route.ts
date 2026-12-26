import { CourtStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { updateCourtConfigSchema } from "@/schemas/pos-admin.schema";

/**
 * PATCH /api/admin/courts
 * Chủ sân cập nhật đơn giá theo giờ hoặc chuyển trạng thái Hoạt động / Bảo trì của từng sân.
 */
export async function PATCH(request: Request): Promise<NextResponse> {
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

  const parsed = updateCourtConfigSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Thông tin cấu hình sân chưa hợp lệ.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const {
    courtId,
    pricePerHour,
    peakPricePerHour,
    weekendPricePerHour,
    peakStartTime,
    status,
  } = parsed.data;
  if (
    pricePerHour === undefined &&
    peakPricePerHour === undefined &&
    weekendPricePerHour === undefined &&
    peakStartTime === undefined &&
    status === undefined
  ) {
    return NextResponse.json(
      { error: "Cần truyền ít nhất bảng giá hoặc trạng thái sân để cập nhật." },
      { status: 400 },
    );
  }

  try {
    const updated = await prisma.court.update({
      where: { id: courtId },
      data: {
        ...(pricePerHour !== undefined ? { pricePerHour } : {}),
        ...(peakPricePerHour !== undefined ? { peakPricePerHour } : {}),
        ...(weekendPricePerHour !== undefined ? { weekendPricePerHour } : {}),
        ...(peakStartTime !== undefined ? { peakStartTime } : {}),
        ...(status !== undefined ? { status: status as CourtStatus } : {}),
      },
      select: {
        id: true,
        name: true,
        pricePerHour: true,
        peakPricePerHour: true,
        weekendPricePerHour: true,
        peakStartTime: true,
        status: true,
      },
    });

    return NextResponse.json(
      {
        success: true,
        message: `Đã cập nhật cấu hình ${updated.name} thành công.`,
        court: updated,
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    console.error("[PATCH /api/admin/courts] Lỗi cập nhật sân:", error);
    return NextResponse.json(
      { error: "Không tìm thấy hoặc không thể cập nhật thông tin sân." },
      { status: 500 },
    );
  }
}
