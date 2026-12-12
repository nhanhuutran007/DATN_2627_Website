import { equal, ok, rejects } from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { ConflictException } from "@nestjs/common";

import { DemoWalletGateway } from "../src/integrations/payment/payment.gateway";
import { closedWithoutReachingGoal } from "../src/modules/campaigns/campaign-outcome";
import { CampaignStatus, type Campaign } from "../src/modules/campaigns/entities/campaign.entity";
import { CHARGE_RETRY_DAYS, DonationsService } from "../src/modules/donations/donations.service";
import { Donation, DonationStatus } from "../src/modules/donations/entities/donation.entity";
import { AUTO_REFUND_REASON, PledgeSettlementService } from "../src/modules/donations/pledge-settlement.service";
import { UserRole, UserStatus, type User } from "../src/modules/users/entities/user.entity";
import { makeAuditRecorder } from "./helpers/audit";
import { makeNotifierRecorder } from "./helpers/notifications";

const DONOR_ID = "11111111-1111-4111-8111-111111111111";
const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333";
const TIER_ID = "44444444-4444-4444-8444-444444444444";
const DAY = 86_400_000;

const donor = { id: DONOR_ID, role: UserRole.USER, status: UserStatus.ACTIVE } as User;

type Row = Donation & { campaign?: Campaign };

/**
 * Bảng `donations` + `campaigns` giả: update có điều kiện như MySQL, ghi lại các lệnh
 * trừ số liệu chiến dịch (`GREATEST(current_amount - …)`) và trả suất quà.
 */
