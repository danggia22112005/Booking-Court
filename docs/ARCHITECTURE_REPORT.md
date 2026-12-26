# TÀI LIỆU KIẾN TRÚC & BÁO CÁO KỸ THUẬT (ARCHITECTURE REPORT)

> Tài liệu này tổng hợp toàn bộ sơ đồ **Mermaid** (chép trực tiếp vào báo cáo luận văn / slide bảo vệ) và ma trận kiểm thử thực tế của nền tảng **SmartCourt AI**.

---

## 1. Sơ đồ Kiến trúc Tổng thể (System Architecture)

```mermaid
flowchart TB
    subgraph Client["Tầng Giao diện (Next.js 16 App Router · Tailwind CSS 4)"]
        CP["Cổng Khách hàng<br/>/ · /booking · /matchmaking · /my-bookings · /profile"]
        INV["Hóa đơn & VietQR Phân quyền<br/>/invoice/[id] · @media print"]
        AP["Cổng Quản trị Chủ sân (Sidebar tối)<br/>/admin (Live Board · Approvals · POS · CRM · BI Charts · Settings)"]
    end

    subgraph Server["Tầng Ứng dụng & Bảo mật (Next.js Route Handlers + Zod + Auth)"]
        AUTH["Xác thực & RBAC<br/>HTTP-only HMAC-SHA256 Cookie · scrypt"]
        CORE["Nghiệp vụ Cốt lõi<br/>Dynamic 3-Tier Pricing · Hold Auto-Release (15m)<br/>Atomic Transaction Booking · POS · CSV Export"]
        AI["Lớp AI Agent Chịu lỗi (callGeminiWithFallback)<br/>Runtime Skills (.md) · READ-ONLY Function Calling"]
    end

    subgraph Data["Tầng Lưu trữ & Dịch vụ Ngoài"]
        NEON[("PostgreSQL Serverless (Neon)<br/>Prisma 7 · 10 Thực thể")]
        GEMINI["Google Gemini API<br/>(@google/genai)"]
        VIETQR["VietQR Napas 247<br/>Sinh mã QR động theo ClubSetting"]
    end

    CP & INV & AP --> AUTH
    AUTH --> CORE
    AUTH --> AI
    CORE --> NEON
    CORE --> VIETQR
    AI -->|"Chỉ đọc SELECT"| NEON
    AI <-->|"Function Calling + Structured JSON"| GEMINI
```

---

## 2. Sơ đồ Use-Case 2 Vai trò (Khách hàng vs Chủ sân)

```mermaid
flowchart LR
    Guest(["Khách vãng lai / Người chơi<br/>(PLAYER)"])
    Owner(["Chủ cụm sân / Thu ngân<br/>(COURT_OWNER / ADMIN)"])

    subgraph CustomerPortal["Cổng Khách hàng"]
        UC1["Xem 8 sân, giờ trống live & bảng giá 3 khung"]
        UC2["Đặt sân lưới ngày / Đặt tháng Smart Swap"]
        UC3["Tìm sân bằng tiếng Việt (AI #4)"]
        UC4["Đăng nhập tại chỗ không mất sân & Quét VietQR"]
        UC5["Tìm & chốt kèo vãng lai (AI #1)"]
        UC6["Hủy sát giờ kích hoạt AI cứu kèo (AI #2)"]
        UC7["Nhận thông báo 🔔, Đánh giá 5★ & Sửa hồ sơ"]
    end

    subgraph AdminPortal["Cổng Quản trị Chủ sân"]
        UA1["Hỏi đáp kinh doanh với AI Cố vấn (AI #3)"]
        UA2["Sơ đồ Điều hành 8 Sân: Check-in & Đặt hộ"]
        UA3["Duyệt ảnh chuyển khoản VietQR / Từ chối nhả sân"]
        UA4["POS Nhập Cầu/Nước & In Bill hóa đơn"]
        UA5["CRM Khách hàng & Khóa tài khoản bom sân"]
        UA6["Xem Thống kê BI (Recharts, Heatmap) & Xuất Excel"]
        UA7["Cấu hình Bảng giá 3 khung & Tài khoản VietQR động"]
    end

    Guest --> UC1 & UC2 & UC3 & UC4 & UC5 & UC6 & UC7
    Owner --> UA1 & UA2 & UA3 & UA4 & UA5 & UA6 & UA7
```

