import { deepEqual, equal, match, ok, rejects } from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";

import { DemoWalletGateway } from "../src/integrations/payment/payment.gateway";
import { CampaignStatus } from "../src/modules/campaigns/entities/campaign.entity";
import { DonationsService } from "../src/modules/donations/donations.service";
import { DonationStatus, RefundMethod } from "../src/modules/donations/entities/donation.entity";
import { csvCell, toCsv } from "../src/modules/finance/csv";
import { RefundRequestStatus } from "../src/modules/finance/entities/refund-request.entity";
import {
  FinanceService,
  needsManualRefund,
  pseudonym,
  resolveRange,
} from "../src/modules/finance/finance.service";
import { NotificationType } from "../src/modules/notifications/entities/notification.entity";
import { UserRole } from "../src/modules/users/entities/user.entity";
import { makeAuditRecorder } from "./helpers/audit";
import { makeNotifierRecorder } from "./helpers/notifications";

const DAY = 86_400_000;
const DONOR = { id: "22222222-2222-4222-8222-222222222222", role: UserRole.USER, name: "Donor" } as any;
const OTHER = { id: "33333333-3333-4333-8333-333333333333", role: UserRole.USER } as any;
const ADMIN = { id: "99999999-9999-4999-8999-999999999999", role: UserRole.ADMIN } as any;
const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const DONATION_ID = "55555555-5555-4555-8555-555555555555";

describe("csv", () => {
  it("bọc ngoặc kép, nhân đôi dấu ngoặc và chặn formula injection", () => {
    equal(csvCell('a "b"'), '"a ""b"""');
    equal(csvCell("=HYPERLINK(\"x\")"), `"'=HYPERLINK(""x"")"`);
    equal(csvCell("+1"), `"'+1"`);
    equal(csvCell("-5"), `"'-5"`);
    equal(csvCell("@cmd"), `"'@cmd"`);
    equal(csvCell(null), "");
    equal(csvCell(1500000), '"1500000"');
  });

  it("có BOM UTF-8 và dòng CRLF", () => {
    const csv = toCsv(["a", "b"], [["Tiếng Việt", 1]]);
    ok(csv.startsWith("﻿"));
    ok(csv.includes('"a","b"\r\n"Tiếng Việt","1"\r\n'));
  });

  it("mã giả danh ổn định, không chứa id gốc", () => {
    equal(pseudonym(DONOR.id), pseudonym(DONOR.id));
    ok(!pseudonym(DONOR.id).includes(DONOR.id.slice(0, 8)));
    match(pseudonym(DONOR.id), /^NUH-[0-9A-F]{10}$/);
  });

  it("khoảng ngày bao trọn ngày cuối; mặc định 30 ngày", () => {
    const r = resolveRange({ from: "2026-10-01", to: "2026-10-01" });
    // Ngày tính theo giờ Việt Nam (UTC+7)
    equal(r.from.toISOString(), "2026-09-30T17:00:00.000Z");
    equal(r.to.toISOString(), "2026-10-01T16:59:59.999Z");
    const now = new Date("2026-10-31T00:00:00Z");
    equal(Math.round((now.getTime() - resolveRange({}, now).from.getTime()) / DAY), 30);
  });
});

