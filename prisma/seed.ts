import { createHash, randomUUID } from "node:crypto";
import { config } from "dotenv";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  BookingStatus,
  BookingType,
  CourtStatus,
  MatchRequestStatus,
  PreferredSport,
  PrismaClient,
  SportType,
  UserRole,
} from "@prisma/client";
import { z } from "zod";

// Nạp biến môi trường từ .env.local trước, dự phòng .env
config({ path: ".env.local" });
config();

const seedEnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1, "Thiếu biến môi trường DATABASE_URL để chạy seed"),
});

/**
 * Tạo chuỗi băm mật khẩu mẫu phục vụ tài khoản demo (không lưu mật khẩu dạng thô).
 */
function hashDemoPassword(plainText: string): string {
  return `sha256:${createHash("sha256").update(plainText).digest("hex")}`;
}

/**
 * Trả về ngày (UTC 00:00:00) tương ứng ngày hiện tại theo múi giờ Việt Nam (UTC+7) cộng offset.
 */
function getVietnamDateOffset(daysOffset: number): Date {
  const vietnamMs =
    Date.now() + 7 * 60 * 60 * 1000 + daysOffset * 24 * 60 * 60 * 1000;
  const vnDate = new Date(vietnamMs);
  const yyyy = vnDate.getUTCFullYear();
  const mm = String(vnDate.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(vnDate.getUTCDate()).padStart(2, "0");
  return new Date(`${yyyy}-${mm}-${dd}T00:00:00.000Z`);
}

/**
 * Tính tổng tiền sân theo khung giờ HH:mm và đơn giá/giờ.
 */
function calculateTotalPrice(
  startTime: string,
  endTime: string,
  pricePerHour: number,
): number {
  const [startH = 0, startM = 0] = startTime.split(":").map(Number);
  const [endH = 0, endM = 0] = endTime.split(":").map(Number);
  const hours = (endH * 60 + endM - (startH * 60 + startM)) / 60;
  return Math.round(hours * pricePerHour);
}

async function main(): Promise<void> {
  const parsedEnv = seedEnvSchema.safeParse({
    DATABASE_URL: process.env.DATABASE_URL,
  });

  if (!parsedEnv.success) {
    throw new Error(parsedEnv.error.issues.map((i) => i.message).join("; "));
  }

  const adapter = new PrismaPg({
    connectionString: parsedEnv.data.DATABASE_URL,
  });
  const prisma = new PrismaClient({ adapter });

  try {
    console.log("Bắt đầu khởi tạo dữ liệu mẫu mới trên PostgreSQL (Neon)...");

    // Xóa dữ liệu cũ theo đúng thứ tự khóa ngoại để chạy seed lại nhiều lần an toàn
    await prisma.matchParticipant.deleteMany();
    await prisma.matchRequest.deleteMany();
    await prisma.booking.deleteMany();
    await prisma.court.deleteMany();
    await prisma.user.deleteMany();

    const demoPasswordHash = hashDemoPassword("BookingCourt@2026");

    // 1. Tạo tài khoản Chủ cụm sân (COURT_OWNER)
    const owner = await prisma.user.create({
      data: {
        email: "chusan.smartcourt@bookingcourt.vn",
        passwordHash: demoPasswordHash,
        fullName: "Nguyễn Hoàng Minh (Chủ cụm sân SmartCourt)",
        phone: "0904111222",
        role: UserRole.COURT_OWNER,
        preferredSport: PreferredSport.BOTH,
        skillLevel: 3.5,
        preferredDistrict: "Cầu Giấy",
        reliabilityScore: 100,
      },
    });

    // 2. Tạo 15 Người chơi (PLAYER) đa dạng trình độ 1.5 - 4.5 và điểm uy tín khác nhau
    const playersData = [
      {
        email: "an.nguyen@example.vn",
        fullName: "Nguyễn Văn An",
        phone: "0981000001",
        preferredSport: PreferredSport.PICKLEBALL,
        skillLevel: 1.5,
        preferredDistrict: "Cầu Giấy",
        reliabilityScore: 96,
      },
      {
        email: "linh.tran@example.vn",
        fullName: "Trần Khánh Linh",
        phone: "0981000002",
        preferredSport: PreferredSport.BADMINTON,
        skillLevel: 1.8,
        preferredDistrict: "Cầu Giấy",
        reliabilityScore: 92,
      },
      {
        email: "duc.le@example.vn",
        fullName: "Lê Minh Đức",
        phone: "0981000003",
        preferredSport: PreferredSport.BOTH,
        skillLevel: 2.0,
        preferredDistrict: "Đống Đa",
        reliabilityScore: 84,
      },
      {
        email: "huong.pham@example.vn",
        fullName: "Phạm Thị Lan Hương",
        phone: "0981000004",
        preferredSport: PreferredSport.PICKLEBALL,
        skillLevel: 2.3,
        preferredDistrict: "Cầu Giấy",
        reliabilityScore: 98,
      },
      {
        email: "nam.hoang@example.vn",
        fullName: "Hoàng Hải Nam",
        phone: "0981000005",
        preferredSport: PreferredSport.BADMINTON,
        skillLevel: 2.5,
        preferredDistrict: "Cầu Giấy",
        reliabilityScore: 88,
      },
      {
        email: "trang.vu@example.vn",
        fullName: "Vũ Huyền Trang",
        phone: "0981000006",
        preferredSport: PreferredSport.PICKLEBALL,
        skillLevel: 2.8,
        preferredDistrict: "Cầu Giấy",
        reliabilityScore: 95,
      },
      {
        email: "tuan.bui@example.vn",
        fullName: "Bùi Anh Tuấn",
        phone: "0981000007",
        preferredSport: PreferredSport.BOTH,
        skillLevel: 3.0,
        preferredDistrict: "Cầu Giấy",
        reliabilityScore: 100,
      },
      {
        email: "mai.do@example.vn",
        fullName: "Đỗ Ngọc Mai",
        phone: "0981000008",
        preferredSport: PreferredSport.BADMINTON,
        skillLevel: 3.0,
        preferredDistrict: "Thanh Xuân",
        reliabilityScore: 76,
      },
      {
        email: "huy.dang@example.vn",
        fullName: "Đặng Quốc Huy",
        phone: "0981000009",
        preferredSport: PreferredSport.PICKLEBALL,
        skillLevel: 3.2,
        preferredDistrict: "Cầu Giấy",
        reliabilityScore: 94,
      },
      {
        email: "khanh.ngo@example.vn",
        fullName: "Ngô Gia Khánh",
        phone: "0981000010",
        preferredSport: PreferredSport.BADMINTON,
        skillLevel: 3.5,
        preferredDistrict: "Đống Đa",
        reliabilityScore: 91,
      },
      {
        email: "phuong.duong@example.vn",
        fullName: "Dương Thảo Phương",
        phone: "0981000011",
        preferredSport: PreferredSport.PICKLEBALL,
        skillLevel: 3.5,
        preferredDistrict: "Cầu Giấy",
        reliabilityScore: 64, // Uy tín thấp để test cảnh báo AI
      },
      {
        email: "quan.ly@example.vn",
        fullName: "Lý Hồng Quân",
        phone: "0981000012",
        preferredSport: PreferredSport.BOTH,
        skillLevel: 3.8,
        preferredDistrict: "Thanh Xuân",
        reliabilityScore: 89,
      },
      {
        email: "son.trinh@example.vn",
        fullName: "Trịnh Thái Sơn",
        phone: "0981000013",
        preferredSport: PreferredSport.BADMINTON,
        skillLevel: 4.0,
        preferredDistrict: "Cầu Giấy",
        reliabilityScore: 97,
      },
      {
        email: "thanh.dinh@example.vn",
        fullName: "Đinh Công Thành",
        phone: "0981000014",
        preferredSport: PreferredSport.PICKLEBALL,
        skillLevel: 4.2,
        preferredDistrict: "Cầu Giấy",
        reliabilityScore: 68, // Uy tín dưới 70 để test cảnh báo AI
      },
      {
        email: "viet.truong@example.vn",
        fullName: "Trương Quốc Việt",
        phone: "0981000015",
        preferredSport: PreferredSport.BADMINTON,
        skillLevel: 4.5,
        preferredDistrict: "Đống Đa",
        reliabilityScore: 99,
      },
    ];

    const players = await Promise.all(
      playersData.map((player) =>
        prisma.user.create({
          data: {
            ...player,
            passwordHash: demoPasswordHash,
            role: UserRole.PLAYER,
          },
        }),
      ),
    );

    const getPlayer = (index: number) => {
      const player = players[index];
      if (!player) {
        throw new Error(`Thiếu người chơi mẫu tại vị trí ${index}`);
      }
      return player;
    };

    // 3. Tạo đúng 4 sân (Sân 1 - Sân 4) mở cửa 05:00 - 22:00 phục vụ bảng lưới 34 ô x 30 phút
    const courtsData = [
      {
        ownerId: owner.id,
        name: "Sân 1 — Cầu lông Tiêu chuẩn",
        sportType: SportType.BADMINTON,
        address: "SmartCourt Arena, Số 18 Ngõ 68 Dịch Vọng Hậu, Cầu Giấy, Hà Nội",
        district: "Cầu Giấy",
        pricePerHour: 140000,
        openTime: "05:00",
        closeTime: "22:00",
        isIndoor: true,
        status: CourtStatus.ACTIVE,
      },
      {
        ownerId: owner.id,
        name: "Sân 2 — Cầu lông Thảm Yonex",
        sportType: SportType.BADMINTON,
        address: "SmartCourt Arena, Số 18 Ngõ 68 Dịch Vọng Hậu, Cầu Giấy, Hà Nội",
        district: "Cầu Giấy",
        pricePerHour: 160000,
        openTime: "05:00",
        closeTime: "22:00",
        isIndoor: true,
        status: CourtStatus.ACTIVE,
      },
      {
        ownerId: owner.id,
        name: "Sân 3 — Pickleball Trong nhà VIP",
        sportType: SportType.PICKLEBALL,
        address: "SmartCourt Arena, Số 18 Ngõ 68 Dịch Vọng Hậu, Cầu Giấy, Hà Nội",
        district: "Cầu Giấy",
        pricePerHour: 180000,
        openTime: "05:00",
        closeTime: "22:00",
        isIndoor: true,
        status: CourtStatus.ACTIVE,
      },
      {
        ownerId: owner.id,
        name: "Sân 4 — Pickleball Ngoài trời Mái che",
        sportType: SportType.PICKLEBALL,
        address: "SmartCourt Arena, Số 18 Ngõ 68 Dịch Vọng Hậu, Cầu Giấy, Hà Nội",
        district: "Cầu Giấy",
        pricePerHour: 150000,
        openTime: "05:00",
        closeTime: "22:00",
        isIndoor: false,
        status: CourtStatus.ACTIVE,
      },
    ];

    const courts = await Promise.all(
      courtsData.map((court) => prisma.court.create({ data: court })),
    );

    const [court1, court2, court3, court4] = courts;
    if (!court1 || !court2 || !court3 || !court4) {
      throw new Error("Không thể khởi tạo đủ 4 sân (Sân 1 - Sân 4).");
    }

    const day0 = getVietnamDateOffset(0); // Hôm nay
    const day1 = getVietnamDateOffset(1); // Ngày mai
    const day2 = getVietnamDateOffset(2); // Ngày kia

    // 4. Tạo lịch đặt cố định nhiều tuần (RECURRING - 4 tuần liên tiếp) trên Sân 1 khung 06:00-08:00
    const recurringGroupId = randomUUID();
    for (let week = 0; week < 4; week++) {
      await prisma.booking.create({
        data: {
          courtId: court1.id,
          userId: getPlayer(12).id, // Trịnh Thái Sơn đặt cố định sáng sớm
          bookingType: BookingType.RECURRING,
          recurringGroupId,
          bookingDate: getVietnamDateOffset(week * 7),
          startTime: "06:00",
          endTime: "08:00",
          totalPrice: calculateTotalPrice("06:00", "08:00", court1.pricePerHour),
          status: BookingStatus.CONFIRMED,
        },
      });
    }

    // Một vài lịch đặt riêng (không tuyển vãng lai) để lưới /booking có sẵn ô bận thực tế hôm nay & ngày mai
    await prisma.booking.createMany({
      data: [
        {
          courtId: court2.id,
          userId: getPlayer(2).id,
          bookingType: BookingType.SINGLE,
          bookingDate: day0,
          startTime: "16:30",
          endTime: "18:00",
          totalPrice: calculateTotalPrice("16:30", "18:00", court2.pricePerHour),
          status: BookingStatus.CONFIRMED,
        },
        {
          courtId: court3.id,
          userId: getPlayer(6).id,
          bookingType: BookingType.SINGLE,
          bookingDate: day0,
          startTime: "17:00",
          endTime: "19:00",
          totalPrice: calculateTotalPrice("17:00", "19:00", court3.pricePerHour),
          status: BookingStatus.CONFIRMED,
        },
        {
          courtId: court3.id,
          userId: getPlayer(8).id,
          bookingType: BookingType.SINGLE,
          bookingDate: day1,
          startTime: "17:00",
          endTime: "18:30",
          totalPrice: calculateTotalPrice("17:00", "18:30", court3.pricePerHour),
          status: BookingStatus.CONFIRMED,
        },
      ],
    });

    // 5. Tạo 8 lịch đặt sân CÓ MỞ TUYỂN VÃNG LAI (mỗi MatchRequest gắn trực tiếp vào 1 Booking)
    const guestRecruitments = [
      {
        // Kèo 1 (Hôm nay): Sân 3 Pickleball 19:00-21:00, trình 2.6-3.3, uy tín cao
        court: court3,
        creator: getPlayer(5), // Vũ Huyền Trang (2.8, uy tín 95)
        joinedPlayers: [getPlayer(8)], // Đặng Quốc Huy đã tham gia
        bookingDate: day0,
        startTime: "19:00",
        endTime: "21:00",
        currentPlayers: 3,
        maxPlayers: 4,
        feePerPlayer: 90000,
        levelMin: 2.6,
        levelMax: 3.3,
        note: "Đã chốt Sân 3 trong nhà VIP, thiếu đúng 1 bạn đánh đôi vui vẻ, bao bóng thi đấu.",
      },
      {
        // Kèo 2 (Hôm nay): Sân 1 Cầu lông 18:00-20:00, trình 2.3-3.1
        court: court1,
        creator: getPlayer(4), // Hoàng Hải Nam (2.5, uy tín 88)
        joinedPlayers: [getPlayer(7)],
        bookingDate: day0,
        startTime: "18:00",
        endTime: "20:00",
        currentPlayers: 2,
        maxPlayers: 4,
        feePerPlayer: 70000,
        levelMin: 2.3,
        levelMax: 3.1,
        note: "Nhóm văn phòng đánh cầu lông phong trào nhẹ nhàng, đã có cầu Thành Công.",
      },
      {
        // Kèo 3 (Hôm nay): Sân 4 Pickleball 19:30-21:30, trình 1.5-2.4 (người mới chơi)
        court: court4,
        creator: getPlayer(0), // Nguyễn Văn An (1.5, uy tín 96)
        joinedPlayers: [getPlayer(3)],
        bookingDate: day0,
        startTime: "19:30",
        endTime: "21:30",
        currentPlayers: 2,
        maxPlayers: 4,
        feePerPlayer: 75000,
        levelMin: 1.5,
        levelMax: 2.4,
        note: "Nhóm mới tập Pickleball siêu thân thiện, tuyển thêm 2 bạn vãng lai cùng tập dink & giao bóng.",
      },
      {
        // Kèo 4 (Ngày mai): Sân 3 Pickleball 19:00-21:00, trình 2.7-3.4, uy tín cao
        court: court3,
        creator: getPlayer(5), // Vũ Huyền Trang (2.8, uy tín 95)
        joinedPlayers: [getPlayer(8)],
        bookingDate: day1,
        startTime: "19:00",
        endTime: "21:00",
        currentPlayers: 3,
        maxPlayers: 4,
        feePerPlayer: 90000,
        levelMin: 2.7,
        levelMax: 3.4,
        note: "Kèo tối mai Sân 3 trong nhà, thiếu 1 slot đánh đôi cân trình 3.0.",
      },
      {
        // Kèo 5 (Ngày mai): Sân 4 Pickleball 19:30-21:30, trình 3.2-4.0, chủ kèo uy tín thấp (64)
        court: court4,
        creator: getPlayer(10), // Dương Thảo Phương (3.5, uy tín 64)
        joinedPlayers: [getPlayer(11)],
        bookingDate: day1,
        startTime: "19:30",
        endTime: "21:30",
        currentPlayers: 2,
        maxPlayers: 4,
        feePerPlayer: 80000,
        levelMin: 3.2,
        levelMax: 4.0,
        note: "Kèo Pickleball đánh tốc độ khá tại Sân 4, tuyển thêm 2 vãng lai.",
      },
      {
        // Kèo 6 (Ngày mai): Sân 1 Cầu lông 18:00-20:00, trình 2.2-3.0
        court: court1,
        creator: getPlayer(4), // Hoàng Hải Nam (2.5, uy tín 88)
        joinedPlayers: [getPlayer(1)],
        bookingDate: day1,
        startTime: "18:00",
        endTime: "20:00",
        currentPlayers: 2,
        maxPlayers: 4,
        feePerPlayer: 70000,
        levelMin: 2.2,
        levelMax: 3.0,
        note: "Tuyển 2 bạn vãng lai cầu lông tối mai Sân 1, đánh giao lưu vui vẻ.",
      },
      {
        // Kèo 7 (Ngày mai): Sân 2 Cầu lông 19:30-21:30, trình khá giỏi 3.8-4.5
        court: court2,
        creator: getPlayer(14), // Trương Quốc Việt (4.5, uy tín 99)
        joinedPlayers: [getPlayer(12)],
        bookingDate: day1,
        startTime: "19:30",
        endTime: "21:30",
        currentPlayers: 3,
        maxPlayers: 4,
        feePerPlayer: 85000,
        levelMin: 3.8,
        levelMax: 4.5,
        note: "Sân 2 thảm Yonex xịn, cầu AS-30, tuyển 1 tay vợt cứng đánh đôi nam.",
      },
      {
        // Kèo 8 (Ngày kia): Sân 3 Pickleball 18:30-20:30, trình 2.0-3.0
        court: court3,
        creator: getPlayer(3), // Phạm Thị Lan Hương (2.3, uy tín 98)
        joinedPlayers: [],
        bookingDate: day2,
        startTime: "18:30",
        endTime: "20:30",
        currentPlayers: 2,
        maxPlayers: 4,
        feePerPlayer: 90000,
        levelMin: 2.0,
        levelMax: 3.0,
        note: "Sân 3 VIP trong nhà không lo mưa gió, tuyển thêm 2 bạn vãng lai đánh đôi nam nữ.",
      },
    ];

    for (const item of guestRecruitments) {
      const booking = await prisma.booking.create({
        data: {
          courtId: item.court.id,
          userId: item.creator.id,
          bookingType: BookingType.SINGLE,
          bookingDate: item.bookingDate,
          startTime: item.startTime,
          endTime: item.endTime,
          totalPrice: calculateTotalPrice(
            item.startTime,
            item.endTime,
            item.court.pricePerHour,
          ),
          status: BookingStatus.CONFIRMED,
        },
      });

      const matchRequest = await prisma.matchRequest.create({
        data: {
          creatorId: item.creator.id,
          bookingId: booking.id,
          sportType: item.court.sportType,
          preferredDate: item.bookingDate,
          startTime: item.startTime,
          endTime: item.endTime,
          district: item.court.district,
          currentPlayers: item.currentPlayers,
          maxPlayers: item.maxPlayers,
          feePerPlayer: item.feePerPlayer,
          levelMin: item.levelMin,
          levelMax: item.levelMax,
          note: item.note,
          status: MatchRequestStatus.OPEN,
        },
      });

      // Ghi nhận chủ kèo và các người chơi đã chốt trước đó vào bảng MatchParticipant
      const participantUserIds = Array.from(
        new Set([item.creator.id, ...item.joinedPlayers.map((p) => p.id)]),
      );

      await prisma.matchParticipant.createMany({
        data: participantUserIds.map((userId) => ({
          matchRequestId: matchRequest.id,
          userId,
        })),
      });
    }

    const [
      userCount,
      courtCount,
      bookingCount,
      openMatchCount,
      participantCount,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.court.count(),
      prisma.booking.count(),
      prisma.matchRequest.count({ where: { status: MatchRequestStatus.OPEN } }),
      prisma.matchParticipant.count(),
    ]);

    console.log("Seed dữ liệu mẫu hoàn tất!");
    console.log(`- Tổng số người dùng: ${userCount} (15 người chơi + 1 chủ sân)`);
    console.log(`- Tổng số sân: ${courtCount} (Sân 1 - Sân 4)`);
    console.log(`- Tổng số lịch đặt sân: ${bookingCount} (gồm cả SINGLE và RECURRING)`);
    console.log(`- Tổng số kèo tuyển vãng lai OPEN gắn vào Booking: ${openMatchCount}`);
    console.log(`- Tổng số bản ghi MatchParticipant: ${participantCount}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("Lỗi khi chạy seed dữ liệu:", error);
  process.exit(1);
});
