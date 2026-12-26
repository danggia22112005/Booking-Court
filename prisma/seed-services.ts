import { config } from "dotenv";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  BookingStatus,
  PaymentStatus,
  PrismaClient,
  ServiceCategory,
} from "@prisma/client";
import { z } from "zod";

config({ path: ".env.local" });
config();

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "Thiếu DATABASE_URL"),
});

/**
 * Script bổ sung không xóa dữ liệu cũ (idempotent upsert):
 * Nạp 8 mặt hàng dịch vụ POS phổ biến tại sân cầu lông/pickleball (Ống cầu, Nước uống, Thuê vợt)
 * và gắn thử 1 vài món dịch vụ + đánh giá mẫu vào các Booking đang có để demo POS & In Bill ngay.
 */
async function main(): Promise<void> {
  const parsed = envSchema.safeParse({ DATABASE_URL: process.env.DATABASE_URL });
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((i) => i.message).join("; "));
  }

  const adapter = new PrismaPg({ connectionString: parsed.data.DATABASE_URL });
  const prisma = new PrismaClient({ adapter });

  try {
    const defaultServices = [
      {
        name: "Ống cầu Thành Công (12 quả)",
        category: ServiceCategory.SHUTTLECOCK,
        unit: "Ống",
        unitPrice: 230000,
        stockQuantity: 40,
      },
      {
        name: "Ống cầu Yonex AS-30 (12 quả)",
        category: ServiceCategory.SHUTTLECOCK,
        unit: "Ống",
        unitPrice: 480000,
        stockQuantity: 25,
      },
      {
        name: "Bóng Pickleball Franklin X-40 (lẻ)",
        category: ServiceCategory.SHUTTLECOCK,
        unit: "Quả",
        unitPrice: 65000,
        stockQuantity: 50,
      },
      {
        name: "Nước điện giải Revive Chanh Muối",
        category: ServiceCategory.DRINK,
        unit: "Chai",
        unitPrice: 15000,
        stockQuantity: 120,
      },
      {
        name: "Nước suối Aquafina 500ml",
        category: ServiceCategory.DRINK,
        unit: "Chai",
        unitPrice: 10000,
        stockQuantity: 150,
      },
      {
        name: "Sting Dâu / Bò Húc lạnh",
        category: ServiceCategory.DRINK,
        unit: "Lon",
        unitPrice: 18000,
        stockQuantity: 90,
      },
      {
        name: "Thuê vợt Cầu lông / Pickleball",
        category: ServiceCategory.RENTAL,
        unit: "Cây",
        unitPrice: 40000,
        stockQuantity: 20,
      },
      {
        name: "Quấn cán vợt chống trơn Yonex",
        category: ServiceCategory.OTHER,
        unit: "Cái",
        unitPrice: 25000,
        stockQuantity: 60,
      },
    ];

    const upsertedServices = [];
    for (const item of defaultServices) {
      const record = await prisma.serviceItem.upsert({
        where: { name: item.name },
        update: {
          category: item.category,
          unit: item.unit,
          unitPrice: item.unitPrice,
          isActive: true,
        },
        create: item,
      });
      upsertedServices.push(record);
    }

    // Gắn sẵn 2 món dịch vụ mẫu cho 2 lượt Booking CONFIRMED đầu tiên (nếu chưa có dịch vụ) để demo In Bill & Doanh thu
    const sampleBookings = await prisma.booking.findMany({
      where: { status: BookingStatus.CONFIRMED },
      orderBy: [{ bookingDate: "asc" }, { startTime: "asc" }],
      take: 3,
      include: { serviceItems: true, review: true },
    });

    const shuttlecock = upsertedServices[0];
    const revive = upsertedServices[3];
    const water = upsertedServices[4];

    if (sampleBookings[0] && sampleBookings[0].serviceItems.length === 0 && shuttlecock && revive) {
      const booking = sampleBookings[0];
      const line1 = shuttlecock.unitPrice * 1;
      const line2 = revive.unitPrice * 4;
      await prisma.bookingServiceItem.createMany({
        data: [
          {
            bookingId: booking.id,
            serviceItemId: shuttlecock.id,
            quantity: 1,
            unitPrice: shuttlecock.unitPrice,
            lineTotal: line1,
          },
          {
            bookingId: booking.id,
            serviceItemId: revive.id,
            quantity: 4,
            unitPrice: revive.unitPrice,
            lineTotal: line2,
          },
        ],
      });
      await prisma.booking.update({
        where: { id: booking.id },
        data: {
          serviceTotal: line1 + line2,
          paymentStatus: PaymentStatus.PAID,
          paidAt: new Date(),
        },
      });
    }

    if (sampleBookings[1] && sampleBookings[1].serviceItems.length === 0 && water) {
      const booking = sampleBookings[1];
      const lineWater = water.unitPrice * 4;
      await prisma.bookingServiceItem.create({
        data: {
          bookingId: booking.id,
          serviceItemId: water.id,
          quantity: 4,
          unitPrice: water.unitPrice,
          lineTotal: lineWater,
        },
      });
      await prisma.booking.update({
        where: { id: booking.id },
        data: {
          serviceTotal: lineWater,
          paymentStatus: PaymentStatus.PENDING_APPROVAL,
          paymentProofNote: "Khách đã chuyển khoản MB Bank VietQR — chờ quầy duyệt",
        },
      });
    }

    // Thêm 2 đánh giá 5 sao mẫu nếu chưa có
    if (sampleBookings[0] && !sampleBookings[0].review) {
      await prisma.review.create({
        data: {
          bookingId: sampleBookings[0].id,
          userId: sampleBookings[0].userId,
          courtId: sampleBookings[0].courtId,
          rating: 5,
          comment: "Mặt sân sạch đẹp, ánh sáng chống chói đánh buổi tối rất thích. Quầy nước và cầu phục vụ nhanh!",
        },
      });
    }

    if (sampleBookings[2] && !sampleBookings[2].review) {
      await prisma.review.create({
        data: {
          bookingId: sampleBookings[2].id,
          userId: sampleBookings[2].userId,
          courtId: sampleBookings[2].courtId,
          rating: 5,
          comment: "Đặt sân online cực tiện, ghép kèo vãng lai qua AI đúng trình độ đánh rất vui!",
        },
      });
    }

    const [serviceCount, reviewCount] = await Promise.all([
      prisma.serviceItem.count(),
      prisma.review.count(),
    ]);

    console.log("Bổ sung dữ liệu POS Dịch vụ & Đánh giá hoàn tất!");
    console.log(`- Danh mục Dịch vụ POS (Cầu/Nước/Thuê vợt): ${serviceCount} mặt hàng`);
    console.log(`- Tổng số Đánh giá 5 sao: ${reviewCount}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("Lỗi nạp dữ liệu POS Dịch vụ:", error);
  process.exit(1);
});
