import { prisma } from "@/lib/prisma";
import type { ClubSettingDto } from "@/schemas/settings-profile.schema";

const DEFAULT_CLUB_SETTINGS: Omit<ClubSettingDto, "updatedAt"> = {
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
};

/**
 * Đọc cấu hình Cụm sân & Tài khoản VietQR động từ Neon (tự tạo bản ghi mặc định nếu chưa có).
 */
export async function getClubSettings(): Promise<ClubSettingDto> {
  const existing = await prisma.clubSetting.findUnique({
    where: { id: "default" },
  });

  if (existing) {
    return {
      id: existing.id,
      clubName: existing.clubName,
      clubAddress: existing.clubAddress,
      hotline: existing.hotline,
      bankCode: existing.bankCode,
      bankName: existing.bankName,
      bankAccountNumber: existing.bankAccountNumber,
      bankAccountName: existing.bankAccountName,
      holdMinutes: existing.holdMinutes,
      defaultDepositPercent: existing.defaultDepositPercent,
      updatedAt: existing.updatedAt.toISOString(),
    };
  }

  const created = await prisma.clubSetting.create({
    data: DEFAULT_CLUB_SETTINGS,
  });

  return {
    id: created.id,
    clubName: created.clubName,
    clubAddress: created.clubAddress,
    hotline: created.hotline,
    bankCode: created.bankCode,
    bankName: created.bankName,
    bankAccountNumber: created.bankAccountNumber,
    bankAccountName: created.bankAccountName,
    holdMinutes: created.holdMinutes,
    defaultDepositPercent: created.defaultDepositPercent,
    updatedAt: created.updatedAt.toISOString(),
  };
}
