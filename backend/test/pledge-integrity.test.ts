import { deepEqual, equal, ok } from "node:assert/strict";
import { describe, it } from "node:test";

import { RiskAlertLevel, RiskAlertStatus } from "../src/modules/admin/entities/risk-alert.entity";
import {
  busiestDistinctWindow,
  densestWindow,
  findCountryChanges,
  integrityRules,
  PledgeIntegrityService,
} from "../src/modules/admin/pledge-integrity.service";
import { RiskAlertService } from "../src/modules/admin/risk-alert.service";
import { CampaignStatus } from "../src/modules/campaigns/entities/campaign.entity";
import { makeAuditRecorder } from "./helpers/audit";

const CAMPAIGN_ID = "44444444-4444-4444-8444-444444444444";
const OWNER = "owner-1";
const DAY = 86_400_000;
const NOW = new Date("2026-11-20T12:00:00Z");

type Backer = { userId: string; createdAt: Date; firstAt: Date; amount?: number; open?: number; expired?: number };

/** DataSource giả: trả kết quả theo câu SQL. */
function fakeDataSource(data: {
  backers: Backer[];
  campaignsOf?: Record<string, number>;
  ips?: Array<{ userId: string; ip: string; userAgent?: string; at?: Date }>;
  /** Mốc sớm nhất của từng ngày có hoạt động. */
  activeDays?: Array<{ userId: string; at: Date }>;
  ownerBanks?: string[];
  ownerBankName?: string;
  backerBanks?: Array<{ userId: string; number: string; bankName?: string; source?: string }>;
  unpaid?: { expired: number; paid: number };
  /** IP → số tài khoản lâu năm không liên quan cùng dùng. */
  outsiders?: Record<string, number>;
  ownerTimeline?: Array<{ ip: string; at: Date }>;
}) {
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
      if (sql.includes("DATE(created_at)")) return data.activeDays ?? [];
      if (sql.includes("AS outsiders")) {
        return Object.entries(data.outsiders ?? {}).map(([ip, outsiders]) => ({ ip, outsiders }));
      }
      // Câu truy vấn trả mới nhất trước.
      if (sql.includes("ORDER BY created_at DESC")) return [...(data.ownerTimeline ?? [])].reverse();
      if (sql.includes("FROM audit_logs")) return data.ips ?? [];
      if (sql.includes("WHERE user_id = ?")) return (data.ownerBanks ?? []).map((number) => ({ number, bankName: data.ownerBankName, source: "payout" }));
      if (sql.includes("user_id IN (?)") && sql.includes("user_bank_accounts")) return data.backerBanks ?? [];
      if (sql.includes("AS pledgeAmount")) return data.backers.map((b) => ({ userId: b.userId, pledgeAmount: `${b.amount ?? 100_000}.00` }));
      if (sql.includes("payment_requested_at IS NOT NULL")) return [data.unpaid ?? { expired: 0, paid: 0 }];
      return [];
    },
  } as any;
}

