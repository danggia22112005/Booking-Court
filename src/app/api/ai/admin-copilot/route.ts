import { type Content, type Part, type Schema, Type } from "@google/genai";
import { NextResponse } from "next/server";
import {
  adminCopilotToolDeclarations,
  executeAdminCopilotTool,
  getVietnamCalendarAnchors,
} from "@/lib/admin-copilot-tools";
import { requireAdminUser } from "@/lib/auth";
import {
  callGeminiWithFallback,
  DEFAULT_GEMINI_MODEL,
  formatGeminiErrorMessage,
  GeminiClientError,
  getValidatedGeminiEnv,
} from "@/lib/gemini-client";
import { loadSkill } from "@/lib/skill-loader";
import {
  adminCopilotAiOutputSchema,
  type AdminCopilotApiResponse,
  adminCopilotRequestSchema,
} from "@/schemas/admin-copilot.schema";
import type { ToolCallTrace } from "@/schemas/matchmaking.schema";

const SKILL_NAME = "co-van-chu-san";
const MAX_TOOL_ROUNDS = 5;

const geminiCopilotResponseSchema: Schema = {
  type: Type.OBJECT,
  required: ["headline", "answer", "highlights", "actionSuggestions"],
  properties: {
    headline: { type: Type.STRING },
    answer: { type: Type.STRING },
    highlights: {
      type: Type.ARRAY,
      maxItems: "4",
      items: {
        type: Type.OBJECT,
        required: ["label", "value", "subtext"],
        properties: {
          label: { type: Type.STRING },
          value: { type: Type.STRING },
          subtext: { type: Type.STRING },
        },
      },
    },
    actionSuggestions: {
      type: Type.ARRAY,
      maxItems: "4",
      items: { type: Type.STRING },
    },
  },
};

function extractJsonText(rawText: string): string {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch && fencedMatch[1]) {
    return fencedMatch[1].trim();
  }
  return trimmed;
}