describe("FinanceService — hoàn tiền", () => {
  let donation: any;
  let campaign: any;
  let requests: any[];
  let campaignUpdates: number;
  let tierUpdates: number;
  let claimAffected: number;
  let gatewayOk: boolean;
  let grossRaised: number;
  let audit: ReturnType<typeof makeAuditRecorder>;
  let notifier: ReturnType<typeof makeNotifierRecorder>;
  let service: FinanceService;

  beforeEach(() => {
    donation = {
      id: DONATION_ID, userId: DONOR.id, campaignId: "c1", amount: "300000.00", status: DonationStatus.COMPLETED,
      transactionId: "DEMO-1", completedAt: new Date(Date.now() - 2 * DAY), rewardTierId: "tier-1", currency: "VND",
    };
    campaign = { id: "c1", title: "Thư viện", ownerId: OWNER_ID, status: CampaignStatus.ACTIVE, currentAmount: 300000, goalAmount: 1000000, backerCount: 1 };
    requests = [];
    campaignUpdates = 0;
    tierUpdates = 0;
    claimAffected = 1;
    gatewayOk = true;
    grossRaised = 300000;
    audit = makeAuditRecorder();
    notifier = makeNotifierRecorder();
    const refundRepo: any = {
      findOne: async ({ where }: any) => requests.find((r) => Object.entries(where).every(([k, v]) => r[k] === v)) ?? null,
      create: (dto: any) => ({ ...dto }),
      save: async (r: any) => {
        if (!r.id) {
          r.id = `r-${requests.length + 1}`;
          requests.push(r);
        }
        return r;
      },
    };
    const donationRepo: any = { findOne: async () => donation, sum: async () => grossRaised };
    const campaignRepo: any = { findOne: async () => campaign };
    const qb: any = {
      update: (entity: any) => {
        if (entity.name === "Campaign") campaignUpdates++;
        if (entity.name === "RewardTier") tierUpdates++;
        return qb;
      },
      set: () => qb, where: () => qb, andWhere: () => qb, setParameter: () => qb,
      execute: async () => ({ affected: 1 }),
    };
    const manager: any = {
      update: async (entity: any, where: any, patch: any) => {
        if (entity.name === "RefundRequest") {
          const found = requests.find((r) => r.id === where.id && r.status === where.status);
          if (found) Object.assign(found, patch);
          return { affected: found ? 1 : 0 };
        }
        if (where.status === DonationStatus.COMPLETED) {
          if (!claimAffected) return { affected: 0 };
          Object.assign(donation, patch);
        }
        return { affected: 1 };
      },
      createQueryBuilder: () => qb,
    };
    const dataSource: any = {
      transaction: async (fn: any) => {
        const snapshot = { ...donation };
        try {
          return await fn(manager);
        } catch (error) {
          Object.assign(donation, snapshot); // rollback
          throw error;
        }
      },
    };
    const gateway: any = {
      refundTransaction: async () => (gatewayOk ? { success: true, refundId: "DEMO-RF-1" } : { success: false, refundId: "" }),
    };
    const mediaRepo: any = {
      findOne: async ({ where }: any) =>
        ({
          "proof-1": { id: "proof-1", purpose: "refund_proof", ownerId: ADMIN.id, storageKey: "refunds/p.png" },
          "proof-other": { id: "proof-other", purpose: "refund_proof", ownerId: OTHER.id, storageKey: "refunds/o.png" },
          "avatar-1": { id: "avatar-1", purpose: "avatar", ownerId: ADMIN.id, storageKey: "avatars/a.png" },
        })[where.id as string] ?? null,
    };
    service = new FinanceService(
      refundRepo, donationRepo, campaignRepo, dataSource, gateway, audit.service, notifier.service, mediaRepo,
    );
  });

  /**
   * Hồ sơ hoàn do hệ thống tạo (PledgeSettlementService) khi chiến dịch đã thu tiền nhưng bị dừng
   * trước khi giải ngân. Người ủng hộ không còn tự gửi yêu cầu hoàn (mô hình kiểu Kickstarter).
   */
  function systemRequest(bank: { bankName: string; bankAccountNumber: string; bankAccountName: string } | null = null) {
    const r = {
      id: `r-${requests.length + 1}`,
      donationId: DONATION_ID,
      userId: DONOR.id,
      reason: "Tự động: chiến dịch bị dừng trước khi giải ngân.",
      status: RefundRequestStatus.PENDING,
      bankName: bank?.bankName ?? null,
      bankAccountNumber: bank?.bankAccountNumber ?? null,
      bankAccountName: bank?.bankAccountName ?? null,
    };
    requests.push(r);
    return r;
  }

  const BANK = { bankName: "Vietcombank", bankAccountNumber: "0123456789", bankAccountName: "NGUYEN VAN A" };

  it("người ủng hộ không còn tự gửi yêu cầu hoàn (API đã gỡ)", () => {
    equal((service as unknown as Record<string, unknown>).requestRefund, undefined);
    equal((service as unknown as Record<string, unknown>).tryAutoRefund, undefined);
  });

  it("bổ sung tài khoản nhận hoàn: chỉ chủ khoản, chỉ khi còn chờ; audit chỉ lưu 4 số cuối", async () => {
    const r = systemRequest();
    await rejects(service.updateBankInfo(r.id, BANK, OTHER), NotFoundException);
    const saved = await service.updateBankInfo(r.id, BANK, DONOR);
    equal(saved.bankAccountNumber, "0123456789");
    const logged = JSON.stringify(audit.entries.at(-1));
    ok(logged.includes("***6789"));
    ok(!logged.includes("0123456789"));
    r.status = RefundRequestStatus.APPROVED;
    await rejects(service.updateBankInfo(r.id, BANK, DONOR), ConflictException);
  });

  it("khoản SePay chưa có tài khoản nhận thì chưa duyệt hoàn được", async () => {
    ok(needsManualRefund("sepay"));
    ok(!needsManualRefund("wallet"));
    donation.paymentMethod = "sepay";
    const r = systemRequest();
    await rejects(service.approve(r.id, "Hoàn do chiến dịch bị dừng", ADMIN, { transferReference: "FT1" }), BadRequestException);
    equal(donation.status, DonationStatus.COMPLETED);
  });

  it("duyệt → hoàn tiền, trừ số liệu chiến dịch, trả suất quà, audit, báo 2 bên", async () => {
    const req = systemRequest();
    const approved = await service.approve(req.id, "Chiến dịch bị dừng do vi phạm", ADMIN);
    equal(approved.status, RefundRequestStatus.APPROVED);
    equal(donation.status, DonationStatus.REFUNDED);
    ok(donation.refundedAt);
    equal(campaignUpdates, 1);
    equal(tierUpdates, 1);
    ok(audit.entries.some((e) => e.action === "donation.refund" && (e.newValues as any).refundReference === "DEMO-RF-1"));
    ok(notifier.notified.some((n) => n.userId === DONOR.id && n.type === NotificationType.REFUND_APPROVED));
    ok(notifier.notified.some((n) => n.userId === OWNER_ID && n.type === NotificationType.DONATION_REFUNDED));
    await rejects(service.approve(req.id, "Duyệt lại lần nữa", ADMIN), ConflictException);
  });

  it("từ chối → báo người ủng hộ kèm lý do, không hoàn tiền", async () => {
    const req = systemRequest(BANK);
    const rejected = await service.reject(req.id, "Đã giải ngân trước khi dừng", ADMIN);
    equal(rejected.status, RefundRequestStatus.REJECTED);
    equal(donation.status, DonationStatus.COMPLETED);
    ok(notifier.notified.some((n) => n.type === NotificationType.REFUND_REJECTED && n.message.includes("Đã giải ngân")));
  });

  it("hoàn trực tiếp khi hồ sơ hoàn còn chờ → hồ sơ được đóng là đã hoàn, không treo lại", async () => {
    const req: any = systemRequest(BANK);
    await service.refundDonation(DONATION_ID, "Hoàn từ trang Giao dịch", ADMIN);
    equal(req.status, RefundRequestStatus.APPROVED);
    equal(req.reviewedBy, ADMIN.id);
    ok(req.reviewedAt);
    match(req.adminNotes, /Hoàn từ trang Giao dịch/);
    ok(audit.entries.some((e) => e.action === "refund.approve" && e.entityId === req.id));
  });

  it("hoàn trực tiếp bị lỗi cổng → hồ sơ hoàn vẫn chờ", async () => {
    const req = systemRequest(BANK);
    gatewayOk = false;
    await rejects(service.refundDonation(DONATION_ID, "Thử hoàn", ADMIN), BadGatewayException);
    equal(req.status, RefundRequestStatus.PENDING);
  });

  it("không hoàn 2 lần (đua yêu cầu)", async () => {
    claimAffected = 0;
    await rejects(service.refundDonation(DONATION_ID, "Hoàn trùng", ADMIN), ConflictException);
    equal(campaignUpdates, 0);
  });

  it("cổng thanh toán lỗi → rollback, giữ nguyên trạng thái", async () => {
    gatewayOk = false;
    await rejects(service.refundDonation(DONATION_ID, "Thử hoàn khi cổng lỗi", ADMIN), BadGatewayException);
    equal(donation.status, DonationStatus.COMPLETED);
    equal(campaignUpdates, 0);
  });

  it("khoản SePay: bắt buộc mã chuyển khoản, không gọi cổng, lưu mã thật + chứng từ", async () => {
    donation.paymentMethod = "sepay";
    gatewayOk = false; // cổng không được gọi — nếu gọi sẽ lỗi BadGateway
    await rejects(service.refundDonation(DONATION_ID, "Hoàn chuyển nhầm", ADMIN), BadRequestException);
    await rejects(
      service.refundDonation(DONATION_ID, "Hoàn chuyển nhầm", ADMIN, {
        manual: { transferReference: "FT2629301234", proofMediaId: "avatar-1" },
      }),
      BadRequestException,
    );
    await rejects(
      service.refundDonation(DONATION_ID, "Hoàn chuyển nhầm", ADMIN, {
        manual: { transferReference: "FT2629301234", proofMediaId: "proof-other" },
      }),
      ForbiddenException,
    );
    equal(donation.status, DonationStatus.COMPLETED);
    const refunded = await service.refundDonation(DONATION_ID, "Hoàn chuyển nhầm", ADMIN, {
      manual: { transferReference: "FT2629301234", proofMediaId: "proof-1" },
    });
    equal(refunded.refundReference, "FT2629301234");
    equal(refunded.refundMethod, RefundMethod.MANUAL_TRANSFER);
    equal(refunded.refundProofUrl, "/api/v1/media/refunds/p.png");
    equal(campaignUpdates, 1);
    ok(notifier.notified.some((n) => n.userId === DONOR.id && n.message.includes("FT2629301234")));
  });

  it("ví demo vẫn hoàn qua cổng và đánh dấu gateway", async () => {
    const refunded = await service.refundDonation(DONATION_ID, "Hoàn qua ví demo", ADMIN);
    equal(refunded.refundReference, "DEMO-RF-1");
    equal(refunded.refundMethod, RefundMethod.GATEWAY);
  });

  it("khoản đã hoàn không hoàn lại được", async () => {
    donation.status = DonationStatus.REFUNDED;
    await rejects(service.refundDonation(DONATION_ID, "Hoàn lại lần nữa", ADMIN), ConflictException);
  });
});

