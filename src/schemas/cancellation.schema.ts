import { z } from "zod";
import {
  dateStringSchema,
  sportTypeSchema,
  timeStringSchema,
} from "@/schemas/matchmaking.schema";

/**
 * Schema validate query string cho GET /api/my-bookings?userId=<uuid>.
 */
export const myBookingsQuerySchema = z.object({
  userId: z.string().uuid("Mã người chơi không hợp lệ"),
});

/**
 * Schema validate đầu vào cho POST /api/bookings/cancel.
 */
export const cancelBookingSchema = z.object({
  bookingId: z.string().uuid("Mã lượt đặt sân không hợp lệ"),
  userId: z.string().uuid("Mã người hủy không hợp lệ"),
  cancelReason: z
    .string()
    .trim()
    .min(3, "Vui lòng nhập lý do hủy (ít nhất 3 ký tự)")
    .max(400, "Lý do hủy tối đa 400 ký tự"),
  /** Tùy chọn phục vụ demo đồ án: mô phỏng hủy sát giờ (< 6 tiếng) để test luồng AI lấp trống ngay */
  simulateSudden: z.boolean().optional().default(false),
});

export type CancelBookingInput = z.infer<typeof cancelBookingSchema>;

/**
 * Schema validate đầu vào cho POST /api/matches/withdraw (người vãng lai rút khỏi kèo).
 */
export const withdrawMatchSchema = z.object({
  matchRequestId: z.string().uuid("Mã kèo vãng lai không hợp lệ"),
  userId: z.string().uuid("Mã người chơi không hợp lệ"),
  cancelReason: z
    .string()
    .trim()
    .min(3, "Vui lòng nhập lý do rút kèo (ít nhất 3 ký tự)")
    .max(400, "Lý do tối đa 400 ký tự"),
  simulateSudden: z.boolean().optional().default(false),
});

export type WithdrawMatchInput = z.infer<typeof withdrawMatchSchema>;

/**
 * Schema validate tham số cho Tool queryReplacementCandidates.
 */
export const queryReplacementCandidatesArgsSchema = z.object({
  sportType: sportTypeSchema,
  date: dateStringSchema,
  startTime: timeStringSchema,
  endTime: timeStringSchema,
  district: z.string().trim().optional(),
  levelMin: z.number().min(1.0).max(5.0).optional(),
  levelMax: z.number().min(1.0).max(5.0).optional(),
  excludeUserIds: z.array(z.string().uuid()).optional(),
});

export type QueryReplacementCandidatesArgs = z.infer<
  typeof queryReplacementCandidatesArgsSchema
>;

/**
 * Schema validate tham số cho Tool querySameDayOpenMatches.
 */
export const querySameDayOpenMatchesArgsSchema = z.object({
  sportType: sportTypeSchema.optional(),
  date: dateStringSchema,
});

/**
 * Schema validate đầu vào cho POST /api/ai/cancellation-recovery.
 */
export const aiRecoveryRequestSchema = z
  .object({
    triggerType: z.enum(["BOOKING_CANCELLED", "PARTICIPANT_WITHDREW"]),
    bookingId: z.string().uuid("Mã đặt sân không hợp lệ").nullable().optional(),
    matchRequestId: z.string().uuid("Mã kèo không hợp lệ").nullable().optional(),
    cancelledByUserId: z.string().uuid("Mã người hủy không hợp lệ"),
    cancelReason: z.string().trim().max(400).optional(),
    isSuddenCancellation: z.boolean().default(true),
  })
  .refine(
    (data) =>
      (data.triggerType === "BOOKING_CANCELLED" && Boolean(data.bookingId)) ||
      (data.triggerType === "PARTICIPANT_WITHDREW" && Boolean(data.matchRequestId)),
    {
      message: "Thiếu mã bookingId hoặc matchRequestId tương ứng với sự kiện hủy.",
      path: ["bookingId"],
    },
  );

export type AiRecoveryRequestInput = z.infer<typeof aiRecoveryRequestSchema>;

/**
 * Schema cho từng đề xuất ứng viên lấp trống sân / thế chỗ vãng lai từ AI.
 */
export const aiRecoveryProposalSchema = z.object({
  rank: z.number().int().min(1).max(3),
  recoveryAction: z.enum([
    "REBOOK_SLOT_FOR_PLAYER",
    "ASSIGN_REPLACEMENT_PARTICIPANT",
  ]),
  candidate: z.object({
    userId: z.string().uuid(),
    fullName: z.string().min(1),
    phone: z.string().nullable(),
    skillLevel: z.number().min(1.0).max(5.0),
    preferredSport: z.enum(["BADMINTON", "PICKLEBALL", "BOTH"]),
    preferredDistrict: z.string().nullable(),
    reliabilityScore: z.number().int().min(0).max(100),
  }),
  suitabilityScore: z.number().min(0).max(100),
  suggestedDiscountPercent: z.number().int().min(0).max(50),
  estimatedFeeVnd: z.number().int().nonnegative(),
  reason: z.string().min(1),
  inviteMessageVi: z.string().min(1),
  warnings: z.array(z.string()),
});

