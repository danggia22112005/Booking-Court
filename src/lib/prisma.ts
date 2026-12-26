import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { z } from "zod";

/**
 * Kiểm tra biến môi trường DATABASE_URL bằng Zod trước khi khởi tạo kết nối PostgreSQL (Neon).
 */
const databaseEnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1, "Thiếu biến môi trường DATABASE_URL trong .env.local")
    .refine(
      (url) => url.startsWith("postgres://") || url.startsWith("postgresql://"),
      "DATABASE_URL phải là chuỗi kết nối PostgreSQL hợp lệ",
    ),
});

/**
 * Khởi tạo PrismaClient với driver adapter @prisma/adapter-pg chuẩn cho Prisma 7 và Neon.
 */
function createPrismaClient(): PrismaClient {
  const parsedEnv = databaseEnvSchema.safeParse({
    DATABASE_URL: process.env.DATABASE_URL,
  });

  if (!parsedEnv.success) {
    const message = parsedEnv.error.issues.map((issue) => issue.message).join("; ");
    throw new Error(`Lỗi cấu hình cơ sở dữ liệu: ${message}`);
  }

  const adapter = new PrismaPg({
    connectionString: parsedEnv.data.DATABASE_URL,
  });

  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}

// Lưu instance vào globalThis để tránh tạo quá nhiều connection khi Next.js hot-reload ở môi trường dev
const globalForPrisma = globalThis as typeof globalThis & {
  prisma?: PrismaClient;
};

export const prisma: PrismaClient = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