describe("FinanceService — xuất danh sách hoàn tiền", () => {
  it("CSV có tài khoản nhận hoàn, đánh dấu khoản cần chuyển khoản tay, lọc trạng thái và ghi audit", async () => {
    let where: any;
    const refundRepo: any = {
      find: async (options: any) => {
        where = options.where;
        return [
          {
            id: "r-1", createdAt: new Date("2026-10-20T03:00:00Z"), status: RefundRequestStatus.PENDING, donationId: DONATION_ID,
            reason: "Chuyển nhầm", bankName: "Vietcombank", bankAccountNumber: "0123456789", bankAccountName: "NGUYEN VAN A",
            user: { name: "Donor", email: "donor@example.com" },
            donation: { amount: "300000.00", paymentMethod: "sepay", transferCode: "GM7K2QX9AB", campaign: { title: "Thư viện" } },
          },
        ];
      },
    };
    const audit = makeAuditRecorder();
    const service = new FinanceService(
      refundRepo, {} as any, {} as any, {} as any, {} as any, audit.service, {} as any, {} as any,
    );
    const file = await service.exportRefundsCsv({ status: RefundRequestStatus.PENDING }, ADMIN, new Date("2026-10-20T05:00:00Z"));
    equal(where.status, RefundRequestStatus.PENDING);
    equal(file.rows, 1);
    equal(file.filename, "hoan-tien_pending_2026-10-20.csv");
    ok(file.content.includes('"0123456789"'));
    ok(file.content.includes('"GM7K2QX9AB"'));
    ok(file.content.includes('"sepay","co","300000"'));
    equal(audit.entries.at(-1)?.action, "finance.export_refunds");
  });
});

