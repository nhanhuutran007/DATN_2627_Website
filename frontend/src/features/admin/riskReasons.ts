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

/** Mã luật dấu hiệu tài khoản clone cam kết (`pledge-integrity.service.ts`, `_apply_pledge_integrity_rules`). */
export const PLEDGE_INTEGRITY_GROUPS: ReadonlySet<string> = new Set([
  "RULE_SHARED_IP_WITH_OWNER",
  "RULE_SAME_BANK_AS_OWNER",
  "RULE_SHARED_IP_BACKERS",
  "RULE_NEW_ACCOUNT_BACKERS",
  "RULE_SINGLE_CAMPAIGN_BACKERS",
  "RULE_PLEDGE_BURST",
  "RULE_CLONE_PATTERN",
  "RULE_UNPAID_PLEDGES",
]);

/** Cảnh báo có nguyên nhân thuộc nhóm tài khoản clone thì mới có danh sách tài khoản nghi vấn để xem. */
export function hasPledgeIntegrityReason(reasons: ReadonlyArray<{ group: string }> | null | undefined): boolean {
  return (reasons ?? []).some((reason) => PLEDGE_INTEGRITY_GROUPS.has(reason.group));
}

const ML_CLASSIFIER = /^Mô hình học máy xếp vào nhóm (\d+)% rủi ro cao nhất$/;
const ML_SUSPENSION = /^Đặc điểm chiến dịch giống các dự án từng bị Kickstarter đình chỉ \(nhóm (\d+)% rủi ro cao nhất\)$/;
const RECEIPT = /^Ảnh chứng từ gần giống ảnh đã dùng ở chiến dịch "([\s\S]*)"$/;
const OWNER_CANCEL = /^Tự hủy "([\s\S]*?)"(?: — ([\s\S]*))?$/;
const BAN_EVASION = "Số tài khoản ngân hàng trùng với tài khoản đã bị khóa vì vi phạm";