describe("pledge integrity rules", () => {
  it("cửa sổ 1 giờ đông nhất", () => {
    const base = NOW.getTime();
    deepEqual(densestWindow([base, base + 60_000, base + 120_000, base + 5 * 3_600_000]).size, 3);
  });

  it("trùng IP/ngân hàng với chủ dự án là tín hiệu mạnh; tỷ lệ cần đủ người", () => {
    const groups = integrityRules({ integrity_backer_count: 2, backers_shared_ip_owner: 2, backers_same_bank_owner: 1 }).map((r) => r.group);
    deepEqual(groups.sort(), ["RULE_SAME_BANK_AS_OWNER", "RULE_SHARED_IP_WITH_OWNER"]);
    equal(integrityRules({ integrity_backer_count: 3, new_account_backer_ratio: 1, single_campaign_backer_ratio: 1 }).length, 0);
    const pattern = integrityRules({ integrity_backer_count: 6, new_account_backer_ratio: 0.8, single_campaign_backer_ratio: 1 });
    // Mẫu hành vi, không phải liên kết cứng: tối đa mức Vừa.
    ok(pattern.some((r) => r.group === "RULE_CLONE_PATTERN" && r.weight === 0.6));
  });

  it("dấu hiệu yếu chỉ giữ điểm khi nhóm nghi vấn nắm phần lớn tiền cam kết", () => {
    const top = (f: Record<string, number>) => Math.max(0, ...integrityRules({ integrity_backer_count: 10, ...f }).map((r) => r.weight));
    // Người nhà chung Wi-Fi góp 5%, bạn cùng phòng góp 30%, bạn bè mới đăng ký góp 40%: hạ về 0,2.
    equal(top({ backers_shared_ip_owner: 1, backers_shared_ip_owner_amount_share: 0.05 }), 0.2);
    equal(top({ backers_shared_ip_max_group: 5, backers_shared_ip_group_amount_share: 0.3 }), 0.2);
    equal(top({ new_account_backer_ratio: 0.8, single_campaign_backer_ratio: 1, new_account_amount_share: 0.4 }), 0.2);
    // Nhóm nắm phần lớn tiền, hoặc thiếu số liệu tiền (cảnh báo cũ): giữ điểm như trước.
    equal(top({ backers_shared_ip_owner: 1, backers_shared_ip_owner_amount_share: 0.4 }), 0.5);
    equal(top({ backers_shared_ip_max_group: 5, backers_shared_ip_group_amount_share: 0.7 }), 0.6);
    equal(top({ backers_shared_ip_max_group: 5 }), 0.6);
    // Hai người chung IP chủ dự án vẫn là liên kết cứng dù góp ít.
    equal(top({ backers_shared_ip_owner: 2, backers_shared_ip_owner_amount_share: 0.05 }), 0.75);
  });

  it("chung IP đơn thuần tối đa mức Vừa; cùng thiết bị hoặc tài khoản tạo sẵn mới lên Cao", () => {
    deepEqual(integrityRules({ backers_shared_ip_max_group: 8 }), [
      { group: "RULE_SHARED_IP_BACKERS", label: "Nhiều người cam kết dùng chung một địa chỉ IP", weight: 0.6 },
    ]);
    const device = integrityRules({ backers_shared_ip_max_group: 3, backers_device_switch_max: 3 });
    equal(device[0].group, "RULE_SHARED_DEVICE_BACKERS");
    equal(device[0].weight, 0.75);
    const dormant = integrityRules({ backers_shared_ip_max_group: 5, backers_shared_ip_dormant_max: 5 });
    equal(dormant[0].group, "RULE_DORMANT_SHARED_IP");
    equal(dormant[0].weight, 1);
    equal(integrityRules({ backers_device_switch_max: 2, backers_shared_ip_dormant_max: 2 }).length, 0);
  });

  it("khung 1 giờ đông người khác nhau nhất", () => {
    const base = NOW.getTime();
    const at = (minutes: number) => base + minutes * 60_000;
    const users = busiestDistinctWindow(
      [
        { at: at(0), userId: "a" },
        { at: at(1), userId: "a" },
        { at: at(10), userId: "b" },
        { at: at(50), userId: "c" },
        { at: at(200), userId: "d" },
      ],
      3_600_000,
    );
    deepEqual(users.sort(), ["a", "b", "c"]);
  });
});

