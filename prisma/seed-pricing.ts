import { config } from "dotenv";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { z } from "zod";

config({ path: ".env.local" });
config();

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "Thiếu biến môi trường DATABASE_URL"),
});

/**
 * Script bổ sung không làm mất dữ liệu: cập nhật khung giá Giờ vàng (17:00+) và Cuối tuần (T7-CN)
 * cho các sân hiện có trên Neon nếu chưa được cấu hình.
 */
async function main(): Promise<void> {
  const parsed = envSchema.safeParse({ DATABASE_URL: process.env.DATABASE_URL });
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((i) => i.message).join("; "));
  }

  const adapter = new PrismaPg({ connectionString: parsed.data.DATABASE_URL });
  const prisma = new PrismaClient({ adapter });

  try {
    const courts = await prisma.court.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        sportType: true,
        pricePerHour: true,
        peakPricePerHour: true,
        weekendPricePerHour: true,
      },
    });

    for (const court of courts) {
      const peakPrice =
        court.peakPricePerHour ??
        Math.round((court.pricePerHour * 1.35) / 10000) * 10000;
      const weekendPrice =
        court.weekendPricePerHour ??
        Math.round((court.pricePerHour * 1.45) / 10000) * 10000;

      await prisma.court.update({
        where: { id: court.id },
        data: {
          peakPricePerHour: peakPrice,
          weekendPricePerHour: weekendPrice,
          peakStartTime: "17:00",
        },
      });
      console.log(
        `Đã đồng bộ bảng giá động cho ${court.name}: Thường ${court.pricePerHour}đ | Giờ vàng (17:00+) ${peakPrice}đ | Cuối tuần ${weekendPrice}đ`,
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

void main();
