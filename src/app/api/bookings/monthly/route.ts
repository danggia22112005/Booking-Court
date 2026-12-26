import { randomUUID } from "node:crypto";
import {
  BookingStatus,
  BookingType,
  CourtStatus,
  MatchRequestStatus,
  NotificationType,
  PaymentMethod,
  PaymentStatus,
} from "@prisma/client";
import { NextResponse } from "next/server";
import { getCurrentSessionUser, isAdminRole } from "@/lib/auth";
import {
  ACTIVE_OCCUPYING_STATUSES,
  computeDepositAmount,
  CUSTOMER_HOLD_MINUTES,
  getVietnamNowInfo,
  PAYMENT_METHOD_LABELS,
  releaseExpiredPendingBookings,
} from "@/lib/booking-holds";
import { createUserNotification } from "@/lib/notifications";
import { calculateDynamicCourtPrice, isPastSlotForDate } from "@/lib/pricing";
import { prisma } from "@/lib/prisma";
import { createMonthlyBookingSchema } from "@/schemas/monthly-booking.schema";

class MonthlyBookingError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "MonthlyBookingError";
    this.statusCode = statusCode;
  }
}

function formatDateVi(dateStr: string): string {
  const [yyyy, mm, dd] = dateStr.split("-");
  if (!yyyy || !mm || !dd) return dateStr;
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * POST /api/bookings/monthly
 * Xác nhận đặt trọn gói lịch cố định theo tháng (1 sân cố định hoặc Ghép sân Smart Swap):
 * - Khách hàng (PLAYER): chọn hình thức thanh toán (VietQR 100%, Đặt cọc 50%, Tại quầy) -> tạo gói GIỮ CHỖ (PENDING),
 *   trả về invoiceUrl để quét 1 mã VietQR chung cho cả gói tháng & tải minh chứng chờ Chủ sân duyệt.
 * - Quản trị viên (ADMIN/COURT_OWNER với adminMode=true): chọn hình thức thu tiền hộ khách và chốt CONFIRMED ngay.
 */
export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu đặt lịch tháng không phải JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = createMonthlyBookingSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Thông tin xác nhận đặt lịch tháng chưa hợp lệ.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const data = parsed.data;
  const sessionUser = await getCurrentSessionUser();
  const isAdminCheckout = Boolean(
    data.adminMode && sessionUser && isAdminRole(sessionUser.role),
  );

  if (!sessionUser) {
    return NextResponse.json(
      { error: "Vui lòng đăng nhập tài khoản trước khi đặt lịch tháng." },
      { status: 401 },
    );
  }

  if (data.adminMode && !isAdminCheckout) {
    return NextResponse.json(
      { error: "Chỉ Chủ sân / Quản trị viên mới được phép tạo gói tháng trực tiếp tại quầy." },
      { status: 403 },
    );
  }

  const targetUserId = isAdminCheckout ? data.userId : sessionUser.id;

  if (!isAdminCheckout && data.paymentMethod === "CASH") {
    return NextResponse.json(
      {
        error:
          "Hình thức Tiền mặt chỉ dành cho thu ngân tại quầy. Vui lòng chọn Chuyển khoản VietQR 100%, Cọc 50% hoặc Thanh toán tại quầy.",
      },
      { status: 400 },
    );
  }

  const { sessions, openForGuests, guestRecruitment } = data;
  const recurringGroupId = randomUUID();
  const uniqueCourtIds = Array.from(new Set(sessions.map((s) => s.courtId)));

  try {
    await releaseExpiredPendingBookings();

    const result = await prisma.$transaction(async (tx) => {
      const [user, courts] = await Promise.all([
        tx.user.findUnique({
          where: { id: targetUserId },
          select: { id: true, fullName: true, isBlocked: true },
        }),
        tx.court.findMany({
          where: { id: { in: uniqueCourtIds } },
          select: {
            id: true,
            name: true,
            sportType: true,
            district: true,
            pricePerHour: true,
            peakPricePerHour: true,
            weekendPricePerHour: true,
            peakStartTime: true,
            openTime: true,
            closeTime: true,
            status: true,
          },
        }),
      ]);

      if (!user) {
        throw new MonthlyBookingError("Không tìm thấy tài khoản người đặt sân.", 404);
      }

      if (!isAdminCheckout && user.isBlocked) {
        throw new MonthlyBookingError(
          "Tài khoản của bạn đang bị tạm khóa quyền đặt sân online. Vui lòng liên hệ quầy lễ tân.",
          403,
        );
      }

      const courtById = new Map(courts.map((c) => [c.id, c]));
      const conflicts: string[] = [];
      const vnNow = getVietnamNowInfo();

      // 1. Verify-on-Commit: kiểm tra tất cả buổi tháng không quá giờ và không trùng CONFIRMED/PENDING/COMPLETED
      for (const session of sessions) {
        if (
          !isAdminCheckout &&
          isPastSlotForDate(
            session.bookingDate,
            session.startTime,
            vnNow.todayStr,
            vnNow.currentMinutes,
          )
        ) {
          throw new MonthlyBookingError(
            `Buổi ngày ${formatDateVi(session.bookingDate)} (${session.startTime}–${session.endTime}) đã trôi qua. Vui lòng chọn ngày bắt đầu mới!`,
            400,
          );
        }

        const court = courtById.get(session.courtId);
        if (!court) {
          throw new MonthlyBookingError("Có sân trong danh sách không tồn tại.", 404);
        }
        if (court.status !== CourtStatus.ACTIVE) {
          throw new MonthlyBookingError(
            `${court.name} hiện đang bảo trì, không thể đặt lịch tháng.`,
            409,
          );
        }
        if (session.startTime < court.openTime || session.endTime > court.closeTime) {
          throw new MonthlyBookingError(
            `Khung giờ ${session.startTime}–${session.endTime} vượt ngoài giờ hoạt động của ${court.name}.`,
            400,
          );
        }

        const dateObj = new Date(`${session.bookingDate}T00:00:00.000Z`);
        const overlap = await tx.booking.findFirst({
          where: {
            courtId: court.id,
            bookingDate: dateObj,
            status: { in: ACTIVE_OCCUPYING_STATUSES },
            startTime: { lt: session.endTime },
            endTime: { gt: session.startTime },
          },
          select: { startTime: true, endTime: true, status: true },
        });

        if (overlap) {
          conflicts.push(
            `${court.name} ngày ${formatDateVi(session.bookingDate)} (${overlap.startTime}–${overlap.endTime})`,
          );
        }
      }

      if (conflicts.length > 0) {
        throw new MonthlyBookingError(
          `Có buổi vừa bị người khác đặt/giữ chỗ trước khi bạn xác nhận: ${conflicts.join("; ")}. Vui lòng bấm Kiểm tra lại lịch tháng!`,
          409,
        );
      }

      const now = new Date();
      const paymentMethod = data.paymentMethod as PaymentMethod;
      const holdExpiresAt =
        !isAdminCheckout &&
        (paymentMethod === PaymentMethod.VIETQR_FULL ||
          paymentMethod === PaymentMethod.VIETQR_DEPOSIT_50)
          ? new Date(now.getTime() + CUSTOMER_HOLD_MINUTES * 60 * 1000)
          : null;

      const resolvedAdminPayStatus: PaymentStatus = (() => {
        if (!isAdminCheckout) return PaymentStatus.UNPAID;
        if (data.adminInitialPaymentStatus) {
          return data.adminInitialPaymentStatus as PaymentStatus;
        }
        if (paymentMethod === PaymentMethod.PAY_AT_COUNTER) return PaymentStatus.UNPAID;
        if (paymentMethod === PaymentMethod.VIETQR_DEPOSIT_50) return PaymentStatus.DEPOSITED;
        return PaymentStatus.PAID;
      })();

      // 2. Tạo toàn bộ các buổi RECURRING cùng recurringGroupId
      const createdBookings: Array<{
        id: string;
        courtName: string;
        bookingDate: string;
        startTime: string;
        endTime: string;
        totalPrice: number;
        depositAmount: number;
        status: BookingStatus;
        paymentStatus: PaymentStatus;
      }> = [];

      let totalAmountVnd = 0;
      let totalDepositVnd = 0;

      for (const session of sessions) {
        const court = courtById.get(session.courtId);
        if (!court) continue;

        const dateObj = new Date(`${session.bookingDate}T00:00:00.000Z`);
        const price = calculateDynamicCourtPrice(
          session.bookingDate,
          session.startTime,
          session.endTime,
          court,
        ).totalPriceVnd;
        const depositAmount = computeDepositAmount(price, paymentMethod);
        totalAmountVnd += price;
        totalDepositVnd += depositAmount;

        const paidAmount = isAdminCheckout
          ? resolvedAdminPayStatus === PaymentStatus.PAID
            ? price
            : resolvedAdminPayStatus === PaymentStatus.DEPOSITED
              ? depositAmount
              : 0
          : 0;

        const booking = await tx.booking.create({
          data: {
            courtId: court.id,
            userId: user.id,
            bookingType: BookingType.RECURRING,
            recurringGroupId,
            bookingDate: dateObj,
            startTime: session.startTime,
            endTime: session.endTime,
            totalPrice: price,
            paymentMethod,
            depositAmount,
            paidAmount,
            paymentStatus: isAdminCheckout ? resolvedAdminPayStatus : PaymentStatus.UNPAID,
            holdExpiresAt,
            approvedById: isAdminCheckout && sessionUser ? sessionUser.id : null,
            approvedAt: isAdminCheckout ? now : null,
            paidAt:
              isAdminCheckout &&
              (resolvedAdminPayStatus === PaymentStatus.PAID ||
                resolvedAdminPayStatus === PaymentStatus.DEPOSITED)
                ? now
                : null,
            status: isAdminCheckout ? BookingStatus.CONFIRMED : BookingStatus.PENDING,
          },
          select: { id: true, status: true, paymentStatus: true },
        });

        if (openForGuests && guestRecruitment) {
          const matchRequest = await tx.matchRequest.create({
            data: {
              creatorId: user.id,
              bookingId: booking.id,
              sportType: court.sportType,
              preferredDate: dateObj,
              startTime: session.startTime,
              endTime: session.endTime,
              district: court.district,
              currentPlayers: guestRecruitment.currentPlayers,
              maxPlayers: guestRecruitment.maxPlayers,
              feePerPlayer: guestRecruitment.feePerPlayer,
              levelMin: guestRecruitment.levelMin,
              levelMax: guestRecruitment.levelMax,
              note:
                guestRecruitment.note && guestRecruitment.note.length > 0
                  ? guestRecruitment.note
                  : `Lịch cố định tháng tại ${court.name} (${session.startTime}–${session.endTime}), tuyển thêm vãng lai trình ${guestRecruitment.levelMin.toFixed(1)}–${guestRecruitment.levelMax.toFixed(1)}.`,
              status: MatchRequestStatus.OPEN,
            },
            select: { id: true },
          });

          await tx.matchParticipant.create({
            data: {
              matchRequestId: matchRequest.id,
              userId: user.id,
            },
          });
        }

        createdBookings.push({
          id: booking.id,
          courtName: court.name,
          bookingDate: session.bookingDate,
          startTime: session.startTime,
          endTime: session.endTime,
          totalPrice: price,
          depositAmount,
          status: booking.status,
          paymentStatus: booking.paymentStatus,
        });
      }

      const courtNames = Array.from(new Set(createdBookings.map((b) => b.courtName)));
      const firstBookingId = createdBookings[0]?.id ?? null;
      const methodLabel = PAYMENT_METHOD_LABELS[paymentMethod];

      if (isAdminCheckout && firstBookingId) {
        await createUserNotification(tx, {
          userId: user.id,
          type: NotificationType.BOOKING_CREATED,
          title: `Chủ sân đã tạo gói lịch tháng (${createdBookings.length} buổi)`,
          message: `Gói lịch cố định tại ${courtNames.join(" + ")} (${methodLabel}) đã được lễ tân chốt thành công.`,
          linkUrl: `/invoice/${firstBookingId}`,
        });
      }

      const message = isAdminCheckout
        ? `Chủ sân đã tạo & chốt gói lịch tháng ${createdBookings.length} buổi (${courtNames.join(" + ")}) cho ${user.fullName} — ${methodLabel}.`
        : paymentMethod === PaymentMethod.PAY_AT_COUNTER
          ? `Đã gửi yêu cầu giữ gói lịch tháng ${createdBookings.length} buổi (${methodLabel}). Vui lòng chờ Chủ sân xác nhận duyệt gói!`
          : `Đã giữ chỗ tạm thời ${CUSTOMER_HOLD_MINUTES} phút cho gói lịch tháng ${createdBookings.length} buổi (${methodLabel}). Vui lòng quét mã VietQR & tải ảnh minh chứng để Chủ sân duyệt!`;

      return {
        recurringGroupId,
        requiresApproval: !isAdminCheckout,
        bookingStatus: isAdminCheckout ? BookingStatus.CONFIRMED : BookingStatus.PENDING,
        paymentMethod,
        holdExpiresAt: holdExpiresAt ? holdExpiresAt.toISOString() : null,
        invoiceUrl: firstBookingId ? `/invoice/${firstBookingId}` : null,
        sessionsCount: createdBookings.length,
        totalAmountVnd,
        totalDepositVnd,
        courtNames,
        openForGuests,
        bookings: createdBookings,
        message,
      };
    });

    return NextResponse.json({ success: true, ...result }, { status: 201 });
  } catch (error: unknown) {
    if (error instanceof MonthlyBookingError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.statusCode },
      );
    }

    console.error("[POST /api/bookings/monthly] Lỗi đặt lịch tháng:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Không thể hoàn tất đặt lịch cố định tháng trên Neon. Vui lòng thử lại.",
      },
      { status: 500 },
    );
  }
}
