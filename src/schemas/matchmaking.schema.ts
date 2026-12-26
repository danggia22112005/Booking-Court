import { z } from "zod";

export const sportTypeSchema = z.enum(["BADMINTON", "PICKLEBALL"], {
  error: "Môn thể thao phải là BADMINTON hoặc PICKLEBALL",
});

export const dateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày phải có định dạng YYYY-MM-DD");

export const timeStringSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Giờ phải có định dạng HH:mm (24h)");

/**
 * Schema validate đầu vào cho API POST /api/ai/matchmaking.
 * Cho phép gửi từ form có cấu trúc, mô tả tự do tiếng Việt, hoặc kết hợp cả hai.
 */
export const matchmakingRequestSchema = z
  .object({
    userId: z.string().uuid("Mã người dùng không hợp lệ").optional(),
    sportType: sportTypeSchema.optional(),
    skillLevel: z
      .number({ error: "Trình độ phải là số" })
      .min(1.0, "Trình độ tối thiểu là 1.0")
      .max(5.0, "Trình độ tối đa là 5.0")
      .optional(),
    preferredDate: dateStringSchema.optional(),
    startTime: timeStringSchema.optional(),
    endTime: timeStringSchema.optional(),
    district: z.string().trim().max(100, "Tên khu vực tối đa 100 ký tự").optional(),
    message: z
      .string()
      .trim()
      .max(600, "Mô tả nhu cầu tối đa 600 ký tự")
      .optional(),
  })
  .refine(
    (data) => {
      if (data.startTime && data.endTime) {
        return data.endTime > data.startTime;
      }
      return true;
    },
    {
      message: "Giờ kết thúc phải lớn hơn giờ bắt đầu",
      path: ["endTime"],
    },
  )
  .refine(
    (data) => Boolean(data.message && data.message.length > 0) || Boolean(data.sportType),
    {
      message: "Vui lòng chọn môn thể thao hoặc nhập mô tả nhu cầu tìm vãng lai",
      path: ["message"],
    },
  );

export type MatchmakingRequestInput = z.infer<typeof matchmakingRequestSchema>;

/**
 * Schema validate tham số cho Tool queryMatchRequests.
 */
export const queryMatchRequestsArgsSchema = z.object({
  sportType: sportTypeSchema.optional(),
  date: dateStringSchema.optional(),
  startTime: timeStringSchema.optional(),
  endTime: timeStringSchema.optional(),
  district: z.string().trim().optional(),
  userSkill: z.number().min(1.0).max(5.0).optional(),
  skillMin: z.number().min(1.0).max(5.0).optional(),
  skillMax: z.number().min(1.0).max(5.0).optional(),
});

export type QueryMatchRequestsArgs = z.infer<typeof queryMatchRequestsArgsSchema>;

/**
 * Schema validate tham số cho Tool queryFreeCourts.
 */
export const queryFreeCourtsArgsSchema = z.object({
  sportType: sportTypeSchema.optional(),
  date: dateStringSchema,
  startTime: timeStringSchema,
  endTime: timeStringSchema,
  district: z.string().trim().optional(),
  maxPricePerHour: z.number().int().positive().optional(),
  isIndoor: z.boolean().optional(),
});

export type QueryFreeCourtsArgs = z.infer<typeof queryFreeCourtsArgsSchema>;

/**
 * Schema cho từng phương án đề xuất kèo vãng lai (Proposal Card) trả về từ AI.
 */
export const matchmakingProposalSchema = z.object({
  rank: z.number().int().min(1).max(3),
  optionType: z.enum(["JOIN_EXISTING_MATCH", "CREATE_NEW_MATCH_WITH_COURT"]),
  matchRequestId: z.string().uuid().nullable(),
  opponent: z
    .object({
      name: z.string().min(1),
      skillLevel: z.number().min(1.0).max(5.0),
      reliabilityScore: z.number().int().min(0).max(100),
      levelMin: z.number().min(1.0).max(5.0),
      levelMax: z.number().min(1.0).max(5.0),
      currentPlayers: z.number().int().min(1),
      maxPlayers: z.number().int().min(2),
      feePerPlayerVnd: z.number().int().nonnegative(),
      note: z.string().nullable(),
    })
    .nullable(),
  court: z
    .object({
      courtId: z.string().uuid(),
      courtName: z.string().min(1),
      address: z.string().min(1),
      district: z.string().min(1),
      date: dateStringSchema,
      startTime: timeStringSchema,
      endTime: timeStringSchema,
      pricePerHourVnd: z.number().int().nonnegative(),
      totalPriceVnd: z.number().int().nonnegative(),
      feePerPlayerVnd: z.number().int().nonnegative(),
      isIndoor: z.boolean(),
    })
    .nullable(),
  compatibilityScore: z.number().min(0).max(100),
  skillGap: z.number().min(0).max(5),
  skillAssessment: z.string().min(1),
  reason: z.string().min(1),
  warnings: z.array(z.string()),
  proposedAction: z.object({
    actionType: z.enum(["JOIN_MATCH", "CREATE_BOOKING_AND_MATCH"]),
    payload: z.object({
      matchRequestId: z.string().uuid().nullable(),
      courtId: z.string().uuid().nullable(),
      sportType: sportTypeSchema,
      bookingDate: dateStringSchema,
      startTime: timeStringSchema,
      endTime: timeStringSchema,
      district: z.string().min(1),
      levelMin: z.number().min(1.0).max(5.0),
      levelMax: z.number().min(1.0).max(5.0),
      feePerPlayer: z.number().int().nonnegative().optional(),
    }),
  }),
});

