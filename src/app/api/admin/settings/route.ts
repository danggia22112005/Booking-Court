import { connection, NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import { getClubSettings } from "@/lib/club-settings";
import { prisma } from "@/lib/prisma";
import { updateClubSettingsSchema } from "@/schemas/settings-profile.schema";

/**
 * GET /api/admin/settings
 * Đọc cấu hình Cụm sân & Tài khoản VietQR động (Chỉ dành cho Chủ sân / Admin).
 */
export async function GET(): Promise<NextResponse> {
  await connection();
  const auth = await requireAdminUser();
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  try {
    const settings = await getClubSettings();
    return NextResponse.json({ settings }, { status: 200 });
  } catch (error: unknown) {
    console.error("[GET /api/admin/settings] Lỗi tải cài đặt cụm sân:", error);
    return NextResponse.json(
      { error: "Không thể tải cài đặt cụm sân lúc này." },
      { status: 500 },
    );
  }
}

/**
 * PATCH /api/admin/settings
 * Chủ sân cập nhật Tên cụm sân, Hotline, Ngân hàng & Số tài khoản VietQR nhận tiền động trên Neon.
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
      { error: "Dữ liệu cài đặt không phải JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = updateClubSettingsSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Thông tin cấu hình Cụm sân & VietQR chưa hợp lệ.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  try {
    const data = parsed.data;
    const updated = await prisma.clubSetting.upsert({
      where: { id: "default" },
      update: {
        clubName: data.clubName,
        clubAddress: data.clubAddress,
        hotline: data.hotline,
        bankCode: data.bankCode.toUpperCase(),
        bankName: data.bankName,
        bankAccountNumber: data.bankAccountNumber,
        bankAccountName: data.bankAccountName.toUpperCase(),
        holdMinutes: data.holdMinutes,
        defaultDepositPercent: data.defaultDepositPercent,
      },
      create: {
        id: "default",
        clubName: data.clubName,
        clubAddress: data.clubAddress,
        hotline: data.hotline,
        bankCode: data.bankCode.toUpperCase(),
        bankName: data.bankName,
        bankAccountNumber: data.bankAccountNumber,
        bankAccountName: data.bankAccountName.toUpperCase(),
        holdMinutes: data.holdMinutes,
        defaultDepositPercent: data.defaultDepositPercent,
      },
    });

    return NextResponse.json(
      {
        success: true,
        message: "Đã lưu cấu hình Cụm sân & Tài khoản VietQR động! Mọi hóa đơn mới sẽ dùng ngay tài khoản này.",
        settings: {
          ...updated,
          updatedAt: updated.updatedAt.toISOString(),
        },
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    console.error("[PATCH /api/admin/settings] Lỗi cập nhật cài đặt:", error);
    return NextResponse.json(
      { error: "Không thể lưu cấu hình Cụm sân lên Neon." },
      { status: 500 },
    );
  }
}
