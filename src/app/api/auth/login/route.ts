import { UserRole } from "@prisma/client";
import { NextResponse } from "next/server";
import { isAdminRole, setSessionCookie, verifyPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { loginSchema, type SessionUserDto } from "@/schemas/auth.schema";

const USER_SELECT = {
  id: true,
  email: true,
  passwordHash: true,
  fullName: true,
  phone: true,
  role: true,
  preferredSport: true,
  skillLevel: true,
  preferredDistrict: true,
  reliabilityScore: true,
} as const;

/**
 * POST /api/auth/login
 * Đăng nhập bằng Email/SĐT + Mật khẩu hoặc nút vào nhanh Demo (Khách hàng / Chủ sân) để trình diễn đồ án.
 */
export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu đăng nhập không phải định dạng JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = loginSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Thông tin đăng nhập chưa hợp lệ.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  try {
    let matchedUser:
      | {
          id: string;
          email: string;
          passwordHash: string;
          fullName: string;
          phone: string | null;
          role: UserRole;
          preferredSport: "BADMINTON" | "PICKLEBALL" | "BOTH";
          skillLevel: unknown;
          preferredDistrict: string | null;
          reliabilityScore: number;
        }
      | null = null;

    if ("demoRole" in parsed.data) {
      if (parsed.data.demoRole === "ADMIN") {
        matchedUser = await prisma.user.findFirst({
          where: { role: { in: [UserRole.ADMIN, UserRole.COURT_OWNER] } },
          orderBy: { createdAt: "asc" },
          select: USER_SELECT,
        });
      } else if (parsed.data.demoUserId) {
        matchedUser = await prisma.user.findFirst({
          where: { id: parsed.data.demoUserId, role: UserRole.PLAYER },
          select: USER_SELECT,
        });
      } else {
        // Ưu tiên tài khoản mẫu trình độ 3.0 để khách trải nghiệm ngay
        matchedUser =
          (await prisma.user.findFirst({
            where: { role: UserRole.PLAYER, skillLevel: 3.0 },
            orderBy: { fullName: "asc" },
            select: USER_SELECT,
          })) ??
          (await prisma.user.findFirst({
            where: { role: UserRole.PLAYER },
            orderBy: { fullName: "asc" },
            select: USER_SELECT,
          }));
      }

      if (!matchedUser) {
        return NextResponse.json(
          { error: "Không tìm thấy tài khoản demo tương ứng trên Neon." },
          { status: 404 },
        );
      }
    } else {
      const normalizedIdentifier = parsed.data.identifier.trim();
      const userByIdentifier = await prisma.user.findFirst({
        where: {
          OR: [
            { email: { equals: normalizedIdentifier, mode: "insensitive" } },
            { phone: normalizedIdentifier },
          ],
        },
        select: USER_SELECT,
      });

      if (
        !userByIdentifier ||
        !verifyPassword(parsed.data.password, userByIdentifier.passwordHash)
      ) {
        return NextResponse.json(
          { error: "Email/Số điện thoại hoặc mật khẩu không chính xác." },
          { status: 401 },
        );
      }

      matchedUser = userByIdentifier;
    }

    await setSessionCookie(matchedUser.id, matchedUser.role);

    const sessionUser: SessionUserDto = {
      id: matchedUser.id,
      email: matchedUser.email,
      fullName: matchedUser.fullName,
      phone: matchedUser.phone,
      role: matchedUser.role,
      preferredSport: matchedUser.preferredSport,
      skillLevel: Number(matchedUser.skillLevel),
      preferredDistrict: matchedUser.preferredDistrict,
      reliabilityScore: matchedUser.reliabilityScore,
    };

    return NextResponse.json(
      {
        success: true,
        user: sessionUser,
        redirectTo: isAdminRole(sessionUser.role) ? "/admin" : "/booking",
        message: `Đăng nhập thành công! Xin chào ${sessionUser.fullName}.`,
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    console.error("[POST /api/auth/login] Lỗi đăng nhập:", error);
    return NextResponse.json(
      { error: "Không thể xác thực đăng nhập lúc này. Vui lòng thử lại sau." },
      { status: 500 },
    );
  }
}