/** Câu nguyên nhân theo ngôn ngữ đang chọn. Tên chiến dịch / lý do hủy do người dùng nhập giữ nguyên. */
export function riskReasonText(reason: { group: string; label: string }, t: Translator): string {
  const { group, label } = reason;
  if (RISK_REASON_TEXT[group] === label) return t(RISK_REASON_TEXT[group]);

  const ml = group === "ML_CLASSIFIER" ? ML_CLASSIFIER.exec(label) : null;
  if (ml) return t("Mô hình học máy xếp vào nhóm {n}% rủi ro cao nhất", { n: ml[1] });

  const suspension = group === "ML_SUSPENSION_PATTERN" ? ML_SUSPENSION.exec(label) : null;
  if (suspension) {
    return t("Đặc điểm chiến dịch giống các dự án từng bị Kickstarter đình chỉ (nhóm {n}% rủi ro cao nhất)", { n: suspension[1] });
  }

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

/** Một nguyên nhân kèm đúng bằng chứng của nó, viết bằng lời thường cho admin. */
export type RiskFinding = {
  title: string;
  /** Số liệu chứng minh nguyên nhân; null nếu không có số liệu đi kèm. */
  detail: string | null;
  /** Mức ảnh hưởng tới điểm: theo điểm của luật (0–1). */
  strength: "strong" | "medium" | "weak";
};

export const RISK_STRENGTH_LABEL: Record<RiskFinding["strength"], string> = {
  strong: "Ảnh hưởng mạnh",
  medium: "Ảnh hưởng vừa",
  weak: "Ảnh hưởng nhẹ",
};

const strengthOf = (weight: number): RiskFinding["strength"] =>
  weight >= 0.7 ? "strong" : weight >= 0.4 ? "medium" : "weak";

/**
 * Ghép nguyên nhân (`reasons`) với bằng chứng (`evidences`) thành từng dòng dễ đọc: mỗi nguyên nhân nói
 * rõ số liệu nào dẫn tới nó, thay cho hai chuỗi rời "Nguyên nhân: … · …" và "Bằng chứng: … · …".
 * Bằng chứng không thuộc nguyên nhân nào được trả trong `context` (vd. số giao dịch đã xét).
 */
export function riskFindings(
  alert: { reasons: Array<{ group: string; label: string; weight: number }>; evidences: Record<string, number>; entityType: "campaign" | "user" },
  t: Translator,
  locale: "vi" | "en",
): { findings: RiskFinding[]; context: string[] } {
  const e = alert.evidences;
  const used = new Set<string>();
  const num = (value: number) => value.toLocaleString(locale === "en" ? "en-US" : "vi-VN", { maximumFractionDigits: 1 });
  const pct = (value: number) => `${Math.round(value * 100)}%`;
  const has = (key: string) => typeof e[key] === "number";
  const take = (key: string) => {
    used.add(key);
    return e[key];
  };
  const owner = alert.entityType === "campaign";

  const accountAge = (): string | null => {
    if (!has("new_account_days")) return null;
    const days = take("new_account_days");
    if (owner) return days < 1 ? t("Tài khoản chủ dự án mới tạo hôm nay.") : t("Tài khoản chủ dự án mới tạo {v1} ngày.", { v1: num(days) });
    return days < 1 ? t("Tài khoản mới tạo hôm nay.") : t("Tài khoản mới tạo {v1} ngày.", { v1: num(days) });
  };

  const detailOf = (group: string): string | null => {
    switch (group) {
      case "ML_CLASSIFIER": {
        const age = accountAge();
        return [t("Mô hình học từ giao dịch thật đã biết có gian lận hay không; đây là mức đáng ngờ, chưa phải bằng chứng gian lận."), age]
          .filter(Boolean)
          .join(" ");
      }
      case "ML_SUSPENSION_PATTERN":
        return t(
          "Mô hình học từ các dự án Kickstarter từng bị đình chỉ, chỉ dựa trên lĩnh vực, mục tiêu, thời hạn, độ dài tên và ngày bắt đầu. Nên kiểm tra kỹ nội dung và người tạo; đây chưa phải bằng chứng gian lận.",
        );
      case "RULE_BIG_JUMP":
      case "amount": {
        const parts: string[] = [];
        if (has("amount_max_median_ratio")) {
          parts.push(t("Khoản lớn nhất gấp {v1} lần một khoản ủng hộ thông thường (trung vị) của chiến dịch.", { v1: num(take("amount_max_median_ratio")) }));
        }
        if (has("amount_z_score")) {
          parts.push(t("Độ lệch z = {v1} (từ 1,5 trở lên là khác thường).", { v1: num(take("amount_z_score")) }));
        }
        return parts.join(" ") || null;
      }
      case "RULE_NEW_ACCOUNT":
        return accountAge();
      case "RULE_HIGH_VOLUME":
      case "frequency":
        return has("contribution_count_1h")
          ? t("Một tài khoản ủng hộ {v1} lần trong vòng 1 giờ.", { v1: take("contribution_count_1h") })
          : null;
      case "RULE_MANY_FAILED":
      case "payment":
        return has("failed_payment_count")
          ? t("{v1} lần thanh toán thất bại.", { v1: take("failed_payment_count") })
          : null;
      case "RULE_NEW_ACCOUNT_BACKERS":
        return has("new_account_backer_ratio")
          ? t("{v1} người cam kết có tài khoản tạo chưa tới 7 ngày trước khi cam kết.", { v1: pct(take("new_account_backer_ratio")) })
          : null;
      case "RULE_SINGLE_CAMPAIGN_BACKERS":
        return has("single_campaign_backer_ratio")
          ? t("{v1} người cam kết chưa ủng hộ dự án nào khác.", { v1: pct(take("single_campaign_backer_ratio")) })
          : null;
      case "RULE_CLONE_PATTERN":
        return t("Vừa nhiều tài khoản mới, vừa chỉ cam kết cho riêng dự án này: dấu hiệu tài khoản tạo hàng loạt.");
      case "RULE_PLEDGE_BURST":
        return has("pledge_burst_ratio")
          ? t("{v1} lượt cam kết dồn vào cùng 1 giờ.", { v1: pct(take("pledge_burst_ratio")) })
          : null;
      case "RULE_SHARED_IP_WITH_OWNER":
        return has("backers_shared_ip_owner")
          ? t("{v1} người cam kết đăng nhập từ cùng địa chỉ IP với chủ dự án.", { v1: take("backers_shared_ip_owner") })
          : null;
      case "RULE_SAME_BANK_AS_OWNER":
        return has("backers_same_bank_owner")
          ? t("{v1} người cam kết khai cùng số tài khoản ngân hàng với chủ dự án.", { v1: take("backers_same_bank_owner") })
          : null;
      case "RULE_SHARED_IP_BACKERS":
        return has("backers_shared_ip_max_group")
          ? t("{v1} người cam kết dùng chung một địa chỉ IP.", { v1: take("backers_shared_ip_max_group") })
          : null;
      case "RULE_UNPAID_PLEDGES":
        return has("unpaid_pledge_ratio")
          ? t("{v1} cam kết không được thanh toán khi được yêu cầu.", { v1: pct(take("unpaid_pledge_ratio")) })
          : null;
      case "RULE_SUDDEN_PROFILE_CHANGE":
        return has("profile_change_frequency")
          ? t("Chủ dự án đổi họ tên, số điện thoại, tổ chức hoặc tài khoản ngân hàng {v1} lần trong 7 ngày (từ 3 lần là mức cao).", { v1: take("profile_change_frequency") })
          : null;
      case "RULE_SHARED_DEVICE":
        return has("device_shared_accounts")
          ? t("{v1} tài khoản dùng chung một thiết bị.", { v1: take("device_shared_accounts") })
          : null;
      case "RULE_IP_CHANGES":
        return has("ip_country_changes")
          ? t("Đổi quốc gia IP {v1} lần.", { v1: take("ip_country_changes") })
          : null;
      case "receipt":
        return has("near_duplicate_receipts")
          ? t("{v1} ảnh chứng từ gần giống ảnh đã dùng trước đó.", { v1: take("near_duplicate_receipts") })
          : null;
      default:
        return null;
    }
  };

  const findings = alert.reasons
    .filter((reason) => reason.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .map((reason) => ({ title: riskReasonText(reason, t), detail: detailOf(reason.group), strength: strengthOf(reason.weight) }));

  const context: string[] = [];
  if (has("total_payment_count") && !used.has("total_payment_count")) {
    context.push(t("Đã xét {v1} giao dịch", { v1: e.total_payment_count }));
  }
  if (has("integrity_backer_count") && e.integrity_backer_count > 0) {
    context.push(t("{v1} người cam kết", { v1: e.integrity_backer_count }));
  }
  // Tuổi tài khoản chưa gắn với nguyên nhân nào vẫn đáng biết (mô hình dựa vào nó nhiều nhất).
  if (has("new_account_days") && !used.has("new_account_days")) {
    const age = accountAge();
    if (age) context.push(age.replace(/\.$/, ""));
  }
  return { findings, context };
}
