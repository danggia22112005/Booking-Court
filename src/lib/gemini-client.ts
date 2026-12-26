import {
  type GenerateContentConfig,
  type GenerateContentParameters,
  type GenerateContentResponse,
  GoogleGenAI,
} from "@google/genai";
import { z } from "zod";

/**
 * Model mặc định ổn định nhất (khớp với model đã xác minh hoạt động trong /api/health).
 * Có thể ghi đè bằng biến môi trường GEMINI_MODEL trong .env.local.
 */
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

/**
 * Danh sách model dự phòng theo thứ tự ưu tiên độ ổn định & tốc độ.
 * Các model 3.x khả dụng cho tài khoản mới đứng trước, giữ thêm nhóm 2.5 cho tài khoản cũ (nếu có).
 */
export const DEFAULT_FALLBACK_MODELS: readonly string[] = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3.1-flash-lite",
  "gemini-3.6-flash",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
];

// Độ trễ chờ giữa các lần thử lại (1s -> 2s, tối đa 2 lần retry cho mỗi model khi gặp 503/429)
const RETRY_DELAYS_MS = [1000, 2000] as const;

const geminiEnvSchema = z.object({
  GEMINI_API_KEY: z
    .string()
    .trim()
    .min(1, "Thiếu biến môi trường GEMINI_API_KEY trong .env.local"),
  GEMINI_MODEL: z.string().trim().min(1).optional(),
});

export interface GeminiFallbackAttempt {
  model: string;
  attempt: number;
  status?: number;
  reason: string;
}

export interface CallGeminiWithFallbackParams {
  contents: GenerateContentParameters["contents"];
  config?: GenerateContentConfig;
  preferredModel?: string;
  fallbackModels?: readonly string[];
  label?: string;
}

export interface CallGeminiWithFallbackResult {
  response: GenerateContentResponse;
  modelUsed: string;
  attempts: GeminiFallbackAttempt[];
}

export class GeminiClientError extends Error {
  readonly status?: number;
  readonly lastModel: string;
  readonly attempts: GeminiFallbackAttempt[];

  constructor(
    message: string,
    options: {
      status?: number;
      lastModel: string;
      attempts: GeminiFallbackAttempt[];
    },
  ) {
    super(message);
    this.name = "GeminiClientError";
    this.status = options.status;
    this.lastModel = options.lastModel;
    this.attempts = options.attempts;
  }
}

/**
 * Trích xuất mã trạng thái HTTP (nếu có) từ lỗi SDK @google/genai.
 */
export function extractGeminiErrorStatus(error: unknown): number | undefined {
  if (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof error.status === "number"
  ) {
    return error.status;
  }
  return undefined;
}

/**
 * Rút gọn thông điệp lỗi gốc để ghi log server gọn gàng, không làm rối console.
 */
function summarizeRawError(error: unknown): string {
  if (error instanceof Error) {
    return error.message.replace(/\s+/g, " ").slice(0, 180);
  }
  return String(error).slice(0, 180);
}

/**
 * Ánh xạ mã lỗi HTTP từ Gemini API sang thông báo tiếng Việt thân thiện cho người dùng.
 */
export function formatGeminiErrorMessage(error: unknown, model: string): string {
  if (error instanceof GeminiClientError) {
    return error.message;
  }

  const status = extractGeminiErrorStatus(error);

  if (status === 401 || status === 403) {
    return "GEMINI_API_KEY không hợp lệ hoặc chưa được cấp quyền truy cập Gemini API.";
  }
  if (status === 404) {
    return `Model "${model}" không còn khả dụng cho tài khoản này. Vui lòng kiểm tra cấu hình GEMINI_MODEL.`;
  }
  if (status === 429) {
    return "Các model Gemini hiện đang chạm giới hạn tần suất (429). Vui lòng thử lại sau ít phút.";
  }
  if (status === 503) {
    return "Các model Gemini hiện đều đang quá tải tạm thời (503). Vui lòng thử lại sau vài giây.";
  }
  return "Hệ thống AI Gemini đang gặp sự cố kết nối tạm thời. Vui lòng thử lại sau.";
}

/**
 * Đọc và kiểm định biến môi trường Gemini bằng Zod.
 */
export function getValidatedGeminiEnv(): { apiKey: string; primaryModel: string } {
  const parsed = geminiEnvSchema.safeParse({
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_MODEL: process.env.GEMINI_MODEL,
  });

  if (!parsed.success) {
    const message = parsed.error.issues.map((issue) => issue.message).join("; ");
    throw new GeminiClientError(message, {
      status: 500,
      lastModel: DEFAULT_GEMINI_MODEL,
      attempts: [],
    });
  }

  return {
    apiKey: parsed.data.GEMINI_API_KEY,
    primaryModel: parsed.data.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL,
  };
}