---

## 3. Sơ đồ Quan hệ Thực thể — 10 Bảng trên PostgreSQL (ERD)

```mermaid
erDiagram
    USER ||--o{ COURT : "sở hữu"
    USER ||--o{ BOOKING : "đặt sân"
    USER ||--o{ BOOKING : "duyệt đơn (approvedBy)"
    COURT ||--o{ BOOKING : "chứa lịch đặt"
    BOOKING ||--o| MATCH_REQUEST : "mở tuyển vãng lai"
    USER ||--o{ MATCH_REQUEST : "tạo kèo"
    MATCH_REQUEST ||--o{ MATCH_PARTICIPANT : "danh sách vãng lai"
    USER ||--o{ MATCH_PARTICIPANT : "tham gia (unique)"
    BOOKING ||--o{ BOOKING_SERVICE_ITEM : "gọi dịch vụ POS"
    SERVICE_ITEM ||--o{ BOOKING_SERVICE_ITEM : "danh mục POS"
    BOOKING ||--o| REVIEW : "đánh giá 5 sao (unique)"
    USER ||--o{ REVIEW : "viết đánh giá"
    COURT ||--o{ REVIEW : "nhận đánh giá"
    USER ||--o{ NOTIFICATION : "nhận thông báo"
    CLUB_SETTING {
        string id PK "default"
        string clubName
        string bankCode
        string bankAccountNumber
        string bankAccountName
        int holdMinutes
        int defaultDepositPercent
    }
```

---

## 4. Sequence Diagram — Đặt sân Nguyên tử & Thanh toán VietQR (Không mất sân khi đăng nhập)

```mermaid
sequenceDiagram
    actor U as Khách hàng (Chưa đăng nhập)
    participant UI as /booking (BookingGridWorkspace)
    participant SS as sessionStorage Draft
    participant Auth as POST /api/auth/login
    participant API as POST /api/bookings
    participant DB as Neon PostgreSQL ($transaction)
    participant Admin as Chủ sân (/admin)

    U->>UI: Chọn 1 sân 2 tiếng (VD: 16:00–18:00)
    UI->>SS: Lưu nháp tự động (hạn 30 phút)
    U->>UI: Bấm "Đăng nhập & Thanh toán ngay"
    UI->>U: Mở InlineAuthModal (giữ nguyên sân & giá)
    U->>Auth: Đăng nhập / Đăng ký / Demo 1-Click
    Auth-->>UI: Set HTTP-only Cookie + trả SessionUser
    UI->>API: Tự động gửi POST /api/bookings (không cần chọn lại)
    API->>DB: releaseExpiredPendingBookings()
    API->>DB: BEGIN TRANSACTION
    API->>DB: Kiểm tra isBlocked, quá giờ, trùng [PENDING, CONFIRMED, COMPLETED]
    API->>DB: Tính lại giá động 3 khung (calculateDynamicCourtPrice)
    API->>DB: INSERT Booking (status=PENDING, holdExpiresAt=+15m)
    API->>DB: COMMIT
    API-->>UI: 201 Created + invoiceUrl (/invoice/[id])
    UI->>SS: Xóa nháp đã đặt
    UI->>U: Chuyển thẳng tới /invoice/[id] (VietQR + đếm ngược 15:00)
    U->>Admin: Gửi ảnh biên lai chuyển khoản (PENDING_APPROVAL)
    Admin->>DB: POST /api/admin/bookings/[id]/review (APPROVE_PAID / DEPOSIT)
    DB-->>U: Cập nhật CONFIRMED + tạo Notification 🔔
```

