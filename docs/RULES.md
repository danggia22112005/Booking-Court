# QUY CHUẨN LẬP TRÌNH & VẬN HÀNH DỰ ÁN (CODING RULES)

Tài liệu này quy định các tiêu chuẩn kỹ thuật bắt buộc xuyên suốt quá trình phát triển nền tảng **SmartCourt AI** (**Next.js 16 App Router · TypeScript · PostgreSQL Neon · Prisma 7 · `@google/genai` · Zod**).

---

## 1. Quy chuẩn TypeScript sạch (Clean TypeScript)

### 1.1. Cấu hình nghiêm ngặt
- Bắt buộc bật `"strict": true`, `"noUncheckedIndexedAccess": true` và `"noImplicitReturns": true` trong `tsconfig.json`.
- **Cấm sử dụng `any`:** Với dữ liệu chưa rõ kiểu (request body, JSON thô từ AI, lỗi `catch`), dùng `unknown` và thu hẹp kiểu bằng **Zod** hoặc Type Guard.
- Không lạm dụng ép kiểu (`as SomeType`) hay non-null assertion (`!`); luôn kiểm tra phần tử mảng trước khi dùng vì bật `noUncheckedIndexedAccess`.

### 1.2. Cấu trúc thư mục thực tế & Tách biệt trách nhiệm
- `prisma/` — `schema.prisma` (10 thực thể gồm `ClubSetting`), `seed.ts` (dữ liệu gốc), `seed-services.ts` (POS & đánh giá), `seed-pricing.ts` (bảng giá 3 khung), `seed-expand-courts.ts` (mở rộng an toàn lên 8 sân: 4 Cầu lông + 4 Pickleball & khởi tạo `ClubSetting`).
- `prisma.config.ts` — Cấu hình Prisma 7 nạp `.env.local` và chuyển sang direct URL của Neon cho thao tác schema.
- `src/app/` — Pages tách biệt 2 cổng: Cổng Khách hàng (`page.tsx` Trang chủ 8 sân, `booking/`, `matchmaking/`, `my-bookings/`, `profile/`, `login/`, `register/`), Hóa đơn phân quyền (`invoice/[id]/`), Cổng Quản trị Chủ sân (`admin/layout.tsx`, `admin/page.tsx`) và Route Handlers (`src/app/api/**`).
- `public/images/` — Bộ 10 ảnh kiến trúc thực tế đồng bộ (`hero-arena.jpg`, `pos-lounge.jpg`, 4 ảnh Cầu lông `court-badminton-*.jpg`, 4 ảnh Pickleball `court-pickleball-*.jpg`).
- `src/components/` — Giao diện React dùng `lucide-react` & `recharts` (`navbar.tsx`, `customer-navbar-shell.tsx`, `customer-footer.tsx`, `home-courts-gallery.tsx`, `notification-bell.tsx`, `inline-auth-modal.tsx`, `nl-booking-assistant.tsx`, `profile-workspace.tsx`, `auth-login-form.tsx`, `auth-register-form.tsx`, `booking-grid-workspace.tsx`, `monthly-booking-panel.tsx`, `matchmaking-workspace.tsx`, `my-bookings-workspace.tsx`, `admin-pos-workspace.tsx`, `admin-analytics-charts.tsx`, `admin-club-settings-panel.tsx`, `admin-live-court-board.tsx`, `admin-customers-crm.tsx`, `admin-ai-copilot.tsx`, `invoice-bill-view.tsx`).
- `src/schemas/` — Toàn bộ Zod schema & DTO dùng chung (`auth.schema.ts`, `matchmaking.schema.ts`, `booking.schema.ts`, `monthly-booking.schema.ts`, `cancellation.schema.ts`, `pos-admin.schema.ts`, `admin-copilot.schema.ts`, `notification-crm.schema.ts`, `settings-profile.schema.ts`).
- `src/lib/` — Tầng lõi server-only & tiện ích dùng chung: `prisma.ts`, `auth.ts`, `club-settings.ts`, `booking-draft.ts`, `pricing.ts` (tính giá động 3 khung dùng chung Client/Server, không import Prisma), `court-visuals.ts`, `booking-holds.ts`, `notifications.ts`, `live-board-queries.ts`, `pos-queries.ts`, `gemini-client.ts`, `skill-loader.ts`, `gemini-tools.ts`, `recovery-tools.ts`, `admin-copilot-tools.ts`.
- `src/skills/` — 4 file Runtime Skill Markdown (`ghep-keo-thong-minh.md`, `xu-ly-huy-keo-dot-xuat.md`, `co-van-chu-san.md`, `dat-san-ngon-ngu-tu-nhien.md`).
- `docs/` — Bộ tài liệu dự án & bảo vệ đồ án (`SPEC.md`, `RULES.md`, `DEMO_SCRIPT.md`, `ARCHITECTURE_REPORT.md`) + `README.md`.

