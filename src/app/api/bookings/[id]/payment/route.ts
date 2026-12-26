import { BookingStatus, PaymentStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentSessionUser, isAdminRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { updatePaymentStatusSchema } from "@/schemas/pos-admin.schema";

const bookingIdParamSchema = z.string().uuid("Mã lượt đặt sân không hợp lệ");

/**
 * PATCH /api/bookings/[id]/payment
 * Cập nhật trạng thái thanh toán hóa đơn có phân quyền rõ ràng:
 * - Khách hàng (chủ đơn): CHỈ được gửi minh chứng chuyển khoản VietQR -> PENDING_APPROVAL (tự động xóa hạn 15 phút để chờ Chủ sân duyệt, áp dụng cho cả nhóm tháng nếu có).
 * - Chủ sân / Admin: được xác nhận PAID / DEPOSITED / UNPAID / REJECTED và chốt sân (PENDING -> CONFIRMED).
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await context.params;
  const parsedId = bookingIdParamSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: "Mã lượt đặt sân không hợp lệ." },
      { status: 400 },
    );
  }

  const sessionUser = await getCurrentSessionUser();
  if (!sessionUser) {
    return NextResponse.json(
      { error: "Vui lòng đăng nhập tài khoản để gửi minh chứng hoặc xác nhận thanh toán." },
      { status: 401 },
    );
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

  const parsedBody = updatePaymentStatusSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return NextResponse.json(
      {
        error: "Dữ liệu thanh toán hoặc ảnh minh chứng không hợp lệ.",
        fieldErrors: parsedBody.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const bookingId = parsedId.data;
  const { paymentStatus, paymentProofNote, paymentProofImage, applyToGroup } =
    parsedBody.data;
  const isAdmin = isAdminRole(sessionUser.role);

  try {
    const existing = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        userId: true,
        recurringGroupId: true,
        status: true,
        totalPrice: true,
        serviceTotal: true,
        depositAmount: true,
      },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Không tìm thấy lượt đặt sân này." },
        { status: 404 },
      );
    }

    if (!isAdmin && existing.userId !== sessionUser.id) {
      return NextResponse.json(
        { error: "Bạn không có quyền thao tác trên hóa đơn của khách hàng khác." },
        { status: 403 },
      );
    }

    if (!isAdmin && paymentStatus !== "PENDING_APPROVAL") {
      return NextResponse.json(
        {
          error:
            "Khách hàng chỉ có thể gửi minh chứng chuyển khoản chờ duyệt. Việc xác nhận Đã thanh toán thuộc quyền của Chủ sân / Thu ngân.",
        },
        { status: 403 },
      );
    }

    if (existing.status === BookingStatus.CANCELLED) {
      return NextResponse.json(
        { error: "Không thể cập nhật thanh toán cho lượt đặt sân đã bị hủy." },
        { status: 409 },
      );
    }

    const now = new Date();
    const targetIds =
      applyToGroup && existing.recurringGroupId
        ? (
            await prisma.booking.findMany({
              where: {
                recurringGroupId: existing.recurringGroupId,
                status: { not: BookingStatus.CANCELLED },
              },
              select: {
                id: true,
                totalPrice: true,
                serviceTotal: true,
                depositAmount: true,
              },
            })
          )
        : [
            {
              id: existing.id,
              totalPrice: existing.totalPrice,
              serviceTotal: existing.serviceTotal,
              depositAmount: existing.depositAmount,
            },
          ];

    await prisma.$transaction(async (tx) => {
      for (const item of targetIds) {
        const nextPaidAmount =
          paymentStatus === "PAID"
            ? item.totalPrice + item.serviceTotal
            : paymentStatus === "DEPOSITED"
              ? item.depositAmount > 0
                ? item.depositAmount
                : Math.round((item.totalPrice * 0.5) / 1000) * 1000
              : 0;

        await tx.booking.update({
          where: { id: item.id },
          data: {
            paymentStatus: paymentStatus as PaymentStatus,
            ...(paymentProofNote !== undefined ? { paymentProofNote } : {}),
            ...(paymentProofImage !== undefined ? { paymentProofImage } : {}),
            // Khi khách đã gửi minh chứng hoặc Admin đã duyệt -> tắt bộ đếm tự hủy giữ chỗ
            holdExpiresAt:
              paymentStatus === "PENDING_APPROVAL" ||
              paymentStatus === "PAID" ||
              paymentStatus === "DEPOSITED"
                ? null
                : undefined,
            // Nếu Admin xác nhận thu tiền / nhận cọc -> tự động duyệt chốt sân CONFIRMED
            ...(isAdmin &&
            (paymentStatus === "PAID" || paymentStatus === "DEPOSITED")
              ? {
                  status: BookingStatus.CONFIRMED,
                  paidAmount: nextPaidAmount,
                  approvedById: sessionUser.id,
                  approvedAt: now,
                  paidAt: now,
                }
              : {}),
            ...(isAdmin && paymentStatus === "UNPAID"
              ? { paidAmount: 0, paidAt: null }
              : {}),
          },
        });
      }
    });

    const refreshed = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        status: true,
        paymentStatus: true,
        paymentProofNote: true,
        paymentProofImage: true,
        paidAmount: true,
        holdExpiresAt: true,
        paidAt: true,
      },
    });

    const groupSuffix =
      targetIds.length > 1 ? ` (áp dụng cho cả gói ${targetIds.length} buổi)` : "";

    const messageMap: Record<PaymentStatus, string> = {
      UNPAID: `Đã chuyển trạng thái hóa đơn về Chưa thanh toán${groupSuffix}.`,
      PENDING_APPROVAL: `Đã gửi minh chứng chuyển khoản VietQR thành công${groupSuffix}! Sân đã được giữ để chờ Chủ sân xác nhận duyệt.`,
      DEPOSITED: `Chủ sân đã duyệt nhận cọc 50% và chốt lịch thành công${groupSuffix}!`,
      PAID: `Chủ sân đã xác nhận thanh toán đủ 100% và chốt lịch thành công${groupSuffix}!`,
      REJECTED: `Đã đánh dấu từ chối thanh toán${groupSuffix}.`,
    };

    const nextStatus = refreshed?.paymentStatus ?? (paymentStatus as PaymentStatus);

    return NextResponse.json(
      {
        success: true,
        message: messageMap[nextStatus],
        affectedCount: targetIds.length,
        bookingStatus: refreshed?.status ?? existing.status,
        paymentStatus: nextStatus,
        paymentProofNote: refreshed?.paymentProofNote ?? null,
        paymentProofImage: refreshed?.paymentProofImage ?? null,
        paidAmountVnd: refreshed?.paidAmount ?? 0,
        holdExpiresAt: refreshed?.holdExpiresAt
          ? refreshed.holdExpiresAt.toISOString()
          : null,
        paidAt: refreshed?.paidAt ? refreshed.paidAt.toISOString() : null,
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    console.error("[PATCH /api/bookings/[id]/payment] Lỗi cập nhật thanh toán:", error);
    return NextResponse.json(
      { error: "Không thể cập nhật trạng thái thanh toán lúc này." },
      { status: 500 },
    );
  }
}
