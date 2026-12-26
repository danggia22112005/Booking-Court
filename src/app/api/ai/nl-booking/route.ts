import { type Content, type Schema, Type } from "@google/genai";
import { NextResponse } from "next/server";
import { getVietnamNowInfo, releaseExpiredPendingBookings } from "@/lib/booking-holds";
import { callGeminiWithFallback, extractGeminiErrorStatus } from "@/lib/gemini-client";
import {
  executeMatchmakingTool,
  getTodayVietnamDateString,
  matchmakingToolDeclarations,
} from "@/lib/gemini-tools";
import { calculateDynamicCourtPrice, isPastSlotForDate } from "@/lib/pricing";
import { prisma } from "@/lib/prisma";
import { loadSkill } from "@/lib/skill-loader";
import type { ToolCallTrace } from "@/schemas/matchmaking.schema";
import {
  aiNlBookingGeminiOutputSchema,
  type AiNlBookingProposal,
  nlBookingRequestSchema,
} from "@/schemas/settings-profile.schema";

const SKILL_ID = "dat-san-ngon-ngu-tu-nhien";
const MAX_TOOL_ROUNDS = 4;

const nlBookingResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    status: { type: Type.STRING, enum: ["SUCCESS", "NO_SLOT_FOUND"] },
    summary: { type: Type.STRING },
    proposals: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          rank: { type: Type.INTEGER },
          courtId: { type: Type.STRING },
          courtName: { type: Type.STRING },
          sportType: { type: Type.STRING, enum: ["BADMINTON", "PICKLEBALL"] },
          bookingDate: { type: Type.STRING },
          startTime: { type: Type.STRING },
          endTime: { type: Type.STRING },
          totalPriceVnd: { type: Type.INTEGER },
          pricingLabel: { type: Type.STRING },
          reason: { type: Type.STRING },
          highlightTag: { type: Type.STRING },
        },
        required: [
          "rank",
          "courtId",
          "courtName",
          "sportType",
          "bookingDate",
          "startTime",
          "endTime",
          "totalPriceVnd",
          "pricingLabel",
          "reason",
          "highlightTag",
        ],
      },
    },
  },
  required: ["status", "summary", "proposals"],
};

