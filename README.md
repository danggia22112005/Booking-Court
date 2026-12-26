# SmartCourt AI — Nền tảng Đặt Sân Thể Thao & AI Agent Thông Minh

> **Đồ án tốt nghiệp / cuối kì CNTT** · Nền tảng quản lý & đặt sân **Cầu lông & Pickleball** (8 sân chuẩn thi đấu) tích hợp **POS Quầy dịch vụ**, **VietQR động**, **Biểu đồ Thống kê BI (Recharts)** và **4 AI Agent theo nguyên tắc Human-in-the-loop**.

---

## 1. Tính năng nổi bật

### Cổng Khách hàng (Customer Portal — Chuẩn Alobo)
- **Trang chủ Cụm 8 sân (`/`):** 10 ảnh kiến trúc sân & quầy lounge sắc nét, đồng hồ thống kê **tổng giờ trống hôm nay theo thời gian thực**, bộ lọc tương tác 8 sân (**4 sân Cầu lông** thảm BWF/Yonex + **4 sân Pickleball** USAPA/Sân vườn mái vòm), bảng giá 3 khung minh bạch, kèo vãng lai đang mở, bảng giá POS và đánh giá 5 sao.
- **Đặt sân Lưới ngày & Đặt tháng (`/booking`):**
  - Sơ đồ lưới ngang `05:00 – 22:00` chia ô 30 phút cho **cả 8 sân**, hỗ trợ đặt nhiều khung/nhiều sân cùng lúc, tự khóa khung giờ đã qua theo giờ Việt Nam (`UTC+7`), tự tính giá động 3 khung (Giờ thường / Giờ vàng `17:00+` / Cuối tuần `T7–CN`) kể cả ca vắt mốc `16:00–18:00`.
  - **Không bao giờ mất sân khi đăng nhập:** Tự lưu nháp vào `sessionStorage` (30 phút) + **Modal Đăng nhập/Đăng ký ngay tại chỗ** → đăng nhập xong chuyển thẳng sang trang quét mã VietQR `/invoice/[id]`.
  - **Đặt sân tháng (Smart Swap):** Quét toàn bộ 8 sân theo khoảng ngày + Thứ trong tuần, tự đề xuất ghép chuyển sân những ngày trùng để giữ trọn 100% buổi cả tháng.
  - **Luồng AI #4 — Đặt sân nhanh bằng tiếng Việt:** Gõ tự nhiên (*"Tìm 1 sân cầu lông tối mai 19h–21h"*) → AI quét sân trống thật trên Neon, tính giá động và bấm 1-click tô sẵn khung giờ lên lưới.
