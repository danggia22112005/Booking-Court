import { config } from "dotenv";
import { defineConfig, env } from "prisma/config";

// Nạp biến môi trường từ .env.local (quy ước của Next.js) trước, sau đó dự phòng .env
config({ path: ".env.local" });
config();

/**
 * Chuẩn hóa chuỗi kết nối trực tiếp (direct connection) cho Prisma CLI (db push / migrate) trên Neon.
 * Theo khuyến nghị của Neon, thao tác cập nhật schema cần dùng endpoint không có "-pooler".
 */
function getDirectMigrationUrl(): string {
  const rawUrl = process.env.DATABASE_URL_UNPOOLED || env("DATABASE_URL");
  const parsed = new URL(rawUrl);

  if (parsed.hostname.includes("-pooler.")) {
    parsed.hostname = parsed.hostname.replace("-pooler.", ".");
  }

  // Loại bỏ channel_binding nếu có để tránh lỗi tương thích với Prisma Schema Engine
  parsed.searchParams.delete("channel_binding");

  return parsed.toString();
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "npx tsx prisma/seed.ts",
  },
  datasource: {
    url: getDirectMigrationUrl(),
  },
});