### 1.3. Quy ước đặt tên & Xử lý lỗi
- File & thư mục: `kebab-case`; Component/Interface/Type: `PascalCase`; biến/hàm: `camelCase`; hằng số/env: `UPPER_SNAKE_CASE`.
- Không để khối `catch {}` rỗng (nuốt lỗi). Luôn ghi log ngắn ở phía server và trả thông báo lỗi **tiếng Việt** thân thiện ra client, không lộ stack trace hay lỗi SQL thô.

---

## 2. Quy chuẩn Ngôn ngữ: Comment & Giao diện Tiếng Việt

- **100% văn bản hiển thị cho người dùng** (tiêu đề, nút bấm, nhãn form, trạng thái, thông báo lỗi, phiếu in Bill, phản hồi và tin nhắn mời của AI) dùng **tiếng Việt có dấu, tự nhiên, lịch sự**.
- **Định dạng Việt Nam chuẩn:**
  - Tiền tệ: `Intl.NumberFormat('vi-VN')` kèm `VNĐ` (VD: `180.000 VNĐ`).
  - Ngày & Giờ: `dd/MM/yyyy`, đồng hồ 24h (`05:00 – 22:00`), tính toán thời gian theo múi giờ chuẩn `Asia/Ho_Chi_Minh` (`+07:00`).
- **Tên định danh trong code** (biến, hàm, bảng/cột DB, API path) giữ tiếng Anh kỹ thuật chuẩn; **comment & JSDoc** viết bằng **tiếng Việt có dấu**, giải thích rõ quy tắc nghiệp vụ.

---

## 3. Validate dữ liệu đầu vào bằng Zod (Bắt buộc)

Mọi dữ liệu đi qua ranh giới hệ thống đều **phải validate bằng `.safeParse()` của Zod** kèm thông báo lỗi tiếng Việt:
1. Request Body, Query Params và Dynamic Route Params (`[id]` UUID) trong mọi Route Handler (`src/app/api/**`).
2. Tham số đầu vào của mọi Function Calling Tool trước khi truy vấn Prisma.
3. Kết quả JSON có cấu trúc trả về từ Gemini API (không bao giờ tin output thô của LLM).
4. Biến môi trường (`DATABASE_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL`).

---

## 4. Bảo mật, Xác thực & Phân quyền 2 Cổng (Không hardcode)