function addDays(dateStr: string, days: number): string {
  const date = new Date(`${dateStr}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function extractJsonText(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return fenced && fenced[1] ? fenced[1].trim() : trimmed;
}

/**
 * POST /api/ai/nl-booking
 * Luồng AI #4 — Trợ lý Đặt sân Nhanh bằng Ngôn ngữ Tự nhiên (READ-ONLY · Human-in-the-loop):
 * Khách mô tả nhu cầu bằng tiếng Việt → AI gọi queryFreeCourts trên cụm 8 sân →
 * Server tính lại chính xác giá động 3 khung & trả về tối đa 3 khung sân trống để khách bấm chọn sẵn lên lưới!
 */
export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu yêu cầu không phải JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = nlBookingRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Mô tả tìm sân chưa hợp lệ.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const todayStr = getTodayVietnamDateString();
  const tomorrowStr = addDays(todayStr, 1);
  const weekendHint = (() => {
    for (let i = 0; i <= 7; i += 1) {
      const dStr = addDays(todayStr, i);
      const day = new Date(`${dStr}T00:00:00.000Z`).getUTCDay();
      if (day === 6) return `Thứ 7 gần nhất = ${dStr}, Chủ Nhật = ${addDays(dStr, 1)}`;
    }
    return "";
  })();

  try {
    await releaseExpiredPendingBookings();
    const skill = await loadSkill(SKILL_ID);

    const freeCourtTools = matchmakingToolDeclarations.filter(
      (decl) => decl.name === "queryFreeCourts",
    );

    const systemInstruction = [
      skill.body,
      "",
      "---",
      "## NGỮ CẢNH THỜI GIAN HIỆN TẠI (VIỆT NAM UTC+7)",
      `- Hôm nay: ${todayStr} | Ngày mai: ${tomorrowStr} | Ngày kia: ${addDays(todayStr, 2)}.`,
      weekendHint ? `- ${weekendHint}.` : "",
      `- Ngày đang chọn sẵn trên giao diện: ${parsed.data.preferredDate ?? todayStr}.`,
      "- Cụm sân hiện có 8 sân (Sân 1, 2, 5, 6: Cầu lông; Sân 3, 4, 7, 8: Pickleball), mở cửa 05:00–22:00.",
      "- Bắt buộc gọi `queryFreeCourts` trước khi đề xuất. Không tự bịa courtId hay giá tiền.",
    ]
      .filter(Boolean)
      .join("\n");

    const contents: Content[] = [
      {
        role: "user",
        parts: [
          {
            text: `Yêu cầu tìm sân của khách: "${parsed.data.prompt}"\nHãy tra cứu sân trống bằng công cụ queryFreeCourts rồi đề xuất tối đa 3 khung sân tốt nhất theo JSON schema.`,
          },
        ],
      },
    ];

    const toolsCalled: ToolCallTrace[] = [];
    let activeModel: string | undefined;

    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      const { response, modelUsed } = await callGeminiWithFallback({
        preferredModel: activeModel,
        contents,
        config: {
          systemInstruction,
          temperature: 0.2,
          tools: [{ functionDeclarations: freeCourtTools }],
        },
        label: `AI NL-Booking Round ${round + 1}`,
      });
      activeModel = modelUsed;

      const functionCalls = response.functionCalls;
      if (!functionCalls || functionCalls.length === 0) {
        break;
      }

      const modelContent = response.candidates?.[0]?.content;
      if (modelContent) {
        contents.push(modelContent);
      }

      const functionResponseParts = [];
      for (const call of functionCalls) {
        const toolName = call.name ?? "unknown";
        const { responsePayload, trace } = await executeMatchmakingTool(toolName, call.args);
        toolsCalled.push(trace);
        functionResponseParts.push({
          functionResponse: {
            name: toolName,
            response: responsePayload,
          },
        });
      }

      contents.push({
        role: "user",
        parts: functionResponseParts,
      });
    }

    // Bước chốt JSON có cấu trúc
    contents.push({
      role: "user",
      parts: [
        {
          text: "Dựa trên kết quả queryFreeCourts vừa lấy, hãy trả về DUY NHẤT JSON hợp lệ theo schema với tối đa 3 phương án sân trống tốt nhất.",
        },
      ],
    });

    const { response: finalResponse, modelUsed: finalModelUsed } = await callGeminiWithFallback({
      preferredModel: activeModel,
      contents,
      config: {
        systemInstruction,
        temperature: 0.15,
        responseMimeType: "application/json",
        responseSchema: nlBookingResponseSchema,
      },
      label: "AI NL-Booking JSON",
    });

    const rawText = finalResponse.text ?? "";
    const jsonObj: unknown = JSON.parse(extractJsonText(rawText));
    const validated = aiNlBookingGeminiOutputSchema.safeParse(jsonObj);

    if (!validated.success) {
      return NextResponse.json(
        { error: "AI trả về định dạng đề xuất chưa hợp lệ. Vui lòng thử diễn đạt ngắn gọn hơn." },
        { status: 502 },
      );
    }

    // Verify-on-Propose: đối chiếu courtId thật trên Neon, lọc khung quá giờ và tính lại chính xác giá động 3 khung
    const proposalCourtIds = Array.from(new Set(validated.data.proposals.map((p) => p.courtId)));
    const dbCourts = await prisma.court.findMany({
      where: { id: { in: proposalCourtIds }, status: "ACTIVE" },
      select: {
        id: true,
        name: true,
        sportType: true,
        pricePerHour: true,
        peakPricePerHour: true,
        weekendPricePerHour: true,
        peakStartTime: true,
      },
    });
    const courtMap = new Map(dbCourts.map((c) => [c.id, c]));
    const vnNow = getVietnamNowInfo();

    const verifiedProposals: AiNlBookingProposal[] = [];
    for (const p of validated.data.proposals) {
      const court = courtMap.get(p.courtId);
      if (!court) continue;
      if (p.endTime <= p.startTime) continue;
      if (isPastSlotForDate(p.bookingDate, p.startTime, vnNow.todayStr, vnNow.currentMinutes)) {
        continue;
      }

      const calc = calculateDynamicCourtPrice(p.bookingDate, p.startTime, p.endTime, court);
      verifiedProposals.push({
        ...p,
        rank: verifiedProposals.length + 1,
        courtName: court.name,
        sportType: court.sportType,
        totalPriceVnd: calc.totalPriceVnd,
        pricingLabel: calc.summaryLabel,
      });
    }

    return NextResponse.json(
      {
        skillUsed: {
          id: skill.id,
          name: skill.name,
          filePath: skill.filePath,
        },
        modelUsed: finalModelUsed,
        toolsCalled,
        requiresUserConfirmation: true,
        status: verifiedProposals.length > 0 ? "SUCCESS" : "NO_SLOT_FOUND",
        summary: validated.data.summary,
        proposals: verifiedProposals,
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    console.error("[POST /api/ai/nl-booking] Lỗi trợ lý đặt sân AI:", error);
    const statusCode = extractGeminiErrorStatus(error);
    return NextResponse.json(
      {
        error:
          statusCode === 503 || statusCode === 429
            ? "Trợ lý AI đang bận tạm thời. Bạn có thể chọn trực tiếp trên sơ đồ 8 sân bên dưới."
            : "Không thể phân tích yêu cầu tìm sân lúc này. Vui lòng thử lại.",
      },
      { status: statusCode === 503 || statusCode === 429 ? 503 : 500 },
    );
  }
}
