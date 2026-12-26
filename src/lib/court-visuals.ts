/**
 * Ánh xạ hình ảnh thực tế và tiện ích nổi bật cho từng sân trong cụm 8 sân SmartCourt.
 * Đảm bảo toàn bộ 8 sân (4 Cầu lông + 4 Pickleball) đều có ảnh kiến trúc riêng sắc nét và danh sách tiện ích phù hợp.
 */
export interface CourtVisualMeta {
  imageSrc: string;
  imageAlt: string;
  surfaceLabel: string;
  badgeText: string;
  amenities: readonly string[];
}

export function getCourtVisualMeta(
  courtName: string,
  sportType: "BADMINTON" | "PICKLEBALL",
  isIndoor: boolean,
): CourtVisualMeta {
  const normalized = courtName.toLowerCase();

  if (sportType === "BADMINTON") {
    if (normalized.includes("bwf") || normalized.includes("sân 5")) {
      return {
        imageSrc: "/images/court-badminton-bwf.jpg",
        imageAlt: `${courtName} — Sân cầu lông thi đấu chuẩn BWF`,
        surfaceLabel: "Thảm PVC BWF thi đấu 5.5mm",
        badgeText: "Chuẩn Thi đấu BWF",
        amenities: ["Khán đài & Tường tiêu âm tối", "LED tuyến tính chống chói", "Không gian riêng biệt"],
      };
    }
    if (normalized.includes("cao cấp") || normalized.includes("sân 6")) {
      return {
        imageSrc: "/images/court-badminton-pro.jpg",
        imageAlt: `${courtName} — Sân cầu lông phong trào cao cấp`,
        surfaceLabel: "Thảm chống trượt 4.8mm · Trần gỗ",
        badgeText: "Ánh sáng tự nhiên",
        amenities: ["Băng ghế gỗ sồi rộng", "Trần cao thông gió tự nhiên", "Đèn LED dịu mắt"],
      };
    }
    if (normalized.includes("yonex") || normalized.includes("sân 2")) {
      return {
        imageSrc: "/images/court-badminton-yonex.jpg",
        imageAlt: `${courtName} — Thảm thi đấu Yonex chuyên nghiệp`,
        surfaceLabel: "Thảm Yonex chuyên dụng 5.0mm",
        badgeText: "Thảm Yonex Pro",
        amenities: ["Đèn LED chống chói", "Tường tối nhìn cầu rõ", "Ghế chờ gỗ + Quạt mát"],
      };
    }
    return {
      imageSrc: "/images/court-badminton-standard.jpg",
      imageAlt: `${courtName} — Sân cầu lông trong nhà tiêu chuẩn`,
      surfaceLabel: "Thảm PVC tiêu chuẩn thi đấu",
      badgeText: "Tiêu chuẩn CLB",
      amenities: ["Ánh sáng đồng đều", "Trần cao 9m thoáng mát", "Gửi xe miễn phí"],
    };
  }

  // Pickleball (Sân 3, Sân 4, Sân 7, Sân 8)
  if (normalized.includes("pro") || normalized.includes("sân 7")) {
    return {
      imageSrc: "/images/court-pickleball-pro.jpg",
      imageAlt: `${courtName} — Sân Pickleball Thi đấu Pro USAPA`,
      surfaceLabel: "Acrylic Pro USAPA 7 lớp",
      badgeText: "Chuẩn USAPA Pro",
      amenities: ["Phòng Lounge kính quan sát", "Trần gỗ tiêu âm điều hòa", "Bao bóng thi đấu Franklin"],
    };
  }
  if (normalized.includes("sân vườn") || normalized.includes("mái vòm") || normalized.includes("sân 8")) {
    return {
      imageSrc: "/images/court-pickleball-garden.jpg",
      imageAlt: `${courtName} — Sân Pickleball Sân vườn Mái vòm`,
      surfaceLabel: "Acrylic ngoài trời · Mái vòm thép",
      badgeText: "Sân vườn Mái vòm",
      amenities: ["Cây xanh bao quanh cực chill", "Mái vòm cao chống mưa nắng", "Đèn pha đêm chuẩn CLB"],
    };
  }
  if (isIndoor || normalized.includes("vip") || normalized.includes("sân 3")) {
    return {
      imageSrc: "/images/court-pickleball-vip.jpg",
      imageAlt: `${courtName} — Sân Pickleball trong nhà VIP`,
      surfaceLabel: "Sơn Acrylic chuẩn USAPA",
      badgeText: "Trong nhà VIP",
      amenities: ["Trong nhà mát mẻ", "Khu Lounge kính hiện đại", "Cho thuê vợt & bóng"],
    };
  }

  return {
    imageSrc: "/images/court-pickleball-covered.jpg",
    imageAlt: `${courtName} — Sân Pickleball mái che thoáng gió`,
    surfaceLabel: "Acrylic chống trơn · Mái che cao",
    badgeText: "Mái che thoáng gió",
    amenities: ["Mái che chống nắng mưa", "Gió tự nhiên thoáng đãng", "Đèn pha ban đêm"],
  };
}

export const CLUB_HERO_IMAGE = "/images/hero-arena.jpg";
export const CLUB_LOUNGE_IMAGE = "/images/pos-lounge.jpg";
