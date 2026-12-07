/**
 * Nguồn đưa người ủng hộ tới trang dự án (khớp `REFERRAL_SOURCES` ở backend). Trình duyệt ghi nguồn
 * ĐẦU TIÊN của mỗi dự án trong phiên (sessionStorage) rồi gửi kèm khi ủng hộ, để chủ dự án xem
 * "Nguồn ủng hộ" trong panel Số liệu. Không lưu địa chỉ trang trước, chỉ lưu tên nguồn.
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

const STORAGE_PREFIX = "gm_ref_";

/** Tên miền của trang trước → nguồn; khớp cả tên miền con (m.facebook.com, l.facebook.com…). */
const HOST_SOURCES: Array<[RegExp, ReferralSource]> = [
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/, "facebook"],
  [/(^|\.)(x\.com|twitter\.com|t\.co)$/, "x"],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, "linkedin"],
  [/(^|\.)(t\.me|telegram\.org|telegram\.me)$/, "telegram"],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, "whatsapp"],
  [/(^|\.)(zalo\.me|zalo\.vn|chat\.zalo\.me)$/, "zalo"],
  [/(^|\.)(mail\.google\.com|outlook\.live\.com|outlook\.office\.com|mail\.yahoo\.com)$/, "email"],
];

export function isReferralSource(value: unknown): value is ReferralSource {
  return typeof value === "string" && (REFERRAL_SOURCES as readonly string[]).includes(value);
}

/**
 * Xác định nguồn: `?ref=` hợp lệ (link trong hộp chia sẻ) được ưu tiên; không có thì đoán theo trang trước
 * (`document.referrer`): cùng tên miền → `internal`, mạng xã hội quen thuộc → tên mạng, trang khác →
 * `external`, không có trang trước → `direct`.
 */
export function classifyReferral(refParam: string | null, referrer: string, currentHost: string): ReferralSource {
  if (isReferralSource(refParam)) return refParam;
  if (!referrer) return "direct";
  let host: string;
  try {
    host = new URL(referrer).host.toLowerCase();
  } catch {
    return "external";
  }
  if (host === currentHost.toLowerCase()) return "internal";
  const hostname = host.replace(/:\d+$/, "");
  for (const [pattern, source] of HOST_SOURCES) if (pattern.test(hostname)) return source;
  return "external";
}

/** Gắn `?ref=` vào link chia sẻ của một kênh. */
export function withReferral(url: string, source: ReferralSource): string {
  return `${url}${url.includes("?") ? "&" : "?"}ref=${source}`;
}

/** Ghi nguồn đầu tiên của dự án trong phiên; lần sau (đã có) giữ nguyên. Chạy ở trình duyệt. */
export function captureReferral(campaignId: string): void {
  if (typeof window === "undefined") return;
  try {
    const key = STORAGE_PREFIX + campaignId;
    if (window.sessionStorage.getItem(key)) return;
    const ref = new URLSearchParams(window.location.search).get("ref");
    window.sessionStorage.setItem(key, classifyReferral(ref, document.referrer, window.location.host));
  } catch {
    // Trình duyệt chặn sessionStorage (chế độ riêng tư…): bỏ qua, khoản ủng hộ không có nguồn.
  }
}

/** Nguồn đã ghi của dự án (gửi kèm khi ủng hộ); không có thì undefined. */
export function readReferral(campaignId: string): ReferralSource | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const value = window.sessionStorage.getItem(STORAGE_PREFIX + campaignId);
    return isReferralSource(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