function makeWorld(opts: { campaign?: Partial<Campaign>; donations?: Array<Partial<Donation>> } = {}) {
  const campaign = {
    id: CAMPAIGN_ID,
    title: "Vườn rau trường học",
    ownerId: "owner",
    status: CampaignStatus.ACTIVE,
    goalAmount: 1_000_000,
    currentAmount: 1_200_000,
    backerCount: 3,
    endDate: new Date(Date.now() + 10 * DAY),
    ...opts.campaign,
  } as Campaign;
  const rows: Row[] = (opts.donations ?? []).map((d, i) => ({
    id: `00000000-0000-4000-8000-00000000000${i}`,
    userId: DONOR_ID,
    campaignId: CAMPAIGN_ID,
    amount: 300_000,
    currency: "VND",
    status: DonationStatus.PLEDGED,
    paymentMethod: "wallet",
    chargeAttempts: 0,
    createdAt: new Date(),
    ...d,
  }) as Row);
  const uncounted: Array<{ campaignId: string; amount: number }> = [];
  const rewardReleases: string[] = [];
  const increments: string[] = [];
  const refundRequests: Array<Record<string, unknown>> = [];

  const matches = (row: Row, where: Record<string, unknown>) =>
    Object.entries(where).every(([k, v]) => {
      const actual = (row as unknown as Record<string, unknown>)[k];
      // `IsNull()` của TypeORM trong update có điều kiện.
      if (v && typeof v === "object" && (v as { type?: string }).type === "isNull") return actual == null;
      return actual === v;
    });
  const update = async (a: unknown, b: unknown, c?: unknown) => {
    const [where, patch] = (c === undefined ? [a, b] : [b, c]) as [Record<string, unknown>, Partial<Row>];
    const row = rows.find((r) => matches(r, where));
    if (!row) return { affected: 0 };
    Object.assign(row, patch);
    return { affected: 1 };
  };
  const queryBuilder = () => {
    let entity: unknown;
    let params: Record<string, unknown> = {};
    const chain = {
      update: (e: unknown) => ((entity = e), chain),
      set: () => chain,
      where: (_sql: string, p: Record<string, unknown>) => ((params = { ...params, ...p }), chain),
      andWhere: () => chain,
      setParameter: (k: string, v: unknown) => ((params[k] = v), chain),
      execute: async () => {
        const name = (entity as { name?: string })?.name;
        if (name === "Campaign") uncounted.push({ campaignId: String(params.id), amount: Number(params.amount) });
        if (name === "RewardTier") rewardReleases.push(String(params.id));
        return { affected: 1 };
      },
    };
    return chain;
  };
  const manager = {
    update,
    findOne: async (_e: unknown, { where }: { where: { id: string } }) => rows.find((r) => r.id === where.id) ?? null,
    increment: async (_e: unknown, _w: unknown, column: string) => {
      increments.push(column);
    },
    createQueryBuilder: queryBuilder,
  };
  const donationRepo = {
    findOne: async ({ where }: { where: Record<string, unknown> }) => {
      const row = rows.find((r) => matches(r, where));
      return row ? { ...row } : null;
    },
    update: (where: Record<string, unknown>, patch: Partial<Row>) => update(where, patch),
    // Tổng gộp của chiến dịch (`grossRaised`): toán tử `In(...)` của TypeORM trên cột status.
    sum: async (_column: string, where: { status: { value: DonationStatus[] } }) =>
      rows.filter((r) => where.status.value.includes(r.status)).reduce((total, r) => total + Number(r.amount), 0),
    // Bộ lọc của job tất toán: trạng thái + (tuỳ chọn) trạng thái chiến dịch.
    // Hiểu thêm các toán tử TypeORM job dùng cho cam kết chờ thanh toán (LessThan/Between/IsNull).
    find: async ({ where }: { where: { status: DonationStatus | { value: DonationStatus[] } } & Record<string, unknown> }) =>
      rows
        .filter((r) =>
          typeof where.status === "object" ? where.status.value.includes(r.status) : r.status === where.status,
        )
        // Lọc theo trạng thái chiến dịch (`campaign: { status: In(...) }`).
        .filter(() => {
          const filter = (where.campaign as { status?: { value: CampaignStatus[] } } | undefined)?.status;
          return !filter || filter.value.includes(campaign.status);
        })
        .filter((r) =>
          Object.entries(where).every(([key, op]) => {
            if (key === "status" || key === "campaign" || !op || typeof op !== "object" || !("type" in op)) return true;
            const { type, value } = op as { type: string; value: unknown };
            const actual = (r as unknown as Record<string, unknown>)[key] as Date | null | undefined;
            if (type === "isNull") return actual == null;
            if (actual == null) return false;
            if (type === "lessThan") return actual.getTime() < (value as Date).getTime();
            if (type === "between") {
              const [from, to] = value as [Date, Date];
              return actual.getTime() >= from.getTime() && actual.getTime() <= to.getTime();
            }
            return true;
          }),
        )
        .map((r) => ({ ...r, campaign })),
    createQueryBuilder: () => {
      const chain = {
        innerJoinAndSelect: () => chain,
        leftJoin: () => chain,
        where: () => chain,
        andWhere: () => chain,
        orderBy: () => chain,
        take: () => chain,
        getMany: async () =>
          [CampaignStatus.FAILED, CampaignStatus.CANCELLED].includes(campaign.status)
            ? rows
                .filter((r) => r.status === DonationStatus.COMPLETED && !refundRequests.some((q) => q.donationId === r.id))
                .map((r) => ({ ...r, campaign }))
            : [],
      };
      return chain;
    },
  };
  const campaignRepo = { findOne: async () => ({ ...campaign }) };
  const refundRepo = {
    create: (v: Record<string, unknown>) => v,
    save: async (v: Record<string, unknown>) => {
      const saved = { id: `rr-${refundRequests.length}`, ...v };
      refundRequests.push(saved);
      return saved;
    },
  };
  const dataSource = {
    transaction: async (fn: (m: typeof manager) => unknown) => fn(manager),
    getRepository: () => ({ findOne: async () => null }),
  };
  return { campaign, rows, uncounted, rewardReleases, increments, refundRequests, donationRepo, campaignRepo, refundRepo, dataSource };
}

/** Cổng ví demo ghi lại các lần trừ tiền; `fail = true` để giả lập trừ tiền thất bại. */
class RecordingGateway extends DemoWalletGateway {
  charges = 0;
  fail = false;