describe("PledgeIntegrityService.analyze", () => {
  const fresh = (i: number, minutes = i): Backer => ({
    userId: `clone-${i}`,
    createdAt: new Date(NOW.getTime() - DAY),
    firstAt: new Date(NOW.getTime() + minutes * 60_000),
  });

  it("nhận ra nhóm clone: tài khoản mới, chỉ cam kết dự án này, dồn dập, chung IP với chủ dự án", async () => {
    const backers = [1, 2, 3, 4, 5].map((i) => fresh(i));
    const real: Backer = { userId: "real", createdAt: new Date(NOW.getTime() - 400 * DAY), firstAt: new Date(NOW.getTime() - 20 * DAY) };
    const service = new PledgeIntegrityService(
      fakeDataSource({
        backers: [...backers, real],
        campaignsOf: { real: 4 },
        ips: [
          { userId: OWNER, ip: "203.113.10.5", at: new Date(NOW.getTime() - DAY) },
          { userId: OWNER, ip: "203.113.10.5", at: new Date(NOW.getTime() - 3 * DAY) },
          { userId: "clone-1", ip: "203.113.10.5", at: NOW },
          { userId: "clone-2", ip: "203.113.10.5" },
          { userId: "clone-3", ip: "203.113.10.5" },
          { userId: "real", ip: "14.161.2.3" },
        ],
      }),
    );
    const result = await service.analyze(CAMPAIGN_ID, NOW);
    equal(result.features.integrity_backer_count, 6);
    equal(result.features.backers_shared_ip_owner, 3);
    equal(result.features.backers_shared_ip_max_group, 3);
    ok(result.score >= 0.7);
    const suspectIds = result.suspects.map((s) => s.userId);
    ok(!suspectIds.includes("real"));
    ok(suspectIds.includes("clone-1") && suspectIds.includes("clone-5"));
    ok(result.suspects[0].signals.includes("shared_ip_owner"));
    const clone = result.suspects.find((s) => s.userId === "clone-1")!;
    deepEqual(clone.sharedIps, [
      {
        range: "203.113.10.0/24",
        network: null,
        publicNetwork: false,
        withOwner: true,
        ownerLastUsedAt: new Date(NOW.getTime() - DAY),
        lastUsedAt: NOW,
        peers: [{ userId: "clone-2", name: "clone-2" }, { userId: "clone-3", name: "clone-3" }],
      },
    ]);
    deepEqual(result.suspects.find((s) => s.userId === "clone-5")!.sharedIps, []);
    ok(!JSON.stringify(result).includes("203.113.10.5"), "không trả IP cụ thể");
  });

  it("trùng tài khoản ngân hàng với chủ dự án", async () => {
    const service = new PledgeIntegrityService(
      fakeDataSource({
        backers: [{ userId: "b1", createdAt: new Date(NOW.getTime() - 300 * DAY), firstAt: NOW }],
        campaignsOf: { b1: 3 },
        ownerBanks: ["0123456789"],
        ownerBankName: "VCB",
        backerBanks: [{ userId: "b1", number: "0123456789", bankName: "VCB", source: "refund" }],
      }),
    );
    const result = await service.analyze(CAMPAIGN_ID, NOW);
    equal(result.features.backers_same_bank_owner, 1);
    deepEqual(result.suspects.map((s) => s.signals), [["same_bank_owner"]]);
    deepEqual(result.suspects[0].sharedBanks, [
      { last4: "6789", owner: [{ bankName: "VCB", source: "payout" }], backer: [{ bankName: "VCB", source: "refund" }] },
    ]);
    ok(!JSON.stringify(result).includes("0123456789"), "không trả đủ số tài khoản");
  });

  it("một laptop nhiều tài khoản tạo sẵn: đăng nhập luân phiên, không hoạt động trước đó → Cao", async () => {
    const LAPTOP_IP = "203.0.113.7";
    const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0";
    const pledgeAt = new Date(NOW.getTime() - 2 * DAY);
    const sleepers: Backer[] = [1, 2, 3, 4].map((i) => ({
      userId: `gmail-${i}`,
      createdAt: new Date(NOW.getTime() - 200 * DAY),
      firstAt: new Date(pledgeAt.getTime() + i * 8 * 60_000),
    }));
    const service = new PledgeIntegrityService(
      fakeDataSource({
        backers: sleepers,
        ips: [
          { userId: OWNER, ip: "14.161.9.9", userAgent: CHROME, at: NOW },
          ...sleepers.map((b) => ({ userId: b.userId, ip: LAPTOP_IP, userAgent: CHROME, at: new Date(b.firstAt.getTime() - 60_000) })),
        ],
        // Chỉ có ngày đăng ký và ngày cam kết.
        activeDays: sleepers.flatMap((b) => [
          { userId: b.userId, at: b.createdAt },
          { userId: b.userId, at: new Date(b.firstAt.getTime() - 60_000) },
        ]),
      }),
    );
    const result = await service.analyze(CAMPAIGN_ID, NOW);
    equal(result.features.backers_shared_ip_owner, 0);
    equal(result.features.new_account_backer_ratio, 0);
    equal(result.features.backers_device_switch_max, 4);
    equal(result.features.backers_shared_ip_dormant_max, 4);
    ok(result.score >= 0.7);
    equal(result.suspects.length, 4);
    ok(result.suspects.every((s) => s.signals.includes("shared_device") && s.signals.includes("dormant")));
  });

  it("ký túc xá: nhiều người chung IP nhưng khác máy, có hoạt động riêng → chỉ mức Vừa", async () => {
    const DORM_IP = "203.0.113.50";
    const students: Backer[] = [1, 2, 3, 4, 5].map((i) => ({
      userId: `sv-${i}`,
      createdAt: new Date(NOW.getTime() - 300 * DAY),
      firstAt: new Date(NOW.getTime() - i * DAY),
    }));
    const service = new PledgeIntegrityService(
      fakeDataSource({
        backers: students,
        campaignsOf: Object.fromEntries(students.map((b) => [b.userId, 2])),
        ips: students.map((b, i) => ({ userId: b.userId, ip: DORM_IP, userAgent: `Browser-${i}`, at: b.firstAt })),
        activeDays: students.flatMap((b) =>
          [30, 60, 90].map((daysAgo) => ({ userId: b.userId, at: new Date(NOW.getTime() - daysAgo * DAY) })),
        ),
      }),
    );
    const result = await service.analyze(CAMPAIGN_ID, NOW);
    equal(result.features.backers_shared_ip_max_group, 5);
    equal(result.features.backers_device_switch_max, 1);
    equal(result.features.backers_shared_ip_dormant_max, 0);
    ok(result.score >= 0.35 && result.score < 0.7, `score ${result.score}`);
    // Luật chung IP đã bật thì phải nêu được nhóm đó kèm minh chứng, dù mỗi người chỉ có một dấu hiệu.
    equal(result.suspects.length, 5);
    ok(result.suspects.every((s) => s.sharedIps.length === 1 && s.sharedIps[0].peers.length === 4 && !s.sharedIps[0].withOwner));
  });

  it("ký túc xá góp ít tiền giữa nhiều người ủng hộ khác → không tới mức Vừa", async () => {
    const DORM_IP = "203.0.113.50";
    const old = new Date(NOW.getTime() - 300 * DAY);
    const students: Backer[] = [1, 2, 3].map((i) => ({ userId: `sv-${i}`, createdAt: old, firstAt: new Date(NOW.getTime() - i * DAY), amount: 50_000 }));
    const others: Backer[] = [1, 2, 3, 4, 5].map((i) => ({ userId: `u-${i}`, createdAt: old, firstAt: new Date(NOW.getTime() - i * DAY), amount: 400_000 }));
    const backers = [...students, ...others];
    const service = new PledgeIntegrityService(
      fakeDataSource({
        backers,
        campaignsOf: Object.fromEntries(backers.map((b) => [b.userId, 2])),
        ips: [
          ...students.map((b, i) => ({ userId: b.userId, ip: DORM_IP, userAgent: `Browser-${i}`, at: b.firstAt })),
          ...others.map((b, i) => ({ userId: b.userId, ip: `198.51.${i + 1}.10`, at: b.firstAt })),
        ],
      }),
    );
    const result = await service.analyze(CAMPAIGN_ID, NOW);
    equal(result.features.backers_shared_ip_max_group, 3);
    equal(result.features.backers_shared_ip_group_amount_share, 0.0698);
    equal(result.features.new_account_amount_share, 0);
    equal(result.score, 0.2);
    // Đặc trưng cho mô hình nhóm tài khoản ảo: mọi người đều đã ủng hộ đúng 1 dự án khác.
    equal(result.features.ring_one_other_ratio, 1);
    equal(result.features.ring_single_amount_share, 0);
    equal(result.features.ring_top_amount_share, 0.186);
    // Cam kết cách nhau đúng 1 ngày nằm chung một khung 24 giờ: 4/8 người.
    equal(result.features.ring_burst_24h_ratio, 0.5);
    // Chỉ so trung bình với trung vị (không phụ thuộc mức tiền của nền tảng): 268.750 so với 400.000.
    equal(result.features.ring_log_median_amount, undefined);
    equal(result.features.ring_log_mean_median_gap, Math.round((Math.log1p(268_750) - Math.log1p(400_000)) * 1e4) / 1e4);
  });

  it("mạng dùng chung (wifi ký túc xá, 4G): cùng trình duyệt và tài khoản ít hoạt động cũng không bị tính", async () => {
    const IP = "203.0.113.50";
    const backers: Backer[] = [1, 2, 3, 4].map((i) => ({
      userId: `sv-${i}`,
      createdAt: new Date(NOW.getTime() - 200 * DAY),
      firstAt: new Date(NOW.getTime() - 2 * DAY + i * 8 * 60_000),
    }));
    const ips = backers.map((b) => ({ userId: b.userId, ip: IP, userAgent: "Safari iPhone", at: b.firstAt }));
    const run = (outsiders: Record<string, number>) =>
      new PledgeIntegrityService(fakeDataSource({ backers, ips, outsiders })).analyze(CAMPAIGN_ID, NOW);
    const shared = (await run({ [IP]: 10 })).features;
    equal(shared.backers_device_switch_max, 0);
    equal(shared.backers_shared_ip_dormant_max, 0);
    const home = (await run({})).features;
    equal(home.backers_device_switch_max, 4);
    equal(home.backers_shared_ip_dormant_max, 4);
  });

  it("dự án bình thường không bị gắn cờ", async () => {
    const backers = [1, 2, 3, 4, 5, 6].map((i) => ({
      userId: `u${i}`,
      createdAt: new Date(NOW.getTime() - 200 * DAY),
      firstAt: new Date(NOW.getTime() - i * DAY),
    }));
    const service = new PledgeIntegrityService(
      fakeDataSource({ backers, campaignsOf: Object.fromEntries(backers.map((b) => [b.userId, 3])) }),
    );
    const result = await service.analyze(CAMPAIGN_ID, NOW);
    equal(result.reasons.length, 0);
    equal(result.suspects.length, 0);
  });

  it("một khoản lớn bất thường: người góp có trong danh sách dù không có dấu hiệu nào khác, điểm không đổi", async () => {
    const usual = Array.from({ length: 58 }, (_, i) => ({
      userId: `u${i}`,
      createdAt: new Date(NOW.getTime() - 200 * DAY),
      firstAt: new Date(NOW.getTime() - (i + 1) * DAY),
    }));
    const big: Backer = { ...usual[0], userId: "big", amount: 45_000_000 };
    const analyze = (backers: Backer[]) =>
      new PledgeIntegrityService(
        fakeDataSource({ backers, campaignsOf: Object.fromEntries(backers.map((b) => [b.userId, 3])) }),
      ).analyze(CAMPAIGN_ID, NOW);

    const result = await analyze([...usual, big]);
    deepEqual(result.suspects.map((s) => s.userId), ["big"]);
    deepEqual(result.suspects[0].signals, ["large_amount"]);
    deepEqual(result.suspects[0].largeAmount, { amount: 45_000_000, median: 100_000, ratio: 450 });
    // Đứng trước nhóm có nhiều dấu hiệu yếu hơn.
    const weak = [1, 2, 3].map((i) => ({ ...fresh(i), userId: `weak-${i}` }));
    equal((await analyze([...weak, ...usual, big])).suspects[0].userId, "big");
    // Luật số tiền thuộc phần chấm giao dịch: không cộng thêm điểm ở đây.
    equal(result.score, 0);

    // Khoản gấp chưa tới 2 lần khoản thường gặp thì không nêu.
    equal((await analyze([...usual, { ...big, amount: 190_000 }])).suspects.length, 0);
  });
});

