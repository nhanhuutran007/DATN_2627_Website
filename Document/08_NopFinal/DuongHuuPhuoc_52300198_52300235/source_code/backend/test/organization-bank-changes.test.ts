import { deepEqual, equal, ok, rejects } from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { FindOperator } from "typeorm";

import { CampaignDisbursement } from "../src/modules/campaigns/entities/campaign-disbursement.entity";
import { CampaignPayoutAccount } from "../src/modules/campaigns/entities/campaign-payout-account.entity";
import { Campaign } from "../src/modules/campaigns/entities/campaign.entity";
import { MediaPurpose } from "../src/modules/media/entities/media-file.entity";
import { BankChangeStatus, OrganizationBankChange } from "../src/modules/organizations/entities/organization-bank-change.entity";
import { Organization, OrganizationStatus } from "../src/modules/organizations/entities/organization.entity";
import { OrganizationBankChangesService } from "../src/modules/organizations/organization-bank-changes.service";
import { UserRole, type User } from "../src/modules/users/entities/user.entity";
import { makeAuditRecorder } from "./helpers/audit";
import { makeNotifierRecorder } from "./helpers/notifications";

const REP = "00000000-0000-4000-8000-0000000000a1";
const COLLAB = "00000000-0000-4000-8000-0000000000a2";
const ADMIN = "00000000-0000-4000-8000-0000000000ad";
const ORG = "00000000-0000-4000-8000-0000000000f1";
const DOC = "/api/v1/media/org-documents/de-nghi.jpg";

type Row = Record<string, unknown>;

function matchValue(actual: unknown, expected: unknown): boolean {
  if (expected instanceof FindOperator) {
    if (expected.type === "in") return (expected.value as unknown[]).includes(actual);
    throw new Error(`Unsupported operator ${expected.type}`);
  }
  return actual === expected;
}

const matches = (row: Row, where: Row) => Object.entries(where).every(([key, value]) => matchValue(row[key], value));

function makeRepo<T extends Row>(rows: T[]) {
  let seq = 0;
  return {
    rows,
    create: (data: Partial<T>) => ({ ...data }) as T,
    save: async (row: T) => {
      seq += 1;
      Object.assign(row, { id: `change-${seq}`, createdAt: new Date() });
      rows.push(row);
      return row;
    },
    findOne: async ({ where }: { where: Row }) => rows.find((r) => matches(r, where)) ?? null,
    findOneBy: async (where: Row) => rows.find((r) => matches(r, where)) ?? null,
    find: async ({ where }: { where: Row }) => rows.filter((r) => matches(r, where)),
    exists: async ({ where }: { where: Row }) => rows.some((r) => matches(r, where)),
    update: async (where: Row, patch: Partial<T>) => {
      const found = rows.filter((r) => matches(r, where));
      found.forEach((r) => Object.assign(r, patch));
      return { affected: found.length };
    },
  };
}

const rep = { id: REP, name: "Người đại diện", email: "rep@example.com", role: UserRole.USER } as User;
const collaborator = { id: COLLAB, name: "Cộng tác viên", email: "collab@example.com", role: UserRole.USER } as User;
const admin = { id: ADMIN, name: "Admin", email: "admin@example.com", role: UserRole.ADMIN } as User;

const NEW_ACCOUNT = { bankName: "BIDV", bankAccountNumber: "9988776655", bankAccountName: "QUY BAO TRO TRE EM" };