describe("FinanceService — đối soát", () => {
  it("cộng giao dịch theo chiến dịch và phát hiện số liệu lệch sổ", async () => {
    const t = new Date("2026-10-01T10:00:00Z");
    const donations = [
      { campaignId: "c1", amount: "100000", status: DonationStatus.COMPLETED, completedAt: t },
      { campaignId: "c1", amount: "50000", status: DonationStatus.REFUNDED, completedAt: t, refundedAt: t },
      { campaignId: "c2", amount: "70000", status: DonationStatus.COMPLETED, completedAt: t },
    ];
    let call = 0;
    const donationRepo: any = {
      find: async () => (call++ === 0 ? donations : donations.filter((d) => d.status === DonationStatus.REFUNDED)),
      createQueryBuilder: () => {
        const qb: any = {
          select: () => qb, addSelect: () => qb, where: () => qb, andWhere: () => qb, groupBy: () => qb,
          getRawMany: async () => [
            { campaignId: "c1", total: "100000", backers: "1" },
            { campaignId: "c2", total: "70000", backers: "1" },
          ],
        };
        return qb;
      },
    };
    const all = [
      { id: "c1", title: "Khớp", currentAmount: "100000.00", backerCount: 1 },
      { id: "c2", title: "Lệch", currentAmount: "90000.00", backerCount: 2 },
      // Không có giao dịch trong kỳ nhưng đang lệch sổ (bộ đếm còn 1 khoản đã bị hủy ngoài API).
      { id: "c3", title: "Lệch ngoài kỳ", currentAmount: "500000.00", backerCount: 1 },
    ];
    const campaignRepo: any = {
      find: async ({ where }: any) => all.filter((c) => where.id.value.includes(c.id)),
      createQueryBuilder: () => {
        const qb: any = {
          select: () => qb, leftJoin: () => qb, where: () => qb,
          getRawMany: async () => [{ id: "c2" }, { id: "c3" }],
        };
        return qb;
      },
    };
    const service = new FinanceService({} as any, donationRepo, campaignRepo, {} as any, {} as any, makeAuditRecorder().service, makeNotifierRecorder().service, {} as any);
    const report = await service.reconcile({ from: "2026-10-01", to: "2026-10-01" });
    equal(report.totals.completedAmount, 220000);
    equal(report.totals.refundedAmount, 50000);
    equal(report.totals.netAmount, 170000);
    equal(report.mismatches, 2);
    equal(report.campaigns.find((c) => c.campaignId === "c2")?.mismatch, true);
    equal(report.campaigns.find((c) => c.campaignId === "c1")?.mismatch, false);
    const outside = report.campaigns.find((c) => c.campaignId === "c3");
    equal(outside?.outsidePeriod, true);
    equal(outside?.completedCount, 0);
    equal(outside?.ledgerAmount, 0);
    // Chiến dịch lệch đứng đầu bảng.
    equal(report.campaigns[0].mismatch, true);
  });

  it("tính lại số liệu chiến dịch và suất quà từ sổ giao dịch, ghi nhật ký", async () => {
    const campaign = { id: "c1", title: "Học bổng", currentAmount: "78000000.00", backerCount: 15 };
    const tiers = [
      { id: "t1", campaignId: "c1", claimedCount: 4 },
      { id: "t2", campaignId: "c1", claimedCount: 2 },
    ];
    const updates: Array<{ entity: string; where: any; set: any }> = [];
    let raw = 0;
    const manager: any = {
      findOne: async (_e: unknown, opts: any) => {
        equal(opts.lock?.mode, "pessimistic_write");
        return campaign;
      },
      find: async () => tiers,
      update: async (entity: any, where: any, set: any) => {
        updates.push({ entity: entity.name, where, set });
        return { affected: 1 };
      },
      createQueryBuilder: () => {
        const qb: any = {
          select: () => qb, addSelect: () => qb, where: () => qb, andWhere: () => qb, groupBy: () => qb,
          getRawOne: async () => ({ total: "77500000.00", backers: "13" }),
          getRawMany: async () => (raw++ === 0 ? [{ tierId: "t1", n: "3" }, { tierId: "t2", n: "2" }] : []),
        };
        return qb;
      },
    };
    const dataSource: any = { transaction: async (fn: any) => fn(manager) };
    const audit = makeAuditRecorder();
    const service = new FinanceService({} as any, {} as any, {} as any, dataSource, {} as any, audit.service, makeNotifierRecorder().service, {} as any);
    const result = await service.recalculateCampaign("c1", { id: "admin" } as any);
    deepEqual(result.before, { amount: 78000000, backers: 15 });
    deepEqual(result.after, { amount: 77500000, backers: 13 });
    equal(result.rewardTiersFixed, 1);
    equal(result.changed, true);
    deepEqual(updates.map((u) => [u.entity, u.where.id]), [["Campaign", "c1"], ["RewardTier", "t1"]]);
    equal(updates[1].set.claimedCount, 3);
    const entry = audit.entries.at(-1);
    equal(entry?.action, "finance.reconcile.recalculate");
    deepEqual(entry?.oldValues, { currentAmount: 78000000, backerCount: 15 });
  });

  it("không ghi gì khi chiến dịch đã khớp sổ", async () => {
    const manager: any = {
      findOne: async () => ({ id: "c1", title: "Khớp", currentAmount: "100000.00", backerCount: 1 }),
      find: async () => [],
      update: async () => {
        throw new Error("không được cập nhật");
      },
      createQueryBuilder: () => {
        const qb: any = {
          select: () => qb, addSelect: () => qb, where: () => qb, andWhere: () => qb, groupBy: () => qb,
          getRawOne: async () => ({ total: "100000", backers: "1" }),
          getRawMany: async () => [],
        };
        return qb;
      },
    };
    const audit = makeAuditRecorder();
    const service = new FinanceService({} as any, {} as any, {} as any, { transaction: async (fn: any) => fn(manager) } as any, {} as any, audit.service, makeNotifierRecorder().service, {} as any);
    const result = await service.recalculateCampaign("c1", { id: "admin" } as any);
    equal(result.changed, false);
    equal(audit.entries.length, 0);
  });
});

