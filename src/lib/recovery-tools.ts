import { type FunctionDeclaration, Type } from "@google/genai";
import {
  MatchRequestStatus,
  PreferredSport,
  Prisma,
  UserRole,
} from "@prisma/client";
import { ACTIVE_OCCUPYING_STATUSES } from "@/lib/booking-holds";
import { prisma } from "@/lib/prisma";
import {
  queryReplacementCandidatesArgsSchema,
  querySameDayOpenMatchesArgsSchema,
} from "@/schemas/cancellation.schema";
import type { ToolCallTrace } from "@/schemas/matchmaking.schema";

export const SUDDEN_CANCELLATION_THRESHOLD_HOURS = 6;
export const SUDDEN_BOOKING_CANCEL_PENALTY = 10;
export const SUDDEN_MATCH_WITHDRAW_PENALTY = 8;

/**
 * Kiểm tra xem thao tác hủy có nằm trong ngưỡng hủy đột xuất (< 6 tiếng trước giờ bắt đầu theo múi giờ Việt Nam UTC+7) hay không.
 */
export function evaluateSuddenCancellation(
  dateStr: string,
  startTime: string,
  now: Date = new Date(),
): { isSuddenByClock: boolean; hoursUntilStart: number } {
  const startDateTime = new Date(`${dateStr}T${startTime}:00+07:00`);
  const diffHours = (startDateTime.getTime() - now.getTime()) / (1000 * 60 * 60);
  const roundedHours = Number(diffHours.toFixed(2));
  return {
    isSuddenByClock: diffHours > 0 && diffHours < SUDDEN_CANCELLATION_THRESHOLD_HOURS,
    hoursUntilStart: roundedHours,
  };
}

export interface ReplacementCandidateRecord {
  userId: string;
  fullName: string;
  phone: string | null;
  skillLevel: number;
  preferredSport: "BADMINTON" | "PICKLEBALL" | "BOTH";
  preferredDistrict: string | null;
  reliabilityScore: number;
  matchesDistrict: boolean;
}

/**
 * Tool 1 (READ-ONLY): Tìm danh sách người chơi (PLAYER) đang rảnh hoàn toàn trong khung giờ bị hủy,
 * hợp môn thể thao, hợp trình độ (nếu có) và không bị trùng lịch Booking hay MatchParticipant nào trên Neon.
 */
