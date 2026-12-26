# ĐẶC TẢ DỰ ÁN (PROJECT SPECIFICATION)

> **Dự án:** SmartCourt AI — Nền tảng đặt sân thể thao (Cầu lông, Pickleball) tích hợp POS Quầy dịch vụ, In Bill VietQR và AI Agent ghép kèo vãng lai & điều phối lịch trống thông minh  
> **Quy mô:** Đồ án cuối kì CNTT (cá nhân, 8–10 tuần)  
> **Tech Stack:** Next.js 16 (App Router, TypeScript, Tailwind CSS) · PostgreSQL (Neon) · Prisma 7 · `@google/genai` (Gemini API) · Zod  
> **Cập nhật gần nhất:** 23/12/2026

---

## 1. Mục tiêu & Phạm vi hệ thống

### 1.1. Bối cảnh & Bài toán thực tế
Các cụm sân **Cầu lông** và **Pickleball** cùng người chơi thường gặp 4 điểm nghẽn lớn:
1. **Đặt sân & quản lý lịch cố định còn thủ công:** Khó quan sát khung giờ trống theo từng sân dạng lưới để đặt 1 hoặc nhiều sân cùng lúc, đặt ngày lẻ hoặc đặt cố định nhiều tuần.
2. **Tuyển vãng lai & ghép kèo đúng trình độ tốn thời gian:** Người đặt sân thiếu người phải đăng bài rời rạc lên nhóm chat; người chơi vãng lai khó tìm kèo hợp trình độ, rõ phí chia đầu người và đúng khung giờ rảnh.
3. **Lãng phí sân trống khi hủy kèo đột xuất:** Hủy sát giờ (< 6 tiếng) khiến sân bị trống đột ngột hoặc kèo thiếu người phút chót.
4. **Tính tiền dịch vụ tại quầy (Cầu/Nước) và xuất Bill tách rời:** Chủ sân/nhân viên cần ghi nhận nhanh ống cầu, nước uống, thuê vợt trực tiếp vào đúng lượt sân đang chơi để tổng hợp hóa đơn (`Tiền sân + Tiền dịch vụ`) kèm mã VietQR và in Bill ngay.

### 1.2. Kiến trúc tách biệt 2 Cổng giao diện (Chuẩn Alobo)

Hệ thống tách biệt hoàn toàn **Cổng Khách hàng (Customer Portal)** và **Cổng Quản trị Chủ sân (Admin Portal)** về cả giao diện, điều hướng lẫn quyền hạn dữ liệu:

