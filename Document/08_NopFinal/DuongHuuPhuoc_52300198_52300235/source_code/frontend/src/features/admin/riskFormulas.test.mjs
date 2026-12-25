// Kiểm thử công thức điểm rủi ro hiện khi di chuột vào nhãn. Chạy: npm test (frontend).
import assert from "node:assert/strict";
import { test } from "node:test";

import { riskRuleFormula, riskScoreFormula } from "./riskFormulas.ts";

const t = (text, vars = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? ""));

// Số liệu thật của ca "Bếp cơm 0 đồng" (seed-risk-test).
const evidences = {
  integrity_backer_count: 12,
  backers_shared_ip_owner: 3,
  backers_shared_ip_max_group: 5,
  new_account_backer_ratio: 0.6667,
  pledge_burst_ratio: 0.6667,
  ml_transactions_scored: 12,
  score_rule: 1,
  score_model: 0.1508,
  score_model_transactions: 0.1508,
  score_model_top_percentile: 0.8541,
};

test("luật chung IP với chủ dự án: thay n vào công thức", () => {
  const formula = riskRuleFormula({ group: "RULE_SHARED_IP_WITH_OWNER", weight: 1 }, evidences, t, "vi");
  assert.equal(formula.formula, "Điểm = min(1; 0,5 + 0,25 × (n − 1))");
  assert.equal(formula.calc, "n = 3 → min(1; 0,5 + 0,25 × 2) = 1,00");
});

test("luật tỷ lệ: hiện cả phân số khi biết số người cam kết", () => {
  const formula = riskRuleFormula({ group: "RULE_NEW_ACCOUNT_BACKERS", weight: 0.4 }, evidences, t, "vi");
  assert.equal(formula.calc, "r = 8/12 = 0,67 → 0,6 × 0,67 = 0,40");
});

test("điểm cuối: thay L và m vào công thức gộp", () => {
  const formula = riskScoreFormula(
    { reasons: [{ group: "RULE_SHARED_IP_WITH_OWNER", weight: 1 }], evidences, score: 1, method: "ai", level: "high" },
    "Chung IP",
    t,
    "vi",
  );
  assert.equal(formula.formula, "Điểm = max(0,75 × L + 0,25 × m; L)");
  assert.deepEqual(formula.calc, [
    "m = pₘₐₓⁿ = 0,8541¹² = 0,15",
    "Điểm = max(0,75 × 1,00 + 0,25 × 0,15; 1,00) = max(0,79; 1,00) = 1,00",
    "1,00 → mức Cao",
  ]);
});

test("tiếng Anh dùng dấu chấm thập phân và dấu phẩy ngăn tham số", () => {
  const formula = riskRuleFormula({ group: "RULE_SHARED_IP_BACKERS", weight: 0.6 }, evidences, t, "en");
  assert.equal(formula.calc, "g = 5 → min(0.6, 0.2 × 5) = 0.60");
});

test("luật chung IP hạ về 0,2 khi nhóm nắm ít tiền: thay phần tiền vào", () => {
  const weak = riskRuleFormula(
    { group: "RULE_SHARED_IP_BACKERS", weight: 0.2 },
    { backers_shared_ip_max_group: 4, backers_shared_ip_group_amount_share: 0.12 },
    t,
    "vi",
  );
  assert.equal(weak.calc, "phần tiền cam kết = 12% < 50% → 0,20");
  const owner = riskRuleFormula(
    { group: "RULE_SHARED_IP_WITH_OWNER", weight: 0.5 },
    { backers_shared_ip_owner: 1, backers_shared_ip_owner_amount_share: 0.4 },
    t,
    "vi",
  );
  assert.equal(owner.calc, "n = 1 → min(1; 0,5 + 0,25 × 0) = 0,50");
});

test("luật thiết bị dùng chung và tài khoản tạo sẵn", () => {
  const device = riskRuleFormula({ group: "RULE_SHARED_DEVICE_BACKERS", weight: 1 }, { backers_device_switch_max: 4 }, t, "vi");
  assert.equal(device.calc, "k = 4 → min(1; 0,25 × 4) = 1,00");
  const dormant = riskRuleFormula({ group: "RULE_DORMANT_SHARED_IP", weight: 0.75 }, { backers_shared_ip_dormant_max: 3 }, t, "vi");
  assert.equal(dormant.calc, "k = 3 → min(1; 0,25 × 3) = 0,75");
});

test("luật dự phòng của backend: điểm là tổng trọng số", () => {
  const formula = riskScoreFormula(
    {
      reasons: [{ group: "frequency", weight: 0.4 }, { group: "amount", weight: 0.25 }],
      evidences: {},
      score: 0.65,
      method: "rule",
      level: "high",
    },
    null,
    t,
    "vi",
  );
  assert.equal(formula.calc[0], "Điểm = min(1; 0,4 + 0,25) = 0,65");
});

test("cảnh báo cũ chưa lưu L, m: chỉ nêu công thức", () => {
  const formula = riskScoreFormula(
    { reasons: [{ group: "RULE_PLEDGE_BURST", weight: 0.5 }], evidences: {}, score: 0.5, method: "ai", level: "medium" },
    null,
    t,
    "vi",
  );
  assert.match(formula.calc[0], /quét lại/);
});

test("lách lệnh cấm ghép vào cảnh báo tự hủy điểm 1,0: giữ công thức tự hủy", () => {
  const formula = riskScoreFormula(
    {
      reasons: [{ group: "owner_cancel", weight: 1 }, { group: "ban_evasion", weight: 1 }],
      evidences: { cancelled_campaigns_180d: 4, banned_bank_match: 1 },
      score: 1,
      method: "rule",
      level: "high",
    },
    null,
    t,
    "vi",
  );
  assert.equal(formula.formula, "Điểm = min(1; n / 4)");
  assert.equal(formula.calc[0], "n = 4 → min(1; 4 / 4) = 1,00");
  assert.equal(formula.calc.at(-1), "1,00 → mức Cao");
});

test("lách lệnh cấm quyết định điểm: 0,9 cố định", () => {
  const formula = riskScoreFormula(
    {
      reasons: [{ group: "owner_cancel", weight: 1 }, { group: "ban_evasion", weight: 1 }],
      evidences: { cancelled_campaigns_180d: 2, banned_bank_match: 1 },
      score: 0.9,
      method: "rule",
      level: "high",
    },
    null,
    t,
    "vi",
  );
  assert.equal(formula.formula, "Điểm = 0,9 (cố định)");
});

test("backend ghi đè bằng luật tài khoản clone: lấy thẳng L, không tính lại công thức gộp", () => {
  const formula = riskScoreFormula(
    {
      reasons: [{ group: "RULE_CLONE_PATTERN", weight: 0.8 }],
      evidences: { score_rule: 0.8, score_model: 0.9, score_integrity_override: 1 },
      score: 0.8,
      method: "ai",
      level: "high",
    },
    null,
    t,
    "vi",
  );
  assert.equal(formula.formula, "Điểm = L");
  assert.deepEqual(formula.calc, ["Điểm = 0,80", "0,80 → mức Cao"]);
});
