import { deepEqual, equal, ok } from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { AiService } from "../src/modules/ai/ai.service";
import { attributeWholeScore, RiskAlertService } from "../src/modules/admin/risk-alert.service";
import { Campaign, CampaignStatus } from "../src/modules/campaigns/entities/campaign.entity";
import { Donation, DonationStatus } from "../src/modules/donations/entities/donation.entity";
import {
  RiskAlert,
  RiskAlertLevel,
  RiskAlertStatus,
  RiskEntityType,
  RiskMethod,
} from "../src/modules/admin/entities/risk-alert.entity";
import { User, UserRole, UserStatus } from "../src/modules/users/entities/user.entity";
import { makeAuditRecorder } from "./helpers/audit";

const CAMPAIGN_ID = "123e4567-e89b-12d3-a456-426614174010";
const ADMIN_ID = "123e4567-e89b-12d3-a456-426614174001";

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: ADMIN_ID,
    name: "Admin",
    email: "admin@gopmam.vn",
    passwordHash: "hash",
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
    emailVerified: true,
    failedLoginCount: 0,
    lockedUntil: null,
    aiTrackingConsent: false,
    campaigns: [],
    donations: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as User;
}

function makeCampaign(overrides: Partial<Campaign> = {}): Campaign {
  return {
    id: CAMPAIGN_ID,
    title: "Chiến dịch test",
    description: "Mô tả",
    category: "Giáo dục",
    ownerId: ADMIN_ID,
    goalAmount: 10000000,
    currentAmount: 0,
    startDate: new Date(),
    endDate: new Date(Date.now() + 30 * 86400000),
    status: CampaignStatus.ACTIVE,
    backerCount: 0,
    viewCount: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
    donations: [],
    milestones: [],
    ...overrides,
  } as Campaign;
}