/** GeoIP giả: tra theo tiền tố của IP. */
const fakeIntel = (table: Record<string, { country: string; kind: string }>) =>
  ({
    available: true,
    lookup: (ip: string) => {
      const key = Object.keys(table).find((prefix) => ip.startsWith(prefix));
      return key ? { country: table[key].country, kind: table[key].kind, asn: key.length, org: key } : null;
    },
  }) as any;

describe("dấu hiệu tầng mạng", () => {
  const settled = (id: string, day: number): Backer => ({
    userId: id,
    createdAt: new Date(NOW.getTime() - 200 * DAY),
    firstAt: new Date(NOW.getTime() - day * DAY),
  });
  const six = ["a", "b", "c", "d", "e", "f"].map((id, i) => settled(id, i + 1));
  const experienced = Object.fromEntries(six.map((b) => [b.userId, 3]));
  const groupsOf = (result: { reasons: Array<{ group: string }> }) => result.reasons.map((r) => r.group);

  it("IPv6 trùng /64 với chủ dự án được coi là chung điểm truy cập", async () => {
    const service = new PledgeIntegrityService(
      fakeDataSource({
        backers: six,
        campaignsOf: experienced,
        ips: [
          { userId: OWNER, ip: "2001:ee0:4f00:12::1" },
          { userId: "a", ip: "2001:ee0:4f00:12:aaaa:bbbb:cccc:dddd" },
          { userId: "b", ip: "2001:ee0:4f00:99::1" },
        ],
      }),
    );
    const result = await service.analyze(CAMPAIGN_ID, NOW);
    equal(result.features.backers_shared_ip_owner, 1);
    deepEqual(groupsOf(result), ["RULE_SHARED_IP_WITH_OWNER"]);
  });

  it("IP dùng chung (nhiều tài khoản lâu năm không liên quan) không bị tính là chung IP", async () => {
    const ip = "14.161.2.3";
    const ips = [OWNER, "a", "b", "c", "d"].map((userId) => ({ userId, ip }));
    const analyze = (outsiders: number) =>
      new PledgeIntegrityService(
        fakeDataSource({ backers: six, campaignsOf: experienced, ips, outsiders: { [ip]: outsiders } }),
      ).analyze(CAMPAIGN_ID, NOW);

    const shared = await analyze(5);
    equal(shared.features.backers_shared_ip_owner, 0);
    equal(shared.features.backers_shared_nat_owner, 4);
    equal(shared.reasons.length, 0);
    equal(shared.suspects.length, 0);

    // Ít người ngoài hơn người trong cuộc: vẫn là nhóm đáng ngờ.
    const farm = await analyze(4);
    equal(farm.features.backers_shared_ip_owner, 4);
    ok(farm.score >= 0.7);
  });

  it("mạng di động (CGNAT) không tính chung IP", async () => {
    const service = new PledgeIntegrityService(
      fakeDataSource({
        backers: six,
        campaignsOf: experienced,
        ips: [OWNER, "a", "b", "c"].map((userId) => ({ userId, ip: "59.153.220.9" })),
      }),
      fakeIntel({ "59.153.": { country: "VN", kind: "mobile" } }),
    );
    const result = await service.analyze(CAMPAIGN_ID, NOW);
    equal(result.features.backers_shared_ip_owner, 0);
    equal(result.features.backers_shared_nat_owner, 3);
    equal(result.reasons.length, 0);
  });

  it("nhóm đổi IP trong cùng dải /24 bị phát hiện, chỉ tới mức Vừa", async () => {
    const service = new PledgeIntegrityService(
      fakeDataSource({
        backers: six,
        campaignsOf: experienced,
        ips: six.map((b, i) => ({ userId: b.userId, ip: `203.113.10.${i + 1}` })),
      }),
    );
    const result = await service.analyze(CAMPAIGN_ID, NOW);
    equal(result.features.backers_same_subnet_max_group, 6);
    deepEqual(groupsOf(result), ["RULE_SAME_SUBNET_BACKERS"]);
    equal(result.score, 0.6);
    equal(result.suspects.length, 6);
    // Trả kèm minh chứng: dải nào, bao nhiêu IP, cùng với ai — không lộ IP cụ thể.
    for (const suspect of result.suspects) {
      equal(suspect.subnets.length, 1);
      const [{ range, addresses, peers }] = suspect.subnets;
      equal(range, "203.113.10.0/24");
      equal(addresses, 6);
      deepEqual(peers.map((p) => p.userId).sort(), six.map((b) => b.userId).filter((id) => id !== suspect.userId).sort());
    }
  });

  it("dưới 4 người cùng /24 thì không xét", async () => {
    const service = new PledgeIntegrityService(
      fakeDataSource({
        backers: six,
        campaignsOf: experienced,
        ips: six.slice(0, 3).map((b, i) => ({ userId: b.userId, ip: `203.113.10.${i + 1}` })),
      }),
    );
    equal((await service.analyze(CAMPAIGN_ID, NOW)).reasons.length, 0);
  });

  it("chỉ tính người luôn truy cập từ trung tâm dữ liệu; có cả mạng nhà thì bỏ qua", async () => {
    const intel = fakeIntel({ "165.": { country: "US", kind: "hosting" }, "14.": { country: "VN", kind: "access" } });
    const ips = ["a", "b", "c", "d"].map((userId, i) => ({ userId, ip: `165.${i}.1.1` }));
    const run = (extra: Array<{ userId: string; ip: string }>) =>
      new PledgeIntegrityService(
        fakeDataSource({ backers: six, campaignsOf: experienced, ips: [...ips, ...extra] }),
        intel,
      ).analyze(CAMPAIGN_ID, NOW);
    const flagged = await run([]);
    equal(flagged.features.backers_hosting_ip, 4);
    deepEqual(groupsOf(flagged), ["RULE_HOSTING_IP_BACKERS"]);
    const mixed = await run([{ userId: "a", ip: "14.1.1.1" }, { userId: "b", ip: "14.2.1.1" }]);
    equal(mixed.features.backers_hosting_ip, 2);
    equal(mixed.reasons.length, 0);
    equal(flagged.suspects.length, 4);
    equal(flagged.suspects[0].networks[0].country, "US");
    deepEqual(flagged.suspects[0].hosting, { addresses: 1, lastUsedAt: null });
    equal(mixed.suspects.length, 0);
  });

  it("đổi quốc gia: chỉ tính khi quá nhanh, bỏ qua VPN", async () => {
    const hour = 3_600_000;
    equal(findCountryChanges([{ country: "VN", at: 0 }, { country: "SG", at: hour }, { country: "VN", at: 10 * hour }]).length, 1);
    const at = (h: number) => new Date(NOW.getTime() - h * hour);
    const service = new PledgeIntegrityService(
      fakeDataSource({
        backers: six,
        campaignsOf: experienced,
        ownerTimeline: [
          { ip: "14.1.1.1", at: at(10) },
          { ip: "165.1.1.1", at: at(9.9) },
          { ip: "14.1.1.1", at: at(9.8) },
          { ip: "101.1.1.1", at: at(9) },
          { ip: "14.1.1.1", at: at(8.5) },
        ],
      }),
      fakeIntel({
        "14.": { country: "VN", kind: "access" },
        "165.": { country: "US", kind: "hosting" },
        "101.": { country: "SG", kind: "access" },
      }),
    );
    const result = await service.analyze(CAMPAIGN_ID, NOW);
    equal(result.features.ip_country_changes, 2);
    deepEqual(groupsOf(result), ["RULE_IP_CHANGES"]);
    deepEqual(
      result.countryChanges.map(({ from, to }) => [from.network.country, from.at, to.network.country, to.at]),
      [["SG", at(9), "VN", at(8.5)], ["VN", at(9.8), "SG", at(9)]],
    );
  });

  it("chưa cài GeoIP thì không gửi đặc trưng quốc gia/nhà mạng", async () => {
    const result = await new PledgeIntegrityService(fakeDataSource({ backers: six, campaignsOf: experienced })).analyze(CAMPAIGN_ID, NOW);
    ok(!("ip_country_changes" in result.features) && !("backers_hosting_ip" in result.features));
  });
});

