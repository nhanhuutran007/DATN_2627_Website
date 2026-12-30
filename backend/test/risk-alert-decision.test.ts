import { equal, ok } from "node:assert/strict";
import { describe, it } from "node:test";

import {
  RiskAlert,
  RiskAlertLevel,
  RiskAlertStatus,
  RiskEntityType,
  RiskMethod,
  type RiskReason,
} from "../src/modules/admin/entities/risk-alert.entity";
import { RiskAlertService } from "../src/modules/admin/risk-alert.service";
import { CampaignStatus } from "../src/modules/campaigns/entities/campaign.entity";
import { makeAuditRecorder } from "./helpers/audit";

/**
 * Lỗi "cảnh báo đã đóng tự mở lại": admin đã xác nhận / bỏ qua thì lần quét sau không được tạo lại
 * cảnh báo khi dữ liệu không xấu đi.
 */

const CAMPAIGN_ID = "123e4567-e89b-12d3-a456-426614174010";
const ADMIN = { id: "123e4567-e89b-12d3-a456-426614174001" };

type Scored = { score: number; level: "HIGH" | "MEDIUM"; reasons: RiskReason[]; evidences: Record<string, number>; method?: "ENSEMBLE" | "RULE" };

const bigJump = (ratio: number, weight = 1): Scored => ({
  score: weight,
  level: weight >= 0.7 ? "HIGH" : "MEDIUM",
  reasons: [{ group: "RULE_BIG_JUMP", label: "Số tiền biến động bất thường", weight }],
  evidences: { amount_max_median_ratio: ratio, amount_z_score: 4 },
});

type Condition = { type?: string; value?: unknown };
/** Kho cảnh báo trong bộ nhớ, hiểu các điều kiện `Not` / `In` / `IsNull` mà dịch vụ dùng. */
function alertStore() {
  const rows: RiskAlert[] = [];
  const holds = (value: unknown, expected: unknown): boolean => {
    const op = expected as Condition | null;
    if (op && typeof op === "object" && typeof op.type === "string") {
      if (op.type === "not") return !holds(value, op.value);
      if (op.type === "in") return (op.value as unknown[]).includes(value);
      if (op.type === "isNull") return value === null || value === undefined;
      throw new Error(`Chưa hỗ trợ điều kiện ${op.type}`);
    }
    return value === expected;
  };
  const match = (where: Record<string, unknown>) =>
    rows.filter((row) => Object.entries(where).every(([key, expected]) => holds((row as never)[key], unwrap(expected))));
  // `Not(IsNull())` của TypeORM lồng toán tử trong `child`.
  const unwrap = (expected: unknown): unknown => {
    const op = expected as { type?: string; child?: unknown; value?: unknown } | null;
    return op && typeof op === "object" && op.child ? { type: op.type, value: op.child } : expected;
  };
  return {
    rows,
    repo: {
      findOneBy: async (where: Record<string, unknown>) => match(where)[0] ?? null,
      findBy: async (where: Record<string, unknown>) => match(where),
      findOne: async ({ where }: { where: Record<string, unknown> }) =>
        match(where).sort((a, b) => (b.resolvedAt?.getTime() ?? 0) - (a.resolvedAt?.getTime() ?? 0))[0] ?? null,
      create: (dto: Partial<RiskAlert>) => ({ id: `alert-${rows.length + 1}`, status: RiskAlertStatus.OPEN, ...dto }) as RiskAlert,
      save: async (alert: RiskAlert) => {
        if (!rows.includes(alert)) rows.push(alert);
        return alert;
      },
    },
  };
}

function setup(first: Scored) {
  let current = first;
  const store = alertStore();
  const campaign = { id: CAMPAIGN_ID, title: "Dự án A", ownerId: "owner-1", status: CampaignStatus.ACTIVE };
  const ai = {
    getFraudScore: async () => ({
      available: true,
      entityType: "CAMPAIGN",
      entityId: CAMPAIGN_ID,
      data: {
        riskScore: current.score,
        level: current.level,
        method: current.method ?? "ENSEMBLE",
        reasons: current.reasons,
        evidences: current.evidences,
        fallback: false,
      },
    }),
  };
  const audit = makeAuditRecorder();
  const service = new RiskAlertService({ find: async () => [campaign] } as any, {} as any, store.repo as any, ai as any, audit.service);
  return {
    service,
    store,
    audit,
    set: (next: Scored) => {
      current = next;
    },
    open: () => store.rows.filter((row) => row.status === RiskAlertStatus.OPEN),
  };
}

const decide = (ctx: ReturnType<typeof setup>, status = RiskAlertStatus.DISMISSED) =>
  ctx.service.updateStatus(ctx.open()[0].id, { status, notes: "Đã gọi xác minh, bình thường" }, ADMIN as any);