describe("DonationsService — biên nhận & quyền xem", () => {
  function makeService(donation: any) {
    const donationRepo: any = { findOne: async () => donation };
    return new DonationsService(donationRepo, {} as any, {} as any, new DemoWalletGateway(), makeAuditRecorder().service, makeNotifierRecorder().service);
  }
  const base = {
    id: DONATION_ID, userId: DONOR.id, campaignId: "c1", amount: "300000.00", currency: "VND",
    status: DonationStatus.COMPLETED, completedAt: new Date("2026-10-01T03:00:00Z"), createdAt: new Date(),
    isAnonymous: false, user: { name: "Donor" }, campaign: { title: "Thư viện" }, rewardTier: { title: "Sổ tay" },
  };

  it("người khác không xem được khoản ủng hộ (404, chống IDOR); admin xem được", async () => {
    const service = makeService(base);
    await rejects(service.findForUser(DONATION_ID, OTHER), NotFoundException);
    equal((await service.findForUser(DONATION_ID, ADMIN)).id, DONATION_ID);
  });

  it("biên nhận có số biên nhận, phần quà; khoản đã hoàn có thông tin hoàn", async () => {
    const receipt = await makeService(base).getReceipt(DONATION_ID, DONOR);
    equal(receipt.receiptNumber, "GM-20261001-55555555");
    equal(receipt.amount, 300000);
    equal(receipt.rewardTitle, "Sổ tay");
    equal(receipt.refund, null);
    const refunded = await makeService({ ...base, status: DonationStatus.REFUNDED, refundReference: "DEMO-RF-1" }).getReceipt(DONATION_ID, DONOR);
    equal(refunded.refund?.reference, "DEMO-RF-1");
  });

  it("chưa xác nhận thì không có biên nhận", async () => {
    await rejects(makeService({ ...base, status: DonationStatus.PENDING }).getReceipt(DONATION_ID, DONOR), ConflictException);
  });
});

