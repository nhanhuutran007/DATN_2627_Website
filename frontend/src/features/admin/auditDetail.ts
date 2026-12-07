import { REFUND_METHOD_LABEL, REFUND_STATUS_LABEL } from "@/lib/api/finance";
import { ORGANIZATION_STATUS_LABEL } from "@/lib/api/organizations";
import { REPORT_REASON_LABEL, REPORT_STATUS_LABEL } from "@/lib/api/reports";
import { formatDateTime, formatDay, formatVnd } from "@/lib/format";
import type { Translator } from "@/lib/i18n/translate";

import { AUDIT_FIELD_LABEL } from "./auditLabels";
import { CAMPAIGN_STATUS_LABEL, USER_ROLE_LABEL, USER_STATUS_LABEL } from "./labels";

/**
 * Diễn giải phần "Chi tiết" của nhật ký kiểm toán cho admin: đổi mã trạng thái/lý do thành câu dễ hiểu,
 * định dạng tiền/ngày, và gợi ý việc cần làm với các sự kiện cần chú ý.
 */

const DONATION_STATUS_TEXT: Record<string, string> = {
  pending: "Chờ thanh toán",
  completed: "Thành công",
  failed: "Thất bại",
  refunded: "Đã hoàn tiền",
  expired: "Hết hạn",
  cancelled: "Đã hủy",
  pledged: "Đã cam kết (chưa trừ tiền)",
  charge_failed: "Trừ tiền thất bại",
  released: "Không trừ tiền (không đạt)",
  awaiting_payment: "Chờ người ủng hộ thanh toán",
};

const RISK_STATUS_TEXT: Record<string, string> = {
  open: "Đang mở",
  resolved: "Đã xử lý",
  dismissed: "Bỏ qua",
};

const COMMENT_STATUS_TEXT: Record<string, string> = {
  visible: "Đang hiện",
  hidden: "Đã ẩn",
};

const ORGANIZATION_STATUS_TEXT: Record<string, string> = Object.fromEntries(
  Object.entries(ORGANIZATION_STATUS_LABEL).map(([key, value]) => [key, value.label]),
);

/** Bảng trạng thái theo loại đối tượng: cùng mã `pending` nhưng nghĩa khác nhau ở mỗi nơi. */
const STATUS_BY_ENTITY: Record<string, Record<string, string>> = {
  campaign: CAMPAIGN_STATUS_LABEL,
  user: USER_STATUS_LABEL,
  donation: DONATION_STATUS_TEXT,
  refund_request: REFUND_STATUS_LABEL,
  report: REPORT_STATUS_LABEL,
  risk_alert: RISK_STATUS_TEXT,
  campaign_comment: COMMENT_STATUS_TEXT,
  organization: ORGANIZATION_STATUS_TEXT,
};

/** Mã lý do / nguồn do hệ thống ghi (không phải chữ người dùng nhập). */
export const AUDIT_CODE_TEXT: Record<string, string> = {
  "invalid-password": "Sai mật khẩu",
  "invalid-current-password": "Sai mật khẩu hiện tại",
  banned: "Tài khoản đã bị khóa",
  locked: "Tạm khóa do sai mật khẩu nhiều lần",
  "invalid-signature": "Chữ ký không hợp lệ (có thể giả mạo)",
  "invalid-secret": "Sai khóa bí mật cổng thanh toán",
  "stale-timestamp": "Thông báo đã quá hạn",
  "stripe-disabled": "Cổng Stripe chưa bật",
  "sepay-disabled": "Cổng SePay chưa bật",
  "real-payment-method": "Đơn dùng cổng thanh toán thật, không nhận giả lập",
  "campaign-closed": "Chiến dịch đã đóng",
  "sepay-sync": "Đồng bộ từ SePay",
  google: "Google",
  bank_account: "Trùng tài khoản ngân hàng",
  email: "Trùng email",
  campaigns: "Danh sách chiến dịch",
  "donations-daily": "Ủng hộ theo ngày",
  gateway: "Hoàn qua cổng thanh toán",
  manual_transfer: "Hoàn thủ công qua chuyển khoản",
  wallet: "Hoàn về ví Góp Mầm (cũ)",
};