- **Tuyệt đối không hardcode** `DATABASE_URL`, `GEMINI_API_KEY`, `AUTH_SECRET`, mật khẩu, token hay khóa bí mật vào mã nguồn, comment hoặc file `.md`.
- Chỉ lưu bí mật trong `.env.local` (được bỏ qua bởi `.gitignore`) và duy trì `.env.example` chỉ chứa giá trị mẫu (`!.env.example` trong `.gitignore`).
- **Cấm dùng tiền tố `NEXT_PUBLIC_`** cho mọi bí mật; toàn bộ lệnh gọi Gemini, Prisma và ký phiên đăng nhập chỉ chạy ở phía server.
- Không bao giờ `select` hoặc trả `passwordHash` ra API/Client Component.
- **Tách biệt quyền Khách hàng (`PLAYER`) và Chủ sân (`COURT_OWNER`/`ADMIN`):**
  - Mọi route nội bộ quản trị (`/admin/**`, `/api/admin/**`, `/api/admin/bookings/[id]/cancel`, `/api/admin/settings`, `/api/admin/reports/export`, `POST /api/services`, `POST /api/bookings/[id]/services`, `POST /api/ai/admin-copilot`) bắt buộc bảo vệ qua `requireAdminUser()` / `AdminLayout`.
  - Không trùng lặp luồng nhập liệu ở Cổng Chủ sân: mọi thao tác vận hành trực tiếp trên lượt sân (Check-in, POS Cầu/Nước, Thu tiền, Hủy sân gọi điện + AI cứu kèo) tập trung tại một trung tâm duy nhất là **Điều hành Sân & Quầy POS** (`AdminLiveCourtBoard`).
  - Route hồ sơ cá nhân (`/profile`, `/api/profile`) bảo vệ bằng `requireSessionUser()`, bắt buộc xác thực mật khẩu hiện tại qua `verifyPassword()` trước khi ghi băm mật khẩu `scrypt` mới.
  - Không bao giờ hardcode giới hạn số lượng sân (`take: 4`) trong truy vấn hoặc giao diện; mọi màn hình phải đọc động toàn bộ sân `ACTIVE` (hiện 8 sân: 4 Cầu lông + 4 Pickleball).
  - Khách hàng đặt sân online (`POST /api/bookings`, `POST /api/bookings/monthly`) bắt buộc có phiên đăng nhập hợp lệ (`401` nếu chưa đăng nhập, luôn lấy `sessionUser.id` chống giả mạo `userId`), kiểm tra cờ `isBlocked` (chặn tài khoản bom sân), chặn khung giờ đã trôi qua theo giờ Việt Nam (`UTC+7`), chống trùng lịch trên cả 3 trạng thái `ACTIVE_OCCUPYING_STATUSES` (`CONFIRMED`, `PENDING`, `COMPLETED`), luôn tính lại tiền theo bảng giá động 3 khung ở server (`calculateDynamicCourtPrice`) và tạo trạng thái giữ chỗ `PENDING` + `UNPAID`.
  - Giao diện Đặt sân (`/booking`) lưu nháp lựa chọn vào `sessionStorage` (`src/lib/booking-draft.ts`, hạn 30 phút) và mở `InlineAuthModal` khi khách chưa đăng nhập bấm đặt — đăng nhập/đăng ký xong tự động giữ nguyên khung giờ và chuyển thẳng sang `/invoice/[id]` để quét VietQR.
  - Đánh giá 5 sao (`POST /api/reviews`) chỉ chấp nhận đơn ở trạng thái `CONFIRMED` hoặc `COMPLETED`; hủy đơn giữ chỗ `PENDING` không bị trừ điểm uy tín và không kích hoạt luồng AI cứu kèo đột xuất.
  - Giao diện Khách hàng (`Navbar`, `/invoice/[id]` khi `viewerRole === "CUSTOMER"`) tuyệt đối không hiển thị tab Quản trị hay nút Thu ngân duyệt tiền.

---

## 5. Quy chuẩn Next.js 16 (App Router + Cache Components)

Dự án bật `cacheComponents: true` và `partialPrefetching: true` trong `next.config.ts`, vì vậy bắt buộc tuân thủ:
1. **Route Handlers (`GET` động):** Không dùng `export const dynamic = "force-dynamic"` (không hỗ trợ khi bật Cache Components). Thay vào đó gọi `await connection()` từ `next/server` ở đầu handler `GET` cần dữ liệu live.
2. **Export sạch trong `route.ts`:** File `route.ts` chỉ được export các HTTP handler (`GET`, `POST`, `PATCH`, `DELETE`, ...). Mọi hàm truy vấn/helper dùng chung phải đặt trong `src/lib/` (VD: `src/lib/pos-queries.ts`).
3. **Bọc `<Suspense>` cho dữ liệu runtime:** Mọi Server Component đọc `await connection()`, `await params`, `await searchParams`, truy vấn DB chưa cache, cũng như Client Component dùng `usePathname()` trong `layout.tsx` (VD: `<Navbar />`) đều phải nằm trong `<Suspense fallback={...}>`.
4. **Hỗ trợ in phiếu Bill:** Các thành phần UI không thuộc nội dung hóa đơn phải gắn class `no-print` (hoặc ẩn qua `@media print` trong `src/app/globals.css`).

