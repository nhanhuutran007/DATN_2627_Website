/**
 * Nguồn đưa người ủng hộ tới trang dự án (như "referrer" trong bảng điều khiển Kickstarter).
 * - Kênh chia sẻ: link trong hộp "Chia sẻ nhanh" gắn `?ref=<kênh>`.
 * - `internal`: tới từ trang khác của Góp Mầm (trang chủ, tìm kiếm, hồ sơ người tạo…).
 * - `external`: trang ngoài không nhận ra; `direct`: gõ địa chỉ/mở từ dấu trang (không có nguồn).
 * Trình duyệt ghi nguồn đầu tiên trong phiên rồi gửi kèm khi ủng hộ.
 */
export const REFERRAL_SOURCES = [
  "facebook",
  "x",
  "linkedin",
  "telegram",
  "whatsapp",
  "zalo",
  "email",
  "link",
  "internal",
  "external",
  "direct",
] as const;

export type ReferralSource = (typeof REFERRAL_SOURCES)[number];
