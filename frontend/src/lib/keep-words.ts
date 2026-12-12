/**
 * Từ ghép tiếng Việt không nên bị tách khi xuống dòng (vd. "Góp / Mầm", "riêng / tư").
 * Trình duyệt coi mỗi âm tiết là một từ, nên nối các cụm này bằng khoảng trắng không ngắt (NBSP).
 */
const KEEP_TOGETHER = [
  "Góp Mầm", "riêng tư", "tài khoản", "hoàn tiền", "giải ngân", "mục tiêu", "người tạo", "cuối trang",
  "cá nhân", "đáng ngờ", "chiến dịch", "dự án", "tài chính", "minh bạch", "xét duyệt", "xác minh", "giao dịch",
  "QR SePay", "thông tin", "đội ngũ", "quản trị", "nếu có", "ủng hộ", "mọi người", "gây quỹ", "đăng nhập",
  "đăng ký", "mật khẩu", "bắt đầu", "tiếp tục", "trực tiếp", "tổ chức", "xã hội", "tin tưởng",
];

export function keepWords(text: string): string {
  return KEEP_TOGETHER.reduce((out, phrase) => out.split(phrase).join(phrase.replace(" ", "\u00a0")), text);
}
