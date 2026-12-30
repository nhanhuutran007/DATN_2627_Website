import { deepEqual, equal, ok } from "node:assert/strict";
import { describe, it } from "node:test";

import { RiskAlertStatus, RiskEntityType, RiskMethod, type RiskReason } from "../src/modules/admin/entities/risk-alert.entity";
import { PledgeIntegrityService } from "../src/modules/admin/pledge-integrity.service";
import { RiskAlertService } from "../src/modules/admin/risk-alert.service";
import { topSignals } from "../src/modules/admin/risk-top-signal";
import { CampaignStatus } from "../src/modules/campaigns/entities/campaign.entity";
import { makeAuditRecorder } from "./helpers/audit";

/** Cảnh báo phải dẫn admin tới đúng người và đúng thao tác: hoàn tiền, danh sách người liên quan, chủ dự án. */

const CAMPAIGN_ID = "44444444-4444-4444-8444-444444444444";
const OWNER = "owner-1";
const DAY = 86_400_000;
const NOW = new Date("2026-11-20T12:00:00Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY);

type Backer = { userId: string; createdAt: Date; firstAt: Date; amount?: number; open?: number; expired?: number };
type Data = {
  backers: Backer[];
  campaignsOf?: Record<string, number>;
  ips?: Array<{ userId: string; ip: string; at?: Date }>;
  unpaid?: { expired: number; paid: number };
  paid?: Array<{ id: string; userId: string; amount: number; paymentMethod?: string; transferCode?: string | null }>;
  failed?: Array<{ userId: string; count: number; lastAt: Date }>;
  users?: Array<{ userId: string; name: string }>;
  disbursed?: boolean;
};

/** DataSource giả: trả kết quả theo câu SQL. */
function fakeDataSource(data: Data) {
  return {
    query: async (sql: string) => {
      if (sql.includes("SELECT owner_id")) return [{ ownerId: OWNER }];
      if (sql.includes("MIN(COALESCE")) {
        return data.backers.map((b) => ({
          userId: b.userId,
          name: b.userId,
          email: `${b.userId}@x.vn`,
          createdAt: b.createdAt,
          firstAt: b.firstAt,
          amount: b.amount ?? 100_000,
          openPledges: b.open ?? 1,
          expired: b.expired ?? 0,
        }));
      }
      if (sql.includes("COUNT(DISTINCT campaign_id)")) {
        return Object.entries(data.campaignsOf ?? {}).map(([userId, campaigns]) => ({ userId, campaigns }));
      }
      if (sql.includes("campaign_disbursements")) return data.disbursed ? [{ id: CAMPAIGN_ID }] : [];
      if (sql.includes("AS paidAt")) return data.paid ?? [];
      if (sql.includes("AS failedCount")) return (data.failed ?? []).map((row) => ({ userId: row.userId, failedCount: row.count, lastAt: row.lastAt }));
      if (sql.includes("AS pledgeAmount")) return data.backers.map((b) => ({ userId: b.userId, pledgeAmount: `${b.amount ?? 100_000}.00` }));
      if (sql.includes("FROM users WHERE id IN")) {
        return (data.users ?? []).map((u) => ({ ...u, email: `${u.userId}@x.vn`, createdAt: daysAgo(100) }));
      }
      if (sql.includes("DATE(created_at)")) return [];
      if (sql.includes("FROM audit_logs")) return data.ips ?? [];
      if (sql.includes("payment_requested_at IS NOT NULL")) return [data.unpaid ?? { expired: 0, paid: 0 }];
      return [];
    },
  } as any;
}

const integrityOf = (data: Data) => new PledgeIntegrityService(fakeDataSource(data));
const alertOf = (reasons: RiskReason[], evidences: Record<string, number> = {}) => ({ reasons, evidences });
const reason = (group: string, weight: number, extra: Partial<RiskReason> = {}): RiskReason => ({ group, label: group, weight, ...extra });

/** Người ủng hộ lâu năm, nhiều dự án, cam kết rải rác: không mang dấu hiệu nào. */
const settled = (id: string, day: number, extra: Partial<Backer> = {}): Backer => ({ userId: id, createdAt: daysAgo(300), firstAt: daysAgo(day), ...extra });
const six = ["a", "b", "c", "d", "e", "f"].map((id, i) => settled(id, i + 1));
const many = (backers: Backer[]) => Object.fromEntries(backers.map((b) => [b.userId, 3]));

describe("lỗi 2: hoàn tiền cho người đã trả ngay trong danh sách nghi vấn", () => {
  const backers = [settled("a", 1, { open: 0 }), ...six.slice(1)];
  const data: Data = {
    backers,
    campaignsOf: many(backers),
    ips: [{ userId: OWNER, ip: "203.113.10.5" }, { userId: "a", ip: "203.113.10.5" }],
    paid: [
      { id: "d-1", userId: "a", amount: 200_000, paymentMethod: "sepay", transferCode: "GM123" },
      { id: "d-2", userId: "a", amount: 50_000, paymentMethod: "wallet", transferCode: null },
    ],
  };

  it("trả từng khoản đã thanh toán của mỗi người", async () => {
    const review = await integrityOf(data).review(CAMPAIGN_ID, null, NOW);
    equal(review.disbursed, false);
    equal(review.suspects.length, 1);
    equal(review.suspects[0].status, "paid");
    deepEqual(
      review.suspects[0].paidDonations.map((d) => [d.id, d.amount, d.paymentMethod, d.transferCode]),
      [["d-1", 200_000, "sepay", "GM123"], ["d-2", 50_000, "wallet", null]],
    );
  });

  it("báo dự án đã giải ngân để giao diện khóa nút hoàn", async () => {
    equal((await integrityOf({ ...data, disbursed: true }).review(CAMPAIGN_ID, null, NOW)).disbursed, true);
  });
});

describe("lỗi 3: lý do thật thì phải liệt kê được người mang dấu hiệu đó", () => {
  it("cam kết dồn dập", async () => {
    const backers = ["a", "b", "c", "d", "e"].map((id, i) => ({ ...settled(id, 1), firstAt: new Date(daysAgo(1).getTime() + i * 60_000) }));
    const result = await integrityOf({ backers, campaignsOf: many(backers) }).analyze(CAMPAIGN_ID, NOW);
    deepEqual(result.reasons.map((r) => r.group), ["RULE_PLEDGE_BURST"]);
    deepEqual(result.suspects.map((s) => s.signals), backers.map(() => ["burst"]));
  });

  it("phần lớn là tài khoản mới", async () => {
    const backers = six.map((b, i) => (i < 4 ? { ...b, createdAt: new Date(b.firstAt.getTime() - DAY) } : b));
    const result = await integrityOf({ backers, campaignsOf: many(backers) }).analyze(CAMPAIGN_ID, NOW);
    deepEqual(result.reasons.map((r) => r.group), ["RULE_NEW_ACCOUNT_BACKERS"]);
    deepEqual(result.suspects.map((s) => s.userId).sort(), ["a", "b", "c", "d"]);
  });

  it("chỉ ủng hộ mỗi dự án này", async () => {
    // Tài khoản mới nắm trên nửa số tiền thì luật này mới giữ đủ điểm.
    const backers = six.map((b, i) => (i < 2 ? { ...b, createdAt: new Date(b.firstAt.getTime() - DAY), amount: 1_000_000 } : b));
    const result = await integrityOf({ backers }).analyze(CAMPAIGN_ID, NOW);
    deepEqual(result.reasons.map((r) => r.group), ["RULE_SINGLE_CAMPAIGN_BACKERS"]);
    equal(result.suspects.length, 6);
  });

  it("bỏ cam kết không thanh toán", async () => {
    const backers = six.map((b, i) => (i < 3 ? { ...b, open: 0, expired: 1 } : b));
    const result = await integrityOf({ backers, campaignsOf: many(backers), unpaid: { expired: 3, paid: 1 } }).analyze(CAMPAIGN_ID, NOW);
    deepEqual(result.reasons.map((r) => r.group), ["RULE_UNPAID_PLEDGES"]);
    deepEqual(result.suspects.map((s) => s.userId).sort(), ["a", "b", "c"]);
  });

  it("luật bị hạ xuống 0,2 vì nhóm nắm ít tiền thì không liệt kê ai", async () => {
    const backers = six.map((b, i) => (i < 4 ? { ...b, createdAt: new Date(b.firstAt.getTime() - DAY), amount: 10_000 } : { ...b, amount: 1_000_000 }));
    const result = await integrityOf({ backers, campaignsOf: many(backers) }).analyze(CAMPAIGN_ID, NOW);
    equal(result.score, 0.2);
    equal(result.suspects.length, 0);
  });

  it("người có dấu hiệu mạnh xếp trước dù ít dấu hiệu hơn", async () => {
    const fresh = ["n1", "n2", "n3", "n4"].map((id, i) => ({
      userId: id,
      createdAt: daysAgo(2),
      firstAt: new Date(daysAgo(1).getTime() + i * 60_000),
      amount: 900_000,
    }));
    const strong = settled("strong", 40, { amount: 10_000 });
    const result = await integrityOf({
      backers: [...fresh, strong],
      campaignsOf: { strong: 5 },
      ips: [{ userId: OWNER, ip: "203.113.10.5" }, { userId: "strong", ip: "203.113.10.5" }],
    }).analyze(CAMPAIGN_ID, NOW);
    equal(result.suspects.length, 5);
    equal(result.suspects[0].userId, "strong");
    ok(result.suspects[1].signals.length > result.suspects[0].signals.length);
  });
});

describe("lỗi 4: cảnh báo nào cũng nêu được người liên quan", () => {
  const base: Data = { backers: six, campaignsOf: many(six) };

  it("ủng hộ dồn dập: tài khoản lưu lúc quét, kể cả khi không còn trong danh sách người cam kết", async () => {
    const reasons = [reason("RULE_HIGH_VOLUME", 1, { subject: { userId: "gone", name: "Khách A" } })];
    const review = await integrityOf({ ...base, users: [{ userId: "gone", name: "Khách A" }] }).review(
      CAMPAIGN_ID,
      alertOf(reasons, { contribution_count_1h: 7 }),
      NOW,
    );
    equal(review.suspects.length, 1);
    const [person] = review.suspects;
    deepEqual([person.userId, person.name, person.status, person.openPledges], ["gone", "Khách A", "none", 0]);
    deepEqual(person.signals, ["high_volume"]);
    equal(person.named?.highVolume, 7);
  });

  it("thanh toán thất bại nhiều: nêu tài khoản và số lần, dù người đó chưa có khoản nào thành công", async () => {
    for (const group of ["RULE_MANY_FAILED", "payment"]) {
      const review = await integrityOf({
        ...base,
        failed: [{ userId: "fail-1", count: 4, lastAt: NOW }, { userId: "a", count: 1, lastAt: daysAgo(1) }],
        users: [{ userId: "fail-1", name: "Khách B" }],
      }).review(CAMPAIGN_ID, alertOf([reason(group, 1)]), NOW);
      deepEqual(review.suspects.map((s) => [s.userId, s.named?.failedPayments?.count]).sort(), [["a", 1], ["fail-1", 4]]);
      ok(review.suspects.every((s) => s.signals.includes("failed_payments")));
    }
  });

  it("mô hình chấm từng cam kết: nêu người có cam kết đáng ngờ nhất", async () => {
    const review = await integrityOf(base).review(
      CAMPAIGN_ID,
      alertOf([reason("ML_CLASSIFIER", 0.95, { subject: { userId: "c", name: "c" } })]),
      NOW,
    );
    deepEqual(review.suspects.map((s) => [s.userId, s.signals]), [["c", ["model_flagged"]]]);
  });

  it("số tiền bất thường nhưng không khoản nào tự vượt ngưỡng: vẫn nêu người góp khoản lớn nhất", async () => {
    const backers = six.map((b, i) => ({ ...b, amount: i < 3 ? 100_000 : 300_000 }));
    const service = integrityOf({ backers, campaignsOf: many(backers) });
    equal((await service.review(CAMPAIGN_ID, null, NOW)).suspects.length, 0);
    const review = await service.review(CAMPAIGN_ID, alertOf([reason("RULE_BIG_JUMP", 0.3)]), NOW);
    deepEqual(review.suspects.map((s) => [s.userId, s.signals, s.largeAmount]), ["d", "e", "f"].map((id) => [id, ["large_amount"], { amount: 300_000, median: 200_000, ratio: 1.5 }]));
  });

  it("có khoản tự vượt ngưỡng thì chỉ nêu người góp khoản đó", async () => {
    const backers = six.map((b) => ({ ...b, amount: b.userId === "d" ? 5_000_000 : 100_000 }));
    const review = await integrityOf({ backers, campaignsOf: many(backers) }).review(CAMPAIGN_ID, alertOf([reason("RULE_BIG_JUMP", 0.5)]), NOW);
    deepEqual(review.suspects.map((s) => [s.userId, s.largeAmount?.ratio]), [["d", 50]]);
  });

  it("mô hình nhóm tài khoản ảo chấm cả dự án: nói rõ và liệt kê người có ít nhất một dấu hiệu", async () => {
    // Một mình tài khoản mới chưa làm luật nào bật nên bình thường không được liệt kê.
    const backers = [{ ...six[0], createdAt: new Date(six[0].firstAt.getTime() - DAY) }, ...six.slice(1)];
    const service = integrityOf({ backers, campaignsOf: many(backers) });
    equal((await service.review(CAMPAIGN_ID, null, NOW)).suspects.length, 0);
    const review = await service.review(CAMPAIGN_ID, alertOf([reason("ML_BACKER_RING", 0.97)]), NOW);
    equal(review.basis, "ring");
    deepEqual(review.suspects.map((s) => s.userId), ["a"]);
  });

  it("không ai có dấu hiệu riêng: liệt kê người đã cam kết và nói rõ điều đó, không gắn dấu hiệu cho họ", async () => {
    const backers = six.map((b, i) => ({ ...b, amount: (i + 1) * 100_000 }));
    const review = await integrityOf({ backers, campaignsOf: many(backers) }).review(CAMPAIGN_ID, alertOf([reason("ML_BACKER_RING", 0.97)]), NOW);
    equal(review.basis, "everyone");
    deepEqual(review.suspects.map((s) => s.userId), ["f", "e", "d", "c", "b", "a"]);
    ok(review.suspects.every((s) => s.signals.length === 0));
  });

  it("đã có luật chỉ đích danh thì mô hình nhóm không kéo thêm người vào danh sách", async () => {
    const backers = [{ ...six[0], createdAt: new Date(six[0].firstAt.getTime() - DAY) }, ...six.slice(1)];
    // Người chung IP với chủ dự án nắm trên 25% số tiền nên luật giữ đủ điểm.
    backers[1] = { ...backers[1], amount: 1_000_000 };
    const review = await integrityOf({
      backers,
      campaignsOf: many(backers),
      ips: [{ userId: OWNER, ip: "203.113.10.5" }, { userId: "b", ip: "203.113.10.5" }],
    }).review(CAMPAIGN_ID, alertOf([reason("ML_BACKER_RING", 0.97), reason("RULE_SHARED_IP_WITH_OWNER", 0.5)]), NOW);
    equal(review.basis, "direct");
    deepEqual(review.suspects.map((s) => s.userId), ["b"]);
  });

  it("cảnh báo không có lý do: dấu hiệu góp điểm nhiều nhất tính từ số liệu đã lưu", async () => {
    const evidences = {
      score_rule: 0.298897,
      amount_z_score: 1.494487,
      amount_max_median_ratio: 10,
      total_payment_count: 43,
      rule_unlisted_contribution: 0.224173,
      ml_unlisted_contribution: 0.155449,
      score_model: 0.621796,
      score_model_transactions: 0.621796,
      score_model_top_percentile: 0.989011,
    };
    const signals = topSignals(evidences);
    deepEqual(signals.map((s) => [s.group, s.contribution]), [["RULE_BIG_JUMP", 0.224173], ["ML_CLASSIFIER", 0.155449]]);
    equal(signals[0].label, "Số tiền biến động bất thường");
    equal(signals[1].label, "Cam kết bất thường nhất thuộc nhóm 1% giao dịch rủi ro cao nhất");
    // Mô hình góp nhiều hơn thì đứng trước.
    equal(topSignals({ ...evidences, ml_unlisted_contribution: 0.23 })[0].group, "ML_CLASSIFIER");
    deepEqual(topSignals({}), []);

    const backers = six.map((b) => (["d", "e"].includes(b.userId) ? { ...b, amount: b.userId === "d" ? 300_000 : 200_000 } : { ...b, amount: b.userId === "a" ? 50_000 : 150_000 }));
    const review = await integrityOf({ backers, campaignsOf: many(backers) }).review(CAMPAIGN_ID, alertOf([], evidences), NOW);
    equal(review.basis, "combined");
    deepEqual(review.suspects.map((s) => s.userId), ["d"]);
  });
});

function makeAlertService(opts: { alerts: any[]; users?: any[]; campaigns?: any[]; donations?: any[]; failed?: number }) {
  const created: any[] = [];
  const service = new RiskAlertService(
    { find: async () => opts.campaigns ?? [] } as any,
    { count: async ({ where }: any) => (where.status ? (opts.failed ?? 0) : 5), find: async ({ where }: any) => (where.createdAt ? (opts.donations ?? []) : []) } as any,
    {
      findAndCount: async () => [opts.alerts, opts.alerts.length],
      findOneBy: async () => null,
      findOne: async () => null,
      findBy: async () => [],
      create: (dto: any) => dto,
      save: async (alert: any) => (created.push(alert), alert),
    } as any,
    { getFraudScore: async () => ({ available: false }) } as any,
    makeAuditRecorder().service,
    null,
    null,
    { find: async () => opts.users ?? [] } as any,
  );
  return { service, created };
}

const storedAlert = (extra: Record<string, unknown>) => ({
  id: "alert-1",
  entityType: RiskEntityType.CAMPAIGN,
  entityId: CAMPAIGN_ID,
  entityName: "Dự án A",
  method: RiskMethod.AI,
  status: RiskAlertStatus.OPEN,
  score: 0.5,
  reasons: [],
  evidences: {},
  ...extra,
});

describe("danh sách cảnh báo cho trang quản trị", () => {
  it("lỗi 4: luật dự phòng lưu tài khoản ủng hộ dồn dập ngay lúc quét", async () => {
    const donations = ["u1", "u2", "u2", "u2"].map((userId) => ({ userId, user: { id: userId, name: `Tên ${userId}` } }));
    const { service, created } = makeAlertService({
      alerts: [],
      donations,
      campaigns: [{ id: CAMPAIGN_ID, title: "Dự án A", ownerId: OWNER, status: CampaignStatus.ACTIVE }],
    });
    await service.generateWarnings(null);
    deepEqual(created[0].reasons.find((r: RiskReason) => r.group === "frequency").subject, { userId: "u2", name: "Tên u2" });
  });

  it("lỗi 4: cảnh báo không có lý do được thay bằng dấu hiệu góp điểm nhiều nhất, không sửa bản lưu", async () => {
    const alert = storedAlert({
      evidences: { score_rule: 0.29, amount_z_score: 1.45, amount_max_median_ratio: 5, rule_unlisted_contribution: 0.2175, ml_unlisted_contribution: 0.15 },
    });
    const { items } = await makeAlertService({ alerts: [alert] }).service.list({});
    equal(items[0].reasons.length, 1);
    equal(items[0].reasons[0].group, "RULE_BIG_JUMP");
    equal(items[0].reasons[0].contribution, 0.2175);
    equal(items[0].evidences.rule_unlisted_contribution, undefined);
    equal(items[0].evidences.ml_unlisted_contribution, 0.15);
    equal(alert.reasons.length, 0);
  });

  it("lỗi 5: kèm chủ dự án và trạng thái để mở hồ sơ chủ dự án, tạm dừng dự án", async () => {
    const { items } = await makeAlertService({
      alerts: [storedAlert({ reasons: [reason("RULE_NEW_ACCOUNT", 0.5)] }), storedAlert({ id: "u", entityType: RiskEntityType.USER, entityId: "x" })],
      campaigns: [{ id: CAMPAIGN_ID, ownerId: OWNER, status: CampaignStatus.ACTIVE }],
    }).service.list({});
    deepEqual(items[0].campaign, { ownerId: OWNER, status: CampaignStatus.ACTIVE });
    equal(items[1].campaign, undefined);
  });

  it("lỗi 6: nêu tên tài khoản bị khóa; tài khoản đã xóa chỉ còn mã", async () => {
    const evasion = (userId: string, name = "") => storedAlert({ entityType: RiskEntityType.USER, reasons: [reason("ban_evasion", 1, { subject: { userId, name } })] });
    const { items } = await makeAlertService({
      alerts: [evasion("banned"), evasion("removed", "Tên cũ"), evasion("missing", "Tên cũ")],
      users: [{ id: "banned", name: "Trần Bị Khóa", deletedAt: null }, { id: "removed", name: "Người dùng đã xóa", deletedAt: NOW }],
    }).service.list({});
    deepEqual(items.map((item) => item.reasons[0].subject), [
      { userId: "banned", name: "Trần Bị Khóa" },
      { userId: "removed", name: "", deleted: true },
      { userId: "missing", name: "", deleted: true },
    ]);
  });
});
