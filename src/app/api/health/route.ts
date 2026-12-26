import { connection, NextResponse } from "next/server";
import {
  callGeminiWithFallback,
  DEFAULT_GEMINI_MODEL,
  formatGeminiErrorMessage,
  GeminiClientError,
} from "@/lib/gemini-client";
import { prisma } from "@/lib/prisma";

const HEALTH_PROMPT = "Chào SmartCourt";

interface DatabaseHealth {
  status: "ok" | "error";
  userCount?: number;
  courtCount?: number;
  message: string;
}

interface GeminiHealth {
  status: "ok" | "error";
  model: string;
  reply?: string;
  message: string;
}

interface HealthCheckResponse {
  status: "ok" | "degraded";
  checkedAt: string;
  database: DatabaseHealth;
  gemini: GeminiHealth;
}

/**
 * Kiểm tra kết nối PostgreSQL (Neon) bằng cách đếm số lượng User và Court.
 */
async function checkDatabaseHealth(): Promise<DatabaseHealth> {
  try {
    const [userCount, courtCount] = await Promise.all([
      prisma.user.count(),
      prisma.court.count(),
    ]);

    return {
      status: "ok",
      userCount,
      courtCount,
      message: "Kết nối PostgreSQL (Neon) thành công.",
    };
  } catch (error: unknown) {
    console.error("[HealthCheck][Database] Lỗi truy vấn Neon:", error);
    return {
      status: "error",
      message: "Không thể kết nối hoặc truy vấn PostgreSQL (Neon).",
    };
  }
}

/**
 * Kiểm tra GEMINI_API_KEY qua helper chịu lỗi (retry + fallback) với câu lệnh ngắn "Chào SmartCourt".
 */
async function checkGeminiHealth(): Promise<GeminiHealth> {
  try {
    const { response, modelUsed } = await callGeminiWithFallback({
      contents: HEALTH_PROMPT,
      label: "HealthCheck",
    });

    const reply = response.text?.trim();
    if (!reply) {
      return {
        status: "error",
        model: modelUsed,
        message: "Gemini phản hồi rỗng, vui lòng kiểm tra lại cấu hình model.",
      };
    }

    return {
      status: "ok",
      model: modelUsed,
      reply,
      message: "Kết nối Gemini API thành công.",
    };
  } catch (error: unknown) {
    const failedModel =
      error instanceof GeminiClientError ? error.lastModel : DEFAULT_GEMINI_MODEL;

    return {
      status: "error",
      model: failedModel,
      message: formatGeminiErrorMessage(error, failedModel),
    };
  }
}

/**
 * GET /api/health
 * Kiểm tra đồng thời kết nối Neon PostgreSQL và Gemini API theo thời gian thực.
 */
export async function GET(): Promise<NextResponse<HealthCheckResponse>> {
  // Đảm bảo route luôn chạy động theo từng request khi Next.js 16 bật Cache Components
  await connection();

  const [database, gemini] = await Promise.all([
    checkDatabaseHealth(),
    checkGeminiHealth(),
  ]);

  const allHealthy = database.status === "ok" && gemini.status === "ok";

  const payload: HealthCheckResponse = {
    status: allHealthy ? "ok" : "degraded",
    checkedAt: new Date().toISOString(),
    database,
    gemini,
  };

  return NextResponse.json(payload, { status: allHealthy ? 200 : 503 });
}
