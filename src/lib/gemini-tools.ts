import { type FunctionDeclaration, Type } from "@google/genai";
import { BookingStatus, CourtStatus, MatchRequestStatus, Prisma } from "@prisma/client";
import { ACTIVE_OCCUPYING_STATUSES } from "@/lib/booking-holds";
import { calculateDynamicCourtPrice } from "@/lib/pricing";
import { prisma } from "@/lib/prisma";
import {
  queryFreeCourtsArgsSchema,
  queryMatchRequestsArgsSchema,
  type ToolCallTrace,
} from "@/schemas/matchmaking.schema";

/**
 * Chuyển đổi chuỗi giờ "HH:mm" sang tổng số phút trong ngày để so sánh khoảng lệch giờ.
 */
function timeToMinutes(time: string): number {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/**
 * Định dạng đối tượng Date từ cột @db.Date của PostgreSQL sang "YYYY-MM-DD".
 */
function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Lấy ngày hiện tại theo múi giờ Việt Nam (Asia/Ho_Chi_Minh, UTC+7) ở dạng "YYYY-MM-DD".
 */
export function getTodayVietnamDateString(): string {
  const vnMs = Date.now() + 7 * 60 * 60 * 1000;
  const vnDate = new Date(vnMs);
  const yyyy = vnDate.getUTCFullYear();
  const mm = String(vnDate.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(vnDate.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Tính tổng tiền sân theo khung giờ HH:mm và đơn giá/giờ.
 */
export function calculateCourtTotalPrice(
  startTime: string,
  endTime: string,
  pricePerHour: number,
): number {
  const diffMinutes = timeToMinutes(endTime) - timeToMinutes(startTime);
  if (diffMinutes <= 0) {
    return 0;
  }
  return Math.round((diffMinutes / 60) * pricePerHour);
}

export interface MatchRequestToolRecord {
  matchRequestId: string;
  bookingId: string;
  sportType: "BADMINTON" | "PICKLEBALL";
  preferredDate: string;
  startTime: string;
  endTime: string;
  district: string;
  levelMin: number;
  levelMax: number;
  currentPlayers: number;
  maxPlayers: number;
  slotsRemaining: number;
  feePerPlayerVnd: number;
  note: string | null;
  registeredUserIds: string[];
  creator: {
    userId: string;
    fullName: string;
    skillLevel: number;
    reliabilityScore: number;
    preferredDistrict: string | null;
  };
  court: {
    courtId: string;
    courtName: string;
    address: string;
    district: string;
    pricePerHourVnd: number;
    totalPriceVnd: number;
    feePerPlayerVnd: number;
    isIndoor: boolean;
  };
}

export interface FreeCourtToolRecord {
  courtId: string;
  courtName: string;
  sportType: "BADMINTON" | "PICKLEBALL";
  address: string;
  district: string;
  date: string;
  startTime: string;
  endTime: string;
  openTime: string;
  closeTime: string;
  isIndoor: boolean;
  pricePerHourVnd: number;
  totalPriceVnd: number;
  feePerPlayerVnd: number;
}

/**
 * Tool 1 (READ-ONLY): Truy vấn danh sách kèo tuyển vãng lai (MatchRequest) đang OPEN trên Neon.
 * Mỗi kèo đều gắn trực tiếp với 1 Booking CONFIRMED kèm mức phí, trình độ và danh sách người đã tham gia.
 */
export async function queryMatchRequests(rawArgs: unknown): Promise<{
  matches: MatchRequestToolRecord[];
  totalFound: number;
}> {
  const parsed = queryMatchRequestsArgsSchema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    throw new Error(
      `Tham số queryMatchRequests không hợp lệ: ${parsed.error.issues
        .map((issue) => issue.message)
        .join("; ")}`,
    );
  }

  const { sportType, date, startTime, endTime, district, userSkill, skillMin, skillMax } =
    parsed.data;

  const whereClause: Prisma.MatchRequestWhereInput = {
    status: MatchRequestStatus.OPEN,
    booking: {
      status: BookingStatus.CONFIRMED,
    },
  };

  if (sportType) {
    whereClause.sportType = sportType;
  }

  if (date) {
    whereClause.preferredDate = new Date(`${date}T00:00:00.000Z`);
  } else {
    const todayStr = getTodayVietnamDateString();
    whereClause.preferredDate = {
      gte: new Date(`${todayStr}T00:00:00.000Z`),
    };
  }

  if (district && district.length > 0) {
    whereClause.district = {
      contains: district,
      mode: "insensitive",
    };
  }

  // Lọc kèo có khoảng trình độ không lệch quá 1.0 so với trình độ người chơi
  const effectiveMin =
    skillMin ??
    (userSkill !== undefined ? Math.max(1.0, Number((userSkill - 1.0).toFixed(1))) : undefined);
  const effectiveMax =
    skillMax ??
    (userSkill !== undefined ? Math.min(5.0, Number((userSkill + 1.0).toFixed(1))) : undefined);

  if (effectiveMin !== undefined) {
    whereClause.levelMax = { gte: effectiveMin };
  }
  if (effectiveMax !== undefined) {
    whereClause.levelMin = { lte: effectiveMax };
  }

  const rows = await prisma.matchRequest.findMany({
    where: whereClause,
    orderBy: [{ preferredDate: "asc" }, { startTime: "asc" }],
    take: 20,
    select: {
      id: true,
      bookingId: true,
      sportType: true,
      preferredDate: true,
      startTime: true,
      endTime: true,
      district: true,
      levelMin: true,
      levelMax: true,
      currentPlayers: true,
      maxPlayers: true,
      feePerPlayer: true,
      note: true,
      creator: {
        select: {
          id: true,
          fullName: true,
          skillLevel: true,
          reliabilityScore: true,
          preferredDistrict: true,
        },
      },
      participants: {
        select: {
          userId: true,
        },
      },
      booking: {
        select: {
          id: true,
          status: true,
          totalPrice: true,
          court: {
            select: {
              id: true,
              name: true,
              address: true,
              district: true,
              pricePerHour: true,
              isIndoor: true,
            },
          },
        },
      },
    },
  });

  // Lọc thêm kèo còn chỗ trống và khớp khung giờ nới lỏng ±90 phút nếu có truyền giờ
  const filteredRows = rows.filter((row) => {
    if (row.currentPlayers >= row.maxPlayers) {
      return false;
    }
    if (startTime && endTime) {
      const reqStart = timeToMinutes(startTime);
      const reqEnd = timeToMinutes(endTime);
      const rowStart = timeToMinutes(row.startTime);
      const rowEnd = timeToMinutes(row.endTime);
      const startDiff = Math.abs(rowStart - reqStart);
      const hasOverlap = rowStart < reqEnd && rowEnd > reqStart;
      return hasOverlap || startDiff <= 90;
    }
    return true;
  });

  const matches: MatchRequestToolRecord[] = filteredRows.map((row) => ({
    matchRequestId: row.id,
    bookingId: row.bookingId,
    sportType: row.sportType,
    preferredDate: formatDateOnly(row.preferredDate),
    startTime: row.startTime,
    endTime: row.endTime,
    district: row.district,
    levelMin: Number(row.levelMin),
    levelMax: Number(row.levelMax),
    currentPlayers: row.currentPlayers,
    maxPlayers: row.maxPlayers,
    slotsRemaining: Math.max(0, row.maxPlayers - row.currentPlayers),
    feePerPlayerVnd: row.feePerPlayer,
    note: row.note,
    registeredUserIds: row.participants.map((p) => p.userId),
    creator: {
      userId: row.creator.id,
      fullName: row.creator.fullName,
      skillLevel: Number(row.creator.skillLevel),
      reliabilityScore: row.creator.reliabilityScore,
      preferredDistrict: row.creator.preferredDistrict,
    },
    court: {
      courtId: row.booking.court.id,
      courtName: row.booking.court.name,
      address: row.booking.court.address,
      district: row.booking.court.district,
      pricePerHourVnd: row.booking.court.pricePerHour,
      totalPriceVnd: row.booking.totalPrice,
      feePerPlayerVnd: row.feePerPlayer,
      isIndoor: row.booking.court.isIndoor,
    },
  }));

  return {
    matches,
    totalFound: matches.length,
  };
}

/**
 * Tool 2 (READ-ONLY): Tìm danh sách sân thể thao thực tế còn trống lịch trên Neon bằng Prisma.
 * Kiểm tra giờ mở cửa/đóng cửa và loại bỏ sân bị trùng với các Booking đã CONFIRMED.
 */
export async function queryFreeCourts(rawArgs: unknown): Promise<{
  courts: FreeCourtToolRecord[];
  totalFound: number;
}> {
  const parsed = queryFreeCourtsArgsSchema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    throw new Error(
      `Tham số queryFreeCourts không hợp lệ: ${parsed.error.issues
        .map((issue) => issue.message)
        .join("; ")}`,
    );
  }

  const { sportType, date, startTime, endTime, district, maxPricePerHour, isIndoor } =
    parsed.data;

  if (endTime <= startTime) {
    throw new Error("Giờ kết thúc phải lớn hơn giờ bắt đầu khi kiểm tra sân trống.");
  }

  const targetDate = new Date(`${date}T00:00:00.000Z`);

  const whereClause: Prisma.CourtWhereInput = {
    status: CourtStatus.ACTIVE,
    openTime: { lte: startTime },
    closeTime: { gte: endTime },
  };

  if (sportType) {
    whereClause.sportType = sportType;
  }
  if (district && district.length > 0) {
    whereClause.district = {
      contains: district,
      mode: "insensitive",
    };
  }
  if (maxPricePerHour !== undefined) {
    whereClause.pricePerHour = { lte: maxPricePerHour };
  }
  if (isIndoor !== undefined) {
    whereClause.isIndoor = isIndoor;
  }

  const candidateCourts = await prisma.court.findMany({
    where: whereClause,
    orderBy: { pricePerHour: "asc" },
    select: {
      id: true,
      name: true,
      sportType: true,
      address: true,
      district: true,
      pricePerHour: true,
      peakPricePerHour: true,
      weekendPricePerHour: true,
      peakStartTime: true,
      openTime: true,
      closeTime: true,
      isIndoor: true,
      bookings: {
        where: {
          bookingDate: targetDate,
          status: { in: ACTIVE_OCCUPYING_STATUSES },
          startTime: { lt: endTime },
          endTime: { gt: startTime },
        },
        select: { id: true },
      },
    },
  });

  const freeCourts: FreeCourtToolRecord[] = candidateCourts
    .filter((court) => court.bookings.length === 0)
    .map((court) => {
      const totalPriceVnd = calculateDynamicCourtPrice(
        date,
        startTime,
        endTime,
        court,
      ).totalPriceVnd;
      return {
        courtId: court.id,
        courtName: court.name,
        sportType: court.sportType,
        address: court.address,
        district: court.district,
        date,
        startTime,
        endTime,
        openTime: court.openTime,
        closeTime: court.closeTime,
        isIndoor: court.isIndoor,
        pricePerHourVnd: court.pricePerHour,
        totalPriceVnd,
        feePerPlayerVnd: Math.round(totalPriceVnd / 4),
      };
    });

  return {
    courts: freeCourts,
    totalFound: freeCourts.length,
  };
}

/**
 * Khai báo Function Declarations chuẩn cho @google/genai SDK (chỉ gồm các tool READ-ONLY).
 */
export const matchmakingToolDeclarations: FunctionDeclaration[] = [
  {
    name: "queryMatchRequests",
    description:
      "Truy vấn danh sách các kèo tuyển vãng lai (MatchRequest) đang ở trạng thái OPEN gắn trực tiếp với Booking đã đặt trên Neon, có thể lọc theo môn, ngày, khung giờ, khu vực và trình độ.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        sportType: {
          type: Type.STRING,
          enum: ["BADMINTON", "PICKLEBALL"],
          description: "Môn thể thao cần tìm kèo: BADMINTON (Cầu lông) hoặc PICKLEBALL.",
        },
        date: {
          type: Type.STRING,
          description: "Ngày chơi mong muốn theo định dạng YYYY-MM-DD (tùy chọn).",
        },
        startTime: {
          type: Type.STRING,
          description: "Giờ bắt đầu mong muốn theo định dạng HH:mm (24h, tùy chọn).",
        },
        endTime: {
          type: Type.STRING,
          description: "Giờ kết thúc mong muốn theo định dạng HH:mm (24h, tùy chọn).",
        },
        district: {
          type: Type.STRING,
          description: "Quận/huyện mong muốn (VD: 'Cầu Giấy', tùy chọn).",
        },
        userSkill: {
          type: Type.NUMBER,
          description: "Trình độ hiện tại của người tìm vãng lai (thang 1.0 đến 5.0).",
        },
        skillMin: {
          type: Type.NUMBER,
          description: "Trình độ tối thiểu cần lọc (thang 1.0 đến 5.0, tùy chọn).",
        },
        skillMax: {
          type: Type.NUMBER,
          description: "Trình độ tối đa cần lọc (thang 1.0 đến 5.0, tùy chọn).",
        },
      },
    },
  },
  {
    name: "queryFreeCourts",
    description:
      "Kiểm tra danh sách toàn bộ 8 sân (Sân 1 - Sân 8: 4 Cầu lông + 4 Pickleball) đang hoạt động và còn trống lịch hoàn toàn trong ngày/khung giờ yêu cầu.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        sportType: {
          type: Type.STRING,
          enum: ["BADMINTON", "PICKLEBALL"],
          description: "Môn thể thao của sân: BADMINTON hoặc PICKLEBALL.",
        },
        date: {
          type: Type.STRING,
          description: "Ngày cần kiểm tra sân trống, định dạng YYYY-MM-DD (bắt buộc).",
        },
        startTime: {
          type: Type.STRING,
          description: "Giờ bắt đầu, định dạng HH:mm (bắt buộc).",
        },
        endTime: {
          type: Type.STRING,
          description: "Giờ kết thúc, định dạng HH:mm (bắt buộc, lớn hơn startTime).",
        },
        district: {
          type: Type.STRING,
          description: "Quận/huyện muốn tìm sân (tùy chọn).",
        },
        maxPricePerHour: {
          type: Type.INTEGER,
          description: "Mức giá tối đa mỗi giờ tính bằng VNĐ (tùy chọn).",
        },
        isIndoor: {
          type: Type.BOOLEAN,
          description: "Lọc sân trong nhà (true) hoặc ngoài trời (false, tùy chọn).",
        },
      },
      required: ["date", "startTime", "endTime"],
    },
  },
];

/**
 * Điều phối thực thi Function Call từ Gemini trên dữ liệu thật của Neon (READ-ONLY).
 */
export async function executeMatchmakingTool(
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

  if (toolName === "queryMatchRequests") {
    const result = await queryMatchRequests(safeArgs);
    return {
      responsePayload: result,
      trace: {
        toolName,
        args: safeArgs,
        resultCount: result.totalFound,
        summary: `Tìm thấy ${result.totalFound} kèo tuyển vãng lai đang mở trên Neon.`,
      },
    };
  }

  if (toolName === "queryFreeCourts") {
    const result = await queryFreeCourts(safeArgs);
    return {
      responsePayload: result,
      trace: {
        toolName,
        args: safeArgs,
        resultCount: result.totalFound,
        summary: `Tìm thấy ${result.totalFound} sân còn trống lịch trong khung giờ yêu cầu.`,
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