export async function queryReplacementCandidates(rawArgs: unknown): Promise<{
  candidates: ReplacementCandidateRecord[];
  totalFound: number;
}> {
  const parsed = queryReplacementCandidatesArgsSchema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    throw new Error(
      `Tham số queryReplacementCandidates không hợp lệ: ${parsed.error.issues
        .map((issue) => issue.message)
        .join("; ")}`,
    );
  }

  const {
    sportType,
    date,
    startTime,
    endTime,
    district,
    levelMin,
    levelMax,
    excludeUserIds,
  } = parsed.data;

  const targetDate = new Date(`${date}T00:00:00.000Z`);

  // 1. Xác định tất cả các userId đã bận (có Booking đang chiếm sân hoặc đã tham gia kèo khác trùng khung giờ)
  const [busyBookings, busyParticipants] = await Promise.all([
    prisma.booking.findMany({
      where: {
        bookingDate: targetDate,
        status: { in: ACTIVE_OCCUPYING_STATUSES },
        startTime: { lt: endTime },
        endTime: { gt: startTime },
      },
      select: { userId: true },
    }),
    prisma.matchParticipant.findMany({
      where: {
        matchRequest: {
          preferredDate: targetDate,
          status: { in: [MatchRequestStatus.OPEN, MatchRequestStatus.MATCHED] },
          startTime: { lt: endTime },
          endTime: { gt: startTime },
        },
      },
      select: { userId: true },
    }),
  ]);

  const excludedSet = new Set<string>([
    ...(excludeUserIds ?? []),
    ...busyBookings.map((b) => b.userId),
    ...busyParticipants.map((p) => p.userId),
  ]);

  const matchingSports: PreferredSport[] =
    sportType === "PICKLEBALL"
      ? [PreferredSport.PICKLEBALL, PreferredSport.BOTH]
      : [PreferredSport.BADMINTON, PreferredSport.BOTH];

  const whereClause: Prisma.UserWhereInput = {
    role: UserRole.PLAYER,
    isBlocked: false,
    preferredSport: { in: matchingSports },
    id: { notIn: Array.from(excludedSet) },
  };

  if (district && district.length > 0) {
    whereClause.preferredDistrict = {
      contains: district,
      mode: "insensitive",
    };
  }

  // Cho phép biên độ trình độ ±1.0 so với khoảng mục tiêu để AI chấm điểm và loại dần
  if (levelMin !== undefined || levelMax !== undefined) {
    const minBound =
      levelMin !== undefined ? Math.max(1.0, Number((levelMin - 1.0).toFixed(1))) : 1.0;
    const maxBound =
      levelMax !== undefined ? Math.min(5.0, Number((levelMax + 1.0).toFixed(1))) : 5.0;
    whereClause.skillLevel = {
      gte: minBound,
      lte: maxBound,
    };
  }

  const users = await prisma.user.findMany({
    where: whereClause,
    orderBy: [{ reliabilityScore: "desc" }, { fullName: "asc" }],
    take: 15,
    select: {
      id: true,
      fullName: true,
      phone: true,
      skillLevel: true,
      preferredSport: true,
      preferredDistrict: true,
      reliabilityScore: true,
    },
  });

  const normalizedDistrict = district?.toLowerCase().trim() ?? "";

  const candidates: ReplacementCandidateRecord[] = users.map((u) => ({
    userId: u.id,
    fullName: u.fullName,
    phone: u.phone,
    skillLevel: Number(u.skillLevel),
    preferredSport: u.preferredSport,
    preferredDistrict: u.preferredDistrict,
    reliabilityScore: u.reliabilityScore,
    matchesDistrict:
      normalizedDistrict.length > 0 &&
      (u.preferredDistrict?.toLowerCase().includes(normalizedDistrict) ?? false),
  }));

  return {
    candidates,
    totalFound: candidates.length,
  };
}

/**
 * Tool 2 (READ-ONLY): Tra cứu các kèo vãng lai đang mở cùng ngày để AI nắm thêm ngữ cảnh thị trường sân.
 */
export async function querySameDayOpenMatches(rawArgs: unknown): Promise<{
  openMatches: Array<{
    matchRequestId: string;
    courtName: string;
    sportType: "BADMINTON" | "PICKLEBALL";
    startTime: string;
    endTime: string;
    currentPlayers: number;
    maxPlayers: number;
    feePerPlayerVnd: number;
    levelMin: number;
    levelMax: number;
  }>;
  totalFound: number;
}> {
  const parsed = querySameDayOpenMatchesArgsSchema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    throw new Error(
      `Tham số querySameDayOpenMatches không hợp lệ: ${parsed.error.issues
        .map((issue) => issue.message)
        .join("; ")}`,
    );
  }

  const { sportType, date } = parsed.data;
  const targetDate = new Date(`${date}T00:00:00.000Z`);

  const rows = await prisma.matchRequest.findMany({
    where: {
      preferredDate: targetDate,
      status: MatchRequestStatus.OPEN,
      ...(sportType ? { sportType } : {}),
    },
    orderBy: { startTime: "asc" },
    take: 10,
    select: {
      id: true,
      sportType: true,
      startTime: true,
      endTime: true,
      currentPlayers: true,
      maxPlayers: true,
      feePerPlayer: true,
      levelMin: true,
      levelMax: true,
      booking: {
        select: {
          court: {
            select: { name: true },
          },
        },
      },
    },
  });

  const openMatches = rows.map((row) => ({
    matchRequestId: row.id,
    courtName: row.booking.court.name,
    sportType: row.sportType,
    startTime: row.startTime,
    endTime: row.endTime,
    currentPlayers: row.currentPlayers,
    maxPlayers: row.maxPlayers,
    feePerPlayerVnd: row.feePerPlayer,
    levelMin: Number(row.levelMin),
    levelMax: Number(row.levelMax),
  }));

  return {
    openMatches,
    totalFound: openMatches.length,
  };
}

