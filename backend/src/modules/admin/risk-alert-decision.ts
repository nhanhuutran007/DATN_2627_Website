import { type RiskAlert, RiskAlertLevel, type RiskReason } from "./entities/risk-alert.entity";

/**
 * Admin đã xác nhận / bỏ qua một cảnh báo thì lần quét sau chỉ mở lại khi có điều admin chưa thấy: lý do mới,
 * mức hoặc điểm tăng rõ, hoặc số liệu chứng minh xấu đi rõ. So với ảnh chụp lúc admin quyết định nên tăng từ từ
 * qua nhiều lần quét vẫn bị phát hiện. Không ảnh hưởng tới công thức điểm hay ngưỡng mức cảnh báo.
 */

/** Từ trọng số này lý do mới là nguyên nhân thật (khớp `REASON_MIN_SCORE` của ai-service). */
export const REASON_MIN_WEIGHT = 0.3;
/** Điểm tăng từ chừng này là tăng rõ. */
const SCORE_RISE = 0.1;
/** Số đếm / số lần gấp trung vị tăng từ 1,5 lần (và ít nhất 1 đơn vị) là xấu đi rõ. */
const COUNT_FACTOR = 1.5;
const COUNT_MIN_RISE = 1;
/** Tỷ lệ 0–1 tăng thêm từ 20 điểm phần trăm là xấu đi rõ. */
const RATIO_RISE = 0.2;

const LEVEL_RANK: Record<RiskAlertLevel, number> = {
  [RiskAlertLevel.LOW]: 0,
  [RiskAlertLevel.MEDIUM]: 1,
  [RiskAlertLevel.HIGH]: 2,
};

/** Luật dự phòng khi dịch vụ AI tắt gọi cùng một dấu hiệu bằng tên khác. */
const SAME_SIGN: Record<string, string> = {
  frequency: "RULE_HIGH_VOLUME",
  payment: "RULE_MANY_FAILED",
  amount: "RULE_BIG_JUMP",
};
const signOf = (group: string) => SAME_SIGN[group] ?? group;

/** Số liệu chứng minh của từng dấu hiệu; càng lớn càng đáng ngờ. */
const EVIDENCE_OF: Record<string, { key: string; kind: "count" | "ratio" }> = {
  RULE_BIG_JUMP: { key: "amount_max_median_ratio", kind: "count" },
  RULE_HIGH_VOLUME: { key: "contribution_count_1h", kind: "count" },
  RULE_MANY_FAILED: { key: "failed_payment_count", kind: "count" },
  RULE_IP_CHANGES: { key: "ip_country_changes", kind: "count" },
  RULE_SUDDEN_PROFILE_CHANGE: { key: "profile_change_frequency", kind: "count" },
  RULE_SHARED_IP_WITH_OWNER: { key: "backers_shared_ip_owner", kind: "count" },
  RULE_SAME_BANK_AS_OWNER: { key: "backers_same_bank_owner", kind: "count" },
  RULE_SHARED_IP_BACKERS: { key: "backers_shared_ip_max_group", kind: "count" },
  RULE_SHARED_DEVICE_BACKERS: { key: "backers_device_switch_max", kind: "count" },
  RULE_DORMANT_SHARED_IP: { key: "backers_shared_ip_dormant_max", kind: "count" },
  RULE_SAME_SUBNET_BACKERS: { key: "backers_same_subnet_max_group", kind: "count" },
  RULE_HOSTING_IP_BACKERS: { key: "backers_hosting_ip", kind: "count" },
  RULE_NEW_ACCOUNT_BACKERS: { key: "new_account_backer_ratio", kind: "ratio" },
  RULE_SINGLE_CAMPAIGN_BACKERS: { key: "single_campaign_backer_ratio", kind: "ratio" },
  RULE_PLEDGE_BURST: { key: "pledge_burst_ratio", kind: "ratio" },
  RULE_UNPAID_PLEDGES: { key: "unpaid_pledge_ratio", kind: "ratio" },
};

type Snapshot = Pick<RiskAlert, "level" | "score" | "method" | "reasons" | "evidences">;

function evidenceWorse(sign: string, before: Record<string, number>, now: Record<string, number>): boolean {
  const evidence = EVIDENCE_OF[sign];
  if (!evidence) return false;
  const old = before[evidence.key];
  const current = now[evidence.key];
  // Cảnh báo cũ thiếu số liệu thì không có gì để so.
  if (typeof old !== "number" || typeof current !== "number") return false;
  if (evidence.kind === "ratio") return current - old >= RATIO_RISE - 1e-9;
  return current >= old * COUNT_FACTOR && current - old >= COUNT_MIN_RISE;
}

/** Kết quả quét hiện tại có gì xấu hơn lúc admin quyết định không. */
export function worseThanDecided(decided: Snapshot, current: Snapshot): boolean {
  // Mức và điểm chỉ so được khi cùng cách chấm: luật dự phòng cộng trọng số, dịch vụ AI lấy luật nặng nhất.
  if (decided.method === current.method) {
    if (LEVEL_RANK[current.level] > LEVEL_RANK[decided.level]) return true;
    if (current.score - decided.score >= SCORE_RISE - 1e-9) return true;
  }
  const known = new Map<string, RiskReason>((decided.reasons ?? []).map((reason) => [signOf(reason.group), reason]));
  return current.reasons
    .filter((reason) => reason.weight >= REASON_MIN_WEIGHT)
    .some((reason) => {
      const sign = signOf(reason.group);
      const before = known.get(sign);
      if (!before || before.weight < REASON_MIN_WEIGHT) return true;
      // Ủng hộ dồn dập là việc của đúng một tài khoản: tài khoản khác làm là sự việc khác.
      if (sign === "RULE_HIGH_VOLUME" && before.subject && reason.subject && before.subject.userId !== reason.subject.userId) return true;
      return evidenceWorse(sign, decided.evidences ?? {}, current.evidences);
    });
}
