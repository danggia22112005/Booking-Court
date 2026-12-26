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
import { createBookingSchema } from "@/schemas/booking.schema";

class BookingApiError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "BookingApiError";
    this.statusCode = statusCode;
  }
}

function addDaysToDate(baseDateStr: string, days: number): { dateObj: Date; dateStr: string } {
  const dateObj = new Date(`${baseDateStr}T00:00:00.000Z`);
  dateObj.setUTCDate(dateObj.getUTCDate() + days);
  return {
    dateObj,
    dateStr: dateObj.toISOString().slice(0, 10),
  };
}

function formatDateVi(dateStr: string): string {
  const [yyyy, mm, dd] = dateStr.split("-");
  if (!yyyy || !mm || !dd) {
    return dateStr;
  }
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * POST /api/bookings
 * Tạo lịch đặt cho 1 hoặc nhiều sân cùng lúc (SINGLE hoặc RECURRING):
 * - Khách hàng (PLAYER): chọn hình thức thanh toán (VietQR 100%, Cọc 50%, Tại quầy) -> tạo đơn GIỮ CHỖ (PENDING),
 *   trả về invoiceUrl để quét VietQR & gửi minh chứng chuyển khoản chờ Chủ sân duyệt.
 * - Quản trị viên (ADMIN/COURT_OWNER với adminMode=true): chọn hình thức thanh toán & chốt CONFIRMED trực tiếp tại quầy.
 */
export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu gửi lên không phải định dạng JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = createBookingSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Thông tin đặt sân chưa hợp lệ.",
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

  // Bảo vệ quyền: Bắt buộc phải đăng nhập phiên hợp lệ (ngăn giả mạo userId khi gọi API trực tiếp)
  if (!sessionUser) {
    return NextResponse.json(
      { error: "Vui lòng đăng nhập tài khoản trước khi đặt sân." },
      { status: 401 },
    );
  }

  if (data.adminMode && !isAdminCheckout) {
    return NextResponse.json(
      { error: "Chỉ tài khoản Chủ sân / Quản trị viên mới được phép tạo đơn trực tiếp tại quầy." },
      { status: 403 },
    );
  }

  const targetUserId = isAdminCheckout ? data.userId : sessionUser.id;

  if (!isAdminCheckout && data.paymentMethod === "CASH") {
    return NextResponse.json(
      {
        error:
          "Hình thức Tiền mặt chỉ do Thu ngân / Chủ sân chọn tại quầy. Khách đặt online vui lòng chọn VietQR hoặc Thanh toán tại quầy.",
      },
      { status: 400 },
    );
  }

  const totalWeeks = data.bookingType === "RECURRING" ? (data.weeksCount ?? 4) : 1;
  // Gán chung 1 groupId cho đơn đặt cố định nhiều tuần HOẶC đơn đặt nhiều khung/nhiều sân cùng lúc để thanh toán & duyệt gộp 1 lần
  const shouldGroup = data.bookingType === "RECURRING" || data.items.length > 1;
  const recurringGroupId = shouldGroup ? randomUUID() : null;

  const sessionDates = Array.from({ length: totalWeeks }, (_, index) =>
    addDaysToDate(data.bookingDate, index * 7),
  );

  const uniqueCourtIds = Array.from(new Set(data.items.map((item) => item.courtId)));

  try {
    // Nhả các đơn giữ chỗ quá hạn 15 phút trước khi kiểm tra trùng lịch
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
        throw new BookingApiError("Không tìm thấy tài khoản người đặt sân.", 404);
      }

      if (!isAdminCheckout && user.isBlocked) {
        throw new BookingApiError(
          "Tài khoản của bạn đang bị tạm khóa quyền đặt sân online do vi phạm quy định hủy/bom sân. Vui lòng liên hệ quầy lễ tân.",
          403,
        );
      }

      // Chặn khách đặt khung giờ đã trôi qua theo giờ Việt Nam (+07:00)
      if (!isAdminCheckout) {
        const vnNow = getVietnamNowInfo();
        for (const item of data.items) {
          if (
            isPastSlotForDate(
              data.bookingDate,
              item.startTime,
              vnNow.todayStr,
              vnNow.currentMinutes,
            )
          ) {
            throw new BookingApiError(
              `Khung giờ ${item.startTime}–${item.endTime} ngày ${formatDateVi(data.bookingDate)} đã trôi qua. Vui lòng chọn khung giờ sắp tới!`,
              400,
            );
          }
        }
      }

      const courtById = new Map(courts.map((c) => [c.id, c]));

      for (const item of data.items) {
        const court = courtById.get(item.courtId);
        if (!court) {
          throw new BookingApiError("Có sân được chọn không tồn tại trong hệ thống.", 404);
        }
        if (court.status !== CourtStatus.ACTIVE) {
          throw new BookingApiError(
            `${court.name} hiện đang bảo trì, không thể đặt lịch.`,
            409,
          );
        }
        if (item.startTime < court.openTime || item.endTime > court.closeTime) {
          throw new BookingApiError(
            `Khung giờ ${item.startTime}–${item.endTime} nằm ngoài giờ hoạt động (${court.openTime}–${court.closeTime}) của ${court.name}.`,
            400,
          );
        }
      }

      // Kiểm tra trùng lịch với cả đơn CONFIRMED lẫn đơn PENDING đang giữ chỗ hợp lệ
      const conflictMessages: string[] = [];

      for (const item of data.items) {
        const court = courtById.get(item.courtId);
        if (!court) continue;

        const overlappingBookings = await tx.booking.findMany({
          where: {
            courtId: court.id,
            bookingDate: { in: sessionDates.map((s) => s.dateObj) },
            status: { in: ACTIVE_OCCUPYING_STATUSES },
            startTime: { lt: item.endTime },
            endTime: { gt: item.startTime },
          },
          orderBy: [{ bookingDate: "asc" }, { startTime: "asc" }],
          select: {
            bookingDate: true,
            startTime: true,
            endTime: true,
            status: true,
          },
        });

        for (const overlap of overlappingBookings) {
          const statusTag = overlap.status === BookingStatus.PENDING ? " [Đang giữ chỗ]" : "";
          conflictMessages.push(
            `${court.name} ngày ${formatDateVi(overlap.bookingDate.toISOString().slice(0, 10))} (${overlap.startTime}–${overlap.endTime})${statusTag}`,
          );
        }
      }

      if (conflictMessages.length > 0) {
        throw new BookingApiError(
          `Không thể đặt sân do khung giờ đã có người đặt hoặc đang giữ chỗ: ${conflictMessages.join("; ")}.`,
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

      // Xác định trạng thái thanh toán ban đầu cho luồng Admin tại quầy
      const resolvedAdminPayStatus: PaymentStatus = (() => {
        if (!isAdminCheckout) return PaymentStatus.UNPAID;
        if (data.adminInitialPaymentStatus) {
          return data.adminInitialPaymentStatus as PaymentStatus;
        }
        if (paymentMethod === PaymentMethod.PAY_AT_COUNTER) return PaymentStatus.UNPAID;
        if (paymentMethod === PaymentMethod.VIETQR_DEPOSIT_50) return PaymentStatus.DEPOSITED;
        return PaymentStatus.PAID;
      })();

      const createdBookings: Array<{
        id: string;
        courtId: string;
        courtName: string;
        bookingDate: string;
        startTime: string;
        endTime: string;
        totalPrice: number;
        depositAmount: number;
        status: BookingStatus;
        paymentStatus: PaymentStatus;
        bookingType: BookingType;
        recurringGroupId: string | null;
        matchRequestId: string | null;
      }> = [];

      let totalAmountVnd = 0;
      let totalDepositVnd = 0;

      for (const session of sessionDates) {
        for (const item of data.items) {
          const court = courtById.get(item.courtId);
          if (!court) continue;

          const pricePerBooking = calculateDynamicCourtPrice(
            session.dateStr,
            item.startTime,
            item.endTime,
            court,
          ).totalPriceVnd;
          const depositAmount = computeDepositAmount(pricePerBooking, paymentMethod);
          totalAmountVnd += pricePerBooking;
          totalDepositVnd += depositAmount;

          const paidAmount = isAdminCheckout
            ? resolvedAdminPayStatus === PaymentStatus.PAID
              ? pricePerBooking
              : resolvedAdminPayStatus === PaymentStatus.DEPOSITED
                ? depositAmount
                : 0
            : 0;

          const booking = await tx.booking.create({
            data: {
              courtId: court.id,
              userId: user.id,
              bookingType:
                data.bookingType === "RECURRING"
                  ? BookingType.RECURRING
                  : BookingType.SINGLE,
              recurringGroupId,
              bookingDate: session.dateObj,
              startTime: item.startTime,
              endTime: item.endTime,
              totalPrice: pricePerBooking,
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
            select: {
              id: true,
              bookingType: true,
              recurringGroupId: true,
              startTime: true,
              endTime: true,
              totalPrice: true,
              depositAmount: true,
              status: true,
              paymentStatus: true,
            },
          });

          let createdMatchRequestId: string | null = null;

          if (data.openForGuests && data.guestRecruitment) {
            const gr = data.guestRecruitment;
            const matchRequest = await tx.matchRequest.create({
              data: {
                creatorId: user.id,
                bookingId: booking.id,
                sportType: court.sportType,
                preferredDate: session.dateObj,
                startTime: item.startTime,
                endTime: item.endTime,
                district: court.district,
                currentPlayers: gr.currentPlayers,
                maxPlayers: gr.maxPlayers,
                feePerPlayer: gr.feePerPlayer,
                levelMin: gr.levelMin,
                levelMax: gr.levelMax,
                note:
                  gr.note && gr.note.length > 0
                    ? gr.note
                    : `Đã đặt ${court.name} (${item.startTime}–${item.endTime}), tuyển thêm vãng lai trình độ ${gr.levelMin.toFixed(1)}–${gr.levelMax.toFixed(1)}.`,
                status: MatchRequestStatus.OPEN,
              },
              select: { id: true },
            });

            createdMatchRequestId = matchRequest.id;

            await tx.matchParticipant.create({
              data: {
                matchRequestId: matchRequest.id,
                userId: user.id,
              },
            });
          }

          createdBookings.push({
            id: booking.id,
            courtId: court.id,
            courtName: court.name,
            bookingDate: session.dateStr,
            startTime: booking.startTime,
            endTime: booking.endTime,
            totalPrice: booking.totalPrice,
            depositAmount: booking.depositAmount,
            status: booking.status,
            paymentStatus: booking.paymentStatus,
            bookingType: booking.bookingType,
            recurringGroupId: booking.recurringGroupId,
            matchRequestId: createdMatchRequestId,
          });
        }
      }

      const bookedCourtNames = Array.from(
        new Set(createdBookings.map((b) => b.courtName)),
      );
      const courtsLabel =
        bookedCourtNames.length === 1
          ? (bookedCourtNames[0] ?? "sân đã chọn")
          : `${bookedCourtNames.length} sân (${bookedCourtNames.join(", ")})`;

      const firstBookingId = createdBookings[0]?.id ?? null;
      const methodLabel = PAYMENT_METHOD_LABELS[paymentMethod];

      // Gửi thông báo cho khách khi Chủ sân tạo lịch hộ tại quầy
      if (isAdminCheckout && firstBookingId) {
        await createUserNotification(tx, {
          userId: user.id,
          type: NotificationType.BOOKING_CREATED,
          title: `Chủ sân đã chốt lịch ${courtsLabel}`,
          message: `Lịch chơi ngày ${formatDateVi(data.bookingDate)} (${createdBookings.length} lượt · ${methodLabel}) đã được lễ tân xác nhận.`,
          linkUrl: `/invoice/${firstBookingId}`,
        });
      }

      const message = isAdminCheckout
        ? `Chủ sân đã tạo & chốt lịch ngay cho ${user.fullName} tại ${courtsLabel} (${createdBookings.length} lượt · ${methodLabel}).`
        : paymentMethod === PaymentMethod.PAY_AT_COUNTER
          ? `Đã gửi yêu cầu giữ chỗ ${courtsLabel} (${methodLabel}). Vui lòng chờ Chủ sân xác nhận duyệt đơn!`
          : `Đã giữ chỗ tạm thời ${CUSTOMER_HOLD_MINUTES} phút cho ${courtsLabel} (${methodLabel}). Vui lòng quét mã VietQR và gửi ảnh minh chứng để Chủ sân duyệt chốt sân!`;

      return {
        message,
        requiresApproval: !isAdminCheckout,
        bookingStatus: isAdminCheckout ? BookingStatus.CONFIRMED : BookingStatus.PENDING,
        paymentMethod,
        holdExpiresAt: holdExpiresAt ? holdExpiresAt.toISOString() : null,
        invoiceUrl: firstBookingId ? `/invoice/${firstBookingId}` : null,
        courtNames: bookedCourtNames,
        bookingType: data.bookingType,
        recurringGroupId,
        weeksCount: totalWeeks,
        bookingsCount: createdBookings.length,
        totalAmountVnd,
        totalDepositVnd,
        openForGuests: data.openForGuests,
        bookings: createdBookings,
      };
    });

    return NextResponse.json({ success: true, ...result }, { status: 201 });
  } catch (error: unknown) {
    if (error instanceof BookingApiError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.statusCode },
      );
    }

    console.error("[POST /api/bookings] Lỗi giao dịch đặt sân:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Không thể hoàn tất đặt sân trên Neon. Vui lòng thử lại sau.",
      },
      { status: 500 },
    );
  }
}
