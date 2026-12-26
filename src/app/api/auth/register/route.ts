import { PreferredSport, UserRole } from "@prisma/client";
import { NextResponse } from "next/server";
import { hashPassword, setSessionCookie } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { registerSchema, type SessionUserDto } from "@/schemas/auth.schema";

/**
 * POST /api/auth/register
 * Tạo tài khoản Khách hàng mới (PLAYER), băm mật khẩu an toàn bằng scrypt và đăng nhập luôn.
 */
export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu đăng ký không phải định dạng JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = registerSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Thông tin đăng ký chưa hợp lệ. Vui lòng kiểm tra lại các trường.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const data = parsed.data;

  try {
    const existing = await prisma.user.findUnique({
      where: { email: data.email },
      select: { id: true },
    });

    if (existing) {
      return NextResponse.json(
        { error: "Địa chỉ Email này đã được đăng ký. Vui lòng dùng Email khác hoặc đăng nhập." },
        { status: 409 },
      );
    }

    const created = await prisma.user.create({
      data: {
        email: data.email,
        passwordHash: hashPassword(data.password),
        fullName: data.fullName,
        phone: data.phone,
        role: UserRole.PLAYER,
        preferredSport: data.preferredSport as PreferredSport,
        skillLevel: data.skillLevel,
        preferredDistrict: data.preferredDistrict || "Cầu Giấy",
        reliabilityScore: 100,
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

    await setSessionCookie(created.id, created.role);

    const sessionUser: SessionUserDto = {
      id: created.id,
      email: created.email,
      fullName: created.fullName,
      phone: created.phone,
      role: created.role,
      preferredSport: created.preferredSport,
      skillLevel: Number(created.skillLevel),
      preferredDistrict: created.preferredDistrict,
      reliabilityScore: created.reliabilityScore,
    };

    return NextResponse.json(
      {
        success: true,
        user: sessionUser,
        redirectTo: "/booking",
        message: `Tạo tài khoản thành công! Chào mừng ${sessionUser.fullName} đến với SmartCourt.`,
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    console.error("[POST /api/auth/register] Lỗi đăng ký tài khoản:", error);
    return NextResponse.json(
      { error: "Không thể tạo tài khoản lúc này. Vui lòng thử lại sau." },
      { status: 500 },
    );
  }
}
