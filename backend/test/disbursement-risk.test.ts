import { equal, rejects } from "node:assert/strict";
import { describe, it } from "node:test";

import { CampaignStatus } from "../src/modules/campaigns/entities/campaign.entity";
import { DisbursementsService, type DisbursementRow } from "../src/modules/finance/disbursements.service";

const ADMIN = { id: "admin-1" } as any;

function readyRow(openHighRisks: number, organizationHold: string | null = null): DisbursementRow {
  return {
    campaign: { id: "c1", title: "Dự án", status: CampaignStatus.SUCCESS, goalAmount: 1_000_000, endDate: new Date() },
    owner: { id: "owner-1", name: "Chủ", email: "o@example.com" },
    state: "ready",
    collected: 1_000_000,
    paidCount: 3,
    outstanding: 0,
    outstandingCount: 0,
    payoutAccount: { bankName: "VCB", bankAccountNumber: "0123456789", bankAccountName: "CHU", updatedAt: new Date() },
    disbursement: null,
    openHighRisks,
    organizationHold,
  };
}

function makeService(row: DisbursementRow) {
  let saved = 0;
  const disbursementRepo: any = {
    create: (value: any) => value,
    save: async (value: any) => {
      saved += 1;
      return { ...value, id: "d1" };
    },
  };
  const service = new DisbursementsService(
    {} as any,
    disbursementRepo,
    {} as any,
    {} as any,
    { record: async () => undefined } as any,
    { notify: async () => undefined, create: async () => undefined } as any,
  );
  (service as any).list = async () => [row];
  return { service, saved: () => saved };
}

describe("DisbursementsService.disburse with risk alerts", () => {
  it("refuses to disburse while a high risk alert is still open", async () => {
    const { service, saved } = makeService(readyRow(1));
    await rejects(service.disburse("c1", { transferReference: "FT123" }, ADMIN), (error: any) => {
      equal(error.status, 409);
      return /cảnh báo rủi ro mức Cao/.test(error.message);
    });
    equal(saved(), 0);
  });

  it("goes past the risk check when no high risk alert is open", async () => {
    const { service, saved } = makeService(readyRow(0));
    await service.disburse("c1", { transferReference: "FT123" }, ADMIN).catch(() => undefined);
    equal(saved(), 1);
  });

  it("refuses to disburse while the beneficiary organization holds payouts", async () => {
    const { service, saved } = makeService(readyRow(0, "Tổ chức thụ hưởng đang có yêu cầu đổi tài khoản ngân hàng chờ duyệt."));
    await rejects(service.disburse("c1", { transferReference: "FT123" }, ADMIN), (error: any) => {
      equal(error.status, 409);
      return /đổi tài khoản ngân hàng chờ duyệt/.test(error.message);
    });
    equal(saved(), 0);
  });
});
