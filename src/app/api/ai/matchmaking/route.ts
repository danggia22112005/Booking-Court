import { type Content, type Part, type Schema, Type } from "@google/genai";
import { NextResponse } from "next/server";
import {
  callGeminiWithFallback,
  DEFAULT_GEMINI_MODEL,
  formatGeminiErrorMessage,
  GeminiClientError,
  getValidatedGeminiEnv,
} from "@/lib/gemini-client";
import {
  executeMatchmakingTool,
  getTodayVietnamDateString,
  matchmakingToolDeclarations,
} from "@/lib/gemini-tools";
import { prisma } from "@/lib/prisma";
import { loadSkill } from "@/lib/skill-loader";
import {
  aiMatchmakingOutputSchema,
  type MatchmakingApiResponse,
  matchmakingRequestSchema,
  type ToolCallTrace,
} from "@/schemas/matchmaking.schema";

const SKILL_NAME = "ghep-keo-thong-minh";
const MAX_TOOL_ROUNDS = 5;

/**
 * Schema JSON Schema (OpenAPI) truyền cho Gemini để ép đầu ra đúng cấu trúc kèo vãng lai mới.
 */
const geminiMatchmakingResponseSchema: Schema = {
  type: Type.OBJECT,
  required: ["status", "summary", "followUpQuestion", "proposals"],
  properties: {
    status: {
      type: Type.STRING,
      enum: ["SUCCESS", "NO_MATCH_FOUND", "NEED_MORE_INFO"],
    },
    summary: { type: Type.STRING },
    followUpQuestion: { type: Type.STRING, nullable: true },
    proposals: {
      type: Type.ARRAY,
      maxItems: "3",
      items: {
        type: Type.OBJECT,
        required: [
          "rank",
          "optionType",
          "matchRequestId",
          "opponent",
          "court",
          "compatibilityScore",
          "skillGap",
          "skillAssessment",
          "reason",
          "warnings",
          "proposedAction",
        ],
        properties: {
          rank: { type: Type.INTEGER },
          optionType: {
            type: Type.STRING,
            enum: ["JOIN_EXISTING_MATCH", "CREATE_NEW_MATCH_WITH_COURT"],
          },
          matchRequestId: { type: Type.STRING, nullable: true },
          opponent: {
            type: Type.OBJECT,
            nullable: true,
            required: [
              "name",
              "skillLevel",
              "reliabilityScore",
              "levelMin",
              "levelMax",
              "currentPlayers",
              "maxPlayers",
              "feePerPlayerVnd",
              "note",
            ],
            properties: {
              name: { type: Type.STRING },
              skillLevel: { type: Type.NUMBER },
              reliabilityScore: { type: Type.INTEGER },
              levelMin: { type: Type.NUMBER },
              levelMax: { type: Type.NUMBER },
              currentPlayers: { type: Type.INTEGER },
              maxPlayers: { type: Type.INTEGER },
              feePerPlayerVnd: { type: Type.INTEGER },
              note: { type: Type.STRING, nullable: true },
            },
          },
          court: {
            type: Type.OBJECT,
            nullable: true,
            required: [
              "courtId",
              "courtName",
              "address",
              "district",
              "date",
              "startTime",
              "endTime",
              "pricePerHourVnd",
              "totalPriceVnd",
              "feePerPlayerVnd",
              "isIndoor",
            ],
            properties: {
              courtId: { type: Type.STRING },
              courtName: { type: Type.STRING },
              address: { type: Type.STRING },
              district: { type: Type.STRING },
              date: { type: Type.STRING },
              startTime: { type: Type.STRING },
              endTime: { type: Type.STRING },
              pricePerHourVnd: { type: Type.INTEGER },
              totalPriceVnd: { type: Type.INTEGER },
              feePerPlayerVnd: { type: Type.INTEGER },
              isIndoor: { type: Type.BOOLEAN },
            },
          },
          compatibilityScore: { type: Type.NUMBER },
          skillGap: { type: Type.NUMBER },
          skillAssessment: { type: Type.STRING },
          reason: { type: Type.STRING },
          warnings: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          proposedAction: {
            type: Type.OBJECT,
            required: ["actionType", "payload"],
            properties: {
              actionType: {
                type: Type.STRING,
                enum: ["JOIN_MATCH", "CREATE_BOOKING_AND_MATCH"],
              },
              payload: {
                type: Type.OBJECT,
                required: [
                  "matchRequestId",
                  "courtId",
                  "sportType",
                  "bookingDate",
                  "startTime",
                  "endTime",
                  "district",
                  "levelMin",
                  "levelMax",
                ],
                properties: {
                  matchRequestId: { type: Type.STRING, nullable: true },
                  courtId: { type: Type.STRING, nullable: true },
                  sportType: {
                    type: Type.STRING,
                    enum: ["BADMINTON", "PICKLEBALL"],
                  },
                  bookingDate: { type: Type.STRING },
                  startTime: { type: Type.STRING },
                  endTime: { type: Type.STRING },
                  district: { type: Type.STRING },
                  levelMin: { type: Type.NUMBER },
                  levelMax: { type: Type.NUMBER },
                  feePerPlayer: { type: Type.INTEGER },
                },
              },
            },
          },
        },
      },
    },
  },
};