describe("RiskAlertService gộp dấu hiệu tài khoản clone", () => {
  it("AI không chạy vẫn tạo cảnh báo mức cao từ dấu hiệu clone", async () => {
    const campaign = { id: CAMPAIGN_ID, title: "Giếng nước", status: CampaignStatus.ACTIVE } as any;
    const created: any[] = [];
    const riskAlertRepo: any = {
      findOneBy: async () => null,
      findOne: async () => null,
      findBy: async () => [],
      create: (dto: any) => ({ id: "alert-1", ...dto }),
      save: async (alert: any) => {
        created.push(alert);
        return alert;
      },
    };
    const donationRepo: any = { count: async () => 0, find: async () => [] };
    const integrity: any = {
      disbursedIds: async () => new Set(),
      analyze: async () => ({
        features: { integrity_backer_count: 6, backers_shared_ip_owner: 3 },
        reasons: [{ group: "RULE_SHARED_IP_WITH_OWNER", label: "Người cam kết dùng chung địa chỉ IP với chủ dự án", weight: 1 }],
        score: 1,
        suspects: [],
      }),
    };
    const service = new RiskAlertService(
      { find: async () => [campaign] } as any,
      donationRepo,
      riskAlertRepo,
      { getFraudScore: async () => ({ available: false }) } as any,
      makeAuditRecorder().service,
      integrity,
    );
    const summary = await service.generateWarnings(null);
    equal(summary.flagged, 1);
    equal(created[0].level, RiskAlertLevel.HIGH);
    equal(created[0].status ?? RiskAlertStatus.OPEN, RiskAlertStatus.OPEN);
    ok(created[0].reasons.some((r: any) => r.group === "RULE_SHARED_IP_WITH_OWNER"));
    equal(created[0].evidences.backers_shared_ip_owner, 3);
  });
});