/**
 * Tạo danh sách model thử nghiệm đã loại bỏ phần tử trùng lặp và rỗng.
 */
function buildModelChain(
  primaryModel: string,
  preferredModel?: string,
  customFallbacks?: readonly string[],
): string[] {
  const rawList = [
    preferredModel,
    primaryModel,
    ...(customFallbacks ?? DEFAULT_FALLBACK_MODELS),
  ];

  const deduplicated: string[] = [];
  for (const item of rawList) {
    const cleaned = item?.trim();
    if (cleaned && !deduplicated.includes(cleaned)) {
      deduplicated.push(cleaned);
    }
  }
  return deduplicated;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Gọi Gemini generateContent với cơ chế chịu lỗi (Resilience):
 * - Gặp 503 (overloaded) hoặc 429 (rate limit): chờ ngắn (1s -> 2s) và thử lại tối đa 2 lần.
 * - Nếu vẫn lỗi sau khi retry (hoặc gặp 404 model không khả dụng): tự động chuyển sang model dự phòng tiếp theo.
 * - Gặp 401/403 (sai API key): dừng ngay lập tức để tránh lãng phí lượt gọi.
 * - Trả về chính xác `modelUsed` đã phản hồi thành công để hiển thị minh bạch trên UI.
 */
export async function callGeminiWithFallback(
  params: CallGeminiWithFallbackParams,
): Promise<CallGeminiWithFallbackResult> {
  const { apiKey, primaryModel } = getValidatedGeminiEnv();
  const modelChain = buildModelChain(
    primaryModel,
    params.preferredModel,
    params.fallbackModels,
  );
  const ai = new GoogleGenAI({ apiKey });
  const tag = params.label ?? "Gemini";

  const attempts: GeminiFallbackAttempt[] = [];
  let lastError: unknown = null;
  let lastModel = modelChain[0] ?? DEFAULT_GEMINI_MODEL;

  for (let modelIndex = 0; modelIndex < modelChain.length; modelIndex++) {
    const currentModel = modelChain[modelIndex];
    if (!currentModel) {
      continue;
    }
    lastModel = currentModel;
    const nextModel = modelChain[modelIndex + 1];

    // Tối đa 1 lần gọi đầu + 2 lần retry = 3 lượt thử cho mỗi model khi gặp 503/429
    const maxAttempts = 1 + RETRY_DELAYS_MS.length;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model: currentModel,
          contents: params.contents,
          config: params.config,
        });

        if (modelIndex > 0 || attempt > 1) {
          console.info(
            `[${tag}] Thành công với model "${currentModel}" (lần thử ${attempt}/${maxAttempts}).`,
          );
        }

        return {
          response,
          modelUsed: currentModel,
          attempts,
        };
      } catch (error: unknown) {
        lastError = error;
        const status = extractGeminiErrorStatus(error);
        const rawReason = summarizeRawError(error);

        attempts.push({
          model: currentModel,
          attempt,
          status,
          reason: rawReason,
        });

        // Lỗi xác thực API key: dừng ngay, không retry hay fallback
        if (status === 401 || status === 403) {
          console.error(
            `[${tag}] Lỗi xác thực (${status}) trên "${currentModel}": ${rawReason}`,
          );
          throw new GeminiClientError(formatGeminiErrorMessage(error, currentModel), {
            status,
            lastModel: currentModel,
            attempts,
          });
        }

        const isTransient = status === 503 || status === 429;
        const delayMs = RETRY_DELAYS_MS[attempt - 1];

        if (isTransient && delayMs !== undefined) {
          console.warn(
            `[${tag}] Model "${currentModel}" lỗi ${status} (lần ${attempt}/${maxAttempts}). Chờ ${delayMs}ms rồi thử lại... Chi tiết: ${rawReason}`,
          );
          await sleep(delayMs);
          continue;
        }

        // Hết lượt retry cho 503/429 hoặc gặp 404/lỗi model -> chuyển sang model dự phòng tiếp theo
        if (nextModel && (isTransient || status === 404)) {
          console.warn(
            `[${tag}] Model "${currentModel}" thất bại (${status ?? "unknown"}) -> chuyển dự phòng sang "${nextModel}". Chi tiết: ${rawReason}`,
          );
          break;
        }

        // Lỗi không thuộc diện retry/fallback (VD: 400 Bad Request) hoặc đã hết danh sách dự phòng
        console.error(
          `[${tag}] Dừng gọi Gemini trên "${currentModel}" (${status ?? "unknown"}): ${rawReason}`,
        );
        throw new GeminiClientError(formatGeminiErrorMessage(error, currentModel), {
          status,
          lastModel: currentModel,
          attempts,
        });
      }
    }
  }

  throw new GeminiClientError(formatGeminiErrorMessage(lastError, lastModel), {
    status: extractGeminiErrorStatus(lastError),
    lastModel,
    attempts,
  });
}
