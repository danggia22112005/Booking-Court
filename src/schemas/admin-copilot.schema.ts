import { z } from "zod";
import { dateStringSchema } from "@/schemas/matchmaking.schema";
import type { ToolCallTrace } from "@/schemas/matchmaking.schema";

/**
 * Schema validate đầu vào cho POST /api/ai/admin-copilot.
 */
export const adminCopilotRequestSchema = z.object({
  question: z
    .string()
    .trim()
    .min(3, "Vui lòng nhập câu hỏi ít nhất 3 ký tự")
    .max(500, "Câu hỏi tối đa 500 ký tự"),
});

export type AdminCopilotRequestInput = z.infer<typeof adminCopilotRequestSchema>;

export const queryRevenueStatsArgsSchema = z.object({
  fromDate: dateStringSchema,
  toDate: dateStringSchema,
});

export const queryOptionalRangeArgsSchema = z.object({
  fromDate: dateStringSchema.optional(),
  toDate: dateStringSchema.optional(),
});

export const queryCourtOccupancyArgsSchema = z.object({
  date: dateStringSchema,
});

/**
 * Schema JSON có cấu trúc Gemini trả về cho AI Cố vấn Chủ sân.
 */
export const adminCopilotHighlightSchema = z.object({
  label: z.string().min(1),
  value: z.string().min(1),
  subtext: z.string(),
});

export const adminCopilotAiOutputSchema = z.object({
  headline: z.string().min(1),
  answer: z.string().min(1),
  highlights: z.array(adminCopilotHighlightSchema).max(4),
  actionSuggestions: z.array(z.string().min(1)).max(4),
});

export type AdminCopilotAiOutput = z.infer<typeof adminCopilotAiOutputSchema>;

export interface AdminCopilotApiResponse extends AdminCopilotAiOutput {
  skillUsed: {
    id: string;
    name: string;
    filePath: string;
  };
  modelUsed: string;
  toolsCalled: ToolCallTrace[];
  answeredAt: string;
}