const MONEY_FIELDS = new Set([
  "amount",
  "expectedAmount",
  "minAmount",
  "budget",
  "currentAmount",
  "goalAmount",
  "collected",
  "expenseAmount",
]);
const BYTE_FIELDS = new Set(["bytes", "sizeBytes"]);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const shortId = (id: string) => id.slice(0, 8).toUpperCase();

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export function auditFieldLabel(field: string, t: Translator): string {
  return AUDIT_FIELD_LABEL[field] ? t(AUDIT_FIELD_LABEL[field]) : field;
}

/** Một giá trị trong chi tiết thay đổi, viết lại cho người đọc (không còn mã thô). */
export function auditValue(field: string, value: unknown, entity: string, t: Translator): string {
  if (value === undefined || value === null || value === "") return "—";
  if (typeof value === "boolean") return value ? t("Có") : t("Không");

  if (typeof value === "number" || (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value))) {
    const number = Number(value);
    if (MONEY_FIELDS.has(field)) return formatVnd(number);
    if (BYTE_FIELDS.has(field)) return formatBytes(number);
    return number.toLocaleString("vi-VN");
  }

  if (typeof value === "string") {
    if (field === "status") {
      const label = STATUS_BY_ENTITY[entity]?.[value];
      return label ? t(label) : value;
    }
    if (field === "role" && value in USER_ROLE_LABEL) return t(USER_ROLE_LABEL[value as keyof typeof USER_ROLE_LABEL]);
    if (field === "refundMethod" && REFUND_METHOD_LABEL[value]) return t(REFUND_METHOD_LABEL[value]);
    if (field === "reason" && entity === "report" && value in REPORT_REASON_LABEL) {
      return t(REPORT_REASON_LABEL[value as keyof typeof REPORT_REASON_LABEL]);
    }
    if (AUDIT_CODE_TEXT[value]) return t(AUDIT_CODE_TEXT[value]);
    if (ISO_DATE.test(value)) return value.length === 10 ? formatDay(value) : formatDateTime(value);
    if (UUID.test(value)) return `#${shortId(value)}`;
    return value;
  }

  if (Array.isArray(value)) {
    if (value.length === 0) return "—";
    if (value.every((item) => typeof item === "string" && UUID.test(item))) {
      return t("{n} mã: {ids}", { n: value.length, ids: value.map((id: string) => `#${shortId(id)}`).join(", ") });
    }
    return value.map((item) => auditValue(field, item, entity, t)).join(" → ");
  }

  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, inner]) => `${auditFieldLabel(key, t)}: ${auditValue(key, inner, entity, t)}`)
      .join(" · ");
  }
  return String(value);
}

/** "Chrome · Windows" từ chuỗi User-Agent; không nhận ra thì trả nguyên chuỗi. */
export function describeDevice(userAgent: string): string {
  const browser =
    /Edg\//.test(userAgent) ? "Edge"
    : /OPR\/|Opera/.test(userAgent) ? "Opera"
    : /Firefox\//.test(userAgent) ? "Firefox"
    : /Chrome\//.test(userAgent) ? "Chrome"
    : /Safari\//.test(userAgent) ? "Safari"
    : /PostmanRuntime/.test(userAgent) ? "Postman"
    : /curl\//.test(userAgent) ? "curl"
    : null;
  const os =
    /Windows/.test(userAgent) ? "Windows"
    : /Android/.test(userAgent) ? "Android"
    : /iPhone|iPad|iOS/.test(userAgent) ? "iOS"
    : /Mac OS X|Macintosh/.test(userAgent) ? "macOS"
    : /Linux/.test(userAgent) ? "Linux"
    : null;
  const parts = [browser, os].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : userAgent;
}

export type GuidanceTone = "info" | "warning" | "danger";

export type AuditGuidance = {
  tone: GuidanceTone;
  /** Câu giải thích + việc nên làm (khóa dịch). */
  text: string;
  /** Trang quản trị để xử lý tiếp: mục và (tùy chọn) thẻ con. */
  link?: { section: string; tab?: string; label: string };
};

const GO_RECON = { section: "doi-soat", label: "Mở trang Đối soát" };
const GO_REFUNDS = { section: "hoan-rut-tien", tab: "hoan-tien", label: "Mở trang Hoàn tiền" };
const GO_RISKS = { section: "rui-ro", label: "Mở Cảnh báo rủi ro" };
const GO_USERS = { section: "nguoi-dung", label: "Mở trang Người dùng" };

