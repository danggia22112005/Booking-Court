import { z } from "zod";

/**
 * Schema validate đăng nhập bằng Email/SĐT + Mật khẩu HOẶC nút đăng nhập nhanh Demo (Khách hàng / Chủ sân).
 */
export const loginSchema = z.union([
  z.object({
    demoRole: z.enum(["PLAYER", "ADMIN"], {
      error: "Vai trò đăng nhập nhanh phải là PLAYER hoặc ADMIN",
    }),
    demoUserId: z.string().uuid("Mã tài khoản demo không hợp lệ").optional(),
  }),
  z.object({
    identifier: z
      .string()
      .trim()
      .min(3, "Vui lòng nhập Email hoặc Số điện thoại"),
    password: z
      .string()
      .min(6, "Mật khẩu phải có ít nhất 6 ký tự")
      .max(100, "Mật khẩu tối đa 100 ký tự"),
  }),
]);

export type LoginInput = z.infer<typeof loginSchema>;

/**
 * Schema validate đăng ký tài khoản Khách hàng mới (vai trò PLAYER).
 */
export const registerSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Họ và tên phải có ít nhất 2 ký tự")
    .max(120, "Họ và tên tối đa 120 ký tự"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Địa chỉ Email không hợp lệ")
    .max(255, "Email quá dài"),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\s.-]{9,15}$/, "Số điện thoại Việt Nam chưa đúng định dạng (9–15 chữ số)"),
  password: z
    .string()
    .min(6, "Mật khẩu tối thiểu 6 ký tự")
    .max(100, "Mật khẩu tối đa 100 ký tự"),
  preferredSport: z.enum(["BADMINTON", "PICKLEBALL", "BOTH"]).default("BADMINTON"),
  skillLevel: z
    .number({ error: "Trình độ phải là số" })
    .min(1.0, "Trình độ tối thiểu 1.0")
    .max(5.0, "Trình độ tối đa 5.0")
    .default(2.5),
  preferredDistrict: z
    .string()
    .trim()
    .max(100, "Tên quận/huyện tối đa 100 ký tự")
    .optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;

/**
 * Thông tin phiên đăng nhập an toàn gửi xuống Client (tuyệt đối không chứa passwordHash).
 */
export interface SessionUserDto {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: "PLAYER" | "COURT_OWNER" | "ADMIN";
  preferredSport: "BADMINTON" | "PICKLEBALL" | "BOTH";
  skillLevel: number;
  preferredDistrict: string | null;
  reliabilityScore: number;
}