| Cổng | Đường dẫn | Trạng thái | Mô tả tóm tắt |
| :--- | :--- | :---: | :--- |
| **Xác thực & Phân quyền** | `/login`, `/register` | ✅ Hoàn thành | Đăng nhập Email/SĐT + Mật khẩu & Đăng ký Khách hàng thật bằng HTTP-only Cookie ký HMAC-SHA256 (`smartcourt_session`), kèm **2 nút Demo 1-Click** riêng cho Khách hàng và Chủ sân |
| **Khách — Trang chủ Cụm sân (Alobo)** | `/` | ✅ Hoàn thành | Trang chủ hiện đại có **bộ 10 ảnh kiến trúc thực tế cụm 8 sân (4 Cầu lông + 4 Pickleball) & quầy lounge** (`/images/*.jpg`), Hero glassmorphism hiển thị **số giờ trống hôm nay theo thời gian thực**, gallery 8 sân tương tác có bộ lọc môn (`Tất cả 8 sân` / `Cầu lông` / `Pickleball`), Bento Showcase **4 Trợ lý AI**, menu POS Cầu/Nước, kèo vãng lai đang mở, đánh giá 5 sao và Footer tách riêng |
| **Khách — Đặt sân lưới ngày & Tháng** | `/booking` | ✅ Hoàn thành | Giao diện sáng riêng cho Khách hàng: hỗ trợ **8 sân**, bộ lọc môn, **Luồng AI #4 Đặt sân nhanh bằng tiếng Việt** (tô sẵn khung giờ lên lưới 1-click), ảnh thumbnail từng sân, tự khóa khung giờ đã qua, tô nổi Giờ vàng `17:00+`, tự tính giá 3 khung, **Đặt sân tháng + Smart Swap**, **lưu nháp `sessionStorage` + `InlineAuthModal`** (đăng nhập xong không mất sân, chuyển thẳng sang VietQR) và thanh thanh toán dính cuối màn hình cho Mobile |
| **Khách — Tìm vãng lai AI** | `/matchmaking` | ✅ Hoàn thành | **Luồng AI #1** — Nạp skill `ghep-keo-thong-minh.md`, Function Calling READ-ONLY trên Neon, Bảng Minh bạch Skill/Model/Tools, 3 thẻ đề xuất & chốt kèo ghi `MatchParticipant` (tự gửi thông báo tới chủ kèo, tự nhả giữ chỗ quá hạn & chặn tài khoản bị khóa) |
| **Khách — Lịch của tôi, Hồ sơ & Thông báo** | `/my-bookings`, `/profile`, Navbar 🔔 | ✅ Hoàn thành | **Chuông Thông báo (`Notification`)** thời gian thực; theo dõi đơn giữ chỗ (`PENDING` cho **Hủy giữ chỗ** không trừ uy tín/không gọi AI), đánh giá 5 sao (`CONFIRMED`/`COMPLETED`), hủy đơn đã chốt sát giờ kích hoạt **Luồng AI #2**; trang **`/profile`** tự cập nhật trình độ (`1.0–5.0`), môn ưa thích, SĐT & đổi mật khẩu thật |
| **Thanh toán VietQR & In Bill (Phân quyền)** | `/invoice/[id]` | ✅ Hoàn thành | **Thanh tiến trình 3 bước** (`Chọn sân` → `Quét VietQR` → `Chủ sân duyệt`), khung VietQR nền tối sắc nét (`-compact2.png`) đọc trực tiếp từ `ClubSetting`, **nút Copy 1 chạm** (STK, Số tiền, Nội dung CK), đồng hồ đếm ngược 15:00 (`mm:ss`), vùng tải ảnh biên lai kéo thả. **Chủ sân:** Xem ảnh biên lai, Duyệt 100%/Cọc 50%/Từ chối & Nhả sân, hiển thị giờ Check-in & In Bill (`@media print`) |
| **Chủ sân — Cổng Quản trị (Admin Sidebar)** | `/admin` | ✅ Hoàn thành | Giao diện **Sidebar tối (`bg-slate-950`) tinh gọn 7 phân hệ không trùng lặp** (có Mobile Drawer): (1) **Tổng quan, Biểu đồ 14 ngày & AI Cố vấn (#3)**; (2) **Điều hành Sân & Quầy POS (Hợp nhất)** — click ô đã đặt để Check-in, Duyệt QR, gọi Cầu/Nước POS, thu nốt tiền, hoặc **Hủy sân khi khách gọi điện báo hủy** (3 chính sách cọc + trừ uy tín + tự mở **AI #2 cứu kèo lấp trống 1-click**); click ô trống để đặt hộ & tạo khách vãng lai; (3) **Duyệt đơn VietQR**; (4) **Đặt lịch tháng**; (5) **Khách hàng CRM**; (6) **Thống kê BI (Recharts + Heatmap 8 sân + Xuất Excel `.csv` + Zalo) & Lịch sử Hóa đơn**; (7) **Cấu hình Sân, Menu Quầy & VietQR động** (3 tab con gọn gàng) |

---

## 2. Kiến trúc cơ sở dữ liệu: 10 Thực thể trên PostgreSQL (Neon)

### 2.1. Sơ đồ quan hệ thực thể (ERD)

```mermaid
erDiagram
    USER ||--o{ COURT : "sở hữu (chủ sân)"
    USER ||--o{ BOOKING : "đặt sân (SINGLE / RECURRING)"
    COURT ||--o{ BOOKING : "có các lượt đặt"
    BOOKING ||--o| MATCH_REQUEST : "mở tuyển vãng lai"
    USER ||--o{ MATCH_REQUEST : "tạo kèo vãng lai"
    MATCH_REQUEST ||--o{ MATCH_PARTICIPANT : "có vãng lai đăng ký"
    USER ||--o{ MATCH_PARTICIPANT : "tham gia (unique)"
    BOOKING ||--o{ BOOKING_SERVICE_ITEM : "gọi Cầu/Nước/Thuê vợt"
    SERVICE_ITEM ||--o{ BOOKING_SERVICE_ITEM : "thuộc danh mục POS"
    BOOKING ||--o| REVIEW : "được đánh giá (unique)"
    USER ||--o{ REVIEW : "viết đánh giá 5 sao"
    COURT ||--o{ REVIEW : "nhận đánh giá"
    USER ||--o{ NOTIFICATION : "nhận thông báo"
```

### 2.2. Chi tiết 10 bảng dữ liệu (`prisma/schema.prisma`)

#### 1. `User` (`users`)
| Trường | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | Định danh duy nhất |
| `email` | `VARCHAR(255)` | UNIQUE, NOT NULL | Email tài khoản |
| `passwordHash` | `TEXT` | NOT NULL | Mật khẩu đã băm |
| `fullName` / `phone` | `VARCHAR` | `fullName` NOT NULL | Họ tên & SĐT liên hệ |
| `role` | `UserRole` | default `'PLAYER'` | `'PLAYER'` \| `'COURT_OWNER'` \| `'ADMIN'` |
| `preferredSport` | `PreferredSport` | default `'BADMINTON'` | `'BADMINTON'` \| `'PICKLEBALL'` \| `'BOTH'` |
| `skillLevel` | `NUMERIC(2,1)` | NOT NULL (`1.0..5.0`) | Trình độ chuẩn hóa |
| `preferredDistrict` | `VARCHAR(100)` | NULLABLE | Khu vực quen thuộc |
| `reliabilityScore` / `isBlocked` | `INTEGER` / `BOOLEAN` | `100` / `false` | Điểm uy tín (`0..100`) & cờ khóa đặt sân online (chống bom sân do Admin bật/tắt) |

#### 2. `Court` (`courts`)
| Trường | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | Định danh sân (`Sân 1` – `Sân 8`: 4 Cầu lông + 4 Pickleball) |
| `ownerId` | `UUID` | FK → `users.id` | Chủ sân quản lý |
| `name` | `VARCHAR(150)` | NOT NULL | Tên sân |
| `sportType` | `SportType` | NOT NULL | `'BADMINTON'` \| `'PICKLEBALL'` |
| `address` / `district` | `TEXT` / `VARCHAR` | NOT NULL | Địa chỉ & quận/huyện |
| `pricePerHour` / `peakPricePerHour` / `weekendPricePerHour` | `INTEGER` | `pricePerHour` NOT NULL | Bảng giá động 3 khung (VNĐ/giờ): Giờ thường (T2–T6) · Giờ vàng tối · Cuối tuần (T7–CN) |
| `peakStartTime` | `VARCHAR(5)` | default `'17:00'` | Mốc bắt đầu tính giá Giờ vàng (chủ sân cấu hình được) |
| `openTime` / `closeTime` | `VARCHAR(5)` | NOT NULL | Khung mở cửa (`"05:00"` – `"22:00"`) |
| `isIndoor` | `BOOLEAN` | default `true` | Sân trong nhà hay ngoài trời |
| `status` | `CourtStatus` | default `'ACTIVE'` | `'ACTIVE'` \| `'MAINTENANCE'` |

#### 3. `Booking` (`bookings`)
| Trường | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | Định danh lượt đặt sân (mã Bill: `HD-XXXXXXXX`) |
| `courtId` / `userId` | `UUID` | FK → `courts`, `users` | Sân & người đặt |
| `bookingType` | `BookingType` | default `'SINGLE'` | `'SINGLE'` (ngày lẻ) \| `'RECURRING'` (cố định nhiều tuần) |
| `recurringGroupId` | `UUID` | NULLABLE | Mã nhóm chung cho tất cả buổi thuộc cùng đơn cố định |
| `bookingDate` | `DATE` | NOT NULL | Ngày chơi (`YYYY-MM-DD`) |
| `startTime` / `endTime` | `VARCHAR(5)` | NOT NULL | Khung giờ 24h bước 30 phút (`"HH:mm"`) |
| `totalPrice` | `INTEGER` | NOT NULL | Tiền thuê sân (VNĐ, luôn tính phía server) |
| `serviceTotal` | `INTEGER` | default `0` | Tổng tiền dịch vụ Cầu/Nước phát sinh trên sân (VNĐ) |
| `paymentMethod` | `PaymentMethod` | default `'VIETQR_FULL'` | `'VIETQR_FULL'` \| `'VIETQR_DEPOSIT_50'` \| `'PAY_AT_COUNTER'` \| `'CASH'` (chỉ Admin) |
| `depositAmount` / `paidAmount` | `INTEGER` | default `0` | Số tiền yêu cầu cọc/chuyển trước & số tiền Chủ sân đã xác nhận thu (VNĐ) |
| `paymentStatus` | `PaymentStatus` | default `'UNPAID'` | `'UNPAID'` \| `'PENDING_APPROVAL'` \| `'DEPOSITED'` \| `'PAID'` \| `'REJECTED'` |
| `paymentProofNote` / `paymentProofImage` | `TEXT` | NULLABLE | Ghi chú giao dịch & ảnh chụp biên lai chuyển khoản VietQR (Data URL nén) |
| `holdExpiresAt` | `TIMESTAMPTZ` | NULLABLE | Hạn giữ chỗ 15 phút cho đơn khách VietQR chưa gửi minh chứng (tự động nhả sân nếu quá hạn) |
| `approvedById` / `approvedAt` / `checkedInAt` / `paidAt` | `UUID` / `TIMESTAMPTZ` | NULLABLE | Dấu vết Chủ sân duyệt chốt đơn, thời điểm khách Check-in nhận sân & thời điểm thu tiền |
| `status` | `BookingStatus` | default `'CONFIRMED'` | `'PENDING'` (giữ chỗ chờ duyệt) \| `'CONFIRMED'` (đã chốt) \| `'CANCELLED'` \| `'COMPLETED'` |
| `cancelReason` / `cancelledAt` | `TEXT` / `TIMESTAMPTZ` | NULLABLE | Lý do & thời điểm hủy / từ chối |

> **Chống trùng lịch nguyên tử & Tự động nhả chỗ:** Trước khi đọc lịch hoặc đặt sân, `releaseExpiredPendingBookings()` tự hủy các đơn `PENDING + UNPAID` đã quá `holdExpiresAt` (15 phút). Toàn bộ các trạng thái đang chiếm dụng sân (`ACTIVE_OCCUPYING_STATUSES = [CONFIRMED, PENDING, COMPLETED]`) đều được kiểm tra chống trùng nguyên tử bên trong `prisma.$transaction` ở cả đặt ngày, đặt tháng, chốt kèo AI và điều phối lấp trống. Khách đặt online bắt buộc có phiên đăng nhập hợp lệ (`401` nếu chưa đăng nhập), không bao giờ được tự chốt `CONFIRMED` hay `PAID`; chỉ Admin tại `/admin` mới được chọn `CASH`/chốt trực tiếp hoặc bấm duyệt đơn!

#### 4. `MatchRequest` (`match_requests`)
| Trường | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | Định danh kèo tuyển vãng lai |
| `creatorId` | `UUID` | FK → `users.id` | Chủ sân/người đặt mở kèo |
| `bookingId` | `UUID` | FK → `bookings.id`, UNIQUE, NOT NULL | Gắn trực tiếp 1–1 với `Booking` đã xác nhận |
| `sportType` / `preferredDate` / `startTime` / `endTime` / `district` | — | NOT NULL | Thông tin lịch & môn đồng bộ theo `Booking` |
| `currentPlayers` / `maxPlayers` | `INTEGER` | NOT NULL | Sĩ số hiện có / sĩ số tối đa |
| `feePerPlayer` | `INTEGER` | NOT NULL | Phí vãng lai mỗi người (VNĐ) |
| `levelMin` / `levelMax` | `NUMERIC(2,1)` | NOT NULL (`1.0..5.0`) | Khoảng trình độ tuyển |
| `status` | `MatchRequestStatus` | default `'OPEN'` | `'OPEN'` \| `'MATCHED'` \| `'CANCELLED'` \| `'EXPIRED'` |

#### 5. `MatchParticipant` (`match_participants`)
| Trường | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | Định danh lượt đăng ký vãng lai |
| `matchRequestId` / `userId` | `UUID` | FK, `UNIQUE(matchRequestId, userId)` | Chống đăng ký trùng 1 kèo ở tầng DB |
| `joinedAt` | `TIMESTAMPTZ` | NOT NULL | Thời điểm chốt kèo |

#### 6. `ServiceItem` (`service_items`) — Danh mục POS quầy sân
| Trường | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | Định danh mặt hàng |
| `name` | `VARCHAR(120)` | UNIQUE, NOT NULL | Tên món (Ống cầu Thành Công, Yonex AS-30, Revive, Thuê vợt...) |
| `category` | `ServiceCategory` | NOT NULL | `'SHUTTLECOCK'` \| `'DRINK'` \| `'RENTAL'` \| `'OTHER'` |
| `unit` / `unitPrice` | `VARCHAR(30)` / `INTEGER` | NOT NULL | Đơn vị tính (`Ống`, `Chai`, `Cây`...) & đơn giá (VNĐ) |
| `stockQuantity` / `isActive` | `INTEGER` / `BOOLEAN` | default `100` / `true` | Tồn kho & trạng thái đang bán |

#### 7. `BookingServiceItem` (`booking_service_items`) — Chi tiết Cầu/Nước theo sân
| Trường | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | Định danh dòng dịch vụ trong hóa đơn |
| `bookingId` / `serviceItemId` | `UUID` | FK, `UNIQUE(bookingId, serviceItemId)` | Cộng dồn số lượng gọn gàng cho mỗi món trên 1 sân |
| `quantity` / `unitPrice` / `lineTotal` | `INTEGER` | NOT NULL | Số lượng, đơn giá khóa tại thời điểm gọi & thành tiền |

#### 8. `Review` (`reviews`) — Đánh giá 5 sao
| Trường | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | Định danh đánh giá |
| `bookingId` | `UUID` | FK → `bookings.id`, UNIQUE | 1 lượt đặt sân chỉ đánh giá 1 lần chống spam |
| `userId` / `courtId` | `UUID` | FK → `users`, `courts` | Khách đánh giá & sân được đánh giá |
| `rating` / `comment` | `INTEGER` (`1..5`) / `TEXT` | NOT NULL | Số sao & nội dung nhận xét |

#### 9. `Notification` (`notifications`) — Thông báo theo thời gian thực
| Trường | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | Định danh thông báo |
| `userId` | `UUID` | FK → `users.id` | Người nhận thông báo |
| `type` | `NotificationType` | default `'SYSTEM'` | `'BOOKING_APPROVED'` \| `'BOOKING_REJECTED'` \| `'BOOKING_CREATED'` \| `'MATCH_JOINED'` \| `'SYSTEM'` |
| `title` / `message` / `linkUrl` | `VARCHAR` / `TEXT` | `linkUrl` NULLABLE | Tiêu đề, nội dung tiếng Việt và đường dẫn mở nhanh (`/invoice/[id]`, `/my-bookings`) |
| `isRead` / `createdAt` | `BOOLEAN` / `TIMESTAMPTZ` | default `false` | Trạng thái đã đọc & thời gian phát sinh |

#### 10. `ClubSetting` (`club_settings`) — Cấu hình Cụm sân & Tài khoản VietQR động
| Trường | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `VARCHAR(32)` | PK, default `'default'` | Bản ghi cấu hình duy nhất của cụm sân |
| `clubName` / `clubAddress` / `hotline` | `VARCHAR` / `TEXT` | NOT NULL | Tên cụm sân, địa chỉ và hotline hiển thị công khai |
| `bankCode` / `bankName` | `VARCHAR` | NOT NULL | Mã Napas 247 (`MB`, `VCB`, `TCB`...) & tên ngân hàng nhận VietQR |
| `bankAccountNumber` / `bankAccountName` | `VARCHAR` | NOT NULL | Số tài khoản & tên chủ tài khoản dùng sinh mã VietQR động trên mọi hóa đơn |
| `holdMinutes` / `defaultDepositPercent` | `INTEGER` | `15` / `50` | Thời gian giữ chỗ VietQR (phút) và tỷ lệ cọc mặc định (%) |

---

## 3. Bốn luồng AI Agent cốt lõi & Kiến trúc chịu lỗi

Toàn bộ lời gọi Gemini đi qua lớp chịu lỗi tập trung `src/lib/gemini-client.ts` (`callGeminiWithFallback`): retry `1s → 2s` (tối đa 2 lần) cho lỗi `503`/`429`, bỏ qua ngay khi `404` và tự động chuyển dự phòng qua chuỗi model khả dụng (`gemini-3.5-flash-lite` → `gemini-3.5-flash` → `gemini-3.1-flash-lite` → `gemini-3.6-flash` → nhóm `2.5`), ghi nhận chính xác `modelUsed` trả về UI.

1. **Luồng AI #1 — Tìm vãng lai thông minh theo trình độ (✅ Đã triển khai):**
   - Runtime Skill: `src/skills/ghep-keo-thong-minh.md`.
   - Tools READ-ONLY (`src/lib/gemini-tools.ts`): `queryMatchRequests`, `queryFreeCourts`.
   - API: `POST /api/ai/matchmaking` (đề xuất tối đa 3 kèo) → Human-in-the-loop: `POST /api/bookings/confirm` (ghi `MatchParticipant` + cập nhật `MatchRequest` trong Transaction).
2. **Luồng AI #2 — Xử lý hủy kèo đột xuất & Điều phối lấp trống (✅ Đã triển khai):**
   - Runtime Skill: `src/skills/xu-ly-huy-keo-dot-xuat.md`.
   - Tools READ-ONLY (`src/lib/recovery-tools.ts`): `queryReplacementCandidates`, `querySameDayOpenMatches`.
   - Kích hoạt sau `POST /api/bookings/cancel` hoặc `POST /api/matches/withdraw` (tự phát hiện hủy sát giờ `< 6 tiếng` theo giờ `UTC+7`, trừ điểm uy tín và cho phép mô phỏng sát giờ khi demo).
   - API: `POST /api/ai/cancellation-recovery` (đề xuất tối đa 3 ứng viên rảnh lịch, tự động loại trừ người dùng đang bị khóa `isBlocked: true`, kèm ưu đãi giờ chót 10–20% và tin nhắn mời tiếng Việt soạn sẵn) → Human-in-the-loop: `POST /api/ai/cancellation-recovery/apply` (tính giá theo bảng giá động 3 khung, tạo `Booking` lấp trống hoặc ghi `MatchParticipant` thế chỗ trong Transaction và gửi thông báo tới người nhận suất/chủ kèo).
3. **Luồng AI #3 — AI Cố vấn Chủ sân / Admin Business Copilot (✅ Đã triển khai):**
   - Runtime Skill: `src/skills/co-van-chu-san.md`.
   - Tools READ-ONLY (`src/lib/admin-copilot-tools.ts`): `queryRevenueStats`, `queryPendingPaymentsAndCancellations`, `queryTopServicesAndReviews`, `queryCourtOccupancyAndGaps`.
   - API: `POST /api/ai/admin-copilot` — tích hợp ngay trên `/admin`, cho phép chủ sân hỏi bằng tiếng Việt tự nhiên (*"hôm nay tổng bao nhiêu tiền"*, *"doanh thu tuần này"*, *"đơn chờ duyệt QR"*, *"cầu/nước bán chạy & giờ trống"*) để AI truy vấn số thật từ Neon và trả lời tức thì kèm KPI Cards, đề xuất hành động và dải minh bạch tool đã gọi.
4. **Luồng AI #4 — Trợ lý Đặt sân Nhanh bằng Ngôn ngữ Tự nhiên (✅ Đã triển khai):**
   - Runtime Skill: `src/skills/dat-san-ngon-ngu-tu-nhien.md`.
   - Tool READ-ONLY (`src/lib/gemini-tools.ts`): `queryFreeCourts` (quét toàn bộ 8 sân).
   - API: `POST /api/ai/nl-booking` — nhúng trực tiếp tại `/booking`: khách mô tả tự nhiên bằng tiếng Việt (*"Tìm 1 sân cầu lông tối mai 19h–21h"*), AI quét lịch trống thật, server tính lại chính xác giá động 3 khung và trả tối đa 3 thẻ đề xuất để khách bấm 1-click tô sẵn khung giờ trên lưới (Human-in-the-loop).

---

## 4. Nguyên tắc Human-in-the-loop (Bắt buộc)

1. **AI chỉ đọc và đề xuất (Read-only & Propose-only):** Mọi Tool cung cấp cho Gemini chỉ chạy truy vấn `SELECT`.
2. **Minh bạch thực thi trên giao diện:** Mỗi phản hồi AI luôn kèm `skillUsed`, `modelUsed`, `toolsCalled` (tên tool, tham số, số kết quả) và `requiresUserConfirmation: true`.
3. **Verify-on-Commit trong DB Transaction:** Dữ liệu chỉ được ghi vào Neon khi người dùng bấm nút xác nhận rõ ràng (`/api/bookings`, `/api/bookings/confirm`, `/api/ai/cancellation-recovery/apply`), luôn validate lại bằng Zod, tính lại giá từ DB và kiểm tra lại xung đột lịch / unique constraint trong `prisma.$transaction`.

---

## 5. Danh sách API Routes hiện có

| Nhóm | Endpoint | Chức năng |
| :--- | :--- | :--- |
| Hệ thống & Xác thực | `GET /api/health` | Kiểm tra kết nối Neon PostgreSQL và Gemini API |
| Hệ thống & Xác thực | `POST /api/auth/login`, `/register`, `/logout`, `GET /api/auth/me` | Đăng nhập (Email/SĐT + Mật khẩu hoặc Demo 1-Click), đăng ký Khách hàng, đăng xuất và đọc phiên HTTP-only Cookie |
| Đặt sân | `GET /api/courts/availability?date=` | Tự nhả đơn quá hạn 15p & trả lịch 4 sân gồm cả `CONFIRMED` và `PENDING` |
| Đặt sân tháng (Alobo) | `POST /api/courts/monthly-availability` | Quét 4 sân theo khoảng ngày + các Thứ + khung giờ, trả sân trống 100%/từng ngày & phương án Ghép sân Smart Swap |
| Đặt sân | `POST /api/bookings` | Đặt 1 hoặc nhiều sân (`SINGLE`/`RECURRING`): Khách tạo `PENDING` + `invoiceUrl`, Admin (`adminMode=true`) chọn thanh toán & chốt `CONFIRMED` ngay |
| Đặt sân tháng (Alobo) | `POST /api/bookings/monthly` | Tạo gói lịch cố định tháng chung `recurringGroupId`: Khách giữ chỗ `PENDING` chờ duyệt, Admin chốt `CONFIRMED` ngay |
| Đặt sân | `POST /api/bookings/cancel` | Hủy lượt đặt sân (`CONFIRMED` hoặc `PENDING`), cập nhật điểm uy tín nếu hủy đơn đã chốt sát giờ `< 6h` |
| Tìm vãng lai AI | `POST /api/ai/matchmaking` | Chạy AI Agent Luồng #1 (READ-ONLY) đề xuất tối đa 3 kèo |
| Tìm vãng lai AI | `POST /api/bookings/confirm` | Xác nhận chốt kèo ghi `MatchParticipant` (Human-in-the-loop) |
| Lịch cá nhân & AI #2 | `GET /api/my-bookings?userId=` | Tải lịch sân đã đặt (gồm trạng thái chờ duyệt/đã cọc), kèo đã tham gia & điểm uy tín |
| Lịch cá nhân & AI #2 | `POST /api/matches/withdraw` | Rút khỏi kèo vãng lai, mở lại trạng thái `OPEN`, trừ uy tín nếu sát giờ và tự gửi thông báo cho chủ kèo |
| Lịch cá nhân & AI #2 | `POST /api/ai/cancellation-recovery` | Chạy AI Agent Luồng #2 (READ-ONLY) tìm tối đa 3 ứng viên lấp trống / thế chỗ |
| Lịch cá nhân & AI #2 | `POST /api/ai/cancellation-recovery/apply` | Xác nhận chuyển suất sân hoặc ghi danh thế chỗ (Human-in-the-loop) |
| AI Cố vấn Chủ sân | `POST /api/ai/admin-copilot` | **(Admin)** Chạy AI Agent Luồng #3 (READ-ONLY) trả lời doanh thu, công nợ QR, cầu nước bán chạy & tỷ lệ lấp đầy |
| POS & Hóa đơn | `GET / POST /api/services` | Xem & **(Admin)** thêm mặt hàng menu quầy (Cầu, Nước, Thuê vợt) |
| POS & Hóa đơn | `POST /api/bookings/[id]/services` | **(Admin)** Thêm/sửa/xóa Cầu/Nước gắn vào lượt sân & cập nhật `serviceTotal` |
| POS & Hóa đơn | `GET /api/bookings/[id]/invoice` | Lấy chi tiết Bill hóa đơn (kèm tổng gói nhóm nếu đặt tháng/nhiều sân) + mã VietQR động |
| Thanh toán & Duyệt đơn | `PATCH /api/bookings/[id]/payment` | **Khách hàng:** chỉ gửi minh chứng ảnh/ghi chú (`PENDING_APPROVAL`). **Admin:** duyệt `PAID`/`DEPOSITED`/`UNPAID` |
| Thanh toán & Duyệt đơn | `POST /api/admin/bookings/[id]/review` | **(Admin)** Duyệt chốt đơn (Thu 100% / Cọc 50% / Thu tại quầy) hoặc Từ chối & Nhả sân ngay (tự gửi thông báo tới khách) |
| Điều hành & CRM | `GET /api/admin/live-board?date=` | **(Admin)** Tải Sơ đồ Điều hành Sân trực tiếp (trạng thái Check-in, POS, ảnh QR, bảng giá 3 khung) |
| Điều hành & CRM | `PATCH /api/admin/bookings/[id]/checkin` | **(Admin)** Check-in nhận sân (`CHECK_IN`), Hoàn tất buổi chơi (`COMPLETE`) hoặc hủy Check-in |
| Điều hành & CRM | `POST /api/admin/bookings/[id]/cancel` | **(Admin)** Hủy sân trực tiếp khi khách gọi báo hủy (hỗ trợ 3 chính sách xử lý tiền cọc, tùy chọn trừ điểm uy tín, tự hủy kèo vãng lai & bắn thông báo khách) |
| Điều hành & CRM | `GET / POST /api/admin/customers`, `PATCH /api/admin/customers/[id]` | **(Admin)** CRM lịch sử chi tiêu/hủy sân, tạo nhanh khách vãng lai (Tên + SĐT) & khóa/mở khóa tài khoản bom sân |
| Thông báo | `GET / PATCH /api/notifications` | Đọc 20 thông báo mới nhất & đánh dấu đã đọc (hiện trên Chuông 🔔 Cổng Khách hàng) |
| Quản trị & Đánh giá | `GET /api/admin/overview` | **(Admin)** Tải hàng đợi duyệt VietQR, đơn đặt sân, báo cáo doanh thu tách Sân/DV, 4 sân, khách hàng và đánh giá |
| Quản trị & Đánh giá | `PATCH /api/admin/courts` | **(Admin)** Cập nhật bảng giá động 3 khung (`pricePerHour`, `peakPricePerHour`, `weekendPricePerHour`, `peakStartTime`) & bảo trì |
| Quản trị & Đánh giá | `GET / POST /api/reviews` | Xem & gửi đánh giá 5 sao (chỉ áp dụng cho đơn `CONFIRMED`/`COMPLETED`, 1 lần/booking chống spam) |
| Cài đặt & Báo cáo | `GET / PATCH /api/admin/settings` | **(Admin)** Đọc & cập nhật cấu hình Cụm sân, Ngân hàng & Số tài khoản VietQR động |
| Cài đặt & Báo cáo | `GET /api/admin/reports/export` | **(Admin)** Xuất file báo cáo doanh thu Excel (`.csv` UTF-8 BOM) theo khoảng ngày |
| Hồ sơ Cá nhân | `GET / PATCH /api/profile` | Xem thống kê cá nhân, cập nhật trình độ/môn ưa thích/SĐT & đổi mật khẩu thật (scrypt) |
| AI Đặt sân nhanh | `POST /api/ai/nl-booking` | Chạy AI Agent Luồng #4 (READ-ONLY) tìm sân trống theo ngôn ngữ tự nhiên trên cụm 8 sân |