- **Tìm vãng lai AI (`/matchmaking` — Luồng AI #1):** Chấm điểm độ lệch trình độ (`1.0–5.0`), khu vực, phí chia đầu người → đề xuất Top 3 kèo vãng lai kèm **Bảng Minh bạch AI** (Skill/Model/Tools) → bấm chốt ghi `MatchParticipant` chống đăng ký trùng.
- **Lịch của tôi & Cứu kèo đột xuất (`/my-bookings` — Luồng AI #2):** Theo dõi trạng thái giữ chỗ/duyệt đơn, gửi đánh giá 5 sao chống spam, **Chuông Thông báo 🔔 thời gian thực**; khi hủy đơn đã chốt sát giờ (`< 6h`), tự trừ điểm uy tín và chạy AI tìm 3 ứng viên thế chỗ kèm tin nhắn mời soạn sẵn.
- **Hồ sơ cá nhân (`/profile`):** Tự cập nhật SĐT, khu vực, môn ưa thích, thanh trượt trình độ (`1.0–5.0`) và đổi mật khẩu thật (scrypt).
- **Hóa đơn & VietQR (`/invoice/[id]`):** Đồng hồ đếm ngược giữ chỗ `mm:ss`, mã VietQR tự gộp cả gói tháng/cọc 50%, nén & tải ảnh biên lai chuyển khoản, hỗ trợ in Bill (`@media print`).

### Cổng Quản trị Chủ sân (`/admin` — Sidebar tối tách biệt)
1. **Tổng quan & AI Cố vấn Chủ sân (Luồng AI #3):** KPI doanh thu, biểu đồ xu hướng 14 ngày & trợ lý AI trả lời tự nhiên doanh thu, công nợ QR, giờ trống, cầu/nước bán chạy.
2. **Sơ đồ Điều hành 8 Sân trực tiếp (Live Court Board):** Bấm vào ô đã đặt để **Check-in nhận sân**, duyệt QR, cộng nhanh **POS Cầu/Nước** & thu nốt tiền; bấm ô trống để tạo đơn hộ + thêm nhanh khách vãng lai.
3. **Hàng đợi Duyệt đơn VietQR:** Xem ảnh chụp biên lai khách gửi, duyệt 100% / cọc 50% / tại quầy hoặc Từ chối & Nhả sân (tự gửi thông báo tới khách).
4. **Đặt lịch tháng tại quầy:** Chủ sân chọn hình thức thu tiền và chốt ngay không cần chờ duyệt.
5. **POS Cầu/Nước & In Bill:** Cộng trừ ống cầu, nước lạnh, thuê vợt trên từng lượt sân.
6. **Khách hàng (CRM):** Thống kê tổng chi tiêu, số lần đặt/hủy, tạo nhanh khách vãng lai & bật/tắt **Khóa đặt sân online (chống bom sân)**.
7. **Thống kê & Doanh thu chuyên sâu (Recharts BI):** Biểu đồ Miền/Cột chồng Tiền sân vs POS, 2 biểu đồ Donut (Cầu lông vs Pickleball & Phương thức thanh toán), **Bản đồ nhiệt giờ vàng (8 Sân × 05:00–22:00)**, Xếp hạng hiệu suất 8 sân, Top POS bán chạy, **Xuất Excel (`.csv` UTF-8 BOM)** và **Copy Chốt ca Zalo 1-Click**.
8. **Bảng giá 8 Sân & Đánh giá 5 sao:** Chỉnh trực tiếp 3 mức giá & bật/tắt bảo trì từng sân.
9. **Cài đặt Cụm sân & VietQR động:** Đổi Tên cụm sân, Hotline, Ngân hàng & Số tài khoản VietQR có **xem trước mã QR trực tiếp** trước khi lưu lên Neon.

---

## 2. Công nghệ sử dụng

- **Framework:** Next.js `16.5` (App Router, Turbopack, Cache Components) · React `19` · TypeScript (`strict`)
- **UI & Biểu đồ:** Tailwind CSS `4` · `lucide-react` · `recharts`
- **Database & ORM:** PostgreSQL (**Neon Serverless**) · Prisma `7` (`@prisma/adapter-pg` + `pg`) — **10 bảng dữ liệu**
- **AI Agent:** Google Gemini (`@google/genai`) · Runtime Skills Markdown (`src/skills/*.md`) · Function Calling `READ-ONLY` · Lớp chịu lỗi `callGeminiWithFallback` (retry + model fallback)
- **Bảo mật & Validation:** Zod `4` trên mọi ranh giới · HTTP-only Cookie ký HMAC-SHA256 · Mật khẩu băm `scrypt`

---

## 3. Hướng dẫn cài đặt & chạy Local

> **Lưu ý trên Windows PowerShell:** Mặc định PowerShell chặn chạy script `.ps1` (`npm.ps1` / `npx.ps1`), vì vậy bạn hãy dùng **`npm.cmd`** và **`npx.cmd`** (xem mục **Windows PowerShell** bên dưới).

### Bước 1: Cài đặt thư viện

**Cách 1 — Terminal (Command Prompt `cmd` / Git Bash / macOS / Linux):**
```bash
npm install
```

**Cách 2 — Windows PowerShell:**
```powershell
npm.cmd install
```

### Bước 2: Cấu hình biến môi trường (`.env.local`)
Sao chép từ `.env.example` và điền thông tin thật của bạn:
```env
DATABASE_URL="postgresql://..."
GEMINI_API_KEY="AIza..."
GEMINI_MODEL="gemini-3.5-flash-lite"
AUTH_SECRET="chuoi-bi-mat-toi-thieu-32-ky-tu"
```

### Bước 3: Đồng bộ Database & Dữ liệu mẫu lên Neon

**Cách 1 — Terminal (`cmd` / Git Bash / macOS / Linux):**
```bash
npx prisma db push
npx prisma generate
npx tsx --env-file=.env.local prisma/seed.ts
npx tsx --env-file=.env.local prisma/seed-services.ts
npx tsx --env-file=.env.local prisma/seed-pricing.ts
npx tsx --env-file=.env.local prisma/seed-expand-courts.ts
```

**Cách 2 — Windows PowerShell:**
```powershell
npx.cmd prisma db push
npx.cmd prisma generate
npx.cmd tsx --env-file=.env.local prisma/seed.ts
npx.cmd tsx --env-file=.env.local prisma/seed-services.ts
npx.cmd tsx --env-file=.env.local prisma/seed-pricing.ts
npx.cmd tsx --env-file=.env.local prisma/seed-expand-courts.ts
```

### Bước 4: Khởi chạy máy chủ local

**Cách 1 — Terminal (`cmd` / Git Bash / macOS / Linux):**
```bash
# Chế độ lập trình (hot-reload)
npm run dev

# Hoặc chạy bản tối ưu production trên máy local
npm run build
npm run start
```

**Cách 2 — Windows PowerShell:**
```powershell
# Chế độ lập trình (hot-reload)
npm.cmd run dev

# Hoặc chạy bản tối ưu production trên máy local
npm.cmd run build
npm.cmd run start
```

*(Tùy chọn: Nếu muốn dùng thẳng lệnh `npm` trên PowerShell mà không cần thêm `.cmd`, bạn chỉ cần chạy 1 lần duy nhất: `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`.)*

Mở trình duyệt tại: **http://localhost:3000** (kiểm tra nhanh sức khỏe Neon + Gemini tại `http://localhost:3000/api/health`).

---

## 4. Tài khoản Demo 1-Click
Tại trang `/login` (hoặc ngay trong Modal thanh toán tại `/booking`), hệ thống có sẵn nút đăng nhập nhanh:
- **Khách hàng Demo (`PLAYER`):** Xem lịch trống 8 sân, đặt sân VietQR, tìm vãng lai AI, hủy kèo, đổi hồ sơ.
- **Chủ sân / Quản trị Demo (`ADMIN`):** Toàn quyền vào `/admin` (Live Board 8 sân, Duyệt VietQR, POS, CRM, Biểu đồ Thống kê, Cài đặt VietQR động, AI Cố vấn).

---

## 5. Tài liệu đi kèm trong `docs/`
- [`docs/SPEC.md`](docs/SPEC.md): Đặc tả chức năng, ERD 10 bảng, 4 luồng AI & danh mục API.
- [`docs/RULES.md`](docs/RULES.md): Quy chuẩn mã nguồn TypeScript, Zod, bảo mật & Next.js 16.
- [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md): Kịch bản trình diễn 10 phút liền mạch khi bảo vệ đồ án.
- [`docs/ARCHITECTURE_REPORT.md`](docs/ARCHITECTURE_REPORT.md): Bộ sơ đồ Mermaid (Kiến trúc, Use-Case, ERD, Sequence Diagram) & kết quả kiểm thử E2E sẵn sàng đưa vào báo cáo luận văn.
