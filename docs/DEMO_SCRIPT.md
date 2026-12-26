# KỊCH BẢN DEMO BẢO VỆ ĐỒ ÁN (10 PHÚT LIỀN MẠCH)

> **Mục tiêu:** Trình diễn trọn vẹn giá trị thực tiễn + điểm ăn điểm kỹ thuật (AI Agent Human-in-the-loop, giao dịch nguyên tử PostgreSQL, tách biệt 2 cổng Khách/Admin chuẩn Alobo, POS & Thống kê BI) trong đúng 10 phút trước Hội đồng.

---

## Chuẩn bị trước giờ trình bày (1 phút)
1. Khởi chạy `npm run dev` (hoặc `npm run build && npm run start`) tại `http://localhost:3000`.
2. Mở tab `http://localhost:3000/api/health` xác nhận cả **Neon PostgreSQL** (8 sân) và **Gemini API** đều báo `ok`.
3. Đảm bảo đang ở trạng thái **chưa đăng nhập** trên trang chủ `/` để bắt đầu câu chuyện tự nhiên từ góc nhìn người dùng thật.

---

## Kịch bản trình diễn 6 Màn (10 phút)

### Màn 1 — Ấn tượng Trang chủ Cụm 8 sân (`0:00 – 1:15`)
- **Mở:** `http://localhost:3000`
- **Thao tác:**
  1. Chỉ vào thẻ trạng thái trực tuyến góc phải: **Tổng giờ trống hôm nay trên 8 sân**, số kèo vãng lai đang mở và điểm đánh giá 5 sao.
  2. Bấm chuyển qua lại bộ lọc **Tất cả 8 sân → Cầu lông (4) → Pickleball (4)** cho Hội đồng thấy ảnh kiến trúc thực tế (thảm BWF, Yonex, USAPA Pro, Sân vườn mái vòm) và bảng giá động 3 khung (Giờ thường / Giờ vàng `17:00+` / Cuối tuần `T7–CN`).
- **Điểm nhấn nói với Hội đồng:** *"Hệ thống tách biệt hoàn toàn Cổng Khách hàng và Cổng Chủ sân (Admin), dữ liệu giờ trống được tính live từ PostgreSQL trên Neon."*

### Màn 2 — Đặt sân mượt mà + Luồng AI #4 & Luồng Đăng nhập không mất sân (`1:15 – 3:30`)
- **Mở:** `/booking` (vẫn đang **chưa đăng nhập**!)
- **Thao tác:**
  1. **Demo Luồng AI #4 (Đặt sân bằng ngôn ngữ tự nhiên):** Bấm 1 gợi ý nhanh *"Tìm 1 sân cầu lông tối mai từ 19h đến 21h"* → chỉ ra dải minh bạch **Skill `dat-san-ngon-ngu-tu-nhien` · Model · Tool `queryFreeCourts`** → bấm **"Chọn khung giờ này lên lưới →"** để lưới tự nhảy sang ngày mai và tô xanh đúng 2 tiếng!
  2. *(Tùy chọn)* Kéo chọn 1 khung giờ vắt mốc `16:00–18:00` để chỉ ra **động cơ tính giá 3 khung** tự động tách `1h thường + 1h giờ vàng`.
  3. Bấm **"Đăng nhập & Thanh toán ngay →"** → Modal hiện ngay trên trang `/booking`, **giữ nguyên 100% khung sân & tổng tiền** → bấm **"⚡ Dùng nhanh Khách Demo & Thanh toán ngay →"**.
  4. Hệ thống lập tức chuyển thẳng sang `/invoice/[id]` hiển thị **mã VietQR động**, **đồng hồ đếm ngược 15 phút (`mm:ss`)** → gõ ghi chú minh chứng và bấm **"Tôi đã chuyển khoản — Gửi Chủ sân duyệt"**.
- **Điểm nhấn:** *"Khách hàng online không bao giờ được phép tự duyệt đơn; toàn bộ kiểm tra trùng lịch chạy nguyên tử trong `prisma.$transaction` và tự động nhả sân nếu quá 15 phút không gửi minh chứng."*

### Màn 3 — Luồng AI #1 (Tìm vãng lai) & Luồng AI #2 (Cứu kèo hủy đột xuất) (`3:30 – 5:30`)
- **Mở:** `/matchmaking`
  1. Bấm **"Tìm kèo vãng lai với AI"** → chỉ rõ **Bảng Minh bạch AI** (`ghep-keo-thong-minh.md`, số lần gọi tool READ-ONLY `queryMatchRequests`), điểm tương thích và lý do ghép trình độ → bấm **"Xác nhận chốt kèo"** (Human-in-the-loop) ghi vào `MatchParticipant` (chống trùng bằng unique constraint DB).
