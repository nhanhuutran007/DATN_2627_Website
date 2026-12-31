import { deepEqual, equal, ok, rejects } from "node:assert/strict";
import { describe, it } from "node:test";

import { RiskAlertStatus, RiskEntityType, RiskMethod } from "../src/modules/admin/entities/risk-alert.entity";
import { RiskAlertService } from "../src/modules/admin/risk-alert.service";
import { CampaignScreeningService } from "../src/modules/campaigns/campaign-screening.service";
import { CampaignStatus } from "../src/modules/campaigns/entities/campaign.entity";
import { Report } from "../src/modules/moderation/entities/report.entity";
import { makeAuditRecorder } from "./helpers/audit";

/** Vòng đời một cảnh báo: khi nào hệ thống được tự đóng, ai được ghi nhận là người đóng, ai cần xem. */

const ADMIN = { id: "123e4567-e89b-12d3-a456-426614174001" };

const statusesOf = (where: any): string[] | null => (where?.status ? (where.status.value ?? [where.status]) : null);

/** Kho dự án hiểu điều kiện trạng thái như cơ sở dữ liệu. */
function campaignRepo(rows: any[]): any {
  return {
    find: async ({ where }: any = {}) => {
      const statuses = statusesOf(where);
      const ids: string[] | null = where?.id ? (where.id.value ?? [where.id]) : null;
      return rows.filter((row) => (!statuses || statuses.includes(row.status)) && (!ids || ids.includes(row.id)));
    },
  };
}

function setup(campaigns: any[], alerts: any[], users: any[] = []) {
  const listed: any[] = [];
  const alertRepo: any = {
    findOneBy: async ({ id }: any) => alerts.find((alert) => alert.id === id) ?? null,
    findBy: async () => alerts.filter((alert) => alert.status === RiskAlertStatus.OPEN),
    findOne: async () => null,
    findAndCount: async (query: any) => (listed.push(query), [alerts, alerts.length]),
    create: (value: any) => value,
    save: async (value: any) => value,
  };
  const ai = {
    getFraudScore: async () => ({ available: true, data: { riskScore: 0, level: "LOW", method: "ENSEMBLE", reasons: [], evidences: {} } }),
  };
  const userRepo: any = { find: async ({ where }: any) => users.filter((user) => where.id.value.includes(user.id)) };
  const service = new RiskAlertService(
    campaignRepo(campaigns), {} as any, alertRepo, ai as any, makeAuditRecorder().service, null, null, userRepo,
  );
  return { service, listed };
}

const campaignAlert = (id: string, entityId: string) => ({
  id, entityType: RiskEntityType.CAMPAIGN, entityId, method: RiskMethod.AI, status: RiskAlertStatus.OPEN, reasons: [], evidences: {},
});

describe("lần quét tự đóng cảnh báo", () => {
  it("dự án đang tạm dừng để xem xét thì giữ cảnh báo, dự án đã đình chỉ thì đóng", async () => {
    const paused = campaignAlert("a-paused", "c-paused");
    const cancelled = campaignAlert("a-cancelled", "c-cancelled");
    const { service } = setup(
      [
        { id: "c-active", title: "A", status: CampaignStatus.ACTIVE },
        { id: "c-paused", title: "B", status: CampaignStatus.PAUSED },
        { id: "c-cancelled", title: "C", status: CampaignStatus.CANCELLED },
      ],
      [paused, cancelled],
    );
    await service.generateWarnings(ADMIN);
    equal(paused.status, RiskAlertStatus.OPEN);
    equal(cancelled.status, RiskAlertStatus.RESOLVED);
    // Hệ thống đóng thì không được ghi là admin quyết định.
    equal((cancelled as any).resolvedBy, null);
  });
});

describe("đóng cảnh báo", () => {
  it("cảnh báo người khác đã xử lý thì không ghi đè quyết định cũ (409)", async () => {
    const alert: any = { ...campaignAlert("a-1", "c-1"), status: RiskAlertStatus.RESOLVED, resolvedBy: "admin-truoc" };
    const { service } = setup([], [alert]);
    await rejects(
      service.updateStatus("a-1", { status: RiskAlertStatus.DISMISSED, notes: "Không đáng lo" }, ADMIN as any),
      (error: any) => error.status === 409 && /đã được xử lý/.test(error.message),
    );
    equal(alert.status, RiskAlertStatus.RESOLVED);
    equal(alert.resolvedBy, "admin-truoc");
  });

  it("lọc riêng cảnh báo admin quyết định và cảnh báo hệ thống tự đóng", async () => {
    const { service, listed } = setup([], []);
    await service.list({ status: RiskAlertStatus.RESOLVED, closedBy: "admin" } as any);
    await service.list({ status: RiskAlertStatus.RESOLVED, closedBy: "system" } as any);
    await service.list({ status: RiskAlertStatus.RESOLVED });
    equal(listed[0].where.resolvedBy.type, "not");
    equal(listed[1].where.resolvedBy.type, "isNull");
    equal("resolvedBy" in listed[2].where, false);
  });
});

describe("cảnh báo về tài khoản", () => {
  it("kèm trạng thái tài khoản để xem hoặc khóa ngay trên thẻ", async () => {
    const alert = { ...campaignAlert("a-u", "u-1"), entityType: RiskEntityType.USER, method: RiskMethod.RULE, entityName: "Bình" };
    const { service } = setup([], [alert], [{ id: "u-1", name: "Bình", email: "b@x.com", role: "user", status: "active", deletedAt: null }]);
    const [item] = (await service.list({})).items as any[];
    deepEqual(item.account, { email: "b@x.com", role: "user", status: "active" });
    equal(item.campaign, undefined);
  });
});

describe("chấm hồ sơ gửi duyệt", () => {
  it("chỉ tính báo cáo về chính dự án của chủ dự án, không tính báo cáo bình luận người khác viết", async () => {
    let where: any;
    const repos = new Map<unknown, any>([[Report, { count: async (query: any) => ((where = query.where), 0) }]]);
    const repo: any = {
      findOne: async () => ({ id: "c-1", ownerId: "o-1", title: "Dự án", description: "Nội dung", goalAmount: 1, endDate: new Date() }),
      find: async () => [{ id: "c-2", status: CampaignStatus.ACTIVE }],
      createQueryBuilder: () => {
        const qb: any = { where: () => qb, andWhere: () => qb, getCount: async () => 0 };
        return qb;
      },
      manager: { getRepository: (entity: unknown) => repos.get(entity) ?? { find: async () => [], findOne: async () => null } },
    };
    const screenings: any = { findOne: async () => null, create: (value: any) => value, save: async (value: any) => value };
    await new CampaignScreeningService(repo, screenings, makeAuditRecorder().service).screen("c-1");
    ok(where.commentId, "phải loại báo cáo bình luận");
    equal(where.commentId.type, "isNull");
  });
});