  async createTransaction(params: { amount: number; currency: string; metadata?: Record<string, unknown> }) {
    this.charges += 1;
    if (this.fail) return { success: false, transactionId: "" };
    return super.createTransaction(params);
  }
}

function makeService(world: ReturnType<typeof makeWorld>, gateway: DemoWalletGateway = new DemoWalletGateway("secret")) {
  const audit = makeAuditRecorder();
  const notifier = makeNotifierRecorder();
  const service = new DonationsService(
    world.donationRepo as never,
    world.campaignRepo as never,
    world.dataSource as never,
    gateway,
    audit.service,
    notifier.service,
    null,
  );
  return { service, audit, notifier };
}

describe("Gây quỹ tất cả hoặc không — cam kết", () => {
  describe("ghi nhận cam kết", () => {
    it("ví demo xác nhận → `pledged`, cộng tiến độ, chưa có mã trừ tiền", async () => {
      const world = makeWorld({ donations: [{ status: DonationStatus.PENDING, transactionId: "DEMO-1" }] });
      const { service, notifier } = makeService(world);
      const result = await service.confirmDemoPayment(world.rows[0].id, "completed", donor);
      equal(result.status, DonationStatus.PLEDGED);
      ok(world.rows[0].pledgedAt);
      equal(world.rows[0].completedAt, undefined);
      equal(world.increments.join(","), "currentAmount,backerCount");
      // Thông báo trong ứng dụng ngắn gọn; hướng dẫn thanh toán/rút cam kết nằm trong email.
      const notice = notifier.notified[0];
      ok(notice.message.includes("chưa phải trả tiền"));
      ok(!notice.message.includes("QR SePay"));
      ok(notice.emailParagraphs?.some((p) => p.includes("QR SePay")));
      ok(notice.emailParagraphs?.some((p) => p.includes("rút cam kết")));
    });

    it("chiến dịch đã chốt trong lúc xác nhận → không nhận cam kết muộn", async () => {
      const world = makeWorld({
        campaign: { status: CampaignStatus.FAILED, endDate: new Date(Date.now() - DAY) },
        donations: [{ status: DonationStatus.PENDING }],
      });
      const { service, audit } = makeService(world);
      const result = await service.confirmDemoPayment(world.rows[0].id, "completed", donor);
      equal(result.status, DonationStatus.FAILED);
      equal(world.increments.length, 0);
      equal(audit.entries.at(-1)?.action, "donation.pledge.rejected");
    });
  });

  describe("rút cam kết", () => {
    it("trước hạn: hủy, trừ khỏi tiến độ, trả suất quà", async () => {
      const world = makeWorld({ donations: [{ rewardTierId: TIER_ID }] });
      const { service, audit } = makeService(world);
      const result = await service.cancel(world.rows[0].id, donor);
      equal(result.status, DonationStatus.CANCELLED);
      equal(world.uncounted[0]?.amount, 300_000);
      equal(world.rewardReleases[0], TIER_ID);
      equal(audit.entries.at(-1)?.action, "donation.pledge.cancel");
    });

    it("sau hạn chiến dịch: không rút được", async () => {
      const world = makeWorld({ campaign: { status: CampaignStatus.SUCCESS, endDate: new Date(Date.now() - DAY) }, donations: [{}] });
      await rejects(makeService(world).service.cancel(world.rows[0].id, donor), ConflictException);
      equal(world.rows[0].status, DonationStatus.PLEDGED);
    });

    it("24 giờ cuối: không rút được nếu làm dự án rơi xuống dưới mục tiêu", async () => {
      // Mục tiêu 1.000.000, đang 1.200.000; rút 300.000 → 900.000 < mục tiêu.
      const world = makeWorld({ campaign: { endDate: new Date(Date.now() + 10 * 3_600_000) }, donations: [{}] });
      await rejects(makeService(world).service.cancel(world.rows[0].id, donor), /24 giờ cuối/);
      equal(world.rows[0].status, DonationStatus.PLEDGED);
    });

    it("tạm dừng kéo qua hạn gốc: đồng hồ dừng nên vẫn rút được, không áp khóa 24 giờ cuối", async () => {
      const world = makeWorld({
        campaign: { status: CampaignStatus.PAUSED, pausedAt: new Date(Date.now() - 5 * DAY), endDate: new Date(Date.now() - DAY) },
        donations: [{}],
      });
      const result = await makeService(world).service.cancel(world.rows[0].id, donor);
      equal(result.status, DonationStatus.CANCELLED);
    });

    it("tạm dừng còn vài giờ trước hạn gốc: không áp khóa 24 giờ cuối", async () => {
      const world = makeWorld({
        campaign: { status: CampaignStatus.PAUSED, pausedAt: new Date(), endDate: new Date(Date.now() + 10 * 3_600_000) },
        donations: [{}],
      });
      const result = await makeService(world).service.cancel(world.rows[0].id, donor);
      equal(result.status, DonationStatus.CANCELLED);
    });

    it("24 giờ cuối: vẫn rút được nếu dự án vẫn đạt mục tiêu sau khi rút", async () => {
      const world = makeWorld({ campaign: { endDate: new Date(Date.now() + 10 * 3_600_000), currentAmount: 2_000_000 }, donations: [{}] });
      const result = await makeService(world).service.cancel(world.rows[0].id, donor);
      equal(result.status, DonationStatus.CANCELLED);
    });

    it("đổi số tiền: cộng/trừ đúng phần chênh vào tiến độ, ghi audit", async () => {
      const world = makeWorld({ donations: [{}] });
      const { service, audit } = makeService(world);
      const updated = await service.updatePledge(world.rows[0].id, { amount: 500_000 }, donor);
      equal(Number(updated.amount), 500_000);
      equal(world.rows[0].amount, 500_000);
      equal(world.uncounted[0]?.amount, 200_000);
      equal(audit.entries.at(-1)?.action, "donation.pledge.update");
      await service.updatePledge(world.rows[0].id, { amount: 100_000 }, donor);
      equal(world.uncounted[1]?.amount, -400_000);
    });

    it("đổi số tiền: không thấp hơn mức tối thiểu của quà đã chọn", async () => {
      const world = makeWorld({ donations: [{ rewardTierId: TIER_ID }] });
      (world.dataSource as { getRepository: () => unknown }).getRepository = () => ({
        findOne: async () => ({ id: TIER_ID, title: "Áo thun", minAmount: 250_000 }),
      });
      await rejects(makeService(world).service.updatePledge(world.rows[0].id, { amount: 200_000 }, donor), /Áo thun/);
      equal(world.rows[0].amount, 300_000);
    });

    it("đổi số tiền: 24 giờ cuối không giảm được nếu dự án rơi xuống dưới mục tiêu, tăng vẫn được", async () => {
      const world = makeWorld({ campaign: { endDate: new Date(Date.now() + 10 * 3_600_000) }, donations: [{}] });
      const { service } = makeService(world);
      await rejects(service.updatePledge(world.rows[0].id, { amount: 50_000 }, donor), /24 giờ cuối/);
      const raised = await service.updatePledge(world.rows[0].id, { amount: 400_000 }, donor);
      equal(Number(raised.amount), 400_000);
    });

    it("đổi số tiền: không sửa được cam kết của người khác hay sau khi dự án kết thúc", async () => {
      const other = { ...donor, id: "55555555-5555-4555-8555-555555555555" } as User;
      const world = makeWorld({ donations: [{}] });
      await rejects(makeService(world).service.updatePledge(world.rows[0].id, { amount: 500_000 }, other), /not found/);
      const ended = makeWorld({ campaign: { status: CampaignStatus.SUCCESS, endDate: new Date(Date.now() - DAY) }, donations: [{}] });
      await rejects(makeService(ended).service.updatePledge(ended.rows[0].id, { amount: 500_000 }, donor), ConflictException);
    });

    it("24 giờ cuối: vẫn rút được nếu dự án chưa đạt mục tiêu", async () => {
      const world = makeWorld({ campaign: { endDate: new Date(Date.now() + 10 * 3_600_000), currentAmount: 600_000 }, donations: [{}] });
      const result = await makeService(world).service.cancel(world.rows[0].id, donor);
      equal(result.status, DonationStatus.CANCELLED);
    });
  });

  describe("trừ tiền khi đạt mục tiêu", () => {
    it("ví demo: `pledged` → `completed`, không cộng tiến độ lần nữa", async () => {
      const world = makeWorld({ campaign: { status: CampaignStatus.SUCCESS }, donations: [{}] });
      const { service, notifier } = makeService(world);
      const result = await service.chargePledge(world.rows[0].id);
      equal(result.status, DonationStatus.COMPLETED);
      ok(world.rows[0].transactionId?.startsWith("DEMO-"));
      equal(world.increments.length, 0);
      equal(notifier.notified[0].title, "Đã trừ tiền khoản ủng hộ");
    });

    it("trừ tiền thất bại → `charge_failed`, báo hạn thử lại; thử lại trong hạn thì trừ được", async () => {
      const world = makeWorld({ campaign: { status: CampaignStatus.SUCCESS }, donations: [{}] });
      const gateway = new RecordingGateway("secret");
      gateway.fail = true;
      const { service, notifier } = makeService(world, gateway);

      const failed = await service.chargePledge(world.rows[0].id);
      equal(failed.status, DonationStatus.CHARGE_FAILED);
      equal(world.rows[0].lastChargeError, "Ví demo từ chối");
      ok(world.rows[0].chargeFailedAt);
      ok(notifier.notified[0].message.includes("thử thanh toán lại"));

      gateway.fail = false;
      const retried = await service.retryCharge(world.rows[0].id, donor);
      equal(retried.status, DonationStatus.COMPLETED);
      equal(gateway.charges, 2);
    });

    it("thử trừ lại chỉ trong hạn", async () => {
      const world = makeWorld({
        campaign: { status: CampaignStatus.SUCCESS },
        donations: [{ status: DonationStatus.CHARGE_FAILED, chargeFailedAt: new Date(Date.now() - (CHARGE_RETRY_DAYS + 1) * DAY) }],
      });
      await rejects(makeService(world).service.retryCharge(world.rows[0].id, donor), ConflictException);
    });
  });

  describe("PledgeSettlementService", () => {
    let world: ReturnType<typeof makeWorld>;
    const settlement = (w: ReturnType<typeof makeWorld>, gateway?: DemoWalletGateway) => {
      const { service, notifier } = makeService(w, gateway);
      const audit = makeAuditRecorder();
      return {
        job: new PledgeSettlementService(w.donationRepo as never, w.refundRepo as never, service, audit.service, notifier.service),
        notifier,
        audit,
      };
    };

    beforeEach(() => {
      world = makeWorld();
    });

    it("trả sau (SePay): đạt mục tiêu → yêu cầu thanh toán, không tự trừ", async () => {
      world = makeWorld({ campaign: { status: CampaignStatus.SUCCESS }, donations: [{ paymentMethod: "sepay" }] });
      const { job, notifier } = settlement(world);
      const result = await job.settle();
      equal(result.paymentRequested, 1);
      equal(result.charged, 0);
      equal(world.rows[0].status, DonationStatus.AWAITING_PAYMENT);
      ok(world.rows[0].paymentRequestedAt);
      ok(notifier.notified.some((n) => n.link?.includes(`donation=${world.rows[0].id}`)));
      // Vẫn tính vào tiến độ trong lúc chờ trả.
      equal(world.uncounted.length, 0);
    });

    it("trả sau (SePay): chiến dịch không đạt → giải phóng, không phát sinh thanh toán", async () => {
      world = makeWorld({ campaign: { status: CampaignStatus.FAILED }, donations: [{ paymentMethod: "sepay" }] });
      const result = await settlement(world).job.settle();
      equal(result.released, 1);
      equal(world.rows[0].status, DonationStatus.RELEASED);
    });

    it("trả sau (SePay): quá 7 ngày chưa trả → hủy, bỏ khỏi tiến độ; còn 2 ngày → nhắc một lần", async () => {
      const now = new Date();
      world = makeWorld({
        campaign: { status: CampaignStatus.SUCCESS },
        donations: [
          { paymentMethod: "sepay", status: DonationStatus.AWAITING_PAYMENT, paymentRequestedAt: new Date(now.getTime() - 8 * DAY) },
          { paymentMethod: "sepay", status: DonationStatus.AWAITING_PAYMENT, paymentRequestedAt: new Date(now.getTime() - 6 * DAY) },
          { paymentMethod: "sepay", status: DonationStatus.AWAITING_PAYMENT, paymentRequestedAt: new Date(now.getTime() - 1 * DAY) },
        ],
      });
      const first = await settlement(world).job.settle(now);
      equal(first.paymentExpired, 1);
      equal(first.paymentReminded, 1);
      equal(world.rows[0].status, DonationStatus.EXPIRED);
      equal(world.uncounted.length, 1);
      equal(world.rows[1].status, DonationStatus.AWAITING_PAYMENT);
      ok(world.rows[1].paymentRemindedAt);
      equal(world.rows[2].paymentRemindedAt, undefined);
      const second = await settlement(world).job.settle(now);
      equal(second.paymentReminded, 0);
    });

    it("trả sau: thanh toán thử (chưa cấu hình SePay) hoàn tất cam kết mà không cộng tiến độ lần nữa", async () => {
      world = makeWorld({
        campaign: { status: CampaignStatus.SUCCESS },
        donations: [{ paymentMethod: "sepay", status: DonationStatus.AWAITING_PAYMENT, paymentRequestedAt: new Date(), transferCode: "GMTEST2345" }],
      });
      const { service } = makeService(world);
      const paid = await service.confirmDemoPayment(world.rows[0].id, "completed", donor);
      equal(paid.status, DonationStatus.COMPLETED);
      equal(world.increments.length, 0);
    });

    it("trả sau: không rút được cam kết sau khi dự án thành công", async () => {
      world = makeWorld({
        campaign: { status: CampaignStatus.SUCCESS },
        donations: [{ paymentMethod: "sepay", status: DonationStatus.AWAITING_PAYMENT, paymentRequestedAt: new Date() }],
      });
      await rejects(makeService(world).service.cancel(world.rows[0].id, donor), (err: { status?: number }) => err.status === 409);
    });

    it("thành công rồi bị đình chỉ: khoản chờ thanh toán → hủy (vẫn nhận tiền muộn), trừ thẻ lỗi → thất bại", async () => {
      world = makeWorld({
        campaign: { status: CampaignStatus.CANCELLED, cancelledBy: "admin", cancelledFrom: CampaignStatus.SUCCESS, cancelReason: "Chứng từ giả" },
        donations: [
          { paymentMethod: "sepay", status: DonationStatus.AWAITING_PAYMENT, paymentRequestedAt: new Date() },
          { status: DonationStatus.CHARGE_FAILED },
        ],
      });
      const { job, notifier } = settlement(world);
      const result = await job.settle();
      equal(result.voided, 2);
      equal(world.rows[0].status, DonationStatus.CANCELLED);
      equal(world.rows[1].status, DonationStatus.FAILED);
      equal(world.uncounted.length, 2);
      ok(notifier.notified.some((n) => n.message.includes("không cần thanh toán nữa") && n.message.includes("Chứng từ giả")));
    });

    it("chiến dịch thành công còn thu tiền: không hủy khoản chờ thanh toán", async () => {
      world = makeWorld({
        campaign: { status: CampaignStatus.SUCCESS },
        donations: [{ paymentMethod: "sepay", status: DonationStatus.AWAITING_PAYMENT, paymentRequestedAt: new Date() }],
      });
      const result = await settlement(world).job.settle();
      equal(result.voided, 0);
      equal(world.rows[0].status, DonationStatus.AWAITING_PAYMENT);
    });

    it("chiến dịch đạt mục tiêu → trừ tiền mọi cam kết", async () => {
      world = makeWorld({ campaign: { status: CampaignStatus.SUCCESS }, donations: [{}, {}] });
      const result = await settlement(world).job.settle();
      equal(result.charged, 2);
      ok(world.rows.every((r) => r.status === DonationStatus.COMPLETED));
    });

    it("chiến dịch không đạt → giải phóng cam kết, không trừ đồng nào", async () => {
      world = makeWorld({ campaign: { status: CampaignStatus.FAILED, currentAmount: 300_000 }, donations: [{}] });
      const gateway = new RecordingGateway("secret");
      const { job, notifier } = settlement(world, gateway);
      const result = await job.settle();
      equal(result.released, 1);
      equal(world.rows[0].status, DonationStatus.RELEASED);
      equal(gateway.charges, 0);
      equal(world.uncounted[0]?.amount, 300_000);
      ok(notifier.notified.some((n) => n.title === "Bạn không bị trừ tiền"));
    });

    it("`ended` xét theo tổng gộp: chưa đủ mục tiêu thì giải phóng", async () => {
      world = makeWorld({ campaign: { status: CampaignStatus.ENDED, currentAmount: 500_000, goalAmount: 1_000_000 }, donations: [{}] });
      equal((await settlement(world).job.settle()).released, 1);
    });

    it("`ended` đủ mục tiêu nhờ cả cam kết chưa trả → mời thanh toán, không giải phóng", async () => {
      // 300.000 đã thu + 300.000 cam kết = mục tiêu 600.000; cùng tiêu chí với `closedWithoutReachingGoal`.
      world = makeWorld({
        campaign: { status: CampaignStatus.ENDED, currentAmount: 600_000, goalAmount: 600_000 },
        donations: [{ status: DonationStatus.COMPLETED }, {}],
      });
      const result = await settlement(world).job.settle();
      equal(result.released, 0);
      equal(result.charged, 1);
      equal(await closedWithoutReachingGoal(world.campaign, world.donationRepo as never), false);
    });

    it("chiến dịch còn chạy → không đụng tới cam kết", async () => {
      world = makeWorld({ donations: [{}] });
      const result = await settlement(world).job.settle();
      equal(result.charged + result.released, 0);
      equal(world.rows[0].status, DonationStatus.PLEDGED);
    });

    it("trừ tiền thất bại quá hạn đổi thẻ → hủy cam kết, trừ khỏi tiến độ", async () => {
      world = makeWorld({
        campaign: { status: CampaignStatus.SUCCESS },
        donations: [{ status: DonationStatus.CHARGE_FAILED, chargeFailedAt: new Date(Date.now() - (CHARGE_RETRY_DAYS + 1) * DAY) }],
      });
      const result = await settlement(world).job.settle();
      equal(result.expiredFailures, 1);
      equal(world.rows[0].status, DonationStatus.FAILED);
      equal(world.uncounted.length, 1);
    });

    it("khoản SePay đã thu của chiến dịch thất bại → tự tạo yêu cầu hoàn một lần, nhắc bổ sung tài khoản", async () => {
      world = makeWorld({
        campaign: { status: CampaignStatus.FAILED },
        donations: [{ status: DonationStatus.COMPLETED, paymentMethod: "sepay" }],
      });
      const { job, notifier } = settlement(world);
      equal((await job.settle()).refundRequests, 1);
      equal(world.refundRequests[0].reason, AUTO_REFUND_REASON);
      equal(world.refundRequests[0].bankAccountNumber, null);
      ok(notifier.notified.some((n) => n.title === "Bổ sung tài khoản để nhận hoàn tiền"));
      equal((await job.settle()).refundRequests, 0, "không tạo trùng");
    });
  });
});
