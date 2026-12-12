import { deepEqual, equal, ok, rejects } from "node:assert/strict";
import { describe, it } from "node:test";

import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";

import { CampaignPayoutService } from "../src/modules/campaigns/campaign-payout.service";
import { CampaignStatus } from "../src/modules/campaigns/entities/campaign.entity";
import { UserRole } from "../src/modules/users/entities/user.entity";
import { makeAuditRecorder } from "./helpers/audit";

const CAMPAIGN_ID = "11111111-1111-4111-8111-111111111111";
const OWNER = { id: "owner-1", role: UserRole.USER } as any;
const STRANGER = { id: "user-2", role: UserRole.USER } as any;
const ADMIN = { id: "admin-1", role: UserRole.ADMIN } as any;
const INPUT = { bankName: "Vietcombank", bankAccountNumber: "0123456789", bankAccountName: "NGUYEN VAN A" };

const ORG = { id: "org-1", name: "Quỹ Sách", representativeId: "rep-1", bankName: "BIDV", bankAccountNumber: "5555666677", bankAccountName: "QUY SACH" };
const REP = { id: "rep-1", role: UserRole.USER } as any;

function setup(organizationId: string | null = null, status: CampaignStatus = CampaignStatus.DRAFT) {
  const rows = new Map<string, any>();
  const payoutRepo: any = {
    create: (dto: any) => dto,
    findOne: async ({ where }: any) => rows.get(where.campaignId) ?? null,
    findOneOrFail: async ({ where }: any) => rows.get(where.campaignId),
    save: async (row: any) => {
      rows.set(row.campaignId, { ...row, updatedAt: new Date() });
      return row;
    },
    delete: async ({ campaignId }: any) => ({ affected: rows.delete(campaignId) ? 1 : 0 }),
  };
  const campaignRepo: any = {
    findOne: async ({ where }: any) => (where.id === CAMPAIGN_ID ? { id: CAMPAIGN_ID, ownerId: OWNER.id, title: "Giếng nước", organizationId, status } : null),
  };
  const audit = makeAuditRecorder();
  const notified: any[] = [];
  const notifications: any = { notify: async (input: any) => notified.push(input) };
  const organizationRepo: any = { findOneBy: async ({ id }: any) => (id === ORG.id ? ORG : null) };
  const service = new CampaignPayoutService(payoutRepo, campaignRepo, audit.service, notifications, null, null, organizationRepo);
  return { service, audit, notified };
}

describe("CampaignPayoutService", () => {
  it("chủ dự án lưu được, admin xem đầy đủ số tài khoản", async () => {
    const { service, audit, notified } = setup();
    equal(await service.get(CAMPAIGN_ID, OWNER), null);
    await service.set(CAMPAIGN_ID, INPUT, OWNER);
    const seen = await service.get(CAMPAIGN_ID, ADMIN);
    equal(seen?.bankAccountNumber, "0123456789");
    equal(audit.entries[0].action, "campaign.payout.create");
    // Nhật ký chỉ lưu 4 số cuối.
    ok(!JSON.stringify(audit.entries[0].newValues).includes("0123456789"));
    equal(notified[0].email, true);
  });

  it("đổi tài khoản ghi nhật ký cập nhật kèm giá trị cũ", async () => {
    const { service, audit } = setup();
    await service.set(CAMPAIGN_ID, INPUT, OWNER);
    await service.set(CAMPAIGN_ID, { ...INPUT, bankAccountNumber: "9999888877" }, OWNER);
    equal(audit.entries[1].action, "campaign.payout.update");
    deepEqual(audit.entries[1].oldValues, { account: "Vietcombank •••• 6789 (NGUYEN VAN A)" });
  });

  it("đang gây quỹ vẫn đổi được; dự án đã chốt kết quả thì khóa tài khoản nhận tiền", async () => {
    await setup(null, CampaignStatus.ACTIVE).service.set(CAMPAIGN_ID, INPUT, OWNER);
    for (const status of [CampaignStatus.SUCCESS, CampaignStatus.ENDED, CampaignStatus.FAILED, CampaignStatus.CANCELLED]) {
      const { service, audit } = setup(null, status);
      await rejects(service.set(CAMPAIGN_ID, INPUT, OWNER), ConflictException);
      equal(audit.entries.length, 0);
    }
  });

  it("người khác không xem/sửa được; admin không tự đổi tài khoản", async () => {
    const { service } = setup();
    await rejects(service.get(CAMPAIGN_ID, STRANGER), NotFoundException);
    await rejects(service.set(CAMPAIGN_ID, INPUT, STRANGER), ForbiddenException);
    await rejects(service.set(CAMPAIGN_ID, INPUT, ADMIN), ForbiddenException);
  });

  it("dự án gây quỹ cho tổ chức chỉ dùng tài khoản của tổ chức", async () => {
    const { service, audit } = setup(ORG.id);
    await rejects(service.set(CAMPAIGN_ID, INPUT, OWNER), BadRequestException);

    await service.useOrganizationAccount(CAMPAIGN_ID, ORG, OWNER);
    equal((await service.get(CAMPAIGN_ID, OWNER))?.bankAccountNumber, "5555666677");
    equal(audit.entries[0].action, "campaign.payout.organization");
    // Đã khớp thì không ghi lại.
    await service.useOrganizationAccount(CAMPAIGN_ID, ORG, OWNER);
    equal(audit.entries.length, 1);
    await service.set(CAMPAIGN_ID, { bankName: "BIDV", bankAccountNumber: "5555666677", bankAccountName: "QUY SACH" }, OWNER);
  });

  it("người đại diện tổ chức xem được tài khoản nhận tiền của dự án tổ chức nhưng không tự đổi", async () => {
    const { service } = setup(ORG.id);
    await service.useOrganizationAccount(CAMPAIGN_ID, ORG, OWNER);
    equal((await service.get(CAMPAIGN_ID, REP))?.bankAccountNumber, "5555666677");
    await rejects(service.set(CAMPAIGN_ID, INPUT, REP), ForbiddenException);
    // Dự án cá nhân: người đại diện của một tổ chức nào đó không xem được.
    const personal = setup(null);
    await personal.service.set(CAMPAIGN_ID, INPUT, OWNER);
    await rejects(personal.service.get(CAMPAIGN_ID, REP), NotFoundException);
  });

  it("bỏ gắn tổ chức thì gỡ tài khoản của tổ chức, giữ nguyên tài khoản khác", async () => {
    const { service, audit } = setup(null);
    await service.useOrganizationAccount(CAMPAIGN_ID, ORG, OWNER);
    await service.releaseOrganizationAccount(CAMPAIGN_ID, ORG.id, OWNER);
    equal(await service.get(CAMPAIGN_ID, OWNER), null);
    equal(audit.entries.at(-1)?.action, "campaign.payout.organization_removed");

    await service.set(CAMPAIGN_ID, INPUT, OWNER);
    await service.releaseOrganizationAccount(CAMPAIGN_ID, ORG.id, OWNER);
    equal((await service.get(CAMPAIGN_ID, OWNER))?.bankAccountNumber, INPUT.bankAccountNumber);
  });
});
