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
  RULE_SHARED_DEVICE_BACKERS: "Nhiều tài khoản cam kết đăng nhập luân phiên trên cùng một thiết bị",
  RULE_DORMANT_SHARED_IP: "Nhiều tài khoản tạo sẵn không hoạt động dùng chung IP, chỉ cam kết cho dự án này",
  RULE_SAME_SUBNET_BACKERS: "Nhiều người cam kết dùng các IP khác nhau trong cùng một dải mạng",
  RULE_HOSTING_IP_BACKERS: "Nhiều người cam kết truy cập từ trung tâm dữ liệu hoặc VPN",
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
  "RULE_SHARED_DEVICE_BACKERS",
  "RULE_DORMANT_SHARED_IP",
  "RULE_SAME_SUBNET_BACKERS",
  "RULE_HOSTING_IP_BACKERS",
  "RULE_NEW_ACCOUNT_BACKERS",
  "RULE_SINGLE_CAMPAIGN_BACKERS",
  "RULE_PLEDGE_BURST",
  "RULE_CLONE_PATTERN",
  "RULE_UNPAID_PLEDGES",
]);

/** Nguyên nhân khác cũng có người hoặc minh chứng để xem: khoản lớn bất thường (dịch vụ AI, luật dự phòng), chủ dự án đổi quốc gia IP. */
const OTHER_SUSPECT_GROUPS: ReadonlySet<string> = new Set(["RULE_BIG_JUMP", "amount", "RULE_IP_CHANGES"]);

/** Cảnh báo mở được hộp thoại "Tài khoản nghi vấn" (xem minh chứng, hủy cam kết chưa trả). */
export function hasSuspectReason(reasons: ReadonlyArray<{ group: string }> | null | undefined): boolean {
  return (reasons ?? []).some(({ group }) => PLEDGE_INTEGRITY_GROUPS.has(group) || OTHER_SUSPECT_GROUPS.has(group));
}

const ML_CLASSIFIER = /^Mô hình học máy xếp vào nhóm (\d+)% rủi ro cao nhất$/;
const ML_PLEDGE = /^Cam kết bất thường nhất thuộc nhóm ([\d,]+)% giao dịch rủi ro cao nhất$/;
const ML_SUSPENSION = /^Đặc điểm chiến dịch giống các dự án từng bị Kickstarter đình chỉ \(nhóm (\d+)% rủi ro cao nhất\)$/;
const ML_RING = /^Cách cam kết giống nhóm tài khoản ảo trong dữ liệu mô phỏng \(nhóm ([\d,]+)% đáng ngờ nhất\)$/;
const RECEIPT = /^Ảnh chứng từ gần giống ảnh đã dùng ở chiến dịch "([\s\S]*)"$/;
const OWNER_CANCEL = /^Tự hủy "([\s\S]*?)"(?: — ([\s\S]*))?$/;
const BAN_EVASION = "Số tài khoản ngân hàng trùng với tài khoản đã bị khóa vì vi phạm";

