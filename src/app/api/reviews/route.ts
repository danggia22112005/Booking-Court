import { BookingStatus, Prisma } from "@prisma/client";
import { connection, NextResponse } from "next/server";
import { getCurrentSessionUser, isAdminRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { createReviewSchema } from "@/schemas/pos-admin.schema";

/**
 * GET /api/reviews
 * Trả về danh sách đánh giá 5 sao mới nhất từ khách hàng.
 */
export async function GET(): Promise<NextResponse> {
  await connection();

  try {
    const reviews = await prisma.review.findMany({
      orderBy: { createdAt: "desc" },
      take: 30,
      select: {
        id: true,
        bookingId: true,
        rating: true,
        comment: true,
        createdAt: true,
        user: { select: { fullName: true } },
        court: { select: { name: true, sportType: true } },
      },
    });

    return NextResponse.json(
      {
        reviews: reviews.map((r) => ({
          id: r.id,
          bookingId: r.bookingId,
          rating: r.rating,
          comment: r.comment,
          createdAt: r.createdAt.toISOString(),
          userName: r.user.fullName,
          courtName: r.court.name,
          sportType: r.court.sportType,
        })),
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    console.error("[GET /api/reviews] Lỗi tải đánh giá:", error);
    return NextResponse.json(
      { error: "Không thể tải danh sách đánh giá." },
      { status: 500 },
    );
  }
}

/**
 * POST /api/reviews
 * Khách hàng gửi đánh giá 5 sao cho lượt đặt sân (kế thừa chống spam từ DanhGia_65130700:
 * mỗi Booking chỉ được đánh giá duy nhất 1 lần).
 */
export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu gửi lên không phải JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = createReviewSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Thông tin đánh giá chưa hợp lệ.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const { bookingId, userId, rating, comment } = parsed.data;
  const sessionUser = await getCurrentSessionUser();
  const effectiveUserId =
    sessionUser && !isAdminRole(sessionUser.role) ? sessionUser.id : userId;

  try {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        userId: true,
        courtId: true,
        status: true,
        review: { select: { id: true } },
      },
    });

    if (!booking) {
      return NextResponse.json(
        { error: "Không tìm thấy lượt đặt sân cần đánh giá." },
        { status: 404 },
      );
    }

    if (booking.userId !== effectiveUserId) {
      return NextResponse.json(
        { error: "Chỉ người đặt lượt sân này mới có quyền gửi đánh giá." },
        { status: 403 },
      );
    }

    if (
      booking.status !== BookingStatus.CONFIRMED &&
      booking.status !== BookingStatus.COMPLETED
    ) {
      return NextResponse.json(
        {
          error:
            booking.status === BookingStatus.PENDING
              ? "Đơn đặt sân đang chờ Chủ sân duyệt, chưa thể gửi đánh giá."
              : "Không thể đánh giá lượt đặt sân đã bị hủy.",
        },
        { status: 409 },
      );
    }

    if (booking.review) {
      return NextResponse.json(
        { error: "Bạn đã gửi đánh giá cho lượt đặt sân này rồi!" },
        { status: 409 },
      );
    }

    const created = await prisma.review.create({
      data: {
        bookingId: booking.id,
        userId: booking.userId,
        courtId: booking.courtId,
        rating,
        comment,
      },
      select: {
        id: true,
        rating: true,
        comment: true,
        createdAt: true,
      },
    });

    return NextResponse.json(
      {
        success: true,
        message: "Cảm ơn bạn đã gửi đánh giá chất lượng sân!",
        review: created,
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "Bạn đã gửi đánh giá cho lượt đặt sân này rồi!" },
        { status: 409 },
      );
    }

    console.error("[POST /api/reviews] Lỗi tạo đánh giá:", error);
    return NextResponse.json(
      { error: "Không thể lưu đánh giá lúc này. Vui lòng thử lại sau." },
      { status: 500 },
    );
  }
}
