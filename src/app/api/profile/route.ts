import { connection, NextResponse } from "next/server";
import { hashPassword, requireSessionUser, verifyPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { profilePatchSchema } from "@/schemas/settings-profile.schema";

/**
 * GET /api/profile
 * Trả về thông tin hồ sơ cá nhân kèm thống kê lượt đặt sân & kèo vãng lai của người đang đăng nhập.
 */
export async function GET(): Promise<NextResponse> {
  await connection();
  const auth = await requireSessionUser();
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  try {
    const [bookingsCount, joinedMatchesCount, reviewsCount] = await Promise.all([
      prisma.booking.count({
        where: { userId: auth.user.id, status: { not: "CANCELLED" } },
      }),
      prisma.matchParticipant.count({
        where: { userId: auth.user.id },
      }),
      prisma.review.count({
        where: { userId: auth.user.id },
      }),
    ]);

    return NextResponse.json(
      {
        user: auth.user,
        stats: {
          bookingsCount,
          joinedMatchesCount,
          reviewsCount,
        },
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    console.error("[GET /api/profile] Lỗi tải hồ sơ:", error);
    return NextResponse.json(
      { error: "Không thể tải thông tin hồ sơ lúc này." },
      { status: 500 },
    );
  }
}

/**
 * PATCH /api/profile
 * - mode = "UPDATE_INFO": Cập nhật Họ tên, SĐT, Môn ưa thích, Trình độ (1.0–5.0), Khu vực.
 * - mode = "CHANGE_PASSWORD": Đổi mật khẩu thật (bắt buộc xác thực mật khẩu hiện tại bằng scrypt/sha256).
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
      { error: "Dữ liệu cập nhật hồ sơ không phải JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = profilePatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Thông tin cập nhật chưa hợp lệ.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  try {
    if (parsed.data.mode === "UPDATE_INFO") {
      const updated = await prisma.user.update({
        where: { id: auth.user.id },
        data: {
          fullName: parsed.data.fullName,
          phone: parsed.data.phone && parsed.data.phone.length > 0 ? parsed.data.phone : null,
          preferredSport: parsed.data.preferredSport,
          skillLevel: parsed.data.skillLevel,
          preferredDistrict:
            parsed.data.preferredDistrict && parsed.data.preferredDistrict.length > 0
              ? parsed.data.preferredDistrict
              : null,
        },
        select: {
          id: true,
          email: true,
          fullName: true,
          phone: true,
          role: true,
          preferredSport: true,
          skillLevel: true,
          preferredDistrict: true,
          reliabilityScore: true,
        },
      });

      return NextResponse.json(
        {
          success: true,
          message: "Đã cập nhật hồ sơ cá nhân thành công!",
          user: {
            ...updated,
            skillLevel: Number(updated.skillLevel),
          },
        },
        { status: 200 },
      );
    }

    // Mode: CHANGE_PASSWORD
    const existing = await prisma.user.findUnique({
      where: { id: auth.user.id },
      select: { id: true, passwordHash: true },
    });

    if (!existing) {
      return NextResponse.json({ error: "Không tìm thấy tài khoản." }, { status: 404 });
    }

    const isCurrentValid = verifyPassword(parsed.data.currentPassword, existing.passwordHash);
    if (!isCurrentValid) {
      return NextResponse.json(
        { error: "Mật khẩu hiện tại không chính xác. Vui lòng kiểm tra lại." },
        { status: 400 },
      );
    }

    const nextHash = hashPassword(parsed.data.newPassword);
    await prisma.user.update({
      where: { id: existing.id },
      data: { passwordHash: nextHash },
    });

    return NextResponse.json(
      {
        success: true,
        message: "Đã đổi mật khẩu tài khoản thành công!",
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    console.error("[PATCH /api/profile] Lỗi cập nhật hồ sơ:", error);
    return NextResponse.json(
      { error: "Không thể lưu thay đổi hồ sơ lúc này." },
      { status: 500 },
    );
  }
}
