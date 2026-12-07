import type { Translator } from "@/lib/i18n/translate";

/**
 * Câu nguyên nhân của cảnh báo rủi ro được backend / dịch vụ AI lưu sẵn bằng tiếng Việt trong dữ liệu
 * (`risk_alerts.reasons`), nên phải dịch ở giao diện theo mã luật `group`. Giữ đúng câu gốc ở
 * `ai-service/app/services/fraud_detector.py`, `backend/src/modules/admin/pledge-integrity.service.ts`
 * và luật dự phòng trong `risk-alert.service.ts`; câu lệch (dữ liệu cũ) thì hiện nguyên văn.
 */
export const RISK_REASON_TEXT: Record<string, string> = {
  // Dịch vụ AI: luật cấp giao dịch
  RULE_HIGH_VOLUME: "Tần suất ủng hộ quá cao trong 1 giờ",
  RULE_MANY_FAILED: "Tỷ lệ thanh toán thất bại cao",
  RULE_SHARED_DEVICE: "Thiết bị dùng chung nhiều tài khoản",
  RULE_BIG_JUMP: "Số tiền biến động bất thường",
  RULE_IP_CHANGES: "Thay đổi quốc gia IP bất thường",
  RULE_NEW_ACCOUNT: "Tài khoản mới được tạo gần đây",
  RULE_SUDDEN_PROFILE_CHANGE: "Thay đổi hồ sơ đột ngột",
  // Dấu hiệu tài khoản clone (dịch vụ AI và bản sao luật ở backend)
  RULE_SHARED_IP_WITH_OWNER: "Người cam kết dùng chung địa chỉ IP với chủ dự án",
  RULE_SAME_BANK_AS_OWNER: "Người cam kết trùng tài khoản ngân hàng với chủ dự án",
  RULE_SHARED_IP_BACKERS: "Nhiều người cam kết dùng chung một địa chỉ IP",
  RULE_NEW_ACCOUNT_BACKERS: "Phần lớn người cam kết là tài khoản mới tạo",
  RULE_SINGLE_CAMPAIGN_BACKERS: "Phần lớn người cam kết chưa từng ủng hộ dự án nào khác",
  RULE_PLEDGE_BURST: "Cam kết dồn dập trong một khoảng thời gian ngắn",
  RULE_CLONE_PATTERN: "Nhiều tài khoản mới chỉ cam kết cho riêng dự án này",
  RULE_UNPAID_PLEDGES: "Phần lớn cam kết không được thanh toán sau khi dự án đạt mục tiêu",
  // Luật dự phòng của backend khi dịch vụ AI không chạy
  frequency: "Một tài khoản ủng hộ nhiều lần trong thời gian ngắn",
  payment: "Tỷ lệ thanh toán thất bại cao",
  amount: "Giá trị tài trợ bất thường so với lịch sử",
};

const ML_CLASSIFIER = /^Mô hình học máy xếp vào nhóm (\d+)% rủi ro cao nhất$/;
const RECEIPT = /^Ảnh chứng từ gần giống ảnh đã dùng ở chiến dịch "([\s\S]*)"$/;
const OWNER_CANCEL = /^Tự hủy "([\s\S]*?)"(?: — ([\s\S]*))?$/;
const BAN_EVASION = "Số tài khoản ngân hàng trùng với tài khoản đã bị khóa vì vi phạm";

/** Câu nguyên nhân theo ngôn ngữ đang chọn. Tên chiến dịch / lý do hủy do người dùng nhập giữ nguyên. */
export function riskReasonText(reason: { group: string; label: string }, t: Translator): string {
  const { group, label } = reason;
  if (RISK_REASON_TEXT[group] === label) return t(RISK_REASON_TEXT[group]);

  const ml = group === "ML_CLASSIFIER" ? ML_CLASSIFIER.exec(label) : null;
  if (ml) return t("Mô hình học máy xếp vào nhóm {n}% rủi ro cao nhất", { n: ml[1] });

  const receipt = group === "receipt" ? RECEIPT.exec(label) : null;
  if (receipt) return t("Ảnh chứng từ gần giống ảnh đã dùng ở chiến dịch \"{title}\"", { title: receipt[1] });

  const cancel = group === "owner_cancel" ? OWNER_CANCEL.exec(label) : null;
  if (cancel) {
    const text = t("Tự hủy \"{title}\"", { title: cancel[1] });
    return cancel[2] ? `${text} — ${cancel[2]}` : text;
  }

  if (group === "ban_evasion" && label.startsWith(BAN_EVASION)) {
    return label.endsWith("(đã xóa)")
      ? t("Số tài khoản ngân hàng trùng với tài khoản đã bị khóa vì vi phạm (đã xóa)")
      : t("Số tài khoản ngân hàng trùng với tài khoản đã bị khóa vì vi phạm");
  }
  return label;
}
