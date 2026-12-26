import { connection, NextResponse } from "next/server";
import { z } from "zod";
import { loadInvoiceDto } from "@/lib/pos-queries";

const bookingIdParamSchema = z.string().uuid("Mã hóa đơn/đặt sân không hợp lệ");

/**
 * GET /api/bookings/[id]/invoice
 * Trả về chi tiết Bill hóa đơn (Tiền sân + Cầu/Nước + mã VietQR) cho lượt đặt sân.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  await connection();

  const { id } = await context.params;
  const parsed = bookingIdParamSchema.safeParse(id);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Mã hóa đơn không hợp lệ." },
      { status: 400 },
    );
  }

  try {
    const invoice = await loadInvoiceDto(parsed.data);
    if (!invoice) {
      return NextResponse.json(
        { error: "Không tìm thấy hóa đơn cho lượt đặt sân này." },
        { status: 404 },
      );
    }

    return NextResponse.json(invoice, { status: 200 });
  } catch (error: unknown) {
    console.error("[GET /api/bookings/[id]/invoice] Lỗi tải hóa đơn:", error);
    return NextResponse.json(
      { error: "Không thể tải hóa đơn lúc này." },
      { status: 500 },
    );
  }
}
