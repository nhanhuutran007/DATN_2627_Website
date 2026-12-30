import type { RiskReason } from "./entities/risk-alert.entity";

/**
 * Cảnh báo do nhiều dấu hiệu nhỏ cộng lại: không dấu hiệu nào đủ ngưỡng để ai-service nêu làm lý do nên `reasons`
 * rỗng. Tính lại từ số liệu đã lưu xem dấu hiệu nào góp điểm nhiều nhất để admin có chỗ bắt đầu kiểm tra. Công thức
 * khớp `_apply_rules` ở `ai-service/app/services/fraud_detector.py`; chỉ để hiển thị, không đổi điểm hay mức.
 */

const RULE_UNLISTED = "rule_unlisted_contribution";
const MODEL_UNLISTED = "ml_unlisted_contribution";
/** Trọng số của điểm luật khi gộp với mô hình. */
const RULE_SHARE = 0.75;
/** Khoản lớn nhất chưa gấp chừng này lần trung vị thì luật số tiền bằng 0. */
const MIN_AMOUNT_OUTLIER_RATIO = 2;
const TOLERANCE = 0.01;

const num = (evidences: Record<string, number>, key: string) => (typeof evidences[key] === "number" ? evidences[key] : 0);
const round6 = (value: number) => Math.round(value * 1e6) / 1e6;

/** Luật nặng nhất trong các luật có thể đứng dưới ngưỡng nêu lý do. */
function topRule(e: Record<string, number>): Omit<RiskReason, "contribution"> | null {
  const outlier = typeof e.amount_max_median_ratio !== "number" || e.amount_max_median_ratio >= MIN_AMOUNT_OUTLIER_RATIO;
  const rules = [
    { group: "RULE_BIG_JUMP", label: "Số tiền biến động bất thường", weight: outlier ? num(e, "amount_z_score") / 5 : 0 },
    { group: "RULE_HIGH_VOLUME", label: "Tần suất ủng hộ quá cao trong 1 giờ", weight: num(e, "contribution_count_1h") / 10 },
    {
      group: "RULE_MANY_FAILED",
      label: "Tỷ lệ thanh toán thất bại cao",
      weight: (2 * num(e, "failed_payment_count")) / Math.max(1, num(e, "total_payment_count")),
    },
  ].sort((a, b) => b.weight - a.weight);
  const top = { ...rules[0], weight: round6(Math.min(1, rules[0].weight)) };
  if (top.weight <= 0) return null;
  // Điểm luật đã lưu khác hẳn: luật nặng nhất là luật khác, không đoán.
  if (typeof e.score_rule === "number" && Math.abs(e.score_rule - top.weight) > TOLERANCE) return null;
  return top;
}

/** "Nhóm X% cao nhất": số nguyên từ 1% trở lên, dưới 1% lấy một chữ số lẻ (khớp `_top_percent_text`). */
function topPercent(percentile: number): string {
  const share = Math.max(0, 1 - percentile) * 100;
  return share >= 1 ? String(Math.round(share)) : Math.max(share, 0.1).toFixed(1).replace(".", ",");
}

/** Các dấu hiệu góp điểm cho một cảnh báo không có lý do, góp nhiều nhất trước. */
export function topSignals(evidences: Record<string, number>): RiskReason[] {
  const signals: RiskReason[] = [];
  const rule = topRule(evidences);
  if (rule) signals.push({ ...rule, contribution: evidences[RULE_UNLISTED] ?? round6(RULE_SHARE * rule.weight) });

  const modelPart = num(evidences, MODEL_UNLISTED);
  if (modelPart > 0) {
    const model = num(evidences, "score_model");
    const pledge = evidences.score_model_transactions;
    if (typeof pledge === "number" && Math.abs(pledge - model) < TOLERANCE) {
      signals.push({
        group: "ML_CLASSIFIER",
        label: `Cam kết bất thường nhất thuộc nhóm ${topPercent(evidences.score_model_top_percentile ?? pledge)}% giao dịch rủi ro cao nhất`,
        weight: model,
        contribution: modelPart,
      });
    } else if (typeof evidences.suspension_risk_percentile === "number") {
      signals.push({
        group: "ML_SUSPENSION_PATTERN",
        label: `Đặc điểm chiến dịch giống các dự án từng bị Kickstarter đình chỉ (nhóm ${Math.max(1, Math.round((1 - model) * 100))}% rủi ro cao nhất)`,
        weight: model,
        contribution: modelPart,
      });
    }
  }
  return signals.sort((a, b) => (b.contribution ?? 0) - (a.contribution ?? 0));
}

/** Bằng chứng còn lại sau khi phần điểm của `signal` đã được nêu thành lý do. */
export function withoutUnlisted(evidences: Record<string, number>, signal: RiskReason): Record<string, number> {
  const rest = { ...evidences };
  delete rest[signal.group.startsWith("ML_") ? MODEL_UNLISTED : RULE_UNLISTED];
  return rest;
}