describe("FinanceService — theo dõi hoàn tiền tự động", () => {
  it("tổng hợp cam kết bị hủy, khoản tự hoàn và số yêu cầu chờ admin", async () => {
    const at = new Date("2026-11-20T03:00:00Z");
    const released = [
      { id: "d1", amount: "200000", paymentMethod: "sepay", updatedAt: at, campaign: { title: "Thư viện" }, user: { name: "An" } },
    ];
    const donationRepo: any = {
      find: async () => released,
      createQueryBuilder: () => {
        const qb: any = { select: () => qb, addSelect: () => qb, where: () => qb, getRawOne: async () => ({ count: "4", amount: "900000" }) };
        return qb;
      },
    };
    const refundRepo: any = {
      find: async () => [
        {
          donationId: "d2",
          reviewedAt: new Date("2026-11-21T03:00:00Z"),
          donation: { amount: "150000", paymentMethod: "sepay", campaign: { title: "Giếng nước" }, user: { name: "Bình" } },
        },
      ],
      count: async () => 2,
    };
    const service = new FinanceService(refundRepo, donationRepo, {} as any, {} as any, {} as any, makeAuditRecorder().service, makeNotifierRecorder().service, {} as any);
    const summary = await service.autoRefundSummary();
    deepEqual(summary.releasedPledges, { count: 4, amount: 900000 });
    deepEqual(summary.autoRefunds, { count: 1, amount: 150000 });
    equal(summary.pendingManual, 2);
    deepEqual(summary.recent.map((e) => [e.kind, e.destination, e.campaignTitle]), [
      ["auto_refund", "gateway", "Giếng nước"],
      ["pledge_released", "pledge_cancelled", "Thư viện"],
    ]);
  });
});
