import {
  BookingStatus,
  MatchRequestStatus,
  NotificationType,
  PaymentStatus,
} from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/auth";
import { createUserNotification } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { adminReviewBookingSchema } from "@/schemas/pos-admin.schema";

const bookingIdParamSchema = z.string().uuid("Mã đơn đặt sân không hợp lệ");

/**
 * POST /api/admin/bookings/[id]/review
 * API riêng của Cổng Chủ sân (yêu cầu quyền ADMIN / COURT_OWNER) để duyệt chốt đơn hoặc từ chối & nhả sân:
 * - APPROVE_PAID: Chốt sân CONFIRMED + Đã thanh toán đủ 100% (PAID)
 * - APPROVE_DEPOSIT: Chốt sân CONFIRMED + Đã nhận cọc 50% (DEPOSITED)
 * - APPROVE_COUNTER: Chốt sân CONFIRMED + Thanh toán tại quầy (UNPAID)
 * - REJECT: Hủy đơn CANCELLED + REJECTED, hủy MatchRequest đi kèm và nhả khung giờ sân ngay lập tức.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const auth = await requireAdminUser();
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  const { id } = await context.params;
  const parsedId = bookingIdParamSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: "Mã đơn đặt sân không đúng định dạng UUID." },
      { status: 400 },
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

  const parsed = adminReviewBookingSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Quyết định duyệt đơn chưa hợp lệ.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const admin = auth.user;
  const { decision, applyToGroup, note } = parsed.data;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const target = await tx.booking.findUnique({
        where: { id: parsedId.data },
        select: {
          id: true,
          userId: true,
          bookingDate: true,
          startTime: true,
          endTime: true,
          recurringGroupId: true,
          status: true,
          totalPrice: true,
          serviceTotal: true,
          depositAmount: true,
          user: { select: { fullName: true } },
          court: { select: { name: true } },
        },
      });

      if (!target) {
        return null;
      }

      const rows =
        applyToGroup && target.recurringGroupId
          ? await tx.booking.findMany({
              where: {
                recurringGroupId: target.recurringGroupId,
                status: { not: BookingStatus.CANCELLED },
              },
              select: {
                id: true,
                totalPrice: true,
                serviceTotal: true,
                depositAmount: true,
              },
            })
          : [
              {
                id: target.id,
                totalPrice: target.totalPrice,
                serviceTotal: target.serviceTotal,
                depositAmount: target.depositAmount,
              },
            ];

      const now = new Date();
      const ids = rows.map((r) => r.id);

      if (decision === "REJECT") {
        await tx.booking.updateMany({
          where: { id: { in: ids } },
          data: {
            status: BookingStatus.CANCELLED,
            paymentStatus: PaymentStatus.REJECTED,
            holdExpiresAt: null,
            cancelReason:
              note && note.length > 0
                ? note
                : "Chủ sân từ chối minh chứng chuyển khoản / hủy yêu cầu giữ sân.",
            cancelledAt: now,
            approvedById: admin.id,
            approvedAt: now,
          },
        });

        await tx.matchRequest.updateMany({
          where: { bookingId: { in: ids } },
          data: { status: MatchRequestStatus.CANCELLED },
        });

        await createUserNotification(tx, {
          userId: target.userId,
          type: NotificationType.BOOKING_REJECTED,
          title: `Đơn đặt ${target.court.name} bị từ chối`,
          message:
            note && note.length > 0
              ? `Chủ sân đã từ chối yêu cầu giữ sân (${ids.length} buổi): "${note}". Khung giờ đã được nhả lại.`
              : `Chủ sân đã từ chối minh chứng chuyển khoản (${ids.length} buổi). Vui lòng kiểm tra lại hoặc đặt lại khung giờ khác.`,
          linkUrl: "/my-bookings",
        });

        return {
          affectedCount: ids.length,
          status: BookingStatus.CANCELLED,
          paymentStatus: PaymentStatus.REJECTED,
          message: `Đã từ chối đơn của ${target.user.fullName} (${ids.length} buổi) và nhả sân về trạng thái trống ngay lập tức.`,
        };
      }

      for (const row of rows) {
        const nextPaymentStatus =
          decision === "APPROVE_PAID"
            ? PaymentStatus.PAID
            : decision === "APPROVE_DEPOSIT"
              ? PaymentStatus.DEPOSITED
              : PaymentStatus.UNPAID;

        const nextPaidAmount =
          decision === "APPROVE_PAID"
            ? row.totalPrice + row.serviceTotal
            : decision === "APPROVE_DEPOSIT"
              ? row.depositAmount > 0
                ? row.depositAmount
                : Math.round((row.totalPrice * 0.5) / 1000) * 1000
              : 0;

        await tx.booking.update({
          where: { id: row.id },
          data: {
            status: BookingStatus.CONFIRMED,
            paymentStatus: nextPaymentStatus,
            paidAmount: nextPaidAmount,
            holdExpiresAt: null,
            approvedById: admin.id,
            approvedAt: now,
            ...(decision === "APPROVE_PAID" || decision === "APPROVE_DEPOSIT"
              ? { paidAt: now }
              : {}),
            ...(note ? { paymentProofNote: note } : {}),
          },
        });
      }

      const decisionLabel =
        decision === "APPROVE_PAID"
          ? "Đã thanh toán 100%"
          : decision === "APPROVE_DEPOSIT"
            ? "Đã nhận cọc 50%"
            : "Xác nhận giữ sân (Thu tại quầy)";

      const dateStrVi = target.bookingDate
        .toISOString()
        .slice(0, 10)
        .split("-")
        .reverse()
        .join("/");

      await createUserNotification(tx, {
        userId: target.userId,
        type: NotificationType.BOOKING_APPROVED,
        title: `Chủ sân đã duyệt đơn ${target.court.name}!`,
        message: `Đơn đặt ngày ${dateStrVi} (${target.startTime}–${target.endTime}${
          ids.length > 1 ? ` · cả gói ${ids.length} buổi` : ""
        }) đã được chốt chính thức (${decisionLabel}).`,
        linkUrl: `/invoice/${target.id}`,
      });

      return {
        affectedCount: ids.length,
        status: BookingStatus.CONFIRMED,
        paymentStatus:
          decision === "APPROVE_PAID"
            ? PaymentStatus.PAID
            : decision === "APPROVE_DEPOSIT"
              ? PaymentStatus.DEPOSITED
              : PaymentStatus.UNPAID,
        message: `Đã duyệt chốt đơn của ${target.user.fullName} tại ${target.court.name} (${ids.length} buổi · ${decisionLabel})!`,
      };
    });

    if (!result) {
      return NextResponse.json(
        { error: "Không tìm thấy đơn đặt sân cần duyệt." },
        { status: 404 },
      );
    }

    return NextResponse.json({ success: true, ...result }, { status: 200 });
  } catch (error: unknown) {
    console.error("[POST /api/admin/bookings/[id]/review] Lỗi duyệt đơn:", error);
    return NextResponse.json(
      { error: "Không thể xử lý duyệt đơn trên Neon lúc này." },
      { status: 500 },
    );
  }
}
