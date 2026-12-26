import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  BookingStatus,
  BookingType,
  CourtStatus,
  MatchRequestStatus,
  PaymentMethod,
  PaymentStatus,
  PrismaClient,
  SportType,
  UserRole,
} from "@prisma/client";
import { Pool } from "pg";

/**
 * Script bổ sung an toàn (additive, idempotent) mở rộng cụm SmartCourt từ 4 sân lên 8 sân:
 * - Thêm 2 sân Cầu lông mới: Sân 5 (Thi đấu BWF) & Sân 6 (Phong trào Cao cấp)
 * - Thêm 2 sân Pickleball mới: Sân 7 (Thi đấu Pro USAPA) & Sân 8 (Sân vườn Mái vòm)
 * - Khởi tạo bản ghi ClubSetting mặc định cho cấu hình Ngân hàng VietQR động
 * - Bổ sung lịch mẫu trong vài ngày gần đây + hôm nay + ngày mai để Biểu đồ Thống kê & Live Board phong phú ngay!
 * Không xóa bất kỳ dữ liệu hiện có nào trên Neon.
 */
async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("Thiếu biến môi trường DATABASE_URL.");
  }

  const pool = new Pool({ connectionString });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

  try {
    // 1. Khởi tạo bản ghi Cài đặt Cụm sân & VietQR động (singleton id="default")
    await prisma.clubSetting.upsert({
      where: { id: "default" },
      update: {},
      create: {
        id: "default",
        clubName: "SmartCourt Arena",
        clubAddress: "128 Nguyễn Văn Cừ, TP. Nha Trang, Khánh Hòa",
        hotline: "0969 926 777",
        bankCode: process.env.VIETQR_BANK_CODE ?? "MB",
        bankName: process.env.VIETQR_BANK_NAME ?? "MB Bank (Quân Đội)",
        bankAccountNumber: process.env.VIETQR_ACCOUNT_NO ?? "0969926777",
        bankAccountName: process.env.VIETQR_ACCOUNT_NAME ?? "SMARTCOURT KHANH VIET",
        holdMinutes: 15,
        defaultDepositPercent: 50,
      },
    });
    console.log("✓ Đã đồng bộ ClubSetting mặc định trên Neon.");

    // 2. Lấy chủ sân hiện có để gắn làm ownerId cho 4 sân mới
    const owner =
      (await prisma.user.findFirst({
        where: { role: { in: [UserRole.COURT_OWNER, UserRole.ADMIN] } },
        select: { id: true, fullName: true },
      })) ??
      (await prisma.user.findFirst({
        select: { id: true, fullName: true },
      }));

    if (!owner) {
      throw new Error("Không tìm thấy tài khoản chủ sân trên Neon. Vui lòng chạy seed gốc trước.");
    }

    const sampleCourt = await prisma.court.findFirst({
      select: { address: true, district: true },
    });
    const defaultAddress =
      sampleCourt?.address ?? "128 Nguyễn Văn Cừ, TP. Nha Trang, Khánh Hòa";
    const defaultDistrict = sampleCourt?.district ?? "Quận 1";

    const newCourtsSpec = [
      {
        name: "Sân 5 — Cầu lông Thi đấu BWF",
        sportType: SportType.BADMINTON,
        pricePerHour: 170000,
        peakPricePerHour: 230000,
        weekendPricePerHour: 240000,
        peakStartTime: "17:00",
        openTime: "05:00",
        closeTime: "22:00",
        isIndoor: true,
      },
      {
        name: "Sân 6 — Cầu lông Phong trào Cao cấp",
        sportType: SportType.BADMINTON,
        pricePerHour: 150000,
        peakPricePerHour: 200000,
        weekendPricePerHour: 210000,
        peakStartTime: "17:00",
        openTime: "05:00",
        closeTime: "22:00",
        isIndoor: true,
      },
      {
        name: "Sân 7 — Pickleball Thi đấu Pro",
        sportType: SportType.PICKLEBALL,
        pricePerHour: 190000,
        peakPricePerHour: 250000,
        weekendPricePerHour: 270000,
        peakStartTime: "17:00",
        openTime: "05:00",
        closeTime: "22:00",
        isIndoor: true,
      },
      {
        name: "Sân 8 — Pickleball Sân vườn Mái vòm",
        sportType: SportType.PICKLEBALL,
        pricePerHour: 160000,
        peakPricePerHour: 210000,
        weekendPricePerHour: 230000,
        peakStartTime: "17:00",
        openTime: "05:00",
        closeTime: "22:00",
        isIndoor: false,
      },
    ];

    const createdNewCourts: Array<{ id: string; name: string; sportType: SportType; pricePerHour: number; peakPricePerHour: number }> = [];

    for (const spec of newCourtsSpec) {
      const existing = await prisma.court.findFirst({
        where: { name: spec.name },
        select: { id: true, name: true, sportType: true, pricePerHour: true, peakPricePerHour: true },
      });

      if (existing) {
        console.log(`• Đã tồn tại: ${existing.name}`);
        createdNewCourts.push({
          id: existing.id,
          name: existing.name,
          sportType: existing.sportType,
          pricePerHour: existing.pricePerHour,
          peakPricePerHour: existing.peakPricePerHour ?? spec.peakPricePerHour,
        });
        continue;
      }

      const created = await prisma.court.create({
        data: {
          ownerId: owner.id,
          name: spec.name,
          sportType: spec.sportType,
          address: defaultAddress,
          district: defaultDistrict,
          pricePerHour: spec.pricePerHour,
          peakPricePerHour: spec.peakPricePerHour,
          weekendPricePerHour: spec.weekendPricePerHour,
          peakStartTime: spec.peakStartTime,
          openTime: spec.openTime,
          closeTime: spec.closeTime,
          isIndoor: spec.isIndoor,
          status: CourtStatus.ACTIVE,
        },
        select: { id: true, name: true, sportType: true, pricePerHour: true, peakPricePerHour: true },
      });

      createdNewCourts.push({
        id: created.id,
        name: created.name,
        sportType: created.sportType,
        pricePerHour: created.pricePerHour,
        peakPricePerHour: created.peakPricePerHour ?? spec.peakPricePerHour,
      });
      console.log(`✓ Đã tạo sân mới: ${created.name}`);
    }

    // 3. Nếu 4 sân mới chưa có lịch đặt mẫu, tạo một vài lịch lịch sử 7 ngày qua + hôm nay + kèo vãng lai để biểu đồ & sơ đồ 8 sân sống động
    const existingNewCourtBookings = await prisma.booking.count({
      where: { courtId: { in: createdNewCourts.map((c) => c.id) } },
    });

    if (existingNewCourtBookings === 0 && createdNewCourts.length === 4) {
      const players = await prisma.user.findMany({
        where: { role: UserRole.PLAYER },
        take: 8,
        select: { id: true, fullName: true },
      });
      const services = await prisma.serviceItem.findMany({
        where: { isActive: true },
        take: 4,
        select: { id: true, unitPrice: true },
      });

      if (players.length >= 4) {
        const vnNowMs = Date.now() + 7 * 60 * 60 * 1000;
        const makeDateOffset = (daysDelta: number): Date => {
          const d = new Date(vnNowMs + daysDelta * 86400000);
          const str = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
          return new Date(`${str}T00:00:00.000Z`);
        };

        const sampleTemplates: Array<{
          courtIdx: number;
          playerIdx: number;
          dayOffset: number;
          startTime: string;
          endTime: string;
          hours: number;
          isPeak: boolean;
          paymentMethod: PaymentMethod;
          status: BookingStatus;
          paymentStatus: PaymentStatus;
          addServiceIdx?: number;
          openMatch?: { fee: number; min: number; max: number; note: string };
        }> = [
          // Các ngày trong 6 ngày gần đây (COMPLETED + PAID để biểu đồ 14 ngày đẹp và có dữ liệu thật)
          { courtIdx: 0, playerIdx: 0, dayOffset: -6, startTime: "18:00", endTime: "20:00", hours: 2, isPeak: true, paymentMethod: PaymentMethod.VIETQR_FULL, status: BookingStatus.COMPLETED, paymentStatus: PaymentStatus.PAID, addServiceIdx: 0 },
          { courtIdx: 2, playerIdx: 1, dayOffset: -5, startTime: "19:00", endTime: "21:00", hours: 2, isPeak: true, paymentMethod: PaymentMethod.VIETQR_FULL, status: BookingStatus.COMPLETED, paymentStatus: PaymentStatus.PAID, addServiceIdx: 1 },
          { courtIdx: 1, playerIdx: 2, dayOffset: -4, startTime: "07:00", endTime: "09:00", hours: 2, isPeak: false, paymentMethod: PaymentMethod.CASH, status: BookingStatus.COMPLETED, paymentStatus: PaymentStatus.PAID, addServiceIdx: 2 },
          { courtIdx: 3, playerIdx: 3, dayOffset: -3, startTime: "17:00", endTime: "19:00", hours: 2, isPeak: true, paymentMethod: PaymentMethod.VIETQR_DEPOSIT_50, status: BookingStatus.COMPLETED, paymentStatus: PaymentStatus.PAID, addServiceIdx: 1 },
          { courtIdx: 0, playerIdx: 1, dayOffset: -2, startTime: "19:00", endTime: "21:00", hours: 2, isPeak: true, paymentMethod: PaymentMethod.VIETQR_FULL, status: BookingStatus.COMPLETED, paymentStatus: PaymentStatus.PAID, addServiceIdx: 0 },
          { courtIdx: 2, playerIdx: 0, dayOffset: -1, startTime: "17:30", endTime: "19:30", hours: 2, isPeak: true, paymentMethod: PaymentMethod.CASH, status: BookingStatus.COMPLETED, paymentStatus: PaymentStatus.PAID, addServiceIdx: 3 },
          { courtIdx: 1, playerIdx: 3, dayOffset: -1, startTime: "08:00", endTime: "10:00", hours: 2, isPeak: false, paymentMethod: PaymentMethod.VIETQR_FULL, status: BookingStatus.COMPLETED, paymentStatus: PaymentStatus.PAID },
          // Hôm nay & Ngày mai (CONFIRMED + 2 kèo tuyển vãng lai mở sẵn trên sân mới)
          {
            courtIdx: 0,
            playerIdx: 0,
            dayOffset: 0,
            startTime: "18:00",
            endTime: "20:00",
            hours: 2,
            isPeak: true,
            paymentMethod: PaymentMethod.VIETQR_FULL,
            status: BookingStatus.CONFIRMED,
            paymentStatus: PaymentStatus.PAID,
            addServiceIdx: 0,
            openMatch: { fee: 95000, min: 3.0, max: 4.5, note: "Sân 5 thảm BWF mới cứng, tuyển thêm 2 bạn đánh cầu lông đôi nam/nữ trình 3.0–4.5!" },
          },
          {
            courtIdx: 2,
            playerIdx: 2,
            dayOffset: 0,
            startTime: "19:00",
            endTime: "21:00",
            hours: 2,
            isPeak: true,
            paymentMethod: PaymentMethod.VIETQR_DEPOSIT_50,
            status: BookingStatus.CONFIRMED,
            paymentStatus: PaymentStatus.DEPOSITED,
            openMatch: { fee: 100000, min: 2.5, max: 4.0, note: "Sân 7 Pickleball Pro USAPA, bao bóng Franklin X-40, cần thêm 2 bạn giao lưu tối nay!" },
          },
          { courtIdx: 3, playerIdx: 1, dayOffset: 1, startTime: "17:00", endTime: "19:00", hours: 2, isPeak: true, paymentMethod: PaymentMethod.VIETQR_FULL, status: BookingStatus.CONFIRMED, paymentStatus: PaymentStatus.PAID },
        ];

        for (const tpl of sampleTemplates) {
          const court = createdNewCourts[tpl.courtIdx];
          const player = players[tpl.playerIdx];
          if (!court || !player) continue;

          const rate = tpl.isPeak ? court.peakPricePerHour : court.pricePerHour;
          const totalPrice = rate * tpl.hours;
          const svc = tpl.addServiceIdx !== undefined ? services[tpl.addServiceIdx] : undefined;
          const serviceTotal = svc ? svc.unitPrice * 2 : 0;
          const depositAmount =
            tpl.paymentMethod === PaymentMethod.VIETQR_DEPOSIT_50
              ? Math.round((totalPrice * 0.5) / 1000) * 1000
              : totalPrice;
          const paidAmount =
            tpl.paymentStatus === PaymentStatus.PAID
              ? totalPrice + serviceTotal
              : tpl.paymentStatus === PaymentStatus.DEPOSITED
                ? depositAmount
                : 0;
          const bDate = makeDateOffset(tpl.dayOffset);
          const now = new Date();

          const booking = await prisma.booking.create({
            data: {
              courtId: court.id,
              userId: player.id,
              bookingType: BookingType.SINGLE,
              bookingDate: bDate,
              startTime: tpl.startTime,
              endTime: tpl.endTime,
              totalPrice,
              serviceTotal,
              paymentMethod: tpl.paymentMethod,
              depositAmount,
              paidAmount,
              paymentStatus: tpl.paymentStatus,
              approvedById: owner.id,
              approvedAt: now,
              paidAt: paidAmount > 0 ? now : null,
              checkedInAt: tpl.status === BookingStatus.COMPLETED ? now : null,
              status: tpl.status,
            },
            select: { id: true },
          });

          if (svc) {
            await prisma.bookingServiceItem.create({
              data: {
                bookingId: booking.id,
                serviceItemId: svc.id,
                quantity: 2,
                unitPrice: svc.unitPrice,
                lineTotal: svc.unitPrice * 2,
              },
            });
          }

          if (tpl.openMatch) {
            const mr = await prisma.matchRequest.create({
              data: {
                creatorId: player.id,
                bookingId: booking.id,
                sportType: court.sportType,
                preferredDate: bDate,
                startTime: tpl.startTime,
                endTime: tpl.endTime,
                district: defaultDistrict,
                currentPlayers: 2,
                maxPlayers: 4,
                feePerPlayer: tpl.openMatch.fee,
                levelMin: tpl.openMatch.min,
                levelMax: tpl.openMatch.max,
                note: tpl.openMatch.note,
                status: MatchRequestStatus.OPEN,
              },
              select: { id: true },
            });

            await prisma.matchParticipant.create({
              data: {
                matchRequestId: mr.id,
                userId: player.id,
              },
            });
          }
        }
        console.log("✓ Đã bổ sung 10 lượt đặt mẫu & 2 kèo vãng lai trên 4 sân mới.");
      }
    }

    const totalCourts = await prisma.court.count();
    console.log(`✅ Tổng số sân hiện có trên Neon: ${totalCourts} sân.`);
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Lỗi mở rộng sân:", err);
  process.exit(1);
});