function makeAlert(overrides: Partial<RiskAlert> = {}): RiskAlert {
  return {
    id: "123e4567-e89b-12d3-a456-426614174099",
    entityType: RiskEntityType.CAMPAIGN,
    entityId: CAMPAIGN_ID,
    entityName: "Chiến dịch test",
    level: RiskAlertLevel.HIGH,
    score: 0.8,
    method: RiskMethod.AI,
    reasons: [{ group: "frequency", label: "Nhiều giao dịch trong thời gian ngắn", weight: 0.4 }],
    evidences: { contribution_count_1h: 5, failed_payment_count: 0, total_payment_count: 10, amount_z_score: 0 },
    status: RiskAlertStatus.OPEN,
    resolvedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as RiskAlert;
}

function makeAiService(resultOverride: () => any | Promise<any>) {
  return {
    getFraudScore: async () => resultOverride(),
  } as any as AiService;
}

function makeService(opts: {
  campaigns?: Campaign[];
  donation?: { total?: number; failed?: number; recent?: number; amounts?: number[] };
  aiResult?: () => any;
  existingOpen?: RiskAlert | null;
  openAlerts?: RiskAlert[];
}) {
  const donation = opts.donation ?? {};
  const donationRepo: any = {
    count: async ({ where }: { where: any }) => {
      if (where?.status === DonationStatus.FAILED) return donation.failed ?? 0;
      return donation.total ?? 0;
    },
    // `recent` = số giao dịch trong 1 giờ của cùng một tài khoản
    find: async ({ where }: { where: any }) =>
      where?.createdAt
        ? Array.from({ length: donation.recent ?? 0 }, () => ({ userId: "donor-1" }))
        : (donation.amounts ?? []).map((amount) => ({ amount })),
  };

  const saved: RiskAlert[] = [];
  const created: RiskAlert[] = [];
  const finalAlerts: RiskAlert[] = [];
  const scanWheres: unknown[] = [];

  const riskAlertRepo: any = {
    findOneBy: async (where: { id?: string }) => {
      const { id } = where;
      scanWheres.push(where);
      if (id !== undefined) {
        return finalAlerts.find((alert) => alert.id === id) ?? null;
      }
      return opts.existingOpen ?? null;
    },
    // Cảnh báo gần nhất admin đã quyết định
    findOne: async ({ where }: { where: unknown }) => {
      scanWheres.push(where);
      return null;
    },
    findBy: async (where: unknown) => {
      scanWheres.push(where);
      return opts.openAlerts ?? [];
    },
    create: (dto: any) => {
      const alert = { ...makeAlert(), ...dto, id: `uuid-${created.length + 1}` };
      created.push(alert);
      return alert;
    },
    save: async (alert: RiskAlert) => {
      saved.push(alert);
      return alert;
    },
  };

  const aiService = makeAiService(opts.aiResult ?? (() => ({ available: false, entityType: "CAMPAIGN", entityId: CAMPAIGN_ID })));

  const campaignRepo: any = { find: async () => opts.campaigns ?? [makeCampaign()] };

  const audit = makeAuditRecorder();
  const service = new RiskAlertService(campaignRepo, donationRepo, riskAlertRepo, aiService, audit.service);

  return {
    service,
    audit,
    saved,
    created,
    finalAlerts,
    riskAlertRepo,
    scanWheres,
  };
}

describe("RiskAlertService", () => {
  let user: User;

  beforeEach(() => {
    user = makeUser();
  });

  describe("generateWarnings", () => {
    it("should flag campaigns with a medium/high AI score", async () => {
      const { service, created, audit } = makeService({
        aiResult: () => ({
          available: true,
          entityType: "CAMPAIGN",
          entityId: CAMPAIGN_ID,
          data: {
            riskScore: 0.85,
            level: "HIGH",
            method: "RULE",
            reasons: [{ group: "frequency", label: "Nhiều giao dịch trong thời gian ngắn", weight: 0.4 }],
            evidences: { contribution_count_1h: 6 },
            fallback: false,
          },
        }),
      });

      const result = await service.generateWarnings(user);
      equal(result.aiAvailable, true);
      equal(result.scanned, 1);
      equal(result.flagged, 1);
      equal(audit.entries.length, 1);
      equal(audit.entries[0].action, "risk_alert.generate");
      equal(audit.entries[0].userId, ADMIN_ID);
      equal(audit.entries[0].newValues?.flagged, 1);
      equal(created.length, 1);
      equal(created[0].level, RiskAlertLevel.HIGH);
      equal(created[0].method, RiskMethod.RULE);
    });

    it("should keep the backer named by the transaction model on the stored reason", async () => {
      const subject = { userId: "backer-1", name: "Người ủng hộ A" };
      const { service, created } = makeService({
        aiResult: () => ({
          available: true,
          entityType: "CAMPAIGN",
          entityId: CAMPAIGN_ID,
          data: {
            riskScore: 0.5,
            level: "MEDIUM",
            method: "ENSEMBLE",
            reasons: [{ group: "ML_CLASSIFIER", label: "x", weight: 0.95, subject }],
            evidences: {},
            fallback: false,
          },
        }),
      });

      await service.generateWarnings(user);
      deepEqual(created[0].reasons[0].subject, subject);
    });

    it("should give the whole score to the strongest clone rule when it outranks the AI score", () => {
      const result = attributeWholeScore(
        [
          { group: "ML_CLASSIFIER", label: "m", weight: 0.95, contribution: 0.24 },
          { group: "RULE_SAME_BANK_AS_OWNER", label: "b", weight: 1, contribution: 0 },
        ],
        { ml_unlisted_contribution: 0.1, total_payment_count: 3 },
        [{ group: "RULE_SAME_BANK_AS_OWNER", weight: 1 }],
        1,
      );
      deepEqual(
        result.reasons.map((reason) => reason.contribution),
        [0, 1],
      );
      deepEqual(result.evidences, { total_payment_count: 3 });
    });

    it("should mark the evidences when the backend clone rules override the AI score", async () => {
      const { service, created } = makeService({
        aiResult: () => ({
          available: true,
          entityType: "CAMPAIGN",
          entityId: CAMPAIGN_ID,
          data: {
            riskScore: 0.5,
            level: "MEDIUM",
            method: "ENSEMBLE",
            reasons: [],
            evidences: { score_rule: 0.4, score_model: 0.9 },
            fallback: false,
          },
        }),
      });
      (service as any).integrity = {
        disbursedIds: async () => new Set<string>(),
        analyze: async () => ({
          features: {},
          reasons: [{ group: "RULE_CLONE_PATTERN", label: "c", weight: 0.8 }],
          score: 0.8,
          suspects: [],
        }),
      };

      await service.generateWarnings(user);
      equal(created[0].score, 0.8);
      equal(created[0].evidences.score_rule, 0.8);
      equal(created[0].evidences.score_integrity_override, 1);
    });

    it("should not mark the evidences when the AI score already covers the clone rules", async () => {
      const { service, created } = makeService({
        aiResult: () => ({
          available: true,
          entityType: "CAMPAIGN",
          entityId: CAMPAIGN_ID,
          data: {
            riskScore: 0.83,
            level: "HIGH",
            method: "ENSEMBLE",
            reasons: [{ group: "RULE_CLONE_PATTERN", label: "c", weight: 0.8 }],
            evidences: { score_rule: 0.8, score_model: 0.9 },
            fallback: false,
          },
        }),
      });
      (service as any).integrity = {
        disbursedIds: async () => new Set<string>(),
        analyze: async () => ({
          features: {},
          reasons: [{ group: "RULE_CLONE_PATTERN", label: "c", weight: 0.8 }],
          score: 0.8,
          suspects: [],
        }),
      };

      await service.generateWarnings(user);
      equal(created[0].score, 0.83);
      equal(created[0].evidences.score_integrity_override, undefined);
    });

    it("should use the rule fallback when the AI service is down", async () => {
      const { service, created } = makeService({
        aiResult: () => ({ available: false, entityType: "CAMPAIGN", entityId: CAMPAIGN_ID }),
        donation: { total: 10, failed: 3, recent: 5, amounts: [1000, 100000] },
      });

      const result = await service.generateWarnings(user);
      equal(result.aiAvailable, false);
      equal(result.flagged, 1);
      equal(created[0].method, RiskMethod.RULE);
      equal(created[0].level, RiskAlertLevel.HIGH);
      equal(created[0].reasons.length, 2);
    });

    it("should leave receipt alerts out of the scan", async () => {
      const { service, scanWheres } = makeService({
        aiResult: () => ({ available: false, entityType: "CAMPAIGN", entityId: CAMPAIGN_ID }),
        donation: { total: 10, failed: 3, recent: 5, amounts: [1000, 100000] },
      });

      await service.generateWarnings(user);
      // Lấy cảnh báo mở để chấm lại + upsert + quyết định gần nhất của admin + dọn cảnh báo cũ
      equal(scanWheres.length, 4);
      for (const where of scanWheres as { method: { type: string; value: unknown } }[]) {
        equal(where.method.type, "not");
        equal(where.method.value, RiskMethod.RECEIPT);
      }
    });

    it("should skip campaigns with a LOW score", async () => {
      const { service, created } = makeService({
        aiResult: () => ({
          available: true,
          entityType: "CAMPAIGN",
          entityId: CAMPAIGN_ID,
          data: {
            riskScore: 0.1,
            level: "LOW",
            method: "ENSEMBLE",
            reasons: [],
            evidences: {},
            fallback: false,
          },
        }),
      });

      const result = await service.generateWarnings(user);
      equal(result.flagged, 0);
      equal(created.length, 0);
    });

    it("should update an existing open alert instead of creating a duplicate", async () => {
      const existing = makeAlert();
      const { service, created, saved } = makeService({
        aiResult: () => ({
          available: true,
          entityType: "CAMPAIGN",
          entityId: CAMPAIGN_ID,
          data: {
            riskScore: 0.9,
            level: "HIGH",
            method: "ENSEMBLE",
            reasons: [{ group: "payment", label: "Thất bại thanh toán", weight: 0.35 }],
            evidences: { contribution_count_1h: 8 },
            fallback: false,
          },
        }),
        existingOpen: existing,
      });

      const result = await service.generateWarnings(user);
      equal(result.flagged, 1);
      equal(created.length, 0);
      equal(saved.length, 1);
      equal(saved[0].score, 0.9);
      equal(saved[0].reasons[0].group, "payment");
    });

    it("should auto-resolve stale open alerts for unflagged entities", async () => {
      const kept = makeAlert({ id: "kept-1" });
      const stale = makeAlert({ id: "stale-1", entityId: "other-campaign", entityName: "Khác" });
      const { service, saved } = makeService({
        aiResult: () => ({
          available: true,
          entityType: "CAMPAIGN",
          entityId: CAMPAIGN_ID,
          data: {
            riskScore: 0.8,
            level: "HIGH",
            method: "ENSEMBLE",
            reasons: [{ group: "frequency", label: "Nhiều giao dịch", weight: 0.4 }],
            evidences: { contribution_count_1h: 5 },
            fallback: false,
          },
        }),
        existingOpen: kept,
        openAlerts: [kept, stale],
      });

      await service.generateWarnings(user);
      const resolvedStale = saved.find((alert) => alert.id === "stale-1");
      ok(resolvedStale);
      equal(resolvedStale.status, RiskAlertStatus.RESOLVED);
      equal(resolvedStale.resolvedBy, null); // hệ thống tự đóng, không phải admin kết luận
    });

    it("should rescan campaigns with an open alert even outside the top-N list", async () => {
      // Chiến dịch ít người ủng hộ có cảnh báo cũ (báo động giả): lần quét này phải chấm lại và đóng nó
      const top = makeCampaign({ id: "top-campaign", backerCount: 500 });
      const flagged = makeCampaign({ id: "flagged-campaign", backerCount: 12 });
      const stale = makeAlert({ id: "stale-1", entityId: "flagged-campaign" });
      const scored: string[] = [];
      const { service, saved } = makeService({ openAlerts: [stale] });
      (service as any).campaignRepo = {
        find: async (options: { where?: { id?: unknown }; take?: number }) => {
          if (options.take) return [top];
          return options.where?.id ? [flagged] : [top, flagged];
        },
      };
      (service as any).aiService = {
        getFraudScore: async ({ campaignId }: { campaignId: string }) => {
          scored.push(campaignId);
          return {
            available: true,
            entityType: "CAMPAIGN",
            entityId: campaignId,
            data: { riskScore: 0.1, level: "LOW", method: "ENSEMBLE", reasons: [], evidences: {}, fallback: false },
          };
        },
      };

      const result = await service.generateWarnings(user, 1);
      equal(result.scanned, 2);
      equal(scored.join(","), "top-campaign,flagged-campaign");
      equal(saved.find((alert) => alert.id === "stale-1")?.status, RiskAlertStatus.RESOLVED);
    });

    it("should resolve every open alert when a rescan flags nothing", async () => {
      const stale = makeAlert({ id: "stale-1" });
      const { service, saved } = makeService({
        aiResult: () => ({
          available: true,
          entityType: "CAMPAIGN",
          entityId: CAMPAIGN_ID,
          data: { riskScore: 0.1, level: "LOW", method: "RULE", reasons: [], evidences: {}, fallback: true },
        }),
        openAlerts: [stale],
      });

      await service.generateWarnings(user);
      equal(saved.find((alert) => alert.id === "stale-1")?.status, RiskAlertStatus.RESOLVED);
    });
  });

  describe("list", () => {
    it("should return a paged list of alerts", async () => {
      const { makeListRepo } = buildListRepo();
      const service = new RiskAlertService({ find: async () => [] } as any, null as any, makeListRepo() as any, makeAiService(async () => ({ available: false })), makeAuditRecorder().service);
      const result = await service.list({ limit: 10, offset: 0 });
      ok(Array.isArray(result.items));
      equal(result.total, 1);
      equal(result.limit, 10);
    });
  });

  describe("updateStatus", () => {
    it("should resolve an alert and record who handled it", async () => {
      const alert = makeAlert();
      const riskAlertRepo: any = {
        findOneBy: async () => alert,
        save: async (value: RiskAlert) => value,
      };
      const audit = makeAuditRecorder();
      const service = new RiskAlertService({} as any, {} as any, riskAlertRepo, makeAiService(async () => ({ available: false })), audit.service);

      const updated = await service.updateStatus(
        alert.id,
        { status: RiskAlertStatus.RESOLVED, notes: "  Đã xác minh chủ dự án qua điện thoại  " },
        user,
      );
      equal(updated.status, RiskAlertStatus.RESOLVED);
      equal(audit.entries[0].newValues?.notes, "Đã xác minh chủ dự án qua điện thoại");
      equal(audit.entries.length, 1);
      equal(audit.entries[0].action, "risk_alert.status.update");
      equal(audit.entries[0].userId, ADMIN_ID);
      equal(audit.entries[0].newValues?.status, RiskAlertStatus.RESOLVED);
      equal(updated.resolvedBy, ADMIN_ID);
      ok(updated.resolvedAt instanceof Date);
    });

    it("should require a reason before closing an alert", async () => {
      const alert = makeAlert();
      const riskAlertRepo: any = {
        findOneBy: async () => alert,
        save: async (value: RiskAlert) => value,
      };
      const audit = makeAuditRecorder();
      const service = new RiskAlertService({} as any, {} as any, riskAlertRepo, makeAiService(async () => ({ available: false })), audit.service);

      for (const notes of [undefined, "   ", "ok"]) {
        await service
          .updateStatus(alert.id, { status: RiskAlertStatus.DISMISSED, notes }, user)
          .then(() => {
            throw new Error("should have thrown");
          })
          .catch((err) => {
            equal(err.status, 400);
          });
      }
      equal(audit.entries.length, 0);
    });

    it("should throw NotFoundException for a missing alert", async () => {
      const riskAlertRepo: any = {
        findOneBy: async () => null,
      };
      const service = new RiskAlertService({} as any, {} as any, riskAlertRepo, makeAiService(async () => ({ available: false })), makeAuditRecorder().service);

      await service
        .updateStatus("missing", { status: RiskAlertStatus.DISMISSED, notes: "Trùng cảnh báo cũ" }, user)
        .then(() => {
          throw new Error("should have thrown");
        })
        .catch((err) => {
          equal(err.status, 404);
        });
    });
  });
});

function buildListRepo() {
  const items = [makeAlert()];
  return {
    makeListRepo: () => ({
      findAndCount: async () => [items, items.length],
    }),
  };
}
describe("RiskAlertService scan selection", () => {
  const lowScore = (campaignId: string) => ({
    available: true,
    entityType: "CAMPAIGN",
    entityId: campaignId,
    data: { riskScore: 0.1, level: "LOW", method: "ENSEMBLE", reasons: [], evidences: {}, fallback: false },
  });

  function withScanRepo(queryIds: string[]) {
    const ctx = makeService({});
    const scored: string[] = [];
    const upserts: Array<Array<{ campaignId: string; scannedAt: Date }>> = [];
    const queries: string[] = [];
    (ctx.service as any).scanRepo = {
      query: async (sql: string) => {
        queries.push(sql);
        return queryIds.map((id) => ({ id }));
      },
      upsert: async (rows: Array<{ campaignId: string; scannedAt: Date }>) => {
        upserts.push(rows);
      },
    };
    // Trả về lệch thứ tự: dịch vụ phải giữ đúng thứ tự ưu tiên của truy vấn.
    (ctx.service as any).campaignRepo = {
      find: async () => [...queryIds].reverse().map((id) => makeCampaign({ id })),
    };
    (ctx.service as any).aiService = {
      getFraudScore: async ({ campaignId }: { campaignId: string }) => {
        scored.push(campaignId);
        return lowScore(campaignId);
      },
    };
    return { ...ctx, scored, upserts, queries };
  }

  it("scans in priority order (new activity, never scanned, oldest scan) and records the scan time", async () => {
    const { service, scored, upserts, queries } = withScanRepo(["active", "never", "oldest"]);
    const result = await service.generateWarnings(makeUser(), 3);
    equal(result.scanned, 3);
    equal(scored.join(","), "active,never,oldest");
    ok(queries[0].includes("campaign_risk_scans"));
    equal(upserts.length, 1);
    equal(upserts[0].map((row) => row.campaignId).join(","), "active,never,oldest");
  });

  it("burst scan does nothing when no campaign has a pledge burst", async () => {
    const { service, scored, audit, upserts } = withScanRepo([]);
    await service.scheduledBurstScan();
    equal(scored.length, 0);
    equal(upserts.length, 0);
    equal(audit.entries.length, 0);
  });

  it("burst scan scores only the bursting campaigns", async () => {
    const { service, scored, upserts } = withScanRepo(["bursting"]);
    await service.scheduledBurstScan();
    equal(scored.join(","), "bursting");
    equal(upserts[0][0].campaignId, "bursting");
  });

  it("rule fallback flags repeated sensitive profile changes of the owner", async () => {
    const { service, created } = makeService({});
    (service as any).aiService = {
      getFraudScore: async () => ({ available: false }),
      countOwnerProfileChanges: async () => 3,
    };
    const result = await service.generateWarnings(makeUser());
    equal(result.flagged, 1);
    equal(created[0].level, RiskAlertLevel.HIGH);
    equal(created[0].reasons[0].group, "RULE_SUDDEN_PROFILE_CHANGE");
    equal(created[0].evidences.profile_change_frequency, 3);
  });
});
