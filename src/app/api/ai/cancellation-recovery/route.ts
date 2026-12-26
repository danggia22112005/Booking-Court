import { type Content, type Part, type Schema, Type } from "@google/genai";
import { NextResponse } from "next/server";
import {
  callGeminiWithFallback,
  DEFAULT_GEMINI_MODEL,
  formatGeminiErrorMessage,
  GeminiClientError,
  getValidatedGeminiEnv,
} from "@/lib/gemini-client";
import { prisma } from "@/lib/prisma";
import {
  executeRecoveryTool,
  recoveryToolDeclarations,
} from "@/lib/recovery-tools";
import { loadSkill } from "@/lib/skill-loader";
import {
  aiRecoveryOutputSchema,
  aiRecoveryRequestSchema,
} from "@/schemas/cancellation.schema";
import type { ToolCallTrace } from "@/schemas/matchmaking.schema";

const SKILL_NAME = "xu-ly-huy-keo-dot-xuat";
const MAX_TOOL_ROUNDS = 5;

const geminiRecoveryResponseSchema: Schema = {
  type: Type.OBJECT,
  required: ["status", "summary", "proposals"],
  properties: {
    status: {
      type: Type.STRING,
      enum: ["SUCCESS", "NO_CANDIDATE_FOUND"],
    },
    summary: { type: Type.STRING },
    proposals: {
      type: Type.ARRAY,
      maxItems: "3",
      items: {
        type: Type.OBJECT,
        required: [
          "rank",
          "recoveryAction",
          "candidate",
          "suitabilityScore",
          "suggestedDiscountPercent",
          "estimatedFeeVnd",
          "reason",
          "inviteMessageVi",
          "warnings",
        ],
        properties: {
          rank: { type: Type.INTEGER },
          recoveryAction: {
            type: Type.STRING,
            enum: [
              "REBOOK_SLOT_FOR_PLAYER",
              "ASSIGN_REPLACEMENT_PARTICIPANT",
            ],
          },
          candidate: {
            type: Type.OBJECT,
            required: [
              "userId",
              "fullName",
              "phone",
              "skillLevel",
              "preferredSport",
              "preferredDistrict",
              "reliabilityScore",
            ],
            properties: {
              userId: { type: Type.STRING },
              fullName: { type: Type.STRING },
              phone: { type: Type.STRING, nullable: true },
              skillLevel: { type: Type.NUMBER },
              preferredSport: {
                type: Type.STRING,
                enum: ["BADMINTON", "PICKLEBALL", "BOTH"],
              },
              preferredDistrict: { type: Type.STRING, nullable: true },
              reliabilityScore: { type: Type.INTEGER },
            },
          },
          suitabilityScore: { type: Type.NUMBER },
          suggestedDiscountPercent: { type: Type.INTEGER },
          estimatedFeeVnd: { type: Type.INTEGER },
          reason: { type: Type.STRING },
          inviteMessageVi: { type: Type.STRING },
          warnings: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
      },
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
 * POST /api/ai/cancellation-recovery
 * Luồng AI #2 (READ-ONLY): Khi có lượt đặt sân bị hủy hoặc người vãng lai rút kèo đột xuất,
 * nạp động skill xu-ly-huy-keo-dot-xuat.md, gọi tools đọc Neon tìm ứng viên rảnh lịch phù hợp nhất
 * và trả về tối đa 3 đề xuất lấp trống/thế chỗ kèm tin nhắn mời tiếng Việt chờ xác nhận.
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

  const parsedInput = aiRecoveryRequestSchema.safeParse(rawBody);
  if (!parsedInput.success) {
    return NextResponse.json(
      {
        error: "Dữ liệu kích hoạt AI điều phối hủy kèo chưa hợp lệ.",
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

    // Đọc ngữ cảnh thực tế từ Neon theo loại sự kiện hủy
    let promptContextLines: string[] = [];
    let requiredAction: "REBOOK_SLOT_FOR_PLAYER" | "ASSIGN_REPLACEMENT_PARTICIPANT";
    let targetBookingId: string | null = null;
    let targetMatchRequestId: string | null = null;

    if (input.triggerType === "BOOKING_CANCELLED" && input.bookingId) {
      const booking = await prisma.booking.findUnique({
        where: { id: input.bookingId },
        include: {
          court: {
            select: {
              id: true,
              name: true,
              sportType: true,
              district: true,
              pricePerHour: true,
            },
          },
          user: {
            select: { fullName: true },
          },
        },
      });

      if (!booking) {
        return NextResponse.json(
          { error: "Không tìm thấy lượt đặt sân vừa hủy để AI điều phối." },
          { status: 404 },
        );
      }

      const dateStr = booking.bookingDate.toISOString().slice(0, 10);
      requiredAction = "REBOOK_SLOT_FOR_PLAYER";
      targetBookingId = booking.id;

      promptContextLines = [
        "TÌNH HUỐNG: BOOKING_CANCELLED (Hủy lịch đặt sân, cần tìm tối đa 3 người chơi lấp trống suất sân).",
        `- Sân bị trống đột xuất: ${booking.court.name} (Môn: ${booking.court.sportType}, Quận: ${booking.court.district})`,
        `- Ngày: ${dateStr} | Khung giờ: ${booking.startTime} - ${booking.endTime}`,
        `- Giá gốc buổi đặt: ${booking.totalPrice} VNĐ`,
        `- Người vừa hủy: ${booking.user.fullName} (userId cần loại trừ: ${input.cancelledByUserId})`,
        `- Lý do hủy: ${input.cancelReason ?? booking.cancelReason ?? "Bận đột xuất"}`,
        `- Hủy sát giờ (< 6 tiếng): ${input.isSuddenCancellation ? "CÓ (nên gợi ý ưu đãi giờ chót 10-20% để dễ lấp trống)" : "KHÔNG (giữ giá gốc, ưu đãi 0%)"}`,
        `- BẮT BUỘC gán recoveryAction = "REBOOK_SLOT_FOR_PLAYER" cho mọi đề xuất và tính estimatedFeeVnd = Math.round(${booking.totalPrice} * (100 - suggestedDiscountPercent) / 100).`,
        `- Hãy gọi tool queryReplacementCandidates với sportType="${booking.court.sportType}", date="${dateStr}", startTime="${booking.startTime}", endTime="${booking.endTime}", district="${booking.court.district}", excludeUserIds=["${input.cancelledByUserId}"]. Nếu ít hơn 3 người, gọi lại bỏ district để lấy thêm.`,
      ];
    } else if (input.triggerType === "PARTICIPANT_WITHDREW" && input.matchRequestId) {
      const matchRequest = await prisma.matchRequest.findUnique({
        where: { id: input.matchRequestId },
        include: {
          creator: { select: { id: true, fullName: true } },
          participants: { select: { userId: true } },
          booking: {
            select: {
              id: true,
              court: {
                select: {
                  name: true,
                  district: true,
                },
              },
            },
          },
        },
      });

      if (!matchRequest) {
        return NextResponse.json(
          { error: "Không tìm thấy kèo vãng lai cần tìm người thế chỗ." },
          { status: 404 },
        );
      }

      const dateStr = matchRequest.preferredDate.toISOString().slice(0, 10);
      const excludeIds = Array.from(
        new Set([
          input.cancelledByUserId,
          matchRequest.creatorId,
          ...matchRequest.participants.map((p) => p.userId),
        ]),
      );

      requiredAction = "ASSIGN_REPLACEMENT_PARTICIPANT";
      targetMatchRequestId = matchRequest.id;

      promptContextLines = [
        "TÌNH HUỐNG: PARTICIPANT_WITHDREW (Người vãng lai vừa rút khỏi kèo, cần tìm tối đa 3 người thế chỗ hợp trình độ).",
        `- Kèo tại sân: ${matchRequest.booking.court.name} (Môn: ${matchRequest.sportType}, Quận: ${matchRequest.district})`,
        `- Chủ kèo: ${matchRequest.creator.fullName}`,
        `- Ngày: ${dateStr} | Khung giờ: ${matchRequest.startTime} - ${matchRequest.endTime}`,
        `- Khoảng trình độ tuyển: ${Number(matchRequest.levelMin).toFixed(1)} - ${Number(matchRequest.levelMax).toFixed(1)}`,
        `- Sĩ số hiện tại sau khi có người rút: ${matchRequest.currentPlayers}/${matchRequest.maxPlayers}`,
        `- Phí chia vãng lai cố định: ${matchRequest.feePerPlayer} VNĐ/người`,
        `- Lý do rút: ${input.cancelReason ?? "Bận đột xuất"}`,
        `- Danh sách userId BẮT BUỘC loại trừ (người vừa rút + chủ kèo + người đang có mặt): ${JSON.stringify(excludeIds)}`,
        `- BẮT BUỘC gán recoveryAction = "ASSIGN_REPLACEMENT_PARTICIPANT", suggestedDiscountPercent = 0 và estimatedFeeVnd = ${matchRequest.feePerPlayer}.`,
        `- Hãy gọi tool queryReplacementCandidates với sportType="${matchRequest.sportType}", date="${dateStr}", startTime="${matchRequest.startTime}", endTime="${matchRequest.endTime}", levelMin=${Number(matchRequest.levelMin)}, levelMax=${Number(matchRequest.levelMax)}, excludeUserIds=${JSON.stringify(excludeIds)}.`,
      ];
    } else {
      return NextResponse.json(
        { error: "Thiếu ngữ cảnh sự kiện hủy cần xử lý." },
        { status: 400 },
      );
    }

    const systemInstruction = [
      loadedSkill.body,
      "",
      "---",
      "## RÀNG BUỘC RUNTIME BẮT BUỘC",
      "- PHẢI gọi `queryReplacementCandidates` trước khi đề xuất. TUYỆT ĐỐI không bịa `userId`, `fullName`, `phone`, `skillLevel` hay `reliabilityScore`.",
      "- Mọi `inviteMessageVi` phải là tin nhắn tiếng Việt tự nhiên, lịch sự, sẵn sàng copy gửi cho ứng viên.",
      `- Mọi đề xuất trong mảng proposals phải có recoveryAction = "${requiredAction}".`,
      "- Tối đa 3 phương án, sắp xếp `suitabilityScore` giảm dần.",
    ].join("\n");

    const contents: Content[] = [
      {
        role: "user",
        parts: [{ text: promptContextLines.join("\n") }],
      },
    ];

    const toolsCalled: ToolCallTrace[] = [];
    let activeModel = primaryModel;

    // Giai đoạn 1: Vòng lặp Function Calling READ-ONLY qua lớp chịu lỗi
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const { response, modelUsed } = await callGeminiWithFallback({
        contents,
        preferredModel: activeModel,
        label: `CancellationRecovery:ToolLoop#${round + 1}`,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: recoveryToolDeclarations }],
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
          const executed = await executeRecoveryTool(toolName, call.args);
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

    // Giai đoạn 2: Ép Structured JSON và kiểm định lại bằng Zod
    const finalContents: Content[] = [
      ...contents,
      {
        role: "user",
        parts: [
          {
            text: "Dựa hoàn toàn vào danh sách ứng viên thực tế vừa nhận từ công cụ (không bịa userId hay thông tin cá nhân), hãy chấm điểm và xuất kết quả JSON có cấu trúc gồm tối đa 3 ứng viên tốt nhất kèm tin nhắn mời tiếng Việt.",
          },
        ],
      },
    ];

    const { response: structuredResponse, modelUsed: finalModelUsed } =
      await callGeminiWithFallback({
        contents: finalContents,
        preferredModel: activeModel,
        label: "CancellationRecovery:StructuredJSON",
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: geminiRecoveryResponseSchema,
          temperature: 0.1,
        },
      });

    const rawJsonText = extractJsonText(structuredResponse.text ?? "");
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawJsonText);
    } catch {
      console.error("[AI Recovery] Gemini trả JSON không hợp lệ:", rawJsonText);
      return NextResponse.json(
        { error: "AI trả về định dạng không hợp lệ. Vui lòng thử gọi lại." },
        { status: 502 },
      );
    }

    const validated = aiRecoveryOutputSchema.safeParse(parsedJson);
    if (!validated.success) {
      console.error("[AI Recovery] Lỗi validate Zod output:", validated.error.issues);
      return NextResponse.json(
        { error: "Dữ liệu đề xuất điều phối từ AI chưa đạt chuẩn kiểm định." },
        { status: 502 },
      );
    }

    const normalizedProposals = [...validated.data.proposals]
      .sort((a, b) => b.suitabilityScore - a.suitabilityScore)
      .slice(0, 3)
      .map((proposal, idx) => ({
        ...proposal,
        rank: idx + 1,
        recoveryAction: requiredAction,
      }));

    return NextResponse.json(
      {
        skillUsed: {
          id: loadedSkill.id,
          name: loadedSkill.name,
          filePath: loadedSkill.filePath,
        },
        modelUsed: finalModelUsed,
        toolsCalled,
        triggerType: input.triggerType,
        bookingId: targetBookingId,
        matchRequestId: targetMatchRequestId,
        requiresUserConfirmation: true as const,
        status: validated.data.status,
        summary: validated.data.summary,
        proposals: normalizedProposals,
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    if (error instanceof GeminiClientError) {
      const httpStatus =
        error.status === 503 ? 503 : error.status === 429 ? 429 : 500;
      return NextResponse.json({ error: error.message }, { status: httpStatus });
    }

    console.error("[AI Recovery] Lỗi không mong đợi:", error);
    return NextResponse.json(
      { error: formatGeminiErrorMessage(error, primaryModel) },
      { status: 500 },
    );
  }
}