describe("cảnh báo admin đã quyết định", () => {
  it("quét lại khi dữ liệu không đổi thì không mở lại, dù bỏ qua hay xác nhận đã xử lý", async () => {
    for (const status of [RiskAlertStatus.DISMISSED, RiskAlertStatus.RESOLVED]) {
      const ctx = setup(bigJump(20));
      await ctx.service.generateWarnings(ADMIN);
      equal(ctx.open().length, 1);
      await decide(ctx, status);
      // Cả lần quét tự động lẫn admin bấm "Quét lại".
      equal((await ctx.service.generateWarnings(null)).flagged, 0);
      equal((await ctx.service.generateWarnings(ADMIN)).flagged, 0);
      equal(ctx.open().length, 0);
      equal(ctx.store.rows.length, 1);
      equal(ctx.store.rows[0].status, status);
    }
  });

  it("điểm đã tối đa nhưng khoản lớn nhất tăng từ 60 lên 200 triệu thì mở lại", async () => {
    const ctx = setup(bigJump(60));
    await ctx.service.generateWarnings(null);
    await decide(ctx);
    ctx.set(bigJump(200));
    equal((await ctx.service.generateWarnings(null)).flagged, 1);
    equal(ctx.open().length, 1);
  });

  it("số liệu chỉ nhích nhẹ thì chưa mở lại", async () => {
    const ctx = setup(bigJump(60));
    await ctx.service.generateWarnings(null);
    await decide(ctx);
    ctx.set(bigJump(66));
    await ctx.service.generateWarnings(null);
    equal(ctx.open().length, 0);
  });

  it("có lý do mới thì mở lại; lý do mới dưới 0,3 thì không", async () => {
    const ctx = setup(bigJump(20));
    await ctx.service.generateWarnings(null);
    await decide(ctx);
    const base = bigJump(20);
    ctx.set({ ...base, reasons: [...base.reasons, { group: "RULE_SHARED_IP_WITH_OWNER", label: "IP", weight: 0.2 }] });
    await ctx.service.generateWarnings(null);
    equal(ctx.open().length, 0);
    ctx.set({ ...base, reasons: [...base.reasons, { group: "RULE_SAME_BANK_AS_OWNER", label: "Ngân hàng", weight: 1 }] });
    await ctx.service.generateWarnings(null);
    equal(ctx.open().length, 1);
  });

  it("mức tăng từ Vừa lên Cao hoặc điểm tăng rõ thì mở lại", async () => {
    for (const next of [0.75, 0.65]) {
      const ctx = setup(bigJump(5, 0.5));
      await ctx.service.generateWarnings(null);
      await decide(ctx);
      ctx.set(bigJump(5, 0.53));
      await ctx.service.generateWarnings(null);
      equal(ctx.open().length, 0);
      ctx.set(bigJump(5, next));
      await ctx.service.generateWarnings(null);
      equal(ctx.open().length, 1, `điểm ${next}`);
    }
  });

  it("một tài khoản khác ủng hộ dồn dập là sự việc mới", async () => {
    const volume = (userId: string): Scored => ({
      score: 0.4,
      level: "MEDIUM",
      reasons: [{ group: "RULE_HIGH_VOLUME", label: "Tần suất", weight: 0.4, subject: { userId, name: userId } }],
      evidences: { contribution_count_1h: 4 },
    });
    const ctx = setup(volume("a"));
    await ctx.service.generateWarnings(null);
    await decide(ctx);
    await ctx.service.generateWarnings(null);
    equal(ctx.open().length, 0);
    ctx.set(volume("b"));
    await ctx.service.generateWarnings(null);
    equal(ctx.open().length, 1);
  });

  it("dịch vụ AI tắt, luật dự phòng gọi cùng dấu hiệu bằng tên khác thì không coi là lý do mới", async () => {
    const ctx = setup({ ...bigJump(20, 0.6) });
    await ctx.service.generateWarnings(null);
    await decide(ctx);
    ctx.set({
      score: 0.75,
      level: "HIGH",
      method: "RULE",
      reasons: [{ group: "amount", label: "Giá trị tài trợ bất thường so với lịch sử", weight: 0.75 }],
      evidences: { amount_max_median_ratio: 20, amount_z_score: 4 },
    });
    await ctx.service.generateWarnings(null);
    equal(ctx.open().length, 0);
  });

  it("cảnh báo do hệ thống tự đóng (kể cả khi admin bấm Quét lại) không bị coi là quyết định của admin", async () => {
    const ctx = setup(bigJump(20));
    await ctx.service.generateWarnings(null);
    ctx.set({ score: 0.1, level: "LOW" as never, reasons: [], evidences: {} });
    await ctx.service.generateWarnings(ADMIN);
    const [closed] = ctx.store.rows;
    equal(closed.status, RiskAlertStatus.RESOLVED);
    equal(closed.resolvedBy, ADMIN.id);
    ok(!closed.decidedBy);
    // Dấu hiệu quay lại như cũ: chưa ai xem nên phải mở lại.
    ctx.set(bigJump(20));
    await ctx.service.generateWarnings(null);
    equal(ctx.open().length, 1);
  });

  it("ghi người quyết định khi đóng, xóa đi khi admin mở lại", async () => {
    const ctx = setup(bigJump(20));
    await ctx.service.generateWarnings(null);
    const closed = await decide(ctx);
    equal(closed.decidedBy, ADMIN.id);
    const reopened = await ctx.service.updateStatus(closed.id, { status: RiskAlertStatus.OPEN }, ADMIN as any);
    equal(reopened.decidedBy, null);
  });

  it("quyết định về cảnh báo chứng từ không làm im cảnh báo của lần quét", async () => {
    const ctx = setup(bigJump(20));
    ctx.store.rows.push({
      id: "receipt-1",
      entityType: RiskEntityType.CAMPAIGN,
      entityId: CAMPAIGN_ID,
      method: RiskMethod.RECEIPT,
      status: RiskAlertStatus.DISMISSED,
      level: RiskAlertLevel.HIGH,
      score: 1,
      reasons: [],
      evidences: {},
      decidedBy: ADMIN.id,
      resolvedAt: new Date(),
    } as unknown as RiskAlert);
    await ctx.service.generateWarnings(null);
    equal(ctx.open().length, 1);
  });
});