export type MatchmakingProposal = z.infer<typeof matchmakingProposalSchema>;

/**
 * Schema validate JSON đầu ra có cấu trúc do Gemini sinh ra.
 */
export const aiMatchmakingOutputSchema = z.object({
  status: z.enum(["SUCCESS", "NO_MATCH_FOUND", "NEED_MORE_INFO"]),
  summary: z.string().min(1),
  followUpQuestion: z.string().nullable(),
  proposals: z.array(matchmakingProposalSchema).max(3),
});

export type AiMatchmakingOutput = z.infer<typeof aiMatchmakingOutputSchema>;

/**
 * Schema minh bạch hóa các tool AI đã gọi để hiển thị trên UI.
 */
export const toolCallTraceSchema = z.object({
  toolName: z.string(),
  args: z.record(z.string(), z.unknown()),
  resultCount: z.number().int().nonnegative(),
  summary: z.string(),
});

export type ToolCallTrace = z.infer<typeof toolCallTraceSchema>;

/**
 * Schema phản hồi chính thức của API POST /api/ai/matchmaking.
 */
export const matchmakingApiResponseSchema = z.object({
  skillUsed: z.object({
    id: z.string(),
    name: z.string(),
    filePath: z.string(),
  }),
  modelUsed: z.string(),
  toolsCalled: z.array(toolCallTraceSchema),
  status: z.enum(["SUCCESS", "NO_MATCH_FOUND", "NEED_MORE_INFO"]),
  requiresUserConfirmation: z.literal(true),
  summary: z.string(),
  followUpQuestion: z.string().nullable(),
  proposals: z.array(matchmakingProposalSchema).max(3),
});

export type MatchmakingApiResponse = z.infer<typeof matchmakingApiResponseSchema>;

/**
 * Schema validate đầu vào cho API POST /api/bookings/confirm (Human-in-the-loop).
 * Đăng ký người chơi vào bảng MatchParticipant của kèo vãng lai có sẵn (hoặc tạo Booking + kèo mới).
 */
export const confirmBookingSchema = z
  .object({
    actionType: z.enum(["JOIN_MATCH", "CREATE_BOOKING_AND_MATCH"], {
      error: "Loại thao tác xác nhận không hợp lệ",
    }),
    userId: z.string().uuid("Mã người chơi xác nhận không hợp lệ"),
    matchRequestId: z.string().uuid("Mã kèo vãng lai không hợp lệ").nullable().optional(),
    courtId: z.string().uuid("Mã sân không hợp lệ").nullable().optional(),
    sportType: sportTypeSchema,
    bookingDate: dateStringSchema,
    startTime: timeStringSchema,
    endTime: timeStringSchema,
    district: z.string().trim().min(1, "Thiếu thông tin khu vực").max(100),
    levelMin: z.number().min(1.0).max(5.0).optional(),
    levelMax: z.number().min(1.0).max(5.0).optional(),
    feePerPlayer: z.number().int().nonnegative().optional(),
    note: z.string().trim().max(500).optional(),
  })
  .refine((data) => data.endTime > data.startTime, {
    message: "Giờ kết thúc phải lớn hơn giờ bắt đầu",
    path: ["endTime"],
  })
  .refine(
    (data) =>
      data.actionType !== "JOIN_MATCH" || Boolean(data.matchRequestId),
    {
      message: "Thiếu mã kèo (matchRequestId) khi xác nhận đăng ký vãng lai",
      path: ["matchRequestId"],
    },
  )
  .refine(
    (data) =>
      data.actionType !== "CREATE_BOOKING_AND_MATCH" || Boolean(data.courtId),
    {
      message: "Thiếu mã sân (courtId) khi xác nhận đặt sân và mở kèo mới",
      path: ["courtId"],
    },
  );

export type ConfirmBookingInput = z.infer<typeof confirmBookingSchema>;