function addDays(baseDateStr: string, days: number): string {
  const date = new Date(`${baseDateStr}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Tạo chuỗi hướng dẫn hệ thống kết hợp nội dung file skill .md và ràng buộc runtime thực tế.
 */
function buildSystemInstruction(
  skillBody: string,
  todayStr: string,
  currentUserId?: string,
): string {
  const tomorrowStr = addDays(todayStr, 1);
  const dayAfterStr = addDays(todayStr, 2);

  return [
    skillBody,
    "",
    "---",
    "## RÀNG BUỘC RUNTIME HIỆN TẠI (BẮT BUỘC TUÂN THỦ)",
    `- Ngày hiện tại theo múi giờ Việt Nam (Asia/Ho_Chi_Minh): hôm nay = ${todayStr}, ngày mai = ${tomorrowStr}, ngày kia = ${dayAfterStr}.`,
    currentUserId
      ? `- Mã tài khoản người đang tìm kèo: "${currentUserId}". TUYỆT ĐỐI KHÔNG đề xuất các kèo mà userId này đã nằm trong danh sách \`registeredUserIds\` hoặc chính là \`creator.userId\`.`
      : "",
    "- 2 công cụ (Function Declarations) được kích hoạt trong phiên này là:",
    "  1. `queryMatchRequests`: truy vấn kèo tuyển vãng lai (`MatchRequest`) đang mở gắn trực tiếp vào `Booking` đã chốt trên Neon (có `levelMin`, `levelMax`, `currentPlayers`, `maxPlayers`, `feePerPlayerVnd`, `court`).",
    "  2. `queryFreeCourts`: truy vấn toàn bộ 8 sân (`Sân 1` - `Sân 8`: 4 Cầu lông + 4 Pickleball) còn trống lịch để dự phòng nếu cần gợi ý đặt sân mới.",
    "- Ưu tiên hàng đầu các kèo tuyển vãng lai có sẵn (`JOIN_EXISTING_MATCH` với `proposedAction.actionType = \"JOIN_MATCH\"`) để người dùng bấm xác nhận đăng ký ngay vào bảng `MatchParticipant`.",
    "- Nếu lần lọc đầu theo đúng ngày/quận trả về ít hơn 3 ứng viên, hãy gọi lại `queryMatchRequests` với phạm vi nới lỏng hơn (bỏ `date` hoặc bỏ `district`) để tìm thêm các kèo vãng lai sắp tới.",
    "- KHÔNG BAO GIỜ tự bịa UUID (`matchRequestId`, `courtId`), tên sân, tên chủ kèo hay mức phí. Mọi ID và số liệu phải copy nguyên vẹn từ kết quả Tool.",
    "- Chỉ trả tối đa 3 phương án tốt nhất trong mảng `proposals`, sắp xếp giảm dần theo `compatibilityScore`.",
    "- Toàn bộ phần giải thích (`summary`, `skillAssessment`, `reason`, `warnings`, `followUpQuestion`) viết bằng tiếng Việt tự nhiên, ngắn gọn.",
  ]
    .filter(Boolean)
    .join("\n");
}

function extractJsonText(rawText: string): string {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch && fencedMatch[1]) {
    return fencedMatch[1].trim();
  }
  return trimmed;
}

/**
 * POST /api/ai/matchmaking
 * Tìm kèo vãng lai thông minh theo trình độ bằng Gemini Function Calling + Resilience Fallback (READ-ONLY).
 */