---

## 5. Sequence Diagram — Kiến trúc 4 AI Agent Human-in-the-loop

```mermaid
sequenceDiagram
    actor User as Người dùng / Chủ sân
    participant Route as AI Route (/api/ai/*)
    participant Skill as Skill Loader (src/skills/*.md)
    participant Client as callGeminiWithFallback
    participant Gemini as Gemini API
    participant Tools as READ-ONLY Tools (Prisma SELECT)
    participant Commit as Confirm API ($transaction)

    User->>Route: Gửi yêu cầu (Validate bằng Zod)
    Route->>Skill: Đọc Runtime Skill Markdown động
    Route->>Client: Gọi Gemini + Function Declarations (READ-ONLY)
    Client->>Gemini: Request (tự retry 1s->2s & fallback model nếu 503/429)
    Gemini-->>Client: Yêu cầu gọi Tool (queryFreeCourts / queryMatchRequests / ...)
    Client->>Tools: Validate tham số Tool bằng Zod + SELECT từ Neon
    Tools-->>Client: Trả dữ liệu thật (UUID, giá, lịch trống, doanh thu)
    Client->>Gemini: Gửi kết quả Tool + ép Structured JSON Schema
    Gemini-->>Route: JSON đề xuất (tối đa 3 phương án)
    Route-->>User: Trả đề xuất + Bảng Minh bạch (skillUsed, modelUsed, toolsCalled)
    Note over User,Commit: Nguyên tắc Human-in-the-loop: DB chưa hề thay đổi!
    User->>Commit: Chủ động bấm nút "Xác nhận" trên phương án đã chọn
    Commit-->>User: Verify-on-Commit trong $transaction & ghi Neon thành công
```

---

## 6. Ma trận Kiểm thử Chất lượng (QA Verification Matrix)

| Nhóm kiểm thử | Kịch bản kiểm chứng | Trạng thái |
| :--- | :--- | :---: |
| **Biên dịch & Build** | `next typegen` + `tsc --noEmit` (strict, zero `any`) + `next build` toàn bộ routes | ✅ PASS |
| **RBAC & Bảo mật** | Chặn `401` khách chưa đăng nhập tại `/api/admin/**` & `POST /api/bookings`; chặn `403` `PLAYER` truy cập Admin hoặc tự duyệt `PAID`; không lộ `passwordHash` | ✅ PASS |
| **Đặt sân & Giá động** | Cắt khung `16:00–18:00` ngày thường tự tách `1h thường + 1h giờ vàng`; chống đặt đè lên cả `PENDING`, `CONFIRMED`, `COMPLETED` (`409`) | ✅ PASS |
| **UX Đăng nhập giữ sân** | Khách chưa đăng nhập chọn 2 tiếng → Modal đăng nhập tại chỗ → chuyển thẳng `/invoice/[id]` VietQR + đồng hồ đếm ngược 15 phút | ✅ PASS |
| **Vận hành Chủ sân** | Duyệt đơn QR → Check-in → Cộng POS Cầu/Nước → Tính lại hóa đơn VietQR → Phát thông báo 🔔 → Xuất Excel CSV → Đổi cài đặt VietQR động | ✅ PASS |
| **Hồ sơ & Đánh giá** | Chặn đánh giá đơn `PENDING` (`409`), cho đánh giá `CONFIRMED`/`COMPLETED` (`201`), chống spam đánh giá trùng (`409`); đổi hồ sơ & mật khẩu tại `/profile` | ✅ PASS |
| **4 Luồng AI Agent** | Luồng #1 (Ghép kèo), #2 (Cứu kèo hủy sát giờ), #3 (Cố vấn Chủ sân), #4 (Đặt sân tiếng Việt) đều có fallback model, tool READ-ONLY & Human-in-the-loop | ✅ PASS |