---

## 6. Quy chuẩn AI Agent (Gemini Resilience) & Database (Neon + Prisma 7)

### 6.1. Lớp gọi Gemini chịu lỗi & Human-in-the-loop
- **Mọi route AI bắt buộc gọi qua `callGeminiWithFallback`** tại `src/lib/gemini-client.ts`:
  - Ưu tiên `process.env.GEMINI_MODEL`, mặc định `gemini-3.5-flash-lite` (đã kiểm chứng hoạt động ổn định).
  - Gặp `503` (quá tải) hoặc `429` (rate limit): ghi log gọn, chờ `1s → 2s` thử lại tối đa 2 lần rồi tự động fallback sang model kế tiếp trong chuỗi dự phòng (loại trùng).
  - Gặp `404` (model không hỗ trợ tài khoản): bỏ qua ngay sang model kế tiếp; gặp `401`/`403`: dừng ngay.
  - Ghi nhớ `activeModel` khỏe giữa các vòng tool-calling và trả về chính xác `modelUsed` lên Bảng Minh bạch UI.
- **Human-in-the-loop tuyệt đối:**
  - Mọi tool của Gemini chỉ đọc (`READ-ONLY`), giới hạn vòng lặp Function Calling `<= 5` bước.
  - Mọi đề xuất AI phải trả kèm `requiresUserConfirmation: true`; chỉ ghi DB khi người dùng bấm nút xác nhận gọi sang API chuyên biệt chạy trong `prisma.$transaction`.

### 6.2. Kết nối & An toàn dữ liệu Neon PostgreSQL (Prisma 7)
- `prisma.config.ts` nạp `.env.local` và tự động chuẩn hóa về **direct endpoint** (loại `-pooler` và `channel_binding`) cho lệnh schema (`prisma db push` / migrate) theo khuyến nghị Neon.
- Runtime app sử dụng singleton `prisma` tại `src/lib/prisma.ts` với `@prisma/adapter-pg` + `pg`.
- Mọi thao tác đặt sân (`SINGLE`/`RECURRING`, nhiều sân cùng lúc), hủy sân, đăng ký `MatchParticipant`, nhập dịch vụ POS (`BookingServiceItem`) và điều phối lấp trống đều chạy trong **`prisma.$transaction`**, tính giá từ DB phía server (không tin giá từ client) và tận dụng unique constraint ở tầng PostgreSQL (`@@unique([matchRequestId, userId])`, `@@unique([bookingId, serviceItemId])`, `bookingId @unique` trên `Review`).

---

## 7. Quy trình đồng bộ tài liệu & Kiểm tra trước khi bàn giao (Bắt buộc)

1. **Đồng bộ tài liệu sau mỗi mốc tính năng:** Mỗi khi hoàn thành một tính năng mới, bổ sung bảng DB, thêm API route hoặc thêm quy tắc kỹ thuật mới, **bắt buộc cập nhật lại cả `docs/SPEC.md` và `docs/RULES.md`** ngay khi xong việc.
2. **Checklist kiểm tra kỹ thuật trước khi báo hoàn thành:**
   - [ ] Chạy `npx next typegen` + `npx tsc --noEmit` đạt **0 lỗi TypeScript** (không có `any`).
   - [ ] Chạy `npm run build` thành công toàn bộ các route (bao gồm kiểm tra Next.js 16 Cache Components & `<Suspense>`).
   - [ ] Toàn bộ UI, lỗi validation Zod, phiếu Bill và phản hồi AI hiển thị tiếng Việt tự nhiên.
   - [ ] Không commit nhầm API key/secret trong `.env.local`.
   - [ ] Đã cập nhật đồng bộ `docs/SPEC.md` và `docs/RULES.md`.
