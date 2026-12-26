import { z } from "zod";
import { dateStringSchema, timeStringSchema } from "@/schemas/matchmaking.schema";

/**
 * Danh sách mã ngân hàng phổ biến tại Việt Nam hỗ trợ VietQR chuẩn Napas 247.
 */
export const SUPPORTED_VIETQR_BANKS = [
  { code: "MB", name: "MB Bank (Quân Đội)" },
  { code: "VCB", name: "Vietcombank" },
  { code: "TCB", name: "Techcombank" },
  { code: "ACB", name: "ACB (Á Châu)" },
  { code: "BIDV", name: "BIDV" },
  { code: "ICB", name: "VietinBank" },
  { code: "VPB", name: "VPBank" },
  { code: "TPB", name: "TPBank" },
  { code: "STB", name: "Sacombank" },
] as const;

/**
 * Schema validate Chủ sân cập nhật thông tin Cụm sân & Tài khoản VietQR động.
 */
export const updateClubSettingsSchema = z.object({
  clubName: z
    .string()
    .trim()
    .min(2, "Tên cụm sân phải từ 2 ký tự")
    .max(150, "Tên cụm sân tối đa 150 ký tự"),
  clubAddress: z
    .string()
    .trim()
    .min(5, "Địa chỉ cụm sân phải từ 5 ký tự")
    .max(300, "Địa chỉ tối đa 300 ký tự"),
  hotline: z
    .string()
    .trim()
    .min(8, "Hotline liên hệ chưa hợp lệ")
    .max(30, "Hotline tối đa 30 ký tự"),
  bankCode: z
    .string()
    .trim()
    .min(2, "Mã ngân hàng không hợp lệ")
    .max(20, "Mã ngân hàng tối đa 20 ký tự"),
  bankName: z
    .string()
    .trim()
    .min(2, "Tên ngân hàng không hợp lệ")
    .max(100, "Tên ngân hàng tối đa 100 ký tự"),
  bankAccountNumber: z
    .string()
    .trim()
    .regex(/^[0-9A-Za-z]{6,30}$/, "Số tài khoản phải gồm 6–30 ký tự số hoặc chữ liền nhau"),
  bankAccountName: z
    .string()
    .trim()
    .min(3, "Tên chủ tài khoản phải từ 3 ký tự")
    .max(120, "Tên chủ tài khoản tối đa 120 ký tự"),
  holdMinutes: z
    .number({ error: "Thời gian giữ chỗ phải là số nguyên" })
    .int()
    .min(5, "Thời gian giữ chỗ tối thiểu 5 phút")
    .max(60, "Thời gian giữ chỗ tối đa 60 phút"),
  defaultDepositPercent: z
    .number({ error: "Tỷ lệ cọc phải là số nguyên" })
    .int()
    .min(20, "Tỷ lệ cọc tối thiểu 20%")
    .max(100, "Tỷ lệ cọc tối đa 100%"),
});

export type UpdateClubSettingsInput = z.infer<typeof updateClubSettingsSchema>;

export interface ClubSettingDto {
  id: string;
  clubName: string;
  clubAddress: string;
  hotline: string;
  bankCode: string;
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
  holdMinutes: number;
  defaultDepositPercent: number;
  updatedAt: string;
}

/**
 * Schema validate Khách hàng cập nhật thông tin hồ sơ cá nhân tại /profile.
 */
export const updateProfileSchema = z.object({
  mode: z.literal("UPDATE_INFO"),
  fullName: z
    .string()
    .trim()
    .min(2, "Họ tên phải từ 2 ký tự")
    .max(120, "Họ tên tối đa 120 ký tự"),
  phone: z
    .string()
    .trim()
    .regex(/^(0|\+84)[0-9]{8,10}$/, "Số điện thoại Việt Nam chưa đúng định dạng (VD: 0981234567)")
    .or(z.literal(""))
    .optional(),
  preferredSport: z.enum(["BADMINTON", "PICKLEBALL", "BOTH"]),
  skillLevel: z
    .number({ error: "Trình độ phải là số" })
    .min(1.0, "Trình độ tối thiểu 1.0")
    .max(5.0, "Trình độ tối đa 5.0"),
  preferredDistrict: z.string().trim().max(100, "Khu vực tối đa 100 ký tự").optional(),
});

/**
 * Schema validate đổi mật khẩu thật (bắt buộc đối chiếu mật khẩu hiện tại).
 */
export const changePasswordSchema = z
  .object({
    mode: z.literal("CHANGE_PASSWORD"),
    currentPassword: z.string().min(1, "Vui lòng nhập mật khẩu hiện tại"),
    newPassword: z
      .string()
      .min(6, "Mật khẩu mới phải từ 6 ký tự trở lên")
      .max(100, "Mật khẩu mới tối đa 100 ký tự"),
    confirmPassword: z.string().min(1, "Vui lòng xác nhận lại mật khẩu mới"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Mật khẩu xác nhận không khớp với mật khẩu mới",
    path: ["confirmPassword"],
  });

export const profilePatchSchema = z.discriminatedUnion("mode", [
  updateProfileSchema,
  changePasswordSchema,
]);

/**
 * Schema validate đầu vào cho Luồng AI #4: Đặt sân nhanh bằng ngôn ngữ tự nhiên (POST /api/ai/nl-booking).
 */
export const nlBookingRequestSchema = z.object({
  prompt: z
    .string()
    .trim()
    .min(5, "Vui lòng mô tả nhu cầu đặt sân (VD: Tìm 1 sân cầu lông tối mai từ 19h đến 21h)")
    .max(400, "Yêu cầu tối đa 400 ký tự"),
  preferredDate: dateStringSchema.optional(),
});

export const aiNlBookingProposalSchema = z.object({
  rank: z.number().int().min(1).max(3),
  courtId: z.string().uuid(),
  courtName: z.string().min(1),
  sportType: z.enum(["BADMINTON", "PICKLEBALL"]),
  bookingDate: dateStringSchema,
  startTime: timeStringSchema,
  endTime: timeStringSchema,
  totalPriceVnd: z.number().int().min(0),
  pricingLabel: z.string().min(1),
  reason: z.string().min(1),
  highlightTag: z.string().min(1).max(60),
});

export const aiNlBookingGeminiOutputSchema = z.object({
  status: z.enum(["SUCCESS", "NO_SLOT_FOUND"]),
  summary: z.string().min(1),
  proposals: z.array(aiNlBookingProposalSchema).max(3),
});

export type AiNlBookingProposal = z.infer<typeof aiNlBookingProposalSchema>;