/** Câu nguyên nhân theo ngôn ngữ đang chọn. Tên chiến dịch / lý do hủy do người dùng nhập giữ nguyên. */
export function riskReasonText(
  reason: { group: string; label: string },
  t: Translator,
  locale: "vi" | "en" = "vi",
): string {
  const { group, label } = reason;
  if (RISK_REASON_TEXT[group] === label) return t(RISK_REASON_TEXT[group]);

  const ml = group === "ML_CLASSIFIER" ? ML_CLASSIFIER.exec(label) : null;
  if (ml) return t("Mô hình học máy xếp vào nhóm {n}% rủi ro cao nhất", { n: ml[1] });
  const pledge = group === "ML_CLASSIFIER" ? ML_PLEDGE.exec(label) : null;
  if (pledge) {
    // Số trong câu lưu theo kiểu Việt ("0,4"); bản tiếng Anh dùng dấu chấm thập phân.
    const share = locale === "en" ? pledge[1].replace(",", ".") : pledge[1];
    return t("Cam kết bất thường nhất thuộc nhóm {n}% giao dịch rủi ro cao nhất", { n: share });
  }

  const suspension = group === "ML_SUSPENSION_PATTERN" ? ML_SUSPENSION.exec(label) : null;
  if (suspension) {
    return t("Đặc điểm chiến dịch giống các dự án từng bị Kickstarter đình chỉ (nhóm {n}% rủi ro cao nhất)", { n: suspension[1] });
  }

  const ring = group === "ML_BACKER_RING" ? ML_RING.exec(label) : null;
  if (ring) {
    const share = locale === "en" ? ring[1].replace(",", ".") : ring[1];
    return t("Cách cam kết giống nhóm tài khoản ảo trong dữ liệu mô phỏng (nhóm {n}% đáng ngờ nhất)", { n: share });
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
  /** Phần điểm rủi ro do nguyên nhân này đóng góp (0 = tín hiệu phụ, không cộng vào điểm). */
  contribution: number;
  /** Mức ảnh hưởng tới điểm, theo tỷ lệ phần đóng góp trên tổng điểm. */
  strength: "strong" | "medium" | "weak" | "secondary";
  /** Tài khoản cần xem (vd. người có cam kết bị mô hình chấm rủi ro nhất). */
  subject?: { userId: string; name: string };
  /** Mã luật và điểm của luật, để dựng công thức (`riskFormulas.ts`). */
  group: string;
  weight: number;
};

export const RISK_STRENGTH_LABEL: Record<RiskFinding["strength"], string> = {
  strong: "Ảnh hưởng mạnh",
  medium: "Ảnh hưởng vừa",
  weak: "Ảnh hưởng nhẹ",
  secondary: "Tín hiệu phụ",
};

/** Trọng số của luật và mô hình khi gộp (khớp `score` trong ai-service/app/services/fraud_detector.py). */
const RULE_SHARE = 0.75;
/** Sai số do điểm lưu được làm tròn 2 chữ số. */
const ROUNDING = 0.011;

const isModelReason = (group: string) => group.startsWith("ML_");

/**
 * Chia điểm rủi ro cho từng nguyên nhân theo đúng cách điểm được tính, thay vì đọc thẳng trọng số:
 * - Dịch vụ AI: điểm luật = luật nặng nhất (các luật khác không cộng thêm); có mô hình thì
 *   điểm = 0,75 × luật nặng nhất + 0,25 × mô hình (lấy số lớn hơn giữa điểm này và điểm luật).
 * - Luật dự phòng của backend: điểm = tổng trọng số các luật (tối đa 1).
 * Phần của mô hình không gắn được vào nguyên nhân nào (mô hình chưa vào nhóm 10% rủi ro nhất) trả
 * trong `modelOnly`.
 */
export function riskContributions(
  reasons: ReadonlyArray<{ group: string; weight: number }>,
  score: number,
  method: string,
): { contributions: number[]; modelOnly: number } {
  const contributions = reasons.map(() => 0);
  const byWeight = (indexes: number[]) => indexes.sort((a, b) => reasons[b].weight - reasons[a].weight);
  const active = reasons.map((_, index) => index).filter((index) => reasons[index].weight > 0);
  const rules = byWeight(active.filter((index) => !isModelReason(reasons[index].group)));
  const models = byWeight(active.filter((index) => isModelReason(reasons[index].group)));

  const ruleSum = rules.reduce((sum, index) => sum + reasons[index].weight, 0);
  if (method === "rule" && rules.length > 1 && Math.abs(Math.min(1, ruleSum) - score) <= ROUNDING) {
    for (const index of rules) contributions[index] = (reasons[index].weight * score) / ruleSum;
    return { contributions, modelOnly: 0 };
  }

  const top = rules[0];
  const topWeight = top === undefined ? 0 : reasons[top].weight;
  if (top !== undefined && score <= topWeight + ROUNDING) {
    contributions[top] = score;
    return { contributions, modelOnly: 0 };
  }
  const ruleContribution = RULE_SHARE * topWeight;
  if (top !== undefined) contributions[top] = ruleContribution;
  const rest = Math.max(0, score - ruleContribution);
  if (models[0] !== undefined) {
    contributions[models[0]] = rest;
    return { contributions, modelOnly: 0 };
  }
  return { contributions, modelOnly: rest };
}

const strengthOf = (contribution: number, score: number): RiskFinding["strength"] => {
  if (contribution <= 0 || score <= 0) return "secondary";
  const share = contribution / score;
  return share >= 0.5 ? "strong" : share >= 0.25 ? "medium" : "weak";
};

/** Tên dễ hiểu của đặc trưng mô hình giao dịch (khớp FRAUD_FEATURES ở ai-service/app/services/catalog.py). */
const MODEL_FEATURE_TEXT: Record<string, string> = {
  contribution_count_1h: "số lần một tài khoản ủng hộ trong 1 giờ",
  failed_payment_count: "số thanh toán thất bại",
  total_payment_count: "tổng số giao dịch",
  amount_z_score: "độ lệch số tiền",
  new_account_days: "tuổi tài khoản",
};
/** Cùng đặc trưng khi mô hình chấm từng cam kết: số liệu là của người ủng hộ đó. */
const PLEDGE_FEATURE_TEXT: Record<string, string> = {
  contribution_count_1h: "số lần người này ủng hộ trong 1 giờ",
  failed_payment_count: "số thanh toán thất bại",
  total_payment_count: "số lần người này đã ủng hộ",
  amount_z_score: "số tiền lệch so với các lần trước của người này",
  new_account_days: "tuổi tài khoản người ủng hộ",
};
const MODEL_DRIVER_PREFIX = "ml_driver_";
/** Bằng chứng khi chấm từng cam kết (ai-service `TX_*`). */
const TX_FEATURE_PREFIX = "ml_tx_";
const TX_SCORED = "ml_transactions_scored";
const TX_FLAGGED = "ml_transactions_flagged";
/** Phần điểm chưa gắn vào nguyên nhân nào đã nêu (ai-service `_attach_contributions`). */
const RULE_UNLISTED = "rule_unlisted_contribution";
const MODEL_UNLISTED = "ml_unlisted_contribution";
/** Mô hình chỉ được nêu là nguyên nhân khi xếp vào nhóm 10% rủi ro cao nhất. */
const MODEL_TOP_SHARE = 0.1;

/**
 * Ghép nguyên nhân (`reasons`) với bằng chứng (`evidences`) thành từng dòng dễ đọc: mỗi nguyên nhân nói
 * rõ số liệu nào dẫn tới nó, thay cho hai chuỗi rời "Nguyên nhân: … · …" và "Bằng chứng: … · …".
 * Bằng chứng không thuộc nguyên nhân nào được trả trong `context` (vd. số giao dịch đã xét).
 */
export function riskFindings(
  alert: {
    reasons: Array<{
      group: string;
      label: string;
      weight: number;
      contribution?: number;
      subject?: { userId: string; name: string };
    }>;
    evidences: Record<string, number>;
    entityType: "campaign" | "user";
    score: number;
    method: string;
  },
  t: Translator,
  locale: "vi" | "en",
): { findings: RiskFinding[]; context: string[] } {
  const e = alert.evidences;
  const used = new Set<string>();
  const num = (value: number) => value.toLocaleString(locale === "en" ? "en-US" : "vi-VN", { maximumFractionDigits: 1 });
  const score2 = (value: number) =>
    value.toLocaleString(locale === "en" ? "en-US" : "vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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
    if (owner) return days < 1 ? t("Tài khoản chủ dự án mới tạo hôm nay.") : t("Tài khoản chủ dự án đã tạo được {v1} ngày.", { v1: num(days) });
    return days < 1 ? t("Tài khoản mới tạo hôm nay.") : t("Tài khoản đã tạo được {v1} ngày.", { v1: num(days) });
  };

  // Cảnh báo mới: mô hình chấm từng cam kết; cảnh báo cũ: chấm số liệu gộp của chiến dịch.
  const perPledge = has(TX_SCORED);

  /** Dấu hiệu mô hình dựa vào nhiều nhất (ai-service `_classifier_drivers`), nặng nhất trước. */
  const modelDrivers = (): string | null => {
    const texts = perPledge ? PLEDGE_FEATURE_TEXT : MODEL_FEATURE_TEXT;
    const names = Object.keys(e)
      .filter((key) => key.startsWith(MODEL_DRIVER_PREFIX) && texts[key.slice(MODEL_DRIVER_PREFIX.length)])
      .sort((a, b) => e[b] - e[a])
      .map((key) => {
        used.add(key);
        const feature = key.slice(MODEL_DRIVER_PREFIX.length);
        const label = t(texts[feature]);
        if (perPledge) {
          const value = e[`${TX_FEATURE_PREFIX}${feature}`];
          if (typeof value !== "number") return label;
          if (feature === "new_account_days") {
            return `${label} (${value === 1 ? t("1 ngày") : t("{v1} ngày", { v1: num(value) })})`;
          }
          return `${label} (${num(value)})`;
        }
        const value = feature === "new_account_days" ? null : e[feature];
        return typeof value === "number" ? `${label} (${num(value)})` : label;
      });
    return names.length > 0 ? t("Mô hình dựa nhiều nhất vào: {list}.", { list: names.join(", ") }) : null;
  };

  /** Bao nhiêu cam kết lọt nhóm 10% rủi ro cao nhất, so với mức thường gặp do ngẫu nhiên. */
  const pledgeSummary = (): string | null => {
    if (!perPledge) return null;
    const scored = take(TX_SCORED);
    const flagged = has(TX_FLAGGED) ? take(TX_FLAGGED) : 0;
    return t("Đã chấm {v1} cam kết, {v2} cam kết thuộc nhóm 10% rủi ro cao nhất (ngẫu nhiên thường khoảng {v3}).", {
      v1: scored,
      v2: flagged,
      v3: num(scored * MODEL_TOP_SHARE),
    });
  };

  /** Phần tổng tiền cam kết do nhóm nghi vấn nắm (tài khoản ảo đẩy tiến độ thường nắm phần lớn). */
  const moneyShare = (key: string): string | null =>
    has(key) ? t("Nhóm này nắm {v1} tổng tiền cam kết.", { v1: pct(take(key)) }) : null;

  const detailOf = (group: string): string | null => {
    switch (group) {
      case "ML_CLASSIFIER":
        return [
          perPledge
            ? t("Mô hình học từ giao dịch thẻ thật có nhãn gian lận và chấm riêng từng cam kết như một giao dịch; đây là mức đáng ngờ, chưa phải bằng chứng gian lận.")
            : t("Mô hình học từ giao dịch thật đã biết có gian lận hay không; đây là mức đáng ngờ, chưa phải bằng chứng gian lận."),
          pledgeSummary(),
          modelDrivers(),
        ]
          .filter(Boolean)
          .join(" ");
      case "ML_BACKER_RING":
        return t(
          "Mô hình học trên dữ liệu mô phỏng nhóm tài khoản ảo (không có dữ liệu gian lận gây quỹ thật), nhìn nhiều dấu hiệu nhỏ cùng lúc: tiền dồn vào ít người, người cam kết ít lịch sử, cam kết dồn trong vài ngày. Chỉ nâng lên tối thiểu mức Vừa để quản trị viên xem lại; đây chưa phải bằng chứng gian lận.",
        );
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
        if (has("counted_payment_count")) {
          parts.push(t("Tính trên {v1} khoản ủng hộ / cam kết hợp lệ, không gồm đơn thất bại hay đã hủy.", { v1: e.counted_payment_count }));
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
          ? [t("{v1} người cam kết có tài khoản tạo chưa tới 7 ngày trước khi cam kết.", { v1: pct(take("new_account_backer_ratio")) }), moneyShare("new_account_amount_share")]
              .filter(Boolean)
              .join(" ")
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
          ? [t("{v1} người cam kết đăng nhập từ cùng địa chỉ IP với chủ dự án.", { v1: take("backers_shared_ip_owner") }), moneyShare("backers_shared_ip_owner_amount_share")]
              .filter(Boolean)
              .join(" ")
          : null;
      case "RULE_SAME_BANK_AS_OWNER":
        return has("backers_same_bank_owner")
          ? t("{v1} người cam kết khai cùng số tài khoản ngân hàng với chủ dự án.", { v1: take("backers_same_bank_owner") })
          : null;
      case "RULE_SHARED_IP_BACKERS":
        return has("backers_shared_ip_max_group")
          ? [t("{v1} người cam kết dùng chung một địa chỉ IP.", { v1: take("backers_shared_ip_max_group") }), moneyShare("backers_shared_ip_group_amount_share")]
              .filter(Boolean)
              .join(" ")
          : null;
      case "RULE_SHARED_DEVICE_BACKERS":
        return has("backers_device_switch_max")
          ? t("{v1} tài khoản cam kết lần lượt đăng nhập từ cùng IP và cùng trình duyệt trong 1 giờ.", {
              v1: take("backers_device_switch_max"),
            })
          : null;
      case "RULE_DORMANT_SHARED_IP":
        return has("backers_shared_ip_dormant_max")
          ? t("{v1} tài khoản chung IP đã tạo trên 7 ngày nhưng trước khi cam kết gần như không hoạt động và chưa ủng hộ dự án nào khác.", {
              v1: take("backers_shared_ip_dormant_max"),
            })
          : null;
      case "RULE_SAME_SUBNET_BACKERS":
        return has("backers_same_subnet_max_group")
          ? t("{v1} người cam kết dùng các IP khác nhau nhưng cùng dải mạng (IPv4 /24 hoặc IPv6 /48).", { v1: take("backers_same_subnet_max_group") })
          : null;
      case "RULE_HOSTING_IP_BACKERS":
        return has("backers_hosting_ip")
          ? t("{v1} người cam kết chỉ truy cập từ IP của trung tâm dữ liệu, đám mây hoặc VPN.", { v1: take("backers_hosting_ip") })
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
          ? t("Chủ dự án đổi quốc gia IP {v1} lần trong 30 ngày, mỗi lần cách lần truy cập trước dưới 2 giờ (đã bỏ qua IP của VPN).", { v1: take("ip_country_changes") })
          : null;
      case "receipt":
        return has("near_duplicate_receipts")
          ? t("{v1} ảnh chứng từ gần giống ảnh đã dùng trước đó.", { v1: take("near_duplicate_receipts") })
          : null;
      default:
        return null;
    }
  };

  // Cảnh báo mới: server ghi sẵn phần đóng góp; cảnh báo cũ: tính lại theo công thức.
  const stored = alert.reasons.filter((reason) => reason.weight > 0).every((reason) => typeof reason.contribution === "number");
  const { contributions, modelOnly } = stored
    ? {
        contributions: alert.reasons.map((reason) => reason.contribution ?? 0),
        modelOnly: has(MODEL_UNLISTED) ? take(MODEL_UNLISTED) : 0,
      }
    : riskContributions(alert.reasons, alert.score, alert.method);
  const ruleOnly = stored && has(RULE_UNLISTED) ? take(RULE_UNLISTED) : 0;
  const findings = alert.reasons
    .map((reason, index) => ({ reason, contribution: contributions[index] }))
    .filter(({ reason }) => reason.weight > 0)
    .sort((a, b) => b.contribution - a.contribution || b.reason.weight - a.reason.weight)
    .map(({ reason, contribution }) => ({
      title: riskReasonText(reason, t, locale),
      detail: detailOf(reason.group),
      contribution,
      strength: strengthOf(contribution, alert.score),
      ...(reason.subject ? { subject: reason.subject } : {}),
      group: reason.group,
      weight: reason.weight,
    }));

  const context: string[] = [];
  if (modelOnly > ROUNDING) {
    context.push(t("Mô hình học máy góp thêm {v1} điểm", { v1: score2(modelOnly) }));
  }
  if (ruleOnly > ROUNDING) {
    context.push(t("Luật chưa tới ngưỡng nêu lý do góp thêm {v1} điểm", { v1: score2(ruleOnly) }));
  }
  if (has("total_payment_count") && !used.has("total_payment_count")) {
    // Tổng giao dịch gồm cả đơn thất bại / hết hạn / hủy nên thường nhiều hơn số người cam kết.
    const valid = has("counted_payment_count") ? e.counted_payment_count : null;
    const failed = has("failed_payment_count") ? e.failed_payment_count : 0;
    const total = e.total_payment_count;
    if (valid === null) {
      context.push(t("Đã xét {v1} giao dịch", { v1: total }));
    } else {
      const other = Math.max(0, total - valid - failed);
      const parts = [t("{v1} hợp lệ", { v1: valid })];
      if (failed > 0) parts.push(t("{v1} thất bại", { v1: failed }));
      if (other > 0) parts.push(t("{v1} hết hạn hoặc đã hủy", { v1: other }));
      context.push(t("Đã xét {v1} giao dịch ({list})", { v1: total, list: parts.join(", ") }));
    }
  }
  if (has("integrity_backer_count") && e.integrity_backer_count > 0) {
    context.push(t("{v1} người cam kết", { v1: e.integrity_backer_count }));
  }
  if (has("backers_shared_nat_owner") && e.backers_shared_nat_owner > 0) {
    context.push(
      t("{v1} người trùng IP với chủ dự án qua mạng dùng chung (4G, wifi công cộng), không tính điểm", { v1: e.backers_shared_nat_owner }),
    );
  }
  // Tuổi tài khoản là bối cảnh, không phải nguyên nhân (luật tài khoản mới chỉ tính khi dưới 1 ngày).
  if (has("new_account_days") && !used.has("new_account_days")) {
    const age = accountAge();
    if (age) context.push(age.replace(/\.$/, ""));
  }
  return { findings, context };
}
