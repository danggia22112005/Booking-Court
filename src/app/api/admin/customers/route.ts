import { PreferredSport, UserRole } from "@prisma/client";
import { connection, NextResponse } from "next/server";
import { hashPassword, requireAdminUser } from "@/lib/auth";
import { loadAdminCustomersCrmDto } from "@/lib/live-board-queries";
import { prisma } from "@/lib/prisma";
import { createWalkInCustomerSchema } from "@/schemas/notification-crm.schema";

/**
 * GET /api/admin/customers?search=
 * Lấy danh sách CRM toàn bộ khách hàng kèm lịch sử đặt sân, tổng chi tiêu & điểm uy tín.
 */
export async function GET(request: Request): Promise<NextResponse> {
  await connection();

  const auth = await requireAdminUser();
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search") ?? undefined;

  try {
    const customers = await loadAdminCustomersCrmDto(search);
    return NextResponse.json({ customers }, { status: 200 });
  } catch (error: unknown) {
    console.error("[GET /api/admin/customers] Lỗi tải CRM khách hàng:", error);
    return NextResponse.json(
      { error: "Không thể tải danh sách khách hàng từ Neon." },
      { status: 500 },
    );
  }
}

/**
 * POST /api/admin/customers
 * Chủ sân / Lễ tân tạo nhanh khách vãng lai hoặc khách gọi điện đặt sân (chỉ cần Tên + SĐT).
 */
export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireAdminUser();
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu gửi lên không phải JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = createWalkInCustomerSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Thông tin khách hàng mới chưa hợp lệ.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const { fullName, phone, preferredSport, skillLevel } = parsed.data;
  const cleanDigits = phone.replace(/[^0-9]/g, "");

  try {
    // Nếu SĐT đã tồn tại trong DB, trả về luôn khách hàng đó để tránh tạo trùng
    const existingByPhone = await prisma.user.findFirst({
      where: { phone },
      select: {
        id: true,
        fullName: true,
        phone: true,
        email: true,
        preferredSport: true,
        skillLevel: true,
        reliabilityScore: true,
        isBlocked: true,
        createdAt: true,
      },
    });

    if (existingByPhone) {
      return NextResponse.json(
        {
          success: true,
          existed: true,
          message: `Số điện thoại ${phone} đã có hồ sơ "${existingByPhone.fullName}" — đã chọn sẵn!`,
          customer: {
            ...existingByPhone,
            skillLevel: Number(existingByPhone.skillLevel),
            totalBookingsCount: 0,
            cancelledCount: 0,
            totalSpentVnd: 0,
            createdAt: existingByPhone.createdAt.toISOString(),
          },
        },
        { status: 200 },
      );
    }

    const generatedEmail = `khach.${cleanDigits}.${Date.now().toString().slice(-4)}@walkin.smartcourt.vn`;
    const created = await prisma.user.create({
      data: {
        email: generatedEmail,
        passwordHash: hashPassword(`WalkIn@${cleanDigits.slice(-4) || "2026"}`),
        fullName,
        phone,
        role: UserRole.PLAYER,
        preferredSport: preferredSport as PreferredSport,
        skillLevel,
        preferredDistrict: "Cầu Giấy",
        reliabilityScore: 100,
      },
      select: {
        id: true,
        fullName: true,
        phone: true,
        email: true,
        preferredSport: true,
        skillLevel: true,
        reliabilityScore: true,
        isBlocked: true,
        createdAt: true,
      },
    });

    return NextResponse.json(
      {
        success: true,
        existed: false,
        message: `Đã thêm khách mới "${created.fullName}" (${phone}) vào hệ thống!`,
        customer: {
          ...created,
          skillLevel: Number(created.skillLevel),
          totalBookingsCount: 0,
          cancelledCount: 0,
          totalSpentVnd: 0,
          createdAt: created.createdAt.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    console.error("[POST /api/admin/customers] Lỗi tạo khách tại quầy:", error);
    return NextResponse.json(
      { error: "Không thể tạo hồ sơ khách hàng mới lúc này." },
      { status: 500 },
    );
  }
}