- **Mở:** `/my-bookings`
  2. Chỉ ra đơn vừa đặt đang ở trạng thái **Chờ Chủ sân duyệt** và nút **Chuông Thông báo 🔔** trên Navbar.
  3. Bấm hủy 1 đơn đã chốt với tùy chọn **"Mô phỏng hủy sát giờ (< 6 tiếng)"** → chỉ ra **điểm uy tín bị trừ 10 điểm** và **Luồng AI #2 (`xu-ly-huy-keo-dot-xuat.md`)** tự động đề xuất 3 người rảnh lịch (loại trừ tài khoản bị khóa `isBlocked`), kèm ưu đãi giờ chót và tin nhắn mời tiếng Việt soạn sẵn.

### Màn 4 — Chuyển sang Cổng Quản trị Chủ sân (`/admin`) & Duyệt đơn + POS (`5:30 – 7:45`)
- **Mở:** Đăng xuất → `/login` → bấm **"Vào nhanh Cổng Chủ sân (Admin) →"**.
- **Thao tác:**
  1. Chỉ ra giao diện **Sidebar tối (`bg-slate-950`) tách biệt hoàn toàn** với Cổng Khách hàng.
  2. Vào **Duyệt đơn VietQR** → xem đơn khách vừa gửi ở Màn 2 → bấm **"✓ Duyệt thu 100%"** (hoặc Cọc 50%). *(Nhấn mạnh: ngay lập tức hệ thống bắn thông báo về Chuông 🔔 của khách hàng!)*
  3. Vào **Sơ đồ Điều hành 8 Sân (Live Court Board)** → bấm thẳng vào 1 ô sân đã chốt → bấm **Check-in nhận sân** → cộng nhanh **2 ống cầu + 2 nước Revive** (POS) → bấm mở trang **In Bill (`@media print`)** cho thấy tổng Bill `Tiền sân + Cầu/Nước` và mã VietQR cập nhật chính xác số tiền còn lại.

### Màn 5 — Dashboard Thống kê BI, Xuất Excel, Cài đặt VietQR & AI Cố vấn (#3) (`7:45 – 9:30`)
- **Thao tác:**
  1. Vào **Thống kê & Doanh thu**: Trình diễn **Biểu đồ Miền/Cột chồng (Recharts)** tách Tiền sân vs POS, **2 biểu đồ Donut** (Cầu lông vs Pickleball & Phương thức thanh toán), **Bản đồ nhiệt giờ vàng (8 Sân × 05:00–22:00)**, **Xếp hạng hiệu suất 8 sân**, nút **Xuất Excel (`.csv`)** và **Copy Chốt ca Zalo 1-Click**.
  2. Vào **Cài đặt Cụm sân & VietQR**: Đổi thử ngân hàng / STK và chỉ ra **mã VietQR xem trước đổi theo thời gian thực**.
  3. Quay lại **Tổng quan & AI Cố vấn (#3)**: Bấm câu hỏi nhanh *"Hôm nay tổng doanh thu bao nhiêu và khung giờ nào đang trống nhiều?"* → AI gọi tool đọc số liệu thật từ Neon và trả về KPI Cards + đề xuất kinh doanh.

### Màn 6 — Tổng kết kỹ thuật & Hỏi đáp (`9:30 – 10:00`)
- Nhấn mạnh 3 điểm mạnh kỹ thuật để chốt ấn tượng với Hội đồng:
  1. **Kiến trúc AI bền vững & có kiểm soát:** Runtime Skills Markdown tách rời prompt khỏi code, 100% Tool AI là `READ-ONLY`, Human-in-the-loop tuyệt đối, tự động retry & fallback model qua `callGeminiWithFallback`.
  2. **Toàn vẹn dữ liệu & Bảo mật thật:** 10 bảng quan hệ trên PostgreSQL Neon, Transaction chống đặt đè cả `PENDING`/`CONFIRMED`/`COMPLETED`, RBAC tách biệt tuyệt đối bằng HTTP-only Cookie ký HMAC-SHA256 và Zod validate 100% ranh giới.
  3. **Sẵn sàng vận hành thực tế:** Hỗ trợ đầy đủ Mobile Responsive, đặt tháng Smart Swap, bảng giá 3 khung, POS quầy dịch vụ, CRM chống bom sân và xuất báo cáo Excel.