export type AiRecoveryProposal = z.infer<typeof aiRecoveryProposalSchema>;

/**
 * Schema JSON có cấu trúc Gemini trả về cho Luồng AI #2.
 */
export const aiRecoveryOutputSchema = z.object({
  status: z.enum(["SUCCESS", "NO_CANDIDATE_FOUND"]),
  summary: z.string().min(1),
  proposals: z.array(aiRecoveryProposalSchema).max(3),
});

export type AiRecoveryOutput = z.infer<typeof aiRecoveryOutputSchema>;

/**
 * Schema validate đầu vào cho POST /api/ai/cancellation-recovery/apply (Human-in-the-loop).
 */
export const applyRecoverySchema = z
  .object({
    recoveryAction: z.enum([
      "REBOOK_SLOT_FOR_PLAYER",
      "ASSIGN_REPLACEMENT_PARTICIPANT",
    ]),
    candidateUserId: z.string().uuid("Mã ứng viên thế chỗ không hợp lệ"),
    bookingId: z.string().uuid("Mã lượt đặt sân gốc không hợp lệ").nullable().optional(),
    matchRequestId: z.string().uuid("Mã kèo vãng lai không hợp lệ").nullable().optional(),
    discountPercent: z.number().int().min(0).max(50).optional().default(0),
  })
  .refine(
    (data) =>
      (data.recoveryAction === "REBOOK_SLOT_FOR_PLAYER" && Boolean(data.bookingId)) ||
      (data.recoveryAction === "ASSIGN_REPLACEMENT_PARTICIPANT" &&
        Boolean(data.matchRequestId)),
    {
      message: "Thiếu mã bookingId hoặc matchRequestId để xác nhận điều phối.",
      path: ["bookingId"],
    },
  );

export type ApplyRecoveryInput = z.infer<typeof applyRecoverySchema>;

/**
 * Kiểu dữ liệu trả về của API GET /api/my-bookings dùng chung giữa Server Component và Client Component.
 */
export interface MyBookingItemDto {
  id: string;
  bookingType: "SINGLE" | "RECURRING";
  recurringGroupId: string | null;
  bookingDate: string;
  startTime: string;
  endTime: string;
  totalPrice: number;
  serviceTotal: number;
  paymentMethod: "VIETQR_FULL" | "VIETQR_DEPOSIT_50" | "PAY_AT_COUNTER" | "CASH";
  paymentStatus: "UNPAID" | "PENDING_APPROVAL" | "DEPOSITED" | "PAID" | "REJECTED";
  depositAmount: number;
  paidAmount: number;
  holdExpiresAt: string | null;
  hasReview: boolean;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED";
  cancelReason: string | null;
  cancelledAt: string | null;
  court: {
    id: string;
    name: string;
    sportType: "BADMINTON" | "PICKLEBALL";
    district: string;
    address: string;
    pricePerHour: number;
    isIndoor: boolean;
  };
  matchRequest: {
    id: string;
    status: "OPEN" | "MATCHED" | "CANCELLED" | "EXPIRED";
    currentPlayers: number;
    maxPlayers: number;
    feePerPlayer: number;
    levelMin: number;
    levelMax: number;
    participantNames: string[];
  } | null;
}

export interface MyJoinedMatchItemDto {
  participantId: string;
  joinedAt: string;
  matchRequestId: string;
  sportType: "BADMINTON" | "PICKLEBALL";
  preferredDate: string;
  startTime: string;
  endTime: string;
  district: string;
  currentPlayers: number;
  maxPlayers: number;
  feePerPlayer: number;
  levelMin: number;
  levelMax: number;
  status: "OPEN" | "MATCHED" | "CANCELLED" | "EXPIRED";
  note: string | null;
  creatorName: string;
  creatorSkill: number;
  court: {
    id: string;
    name: string;
    address: string;
    isIndoor: boolean;
  };
}

export interface MyBookingsResponseDto {
  user: {
    id: string;
    fullName: string;
    skillLevel: number;
    reliabilityScore: number;
    preferredDistrict: string | null;
    preferredSport: "BADMINTON" | "PICKLEBALL" | "BOTH";
  };
  myBookedCourts: MyBookingItemDto[];
  myJoinedMatches: MyJoinedMatchItemDto[];
}