/**
 * POST /api/ai/admin-copilot
 * Luồng AI #3: AI Cố vấn Chủ sân (READ-ONLY) — trả lời tức thì câu hỏi về doanh thu hôm nay/tuần này/tháng này,
 * đơn chờ duyệt VietQR, mặt hàng Cầu/Nước bán chạy và tỷ lệ lấp đầy sân từ dữ liệu thật trên Neon.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireAdminUser();
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu câu hỏi không phải JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsedInput = adminCopilotRequestSchema.safeParse(rawBody);
  if (!parsedInput.success) {
    return NextResponse.json(
      {
        error: "Câu hỏi gửi tới AI Cố vấn chưa hợp lệ.",
        fieldErrors: parsedInput.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  let primaryModel = DEFAULT_GEMINI_MODEL;
  try {
    primaryModel = getValidatedGeminiEnv().primaryModel;
  } catch (envError: unknown) {
    return NextResponse.json(
      { error: formatGeminiErrorMessage(envError, primaryModel) },
      { status: 500 },
    );
  }

  try {
    const loadedSkill = await loadSkill(SKILL_NAME);
    const cal = getVietnamCalendarAnchors();

    const systemInstruction = [
      loadedSkill.body,
      "",
      "---",
      "## MỐC THỜI GIAN HIỆN TẠI (MÚI GIỜ VIỆT NAM UTC+7)",
      `- Hôm nay: ${cal.today}`,
      `- Hôm qua: ${cal.yesterday} | Ngày mai: ${cal.tomorrow}`,
      `- Tuần này (Thứ 2 -> Chủ Nhật): ${cal.weekStart} đến ${cal.weekEnd}`,
      `- Tháng này: ${cal.monthStart} đến ${cal.monthEnd}`,
      "- BẮT BUỘC gọi công cụ đọc Neon tương ứng với câu hỏi trước khi trả lời. Tuyệt đối không bịa số liệu.",
    ].join("\n");

    const contents: Content[] = [
      {
        role: "user",
        parts: [{ text: parsedInput.data.question }],
      },
    ];

    const toolsCalled: ToolCallTrace[] = [];
    let activeModel = primaryModel;

    // Giai đoạn 1: Vòng lặp Function Calling READ-ONLY qua lớp chịu lỗi
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const { response, modelUsed } = await callGeminiWithFallback({
        contents,
        preferredModel: activeModel,
        label: `AdminCopilot:ToolLoop#${round + 1}`,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: adminCopilotToolDeclarations }],
          temperature: 0.1,
        },
      });
      activeModel = modelUsed;

      const functionCalls = response.functionCalls;
      if (!functionCalls || functionCalls.length === 0) {
        const modelContent = response.candidates?.[0]?.content;
        if (modelContent?.parts && modelContent.parts.length > 0) {
          contents.push(modelContent);
        }
        break;
      }

      const modelContent = response.candidates?.[0]?.content;
      if (modelContent) {
        contents.push(modelContent);
      }

      const functionResponseParts: Part[] = [];
      for (const call of functionCalls) {
        const toolName = call.name ?? "unknown";
        try {
          const executed = await executeAdminCopilotTool(toolName, call.args);
          toolsCalled.push(executed.trace);
          functionResponseParts.push({
            functionResponse: {
              id: call.id,
              name: toolName,
              response: executed.responsePayload,
            },
          });
        } catch (toolError: unknown) {
          const errMessage =
            toolError instanceof Error ? toolError.message : "Lỗi truy vấn Neon.";
          toolsCalled.push({
            toolName,
            args:
              typeof call.args === "object" && call.args !== null
                ? (call.args as Record<string, unknown>)
                : {},
            resultCount: 0,
            summary: `Lỗi thực thi tool: ${errMessage}`,
          });
          functionResponseParts.push({
            functionResponse: {
              id: call.id,
              name: toolName,
              response: { error: errMessage },
            },
          });
        }
      }

      contents.push({
        role: "user",
        parts: functionResponseParts,
      });
    }

    // Giai đoạn 2: Ép Structured JSON sạch để hiển thị KPI Cards & gợi ý trên /admin
    const finalContents: Content[] = [
      ...contents,
      {
        role: "user",
        parts: [
          {
            text: "Dựa hoàn toàn vào số liệu thực tế từ các công cụ vừa truy vấn trên Neon (tuyệt đối không tự bịa số), hãy tổng hợp báo cáo ngắn gọn bằng tiếng Việt theo đúng JSON Schema yêu cầu.",
          },
        ],
      },
    ];

    const { response: structuredResponse, modelUsed: finalModelUsed } =
      await callGeminiWithFallback({
        contents: finalContents,
        preferredModel: activeModel,
        label: "AdminCopilot:StructuredJSON",
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: geminiCopilotResponseSchema,
          temperature: 0.1,
        },
      });

    const rawJsonText = extractJsonText(structuredResponse.text ?? "");
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawJsonText);
    } catch {
      console.error("[AI AdminCopilot] JSON không hợp lệ:", rawJsonText);
      return NextResponse.json(
        { error: "AI trả về định dạng không hợp lệ. Vui lòng hỏi lại." },
        { status: 502 },
      );
    }

    const validated = adminCopilotAiOutputSchema.safeParse(parsedJson);
    if (!validated.success) {
      console.error("[AI AdminCopilot] Lỗi validate Zod:", validated.error.issues);
      return NextResponse.json(
        { error: "Dữ liệu phản hồi từ AI Cố vấn chưa đạt chuẩn kiểm định." },
        { status: 502 },
      );
    }

    const apiResponse: AdminCopilotApiResponse = {
      skillUsed: {
        id: loadedSkill.id,
        name: loadedSkill.name,
        filePath: loadedSkill.filePath,
      },
      modelUsed: finalModelUsed,
      toolsCalled,
      answeredAt: new Date().toISOString(),
      ...validated.data,
    };

    return NextResponse.json(apiResponse, { status: 200 });
  } catch (error: unknown) {
    if (error instanceof GeminiClientError) {
      const httpStatus =
        error.status === 503 ? 503 : error.status === 429 ? 429 : 500;
      return NextResponse.json({ error: error.message }, { status: httpStatus });
    }

    console.error("[AI AdminCopilot] Lỗi không mong đợi:", error);
    return NextResponse.json(
      { error: formatGeminiErrorMessage(error, primaryModel) },
      { status: 500 },
    );
  }
}
