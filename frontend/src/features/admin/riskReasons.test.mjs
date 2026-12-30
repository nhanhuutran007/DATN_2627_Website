// Kiểm thử cách chia điểm rủi ro cho từng nguyên nhân. Chạy: npm test (frontend).
import assert from "node:assert/strict";
import { test } from "node:test";

import { hasSuspectReason, riskContributions, riskFindings, riskReasonText } from "./riskReasons.ts";

const t = (text, vars = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? ""));
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.005, `${actual} ≠ ${expected}`);

test("nút Tài khoản nghi vấn: có khi lý do là khoản lớn bất thường hoặc tài khoản ảo", () => {
  for (const group of ["RULE_BIG_JUMP", "amount", "RULE_SHARED_IP_WITH_OWNER", "RULE_IP_CHANGES"]) assert.equal(hasSuspectReason([{ group }]), true, group);
  assert.equal(hasSuspectReason([{ group: "RULE_MANY_FAILED" }]), false);
  assert.equal(hasSuspectReason([]), false);
  assert.equal(hasSuspectReason(null), false);
});

test("dịch vụ AI: luật nặng nhất góp 75%, mô hình góp phần còn lại, luật khác là tín hiệu phụ", () => {
  const reasons = [
    { group: "ML_CLASSIFIER", weight: 0.97 },
    { group: "RULE_NEW_ACCOUNT_BACKERS", weight: 0.6 },
    { group: "RULE_BIG_JUMP", weight: 0.32 },
  ];
  const { contributions, modelOnly } = riskContributions(reasons, 0.69, "ai");
  near(contributions[1], 0.45);
  near(contributions[0], 0.24);
  assert.equal(contributions[2], 0);
  assert.equal(modelOnly, 0);
});

test("điểm bằng luật nặng nhất thì luật đó nhận cả điểm", () => {
  const { contributions } = riskContributions([{ group: "RULE_SAME_BANK_AS_OWNER", weight: 1 }, { group: "RULE_BIG_JUMP", weight: 0.4 }], 1, "ai");
  assert.deepEqual(contributions, [1, 0]);
});

test("mô hình chưa thành nguyên nhân thì phần của nó tách riêng", () => {
  const { contributions, modelOnly } = riskContributions([{ group: "RULE_PLEDGE_BURST", weight: 0.42 }], 0.5, "ai");
  near(contributions[0], 0.315);
  near(modelOnly, 0.185);
});

test("luật dự phòng của backend: điểm là tổng trọng số", () => {
  const { contributions } = riskContributions([{ group: "frequency", weight: 0.4 }, { group: "payment", weight: 0.35 }], 0.75, "rule");
  near(contributions[0], 0.4);
  near(contributions[1], 0.35);
});

test("bản tiếng Anh đổi dấu phẩy thập phân trong câu lưu từ server", () => {
  const en = (text, vars = {}) =>
    t(text === "Cam kết bất thường nhất thuộc nhóm {n}% giao dịch rủi ro cao nhất" ? "The most unusual pledge is in the riskiest {n}% of transactions" : text, vars);
  const reason = { group: "ML_CLASSIFIER", label: "Cam kết bất thường nhất thuộc nhóm 0,4% giao dịch rủi ro cao nhất" };
  assert.equal(riskReasonText(reason, en, "en"), "The most unusual pledge is in the riskiest 0.4% of transactions");
  assert.equal(riskReasonText(reason, t, "vi"), "Cam kết bất thường nhất thuộc nhóm 0,4% giao dịch rủi ro cao nhất");
});

test("có phần đóng góp do server ghi sẵn thì dùng luôn, không tính lại", () => {
  const { findings, context } = riskFindings(
    {
      reasons: [
        { group: "RULE_PLEDGE_BURST", label: "Cam kết dồn dập trong một khoảng thời gian ngắn", weight: 0.47, contribution: 0.35 },
        { group: "RULE_NEW_ACCOUNT_BACKERS", label: "Phần lớn người cam kết là tài khoản mới tạo", weight: 0.4, contribution: 0 },
      ],
      evidences: { ml_unlisted_contribution: 0.2 },
      entityType: "campaign",
      score: 0.55,
      method: "ai",
    },
    t,
    "vi",
  );
  assert.deepEqual(
    findings.map((finding) => [finding.contribution, finding.strength]),
    [
      [0.35, "strong"],
      [0, "secondary"],
    ],
  );
  assert.ok(context.includes("Mô hình học máy góp thêm 0,20 điểm"));
});