/** Ý nghĩa và việc cần làm cho các sự kiện admin nên để ý. Sự kiện thường ngày không có mục ở đây. */
export const AUDIT_GUIDANCE: Record<string, AuditGuidance> = {
  "auth.login.failed": {
    tone: "info",
    text: "Nhập sai mật khẩu một lần là bình thường. Nếu cùng tài khoản hoặc cùng IP sai nhiều lần liên tiếp, có thể là dò mật khẩu — bấm tên người thực hiện để lọc và cân nhắc khóa tài khoản.",
  },
  "auth.login.blocked": {
    tone: "warning",
    text: "Tài khoản đang bị khóa (hoặc tạm khóa vì sai mật khẩu nhiều lần) nhưng vẫn có người cố đăng nhập. Nếu khóa nhầm, mở khóa ở trang Người dùng.",
    link: GO_USERS,
  },
  "auth.refresh.reuse_detected": {
    tone: "danger",
    text: "Một phiên đăng nhập cũ bị dùng lại — dấu hiệu phiên bị đánh cắp. Hệ thống đã thu hồi mọi phiên của tài khoản. Nên liên hệ người dùng để đổi mật khẩu; nếu nghi ngờ, tạm khóa tài khoản.",
    link: GO_USERS,
  },
  "auth.step_up.failed": {
    tone: "warning",
    text: "Nhập sai mã OTP khi làm thao tác nhạy cảm. Sai nhiều lần liên tiếp có thể là người khác đang dùng tài khoản này.",
  },
  "auth.password.change_failed": {
    tone: "info",
    text: "Đổi mật khẩu thất bại vì nhập sai mật khẩu hiện tại. Chỉ cần chú ý nếu lặp lại nhiều lần.",
  },
  "auth.register.blocked_banned": {
    tone: "warning",
    text: "Người từng bị khóa vì vi phạm cố đăng ký lại và đã bị hệ thống chặn. Không cần xử lý thêm.",
  },
  "auth.register.reused_email": {
    tone: "info",
    text: "Email của một tài khoản đã xóa được dùng để đăng ký lại; số cam kết bỏ dở của tài khoản cũ được chuyển sang. Theo dõi nếu tài khoản cũ từng vi phạm.",
  },
  "user.ban_evasion.suspected": {
    tone: "danger",
    text: "Tài khoản này khai báo số tài khoản ngân hàng trùng với tài khoản đã bị khóa vì vi phạm. Xem hồ sơ người dùng và cân nhắc khóa tài khoản.",
    link: GO_RISKS,
  },
  "user.pledge.banned": {
    tone: "warning",
    text: "Tài khoản bị hệ thống tự khóa vì bỏ nhiều cam kết trả sau. Nếu người dùng khiếu nại có lý do, mở lại quyền cam kết ở trang Người dùng.",
    link: GO_USERS,
  },
  "user.role.update": {
    tone: "warning",
    text: "Đổi vai trò làm thay đổi quyền truy cập. Xác nhận đây là thay đổi có chủ đích, nhất là khi cấp quyền Quản trị.",
  },
  "donation.sepay.unmatched": {
    tone: "danger",
    text: "Đã nhận tiền nhưng không tìm thấy đơn ủng hộ tương ứng. Đối chiếu mã giao dịch trên cổng thanh toán, rồi ghi nhận thủ công hoặc hoàn tiền cho người chuyển.",
    link: GO_RECON,
  },
  "donation.stripe.unmatched": {
    tone: "danger",
    text: "Đã nhận tiền nhưng không tìm thấy đơn ủng hộ tương ứng. Đối chiếu mã giao dịch trên cổng thanh toán, rồi ghi nhận thủ công hoặc hoàn tiền cho người chuyển.",
    link: GO_RECON,
  },
  "donation.sepay.amount-mismatch": {
    tone: "danger",
    text: "Số tiền nhận được khác số tiền của đơn ủng hộ (so sánh \"Số tiền\" với \"Số tiền dự kiến\" bên dưới). Đơn chưa được ghi nhận — đối chiếu ở trang Đối soát rồi hoàn phần chênh lệch hoặc liên hệ người ủng hộ.",
    link: GO_RECON,
  },
  "donation.sepay.rejected": {
    tone: "warning",
    text: "Hệ thống từ chối một thông báo thanh toán không hợp lệ. Nếu lặp lại nhiều lần, kiểm tra cấu hình khóa của cổng thanh toán hoặc đây có thể là thông báo giả mạo.",
  },
  "donation.stripe.rejected": {
    tone: "warning",
    text: "Hệ thống từ chối một thông báo thanh toán không hợp lệ. Nếu lặp lại nhiều lần, kiểm tra cấu hình khóa của cổng thanh toán hoặc đây có thể là thông báo giả mạo.",
  },
  "donation.webhook.rejected": {
    tone: "warning",
    text: "Hệ thống từ chối một thông báo thanh toán không hợp lệ. Nếu lặp lại nhiều lần, kiểm tra cấu hình khóa của cổng thanh toán hoặc đây có thể là thông báo giả mạo.",
  },
  "donation.sepay.ignored": {
    tone: "info",
    text: "Thông báo từ cổng thanh toán không làm thay đổi đơn (đơn đã xử lý trước đó hoặc không phải giao dịch thành công). Không cần xử lý.",
  },
  "donation.pledge.charge-failed": {
    tone: "warning",
    text: "Trừ tiền cam kết thất bại; hệ thống sẽ thử lại. Nếu vẫn thất bại, cam kết chuyển sang trạng thái thất bại.",
  },
  "donation.pledge.voided": {
    tone: "info",
    text: "Cam kết bị hủy vì nghi là tài khoản clone của chủ dự án. Xem thêm ở Cảnh báo rủi ro nếu cần.",
    link: GO_RISKS,
  },
  "refund.request": {
    tone: "warning",
    text: "Có yêu cầu hoàn tiền đang chờ admin duyệt.",
    link: GO_REFUNDS,
  },
  "refund.auto-request": {
    tone: "warning",
    text: "Hệ thống tự tạo yêu cầu hoàn tiền (chiến dịch dừng/hủy sau khi đã thu tiền). Cần admin duyệt và chuyển trả.",
    link: GO_REFUNDS,
  },
  "campaign.cancel": {
    tone: "warning",
    text: "Chủ dự án tự hủy chiến dịch. Nếu đã có người ủng hộ, kiểm tra các yêu cầu hoàn tiền phát sinh.",
    link: GO_REFUNDS,
  },
  "campaign.submit": {
    tone: "info",
    text: "Hồ sơ chiến dịch đang chờ duyệt.",
    link: { section: "cho-duyet", label: "Mở trang Duyệt chiến dịch" },
  },
  "report.create": {
    tone: "warning",
    text: "Có báo cáo vi phạm mới cần xem xét.",
    link: { section: "bao-cao", tab: "vi-pham", label: "Mở Báo cáo vi phạm" },
  },
  "risk_alert.generate": {
    tone: "info",
    text: "Kết quả một lần quét rủi ro. Các cảnh báo mới (nếu có) được xử lý ở mục Cảnh báo rủi ro.",
    link: GO_RISKS,
  },
  "organization.create": {
    tone: "info",
    text: "Tổ chức mới đăng ký, đang chờ xác minh giấy tờ.",
    link: { section: "to-chuc", label: "Mở Xác minh tổ chức" },
  },
  "backup.restore": {
    tone: "danger",
    text: "Dữ liệu đã được khôi phục từ bản sao lưu — mọi thay đổi sau thời điểm sao lưu đã mất. Nếu không phải do bạn thực hiện, kiểm tra ngay các tài khoản quản trị.",
  },
};

/** Thanh toán đến sau khi đơn đã hết hạn/bị hủy (backend ghi `lateCompletion`). */
const LATE_PAYMENT: AuditGuidance = {
  tone: "danger",
  text: "Tiền đến sau khi đơn đã hết hạn hoặc bị hủy. Kiểm tra để giữ lại khoản ủng hộ hoặc hoàn tiền cho người ủng hộ.",
  link: GO_RECON,
};

export function auditGuidance(action: string, newValues?: Record<string, unknown> | null): AuditGuidance | null {
  if (newValues?.lateCompletion === true) return LATE_PAYMENT;
  return AUDIT_GUIDANCE[action] ?? null;
}