function setup(status = OrganizationStatus.VERIFIED) {
  const organizations = makeRepo<Row>([
    {
      id: ORG,
      slug: "quy-bao-tro",
      name: "Quỹ Bảo trợ",
      email: "lienhe@quy.vn",
      status,
      representativeId: REP,
      bankName: "Vietcombank",
      bankAccountNumber: "0123456789",
      bankAccountName: "QUY BAO TRO TRE EM",
    },
  ]);
  const changes = makeRepo<Row>([]);
  const campaigns = makeRepo<Row>([
    { id: "camp-open", organizationId: ORG, ownerId: COLLAB, title: "Đang gây quỹ" },
    { id: "camp-paid", organizationId: ORG, ownerId: REP, title: "Đã giải ngân" },
    { id: "camp-other", organizationId: "other-org", ownerId: REP, title: "Tổ chức khác" },
  ]);
  const disbursements = makeRepo<Row>([{ campaignId: "camp-paid" }]);
  const payouts = makeRepo<Row>([
    { campaignId: "camp-open", bankName: "Vietcombank", bankAccountNumber: "0123456789", bankAccountName: "QUY BAO TRO TRE EM" },
    { campaignId: "camp-paid", bankName: "Vietcombank", bankAccountNumber: "0123456789", bankAccountName: "QUY BAO TRO TRE EM" },
    { campaignId: "camp-other", bankName: "ACB", bankAccountNumber: "111222333", bankAccountName: "KHAC" },
  ]);
  const media = makeRepo<Row>([
    { id: "m1", storageKey: "org-documents/de-nghi.jpg", ownerId: REP, purpose: MediaPurpose.ORGANIZATION_DOCUMENT },
  ]);
  const users = makeRepo<Row>([{ id: ADMIN, role: UserRole.ADMIN }]);
  const byEntity = new Map<unknown, unknown>([
    [OrganizationBankChange, changes],
    [Organization, organizations],
    [Campaign, campaigns],
    [CampaignDisbursement, disbursements],
    [CampaignPayoutAccount, payouts],
  ]);
  const dataSource = { transaction: async (work: (m: unknown) => unknown) => work({ getRepository: (e: unknown) => byEntity.get(e) }) };
  const audit = makeAuditRecorder();
  const notifier = makeNotifierRecorder();
  const emails: { to: string; subject: string }[] = [];
  const emailGateway = { sendNotification: async (m: { to: string; subject: string }) => void emails.push(m) };
  const service = new OrganizationBankChangesService(
    changes as never,
    organizations as never,
    campaigns as never,
    disbursements as never,
    media as never,
    users as never,
    dataSource as never,
    audit.service,
    notifier.service,
    emailGateway as never,
  );
  return { service, organizations, changes, payouts, audit, notifier, emails };
}

const requestDto = (overrides: Partial<Record<string, string>> = {}) =>
  ({ ...NEW_ACCOUNT, documentUrl: DOC, reason: "Tổ chức chuyển sang ngân hàng mới theo nghị quyết", ...overrides }) as never;