test("mô hình chấm từng cam kết: nêu người ủng hộ, số liệu của chính cam kết đó và mức thường gặp", () => {
  const { findings } = riskFindings(
    {
      reasons: [
        {
          group: "ML_CLASSIFIER",
          label: "Cam kết bất thường nhất thuộc nhóm 0,4% giao dịch rủi ro cao nhất",
          weight: 0.91,
          subject: { userId: "u-1", name: "Người ủng hộ A" },
        },
      ],
      evidences: {
        ml_transactions_scored: 20,
        ml_transactions_flagged: 5,
        ml_driver_new_account_days: 0.3,
        ml_driver_total_payment_count: 0.05,
        ml_tx_new_account_days: 2,
        ml_tx_total_payment_count: 1,
        total_payment_count: 20,
      },
      entityType: "campaign",
      score: 0.23,
      method: "ai",
    },
    t,
    "vi",
  );
  const [finding] = findings;
  assert.equal(finding.title, "Cam kết bất thường nhất thuộc nhóm 0,4% giao dịch rủi ro cao nhất");
  assert.deepEqual(finding.subject, { userId: "u-1", name: "Người ủng hộ A" });
  assert.match(finding.detail, /Đã chấm 20 cam kết, 5 cam kết thuộc nhóm 10% rủi ro cao nhất \(ngẫu nhiên thường khoảng 2\)/);
  assert.match(finding.detail, /tuổi tài khoản người ủng hộ \(2 ngày\), số lần người này đã ủng hộ \(1\)/);
});

test("nhãn ảnh hưởng theo phần đóng góp; tuổi tài khoản và dấu hiệu mô hình đặt đúng chỗ", () => {
  const { findings, context } = riskFindings(
    {
      reasons: [
        { group: "ML_CLASSIFIER", label: "Mô hình học máy xếp vào nhóm 3% rủi ro cao nhất", weight: 0.97 },
        { group: "RULE_NEW_ACCOUNT_BACKERS", label: "Phần lớn người cam kết là tài khoản mới tạo", weight: 0.6 },
        { group: "RULE_BIG_JUMP", label: "Số tiền biến động bất thường", weight: 0.32 },
      ],
      evidences: {
        new_account_days: 17,
        total_payment_count: 23,
        counted_payment_count: 15,
        failed_payment_count: 2,
        integrity_backer_count: 8,
        new_account_backer_ratio: 1,
        amount_z_score: 1.6,
        ml_driver_total_payment_count: 0.254,
        ml_driver_new_account_days: 0.022,
      },
      entityType: "campaign",
      score: 0.69,
      method: "ai",
    },
    t,
    "vi",
  );
  assert.deepEqual(
    findings.map((finding) => [finding.title, finding.strength]),
    [
      ["Phần lớn người cam kết là tài khoản mới tạo", "strong"],
      ["Mô hình học máy xếp vào nhóm 3% rủi ro cao nhất", "medium"],
      ["Số tiền biến động bất thường", "secondary"],
    ],
  );
  assert.match(findings[1].detail, /Mô hình dựa nhiều nhất vào: tổng số giao dịch \(23\), tuổi tài khoản\./);
  assert.doesNotMatch(findings[1].detail, /17 ngày/);
  assert.match(findings[2].detail, /Tính trên 15 khoản/);
  assert.ok(context.includes("Tài khoản chủ dự án đã tạo được 17 ngày"));
  assert.ok(context.includes("Đã xét 23 giao dịch (15 hợp lệ, 2 thất bại, 6 hết hạn hoặc đã hủy)"));
});

test("lý do mô hình nhóm tài khoản ảo: dịch theo ngôn ngữ, giữ số phân vị", () => {
  const label = "Cách cam kết giống nhóm tài khoản ảo trong dữ liệu mô phỏng (nhóm 2,5% đáng ngờ nhất)";
  assert.equal(riskReasonText({ group: "ML_BACKER_RING", label }, t, "vi"), label);
  assert.equal(
    riskReasonText({ group: "ML_BACKER_RING", label }, t, "en"),
    "Cách cam kết giống nhóm tài khoản ảo trong dữ liệu mô phỏng (nhóm 2.5% đáng ngờ nhất)",
  );
});
