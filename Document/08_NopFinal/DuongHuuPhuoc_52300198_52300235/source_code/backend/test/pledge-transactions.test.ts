import { equal, ok } from "node:assert/strict";
import { describe, it } from "node:test";

import { buildPledgeTransactions, type PledgeRecord } from "../src/modules/ai/pledge-transactions";

const DAY = 86_400_000;
const at = (iso: string) => new Date(iso);
const pledge = (id: string, userId: string, amount: number, iso: string): PledgeRecord => ({
  id,
  userId,
  amount,
  createdAt: at(iso),
});

describe("buildPledgeTransactions (đặc trưng theo người ủng hộ, khớp notebook)", () => {
  it("đếm lịch sử của chính người ủng hộ trên mọi chiến dịch, không đếm cả chiến dịch", () => {
    const history = [
      pledge("h1", "u1", 100_000, "2026-12-01T08:00:00Z"),
      pledge("h2", "u1", 120_000, "2026-12-05T08:00:00Z"),
      pledge("p1", "u1", 110_000, "2026-12-10T08:00:00Z"),
    ];
    const [tx] = buildPledgeTransactions(
      [history[2]],
      new Map([["u1", history]]),
      new Map([["u1", new Date(at("2026-12-10T08:00:00Z").getTime() - 40 * DAY)]]),
      { mean: 11, std: 1 },
    );
    equal(tx.ref, "u1");
    equal(tx.features.total_payment_count, 3);
    equal(tx.features.contribution_count_1h, 1);
    equal(tx.features.new_account_days, 40);
    equal(tx.features.failed_payment_count, 0);
    // Có 2 lần trước: so với chính lịch sử của người đó (trung bình 110.000 → z = 0)
    equal(tx.features.amount_z_score, 0);
  });

  it("chưa đủ lịch sử thì so với phân phối log(1 + số tiền) của nền tảng", () => {
    const only = pledge("p1", "u2", Math.expm1(13), "2026-12-10T08:00:00Z");
    const [tx] = buildPledgeTransactions([only], new Map([["u2", [only]]]), new Map(), { mean: 11, std: 1 });
    ok(Math.abs(tx.features.amount_z_score - 2) < 1e-6);
    equal(tx.features.total_payment_count, 1);
    // Không biết ngày tạo tài khoản thì bỏ đặc trưng (mô hình coi là thiếu)
    equal(tx.features.new_account_days, undefined);
  });

  it("đếm số lần ủng hộ trong 1 giờ tính tới cam kết đó và kẹp z trong ±10", () => {
    const history = [
      pledge("a", "u3", 50_000, "2026-12-10T07:30:00Z"),
      pledge("b", "u3", 50_000, "2026-12-10T07:45:00Z"),
      pledge("c", "u3", 50_000, "2026-12-10T07:50:00Z"),
      pledge("d", "u3", 50_000_000, "2026-12-10T08:00:00Z"),
      pledge("e", "u3", 50_000, "2026-12-10T09:30:00Z"),
    ];
    const txs = buildPledgeTransactions(
      [history[3], history[4]],
      new Map([["u3", history]]),
      new Map(),
      null,
    );
    equal(txs[0].features.contribution_count_1h, 4);
    equal(txs[0].features.total_payment_count, 4);
    // 3 lần trước bằng nhau (độ lệch chuẩn 0) và không có phân phối nền tảng: bỏ đặc trưng
    equal(txs[0].features.amount_z_score, undefined);
    equal(txs[1].features.contribution_count_1h, 1);
    // 4 lần trước (3 khoản nhỏ, 1 khoản lớn): khoản nhỏ lệch -1/√3 so với lịch sử
    ok(Math.abs(txs[1].features.amount_z_score + 1 / Math.sqrt(3)) < 1e-4);
  });

  it("cam kết ghi ngày trước khi có tài khoản thì không đoán tuổi tài khoản", () => {
    const early = pledge("p1", "u5", 100_000, "2025-01-10T00:00:00Z");
    const [tx] = buildPledgeTransactions(
      [early],
      new Map([["u5", [early]]]),
      new Map([["u5", at("2026-11-25T00:00:00Z")]]),
      null,
    );
    equal(tx.features.new_account_days, undefined);
  });

  it("kẹp z rất lớn về 10", () => {
    const history = [
      pledge("a", "u4", 100, "2026-12-01T00:00:00Z"),
      pledge("b", "u4", 102, "2026-12-02T00:00:00Z"),
      pledge("c", "u4", 1_000_000, "2026-12-03T00:00:00Z"),
    ];
    const [tx] = buildPledgeTransactions([history[2]], new Map([["u4", history]]), new Map(), null);
    equal(tx.features.amount_z_score, 10);
  });
});