describe("OrganizationBankChangesService", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it("người đại diện gửi yêu cầu: lưu tài khoản cũ, báo cả email tổ chức và admin", async () => {
    const view = await ctx.service.request(ORG, requestDto(), rep);
    equal(view.status, BankChangeStatus.PENDING);
    equal(view.oldAccount?.bankAccountNumber, "0123456789");
    equal(view.newAccount.bankAccountNumber, "9988776655");
    // Tài khoản tổ chức chưa đổi cho tới khi admin duyệt.
    equal(ctx.organizations.rows[0].bankAccountNumber, "0123456789");
    deepEqual(ctx.emails.map((e) => e.to), ["lienhe@quy.vn"]);
    ok(ctx.notifier.notified.some((n) => n.userId === ADMIN));
    ok(ctx.audit.entries.some((e) => e.action === "organization.bank_change.request"));
  });

  it("chỉ người đại diện được gửi; cộng tác viên bị chặn", async () => {
    await rejects(ctx.service.request(ORG, requestDto(), collaborator), ForbiddenException);
  });

  it("chặn khi tổ chức tạm ngưng, khi trùng tài khoản cũ và khi đã có yêu cầu chờ", async () => {
    await rejects(setup(OrganizationStatus.SUSPENDED).service.request(ORG, requestDto(), rep), ConflictException);
    await rejects(
      ctx.service.request(ORG, requestDto({ bankName: "vietcombank", bankAccountNumber: "0123456789" }), rep),
      BadRequestException,
    );
    await ctx.service.request(ORG, requestDto(), rep);
    await rejects(ctx.service.request(ORG, requestDto({ bankAccountNumber: "5555555555" }), rep), ConflictException);
  });

  it("văn bản đề nghị phải là ảnh chính người đại diện tải lên", async () => {
    await rejects(ctx.service.request(ORG, requestDto({ documentUrl: "https://example.com/a.jpg" }), rep), BadRequestException);
    ctx.organizations.rows[0].representativeId = COLLAB;
    await rejects(ctx.service.request(ORG, requestDto(), { ...collaborator }), BadRequestException);
  });

  it("admin duyệt: đổi tài khoản tổ chức, đồng bộ dự án chưa giải ngân, giữ nguyên dự án đã giải ngân", async () => {
    const pending = await ctx.service.request(ORG, requestDto(), rep);
    const view = await ctx.service.review(pending.id, { decision: "approved" }, admin);
    equal(view.status, BankChangeStatus.APPROVED);
    equal(view.syncedCampaigns, 1);
    equal(ctx.organizations.rows[0].bankAccountNumber, "9988776655");
    const payoutOf = (id: string) => ctx.payouts.rows.find((row) => row.campaignId === id)!;
    equal(payoutOf("camp-open").bankAccountNumber, "9988776655");
    equal(payoutOf("camp-paid").bankAccountNumber, "0123456789");
    equal(payoutOf("camp-other").bankAccountNumber, "111222333");
    // Người tạo dự án (cộng tác viên) được báo tài khoản nhận tiền đã đổi.
    ok(ctx.notifier.notified.some((n) => n.userId === COLLAB));
    ok(ctx.audit.entries.some((e) => e.action === "organization.bank_change.approve"));
    await rejects(ctx.service.review(pending.id, { decision: "approved" }, admin), ConflictException);
  });

  it("từ chối cần lý do và không đổi tài khoản", async () => {
    const pending = await ctx.service.request(ORG, requestDto(), rep);
    await rejects(ctx.service.review(pending.id, { decision: "rejected", notes: "ngắn" }, admin), BadRequestException);
    const view = await ctx.service.review(pending.id, { decision: "rejected", notes: "Văn bản đề nghị không có dấu của tổ chức" }, admin);
    equal(view.status, BankChangeStatus.REJECTED);
    equal(ctx.organizations.rows[0].bankAccountNumber, "0123456789");
  });

  it("không duyệt khi tổ chức đã bị tạm ngưng trong lúc chờ", async () => {
    const pending = await ctx.service.request(ORG, requestDto(), rep);
    ctx.organizations.rows[0].status = OrganizationStatus.SUSPENDED;
    await rejects(ctx.service.review(pending.id, { decision: "approved" }, admin), ConflictException);
    equal(ctx.changes.rows[0].status, BankChangeStatus.PENDING);
  });

  it("người đại diện hủy yêu cầu đang chờ rồi gửi lại được", async () => {
    await ctx.service.request(ORG, requestDto(), rep);
    await ctx.service.cancel(ORG, rep);
    equal(ctx.changes.rows[0].status, BankChangeStatus.CANCELLED);
    const again = await ctx.service.request(ORG, requestDto(), rep);
    equal(again.status, BankChangeStatus.PENDING);
  });

  it("vừa đổi email/điện thoại liên hệ thì phải chờ 7 ngày mới gửi được yêu cầu", async () => {
    ctx.organizations.rows[0].contactChangedAt = new Date(Date.now() - 2 * 86_400_000);
    await rejects(ctx.service.request(ORG, requestDto(), rep), ConflictException);
    ctx.organizations.rows[0].contactChangedAt = new Date(Date.now() - 8 * 86_400_000);
    equal((await ctx.service.request(ORG, requestDto(), rep)).status, BankChangeStatus.PENDING);
  });
});

