import {
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { UserRole } from "@prisma/client";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { SessionUserDto } from "@/schemas/auth.schema";

export const SESSION_COOKIE_NAME = "smartcourt_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 ngày

const authEnvSchema = z.object({
  AUTH_SECRET: z.string().min(16).optional(),
  DATABASE_URL: z.string().min(1),
});

const sessionPayloadSchema = z.object({
  userId: z.string().uuid(),
  role: z.enum(["PLAYER", "COURT_OWNER", "ADMIN"]),
  exp: z.number().int(),
});

/**
 * Lấy khóa ký HMAC-SHA256 từ biến môi trường (ưu tiên AUTH_SECRET, dự phòng dẫn xuất an toàn từ DATABASE_URL).
 * Tuyệt đối không hardcode khóa bí mật trong mã nguồn.
 */
function getSigningKey(): Buffer {
  const parsed = authEnvSchema.safeParse({
    AUTH_SECRET: process.env.AUTH_SECRET?.trim() || undefined,
    DATABASE_URL: process.env.DATABASE_URL ?? "",
  });

  if (!parsed.success) {
    throw new Error(
      "Thiếu cấu hình biến môi trường AUTH_SECRET hoặc DATABASE_URL để ký phiên đăng nhập.",
    );
  }

  if (parsed.data.AUTH_SECRET) {
    return createHash("sha256")
      .update(`smartcourt-auth:${parsed.data.AUTH_SECRET}`)
      .digest();
  }

  return createHash("sha256")
    .update(`smartcourt-session-v1:${parsed.data.DATABASE_URL}`)
    .digest();
}

/**
 * Kiểm tra vai trò có quyền Quản trị / Chủ sân hay không.
 */
export function isAdminRole(role: string | null | undefined): boolean {
  return role === UserRole.ADMIN || role === UserRole.COURT_OWNER;
}

/**
 * Băm mật khẩu mới bằng scrypt + salt ngẫu nhiên 16 byte.
 */
export function hashPassword(plainText: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(plainText, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

/**
 * So khớp mật khẩu dạng thô với chuỗi băm trong Neon (hỗ trợ cả scrypt cho tài khoản mới và sha256 của dữ liệu seed demo).
 */
export function verifyPassword(plainText: string, storedHash: string): boolean {
  if (storedHash.startsWith("scrypt:")) {
    const parts = storedHash.split(":");
    const salt = parts[1];
    const hashHex = parts[2];
    if (!salt || !hashHex) return false;
    const expectedBuf = Buffer.from(hashHex, "hex");
    const actualBuf = scryptSync(plainText, salt, 64);
    if (expectedBuf.length !== actualBuf.length) return false;
    return timingSafeEqual(expectedBuf, actualBuf);
  }

  if (storedHash.startsWith("sha256:")) {
    const hashHex = storedHash.slice("sha256:".length);
    const expectedBuf = Buffer.from(hashHex, "hex");
    const actualBuf = createHash("sha256").update(plainText).digest();
    if (expectedBuf.length !== actualBuf.length) return false;
    return timingSafeEqual(expectedBuf, actualBuf);
  }

  return false;
}

/**
 * Ký token phiên dạng `<payloadBase64Url>.<signatureBase64Url>` bằng HMAC-SHA256.
 */
function signSessionToken(userId: string, role: SessionUserDto["role"]): string {
  const payload = {
    userId,
    role,
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", getSigningKey())
    .update(encodedPayload)
    .digest("base64url");
  return `${encodedPayload}.${signature}`;
}

/**
 * Xác thực chữ ký và thời hạn của token phiên.
 */
function verifySessionToken(
  token: string,
): { userId: string; role: SessionUserDto["role"] } | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encodedPayload, providedSignature] = parts;
  if (!encodedPayload || !providedSignature) return null;

  const expectedSignature = createHmac("sha256", getSigningKey())
    .update(encodedPayload)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSignature, "utf8");
  const expectedBuf = Buffer.from(expectedSignature, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8"),
    ) as unknown;
    const parsed = sessionPayloadSchema.safeParse(decoded);
    if (!parsed.success) return null;
    if (parsed.data.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return { userId: parsed.data.userId, role: parsed.data.role };
  } catch {
    return null;
  }
}

/**
 * Ghi HTTP-only Cookie phiên đăng nhập sau khi xác thực thành công.
 */
export async function setSessionCookie(
  userId: string,
  role: SessionUserDto["role"],
): Promise<void> {
  const token = signSessionToken(userId, role);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

/**
 * Xóa Cookie phiên đăng nhập khi người dùng bấm Đăng xuất.
 */
export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 0,
  });
}

/**
 * Đọc và xác thực tài khoản đang đăng nhập từ HTTP-only Cookie + đối chiếu live trên Neon.
 * Luôn trả về DTO sạch (tuyệt đối không trả về passwordHash).
 */
export async function getCurrentSessionUser(): Promise<SessionUserDto | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const verified = verifySessionToken(token);
  if (!verified) return null;

  const user = await prisma.user.findUnique({
    where: { id: verified.userId },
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

  if (!user) return null;

  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    role: user.role,
    preferredSport: user.preferredSport,
    skillLevel: Number(user.skillLevel),
    preferredDistrict: user.preferredDistrict,
    reliabilityScore: user.reliabilityScore,
  };
}

/**
 * Bảo vệ API yêu cầu người dùng đã đăng nhập (trả về 401 nếu chưa có phiên).
 */
export async function requireSessionUser(): Promise<
  | { user: SessionUserDto; errorResponse: null }
  | { user: null; errorResponse: NextResponse }
> {
  const user = await getCurrentSessionUser();
  if (!user) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: "Vui lòng đăng nhập tài khoản để thực hiện thao tác này." },
        { status: 401 },
      ),
    };
  }
  return { user, errorResponse: null };
}

/**
 * Bảo vệ API nội bộ chỉ dành cho Chủ sân / Quản trị viên (COURT_OWNER hoặc ADMIN).
 */
export async function requireAdminUser(): Promise<
  | { user: SessionUserDto; errorResponse: null }
  | { user: null; errorResponse: NextResponse }
> {
  const user = await getCurrentSessionUser();
  if (!user) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập tài khoản Chủ sân / Quản trị." },
        { status: 401 },
      ),
    };
  }
  if (!isAdminRole(user.role)) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        {
          error:
            "Bạn không có quyền Quản trị / Chủ sân để thực hiện thao tác này. Vui lòng chuyển sang tài khoản Chủ sân.",
        },
        { status: 403 },
      ),
    };
  }
  return { user, errorResponse: null };
}