export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu gửi lên không phải định dạng JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsedInput = matchmakingRequestSchema.safeParse(rawBody);
  if (!parsedInput.success) {
    return NextResponse.json(
      {
        error: "Dữ liệu yêu cầu tìm vãng lai chưa hợp lệ.",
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

  const input = parsedInput.data;

  try {
    const loadedSkill = await loadSkill(SKILL_NAME);

    const userProfile = input.userId
      ? await prisma.user.findUnique({
          where: { id: input.userId },
          select: {
            id: true,
            fullName: true,
            skillLevel: true,
            preferredSport: true,
            preferredDistrict: true,
            reliabilityScore: true,
          },
        })
      : null;

    const todayStr = getTodayVietnamDateString();
    const systemInstruction = buildSystemInstruction(
      loadedSkill.body,
      todayStr,
      userProfile?.id,
    );

    const effectiveSkill =
      input.skillLevel ?? (userProfile ? Number(userProfile.skillLevel) : undefined);

    const userPromptLines: string[] = [
      "Hãy tìm và đề xuất tối đa 3 kèo vãng lai phù hợp nhất cho người chơi dưới đây:",
    ];

    if (userProfile) {
      userPromptLines.push(
        `- Người chơi hiện tại: ${userProfile.fullName} (userId: ${userProfile.id}, Trình độ hồ sơ: ${Number(
          userProfile.skillLevel,
        )}, Uy tín: ${userProfile.reliabilityScore})`,
      );
    }
    if (input.sportType) {
      userPromptLines.push(
        `- Môn thể thao: ${input.sportType === "PICKLEBALL" ? "Pickleball (PICKLEBALL)" : "Cầu lông (BADMINTON)"}`,
      );
    }
    if (effectiveSkill !== undefined) {
      userPromptLines.push(`- Trình độ mong muốn ghép: ${effectiveSkill.toFixed(1)} / 5.0`);
    }
    if (input.preferredDate) {
      userPromptLines.push(`- Ngày chơi mong muốn: ${input.preferredDate}`);
    }
    if (input.startTime || input.endTime) {
      userPromptLines.push(
        `- Khung giờ mong muốn: ${input.startTime ?? "linh hoạt"} - ${input.endTime ?? "linh hoạt"}`,
      );
    }
    if (input.district) {
      userPromptLines.push(`- Khu vực ưu tiên: ${input.district}`);
    }
    if (input.message) {
      userPromptLines.push(`- Mô tả tự do từ người chơi: "${input.message}"`);
    }

    const contents: Content[] = [
      {
        role: "user",
        parts: [{ text: userPromptLines.join("\n") }],
      },
    ];

    const toolsCalled: ToolCallTrace[] = [];
    let activeModel = primaryModel;

    // Giai đoạn 1: Function Calling loop (chỉ đọc dữ liệu Neon)
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const { response, modelUsed } = await callGeminiWithFallback({
        contents,
        preferredModel: activeModel,
        label: `Matchmaking:ToolLoop#${round + 1}`,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: matchmakingToolDeclarations }],
          temperature: 0.2,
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
          const executed = await executeMatchmakingTool(toolName, call.args);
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
            toolError instanceof Error ? toolError.message : "Lỗi truy vấn dữ liệu từ Neon.";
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

    // Giai đoạn 2: Ép Structured JSON chuẩn Schema Zod
    const finalContents: Content[] = [
      ...contents,
      {
        role: "user",
        parts: [
          {
            text: "Dựa hoàn toàn vào dữ liệu thực tế mà các công cụ vừa trả về (không bịa UUID, tên sân, tên người chơi hay phí vãng lai), hãy chấm điểm theo rubric và trả về JSON có cấu trúc gồm tối đa 3 kèo đề xuất tốt nhất trong `proposals`.",
          },
        ],
      },
    ];

    const { response: structuredResponse, modelUsed: finalModelUsed } =
      await callGeminiWithFallback({
        contents: finalContents,
        preferredModel: activeModel,
        label: "Matchmaking:StructuredJSON",
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: geminiMatchmakingResponseSchema,
          temperature: 0.1,
        },
      });

    const rawJsonText = extractJsonText(structuredResponse.text ?? "");
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawJsonText);
    } catch {
      console.error("[AI Matchmaking] Gemini trả JSON không hợp lệ:", rawJsonText);
      return NextResponse.json(
        { error: "AI trả về định dạng không hợp lệ. Vui lòng thử tìm vãng lai lại." },
        { status: 502 },
      );
    }

    const validatedAiOutput = aiMatchmakingOutputSchema.safeParse(parsedJson);
    if (!validatedAiOutput.success) {
      console.error(
        "[AI Matchmaking] Lỗi validate Zod output từ Gemini:",
        validatedAiOutput.error.issues,
      );
      return NextResponse.json(
        { error: "Dữ liệu đề xuất từ AI chưa đạt chuẩn kiểm định. Vui lòng thử lại." },
        { status: 502 },
      );
    }

    const normalizedProposals = [...validatedAiOutput.data.proposals]
      .sort((a, b) => b.compatibilityScore - a.compatibilityScore)
      .slice(0, 3)
      .map((proposal, index) => ({
        ...proposal,
        rank: index + 1,
      }));

    const apiResponse: MatchmakingApiResponse = {
      skillUsed: {
        id: loadedSkill.id,
        name: loadedSkill.name,
        filePath: loadedSkill.filePath,
      },
      modelUsed: finalModelUsed,
      toolsCalled,
      status: validatedAiOutput.data.status,
      requiresUserConfirmation: true,
      summary: validatedAiOutput.data.summary,
      followUpQuestion: validatedAiOutput.data.followUpQuestion,
      proposals: normalizedProposals,
    };

    return NextResponse.json(apiResponse, { status: 200 });
  } catch (error: unknown) {
    if (error instanceof GeminiClientError) {
      const httpStatus =
        error.status === 503 ? 503 : error.status === 429 ? 429 : 500;
      return NextResponse.json({ error: error.message }, { status: httpStatus });
    }

    console.error("[AI Matchmaking] Lỗi không mong đợi:", error);
    return NextResponse.json(
      { error: formatGeminiErrorMessage(error, primaryModel) },
      { status: 500 },
    );
  }
}