/**
 * Khai báo Function Declarations chuẩn cho @google/genai SDK (READ-ONLY) của Luồng AI #2.
 */
export const recoveryToolDeclarations: FunctionDeclaration[] = [
  {
    name: "queryReplacementCandidates",
    description:
      "Tìm danh sách người chơi (PLAYER) đang hoàn toàn trống lịch trong ngày & khung giờ vừa bị hủy, hợp môn thể thao và trình độ, sẵn sàng nhận lại suất sân trống hoặc thế chỗ vãng lai.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        sportType: {
          type: Type.STRING,
          enum: ["BADMINTON", "PICKLEBALL"],
          description: "Môn thể thao của sân/kèo vừa bị hủy.",
        },
        date: {
          type: Type.STRING,
          description: "Ngày bị hủy theo định dạng YYYY-MM-DD (bắt buộc).",
        },
        startTime: {
          type: Type.STRING,
          description: "Giờ bắt đầu theo định dạng HH:mm (bắt buộc).",
        },
        endTime: {
          type: Type.STRING,
          description: "Giờ kết thúc theo định dạng HH:mm (bắt buộc).",
        },
        district: {
          type: Type.STRING,
          description: "Quận/huyện của sân (tùy chọn; có thể bỏ trống nếu cần mở rộng phạm vi).",
        },
        levelMin: {
          type: Type.NUMBER,
          description: "Trình độ tối thiểu của kèo cần tìm người thế chỗ (tùy chọn).",
        },
        levelMax: {
          type: Type.NUMBER,
          description: "Trình độ tối đa của kèo cần tìm người thế chỗ (tùy chọn).",
        },
        excludeUserIds: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Danh sách userId cần loại trừ (người vừa hủy, chủ kèo, người đã tham gia).",
        },
      },
      required: ["sportType", "date", "startTime", "endTime"],
    },
  },
  {
    name: "querySameDayOpenMatches",
    description:
      "Tra cứu danh sách các kèo vãng lai đang mở (OPEN) khác trong cùng ngày trên Neon để tham khảo bối cảnh lịch sân.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        sportType: {
          type: Type.STRING,
          enum: ["BADMINTON", "PICKLEBALL"],
          description: "Môn thể thao cần lọc (tùy chọn).",
        },
        date: {
          type: Type.STRING,
          description: "Ngày cần tra cứu định dạng YYYY-MM-DD (bắt buộc).",
        },
      },
      required: ["date"],
    },
  },
];

/**
 * Thực thi các tool READ-ONLY cho Luồng AI #2 (Xử lý hủy kèo đột xuất).
 */
export async function executeRecoveryTool(
  toolName: string,
  rawArgs: unknown,
): Promise<{
  responsePayload: Record<string, unknown>;
  trace: ToolCallTrace;
}> {
  const safeArgs =
    typeof rawArgs === "object" && rawArgs !== null
      ? (rawArgs as Record<string, unknown>)
      : {};

  if (toolName === "queryReplacementCandidates") {
    const result = await queryReplacementCandidates(safeArgs);
    return {
      responsePayload: result,
      trace: {
        toolName,
        args: safeArgs,
        resultCount: result.totalFound,
        summary: `Tìm thấy ${result.totalFound} ứng viên đang rảnh hoàn toàn và hợp môn trên Neon.`,
      },
    };
  }

  if (toolName === "querySameDayOpenMatches") {
    const result = await querySameDayOpenMatches(safeArgs);
    return {
      responsePayload: result,
      trace: {
        toolName,
        args: safeArgs,
        resultCount: result.totalFound,
        summary: `Có ${result.totalFound} kèo vãng lai khác đang mở trong cùng ngày.`,
      },
    };
  }

  return {
    responsePayload: {
      error: `Công cụ "${toolName}" không tồn tại hoặc không được phép gọi.`,
    },
    trace: {
      toolName,
      args: safeArgs,
      resultCount: 0,
      summary: `Từ chối công cụ không hợp lệ: ${toolName}`,
    },
  };
}
