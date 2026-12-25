import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { InjectRepository } from "@nestjs/typeorm";
import { Between, In, IsNull, LessThan, Repository } from "typeorm";

import { AuditService } from "../../common/audit/audit.service";
import { endedReachedGoal } from "../campaigns/campaign-outcome";
import { Campaign, CampaignStatus } from "../campaigns/entities/campaign.entity";
import { RefundRequest, RefundRequestStatus } from "../finance/entities/refund-request.entity";
import { NotificationType } from "../notifications/entities/notification.entity";
import { NotificationsService } from "../notifications/notifications.service";
import {
  CHARGE_RETRY_DAYS,
  DonationsService,
  PAYMENT_REMINDER_DAYS_LEFT,
  PAYMENT_WINDOW_DAYS,
} from "./donations.service";
import { Donation, DonationStatus } from "./entities/donation.entity";
import { ExclusiveJob, JOB_LEASE } from "../../common/scheduler/exclusive-job.decorator";

/** Số khoản tối đa mỗi loại xử lý mỗi lần chạy, tránh một lần quét quá dài. */
const BATCH_SIZE = 100;
const DAY_MS = 86_400_000;

/** Lý do ghi trên hồ sơ hoàn do hệ thống tạo (khoản đã thu của chiến dịch bị dừng trước khi giải ngân). */
export const AUTO_REFUND_REASON = "Tự động: chiến dịch bị dừng hoặc hủy sau khi đã thu tiền, chưa giải ngân.";

/** Chiến dịch chắc chắn không đạt (không tính `ended`: xét theo số tiền, xem `outcomeOf`). */
const FAILED_STATUSES = [CampaignStatus.FAILED, CampaignStatus.CANCELLED, CampaignStatus.REJECTED];

export type SettlementResult = {
  charged: number;
  chargeFailed: number;
  /** Cam kết trả sau vừa được gửi yêu cầu thanh toán (QR SePay). */
  paymentRequested: number;
  paymentReminded: number;
  /** Quá hạn thanh toán → hủy cam kết. */
  paymentExpired: number;
  released: number;
  /** Khoản chờ thanh toán / trừ thẻ thất bại của chiến dịch bị đình chỉ/hủy sau khi thành công → hủy. */
  voided: number;
  expiredFailures: number;
  refundRequests: number;
};

/**
 * Tất toán gây quỹ "tất cả hoặc không" sau khi chiến dịch chốt kết quả (job
 * `CampaignExpiryService` hoặc admin đổi trạng thái):
 * 1. Đạt mục tiêu → trừ tiền mọi cam kết `pledged`.
 * 2. Không đạt/bị hủy → giải phóng cam kết (không trừ đồng nào).
 * 3. Trừ tiền thất bại quá `CHARGE_RETRY_DAYS` ngày chưa trừ được → hủy cam kết.
 * 4. Khoản đã thu ngay (SePay) của chiến dịch không đạt → tự tạo yêu cầu hoàn cho admin.
 * Mọi bước có điều kiện trên trạng thái nên chạy lại (hoặc chạy chồng) không xử lý trùng.
 */
@Injectable()
export class PledgeSettlementService {
  private readonly logger = new Logger(PledgeSettlementService.name);

  constructor(
    @InjectRepository(Donation)
    private readonly donationRepo: Repository<Donation>,
    @InjectRepository(RefundRequest)
    private readonly refundRepo: Repository<RefundRequest>,
    private readonly donationsService: DonationsService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
  ) {}

  /** Lượt trước chưa xong thì bỏ qua lượt này (chạy 2 phút/lần, tránh hai lượt chồng nhau). */
  private running = false;

  @Cron("0 */2 * * * *")
  @ExclusiveJob("pledge.settlement", JOB_LEASE.EVERY_2_MINUTES)
  async handleSettlement(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const result = await this.settle();
      if (Object.values(result).some((n) => n > 0)) {
        this.logger.log(`Pledge settlement: ${JSON.stringify(result)}`);
      }
    } finally {
      this.running = false;
    }
  }

  async settle(now: Date = new Date()): Promise<SettlementResult> {
    const result: SettlementResult = {
      charged: 0,
      chargeFailed: 0,
      paymentRequested: 0,
      paymentReminded: 0,
      paymentExpired: 0,
      released: 0,
      voided: 0,
      expiredFailures: 0,
      refundRequests: 0,
    };
    await this.settlePledges(result, now);
    await this.voidUnpaidOfStoppedCampaigns(result);
    await this.followUpUnpaid(result, now);
    await this.expireChargeFailures(result, now);
    await this.createAutoRefundRequests(result);
    return result;
  }

  /**
   * Kết quả của chiến dịch đã khép lại. `ended` (admin đóng) xét theo tổng gộp gồm cả cam kết chưa
   * trừ (`endedReachedGoal`) — cùng tiêu chí phần báo cáo tiến độ dùng, nên hai nơi không lệch nhau.
   * `cache` giữ kết quả theo chiến dịch trong một lượt tất toán.
   */
  private async outcomeOf(campaign: Campaign, cache: Map<string, boolean>): Promise<"reached" | "missed" | "open"> {
    if (campaign.status === CampaignStatus.SUCCESS) return "reached";
    if (FAILED_STATUSES.includes(campaign.status)) return "missed";
    if (campaign.status === CampaignStatus.ENDED) {
      let reached = cache.get(campaign.id);
      if (reached === undefined) {
        reached = await endedReachedGoal(campaign, this.donationRepo);
        cache.set(campaign.id, reached);
      }
      return reached ? "reached" : "missed";
    }
    return "open";
  }

  private async settlePledges(result: SettlementResult, now: Date): Promise<void> {
    const pledges = await this.donationRepo.find({
      where: {
        status: DonationStatus.PLEDGED,
        campaign: { status: In([CampaignStatus.SUCCESS, CampaignStatus.ENDED, ...FAILED_STATUSES]) },
      },
      relations: { campaign: true },
      order: { createdAt: "ASC" },
      take: BATCH_SIZE,
    });
    const endedOutcomes = new Map<string, boolean>();
    for (const pledge of pledges) {
      try {
        // Đọc kết quả trước mọi lần tất toán trong lượt (giải phóng cam kết làm tổng gộp giảm).
        const outcome = await this.outcomeOf(pledge.campaign, endedOutcomes);
        if (outcome === "reached") {
          const charged = await this.donationsService.chargePledge(pledge.id, now);
          if (charged.status === DonationStatus.COMPLETED) result.charged += 1;
          else if (charged.status === DonationStatus.CHARGE_FAILED) result.chargeFailed += 1;
          else if (charged.status === DonationStatus.AWAITING_PAYMENT) result.paymentRequested += 1;
        } else if (outcome === "missed") {
          const cancelReason = pledge.campaign.status === CampaignStatus.CANCELLED ? (pledge.campaign.cancelReason ?? "") || null : null;
          const suspended = pledge.campaign.status === CampaignStatus.CANCELLED && pledge.campaign.cancelledBy === "admin";
          if (await this.donationsService.releasePledge(pledge, pledge.campaign.title, cancelReason, suspended)) result.released += 1;
        }
      } catch (error) {
        // Lỗi mạng tới cổng thẻ: để nguyên `pledged`, lần chạy sau thử lại cùng khóa idempotency.
        this.logger.error(`Không tất toán được cam kết ${pledge.id}: ${(error as Error).message}`);
      }
    }
  }

  /**
   * Chiến dịch đã thành công (đang thu tiền cam kết) rồi bị đình chỉ/hủy trước khi giải ngân: khoản còn chờ thanh
   * toán hoặc trừ thẻ thất bại được hủy ngay, không đợi hết hạn thanh toán (người ủng hộ không phải trả nữa).
   */
  private async voidUnpaidOfStoppedCampaigns(result: SettlementResult): Promise<void> {
    const unpaid = await this.donationRepo.find({
      where: {
        status: In([DonationStatus.AWAITING_PAYMENT, DonationStatus.CHARGE_FAILED]),
        campaign: { status: In(FAILED_STATUSES) },
      },
      relations: { campaign: true },
      order: { createdAt: "ASC" },
      take: BATCH_SIZE,
    });
    for (const donation of unpaid) {
      const campaign = donation.campaign;
      const cancelReason = campaign.status === CampaignStatus.CANCELLED ? (campaign.cancelReason ?? "") || null : null;
      const suspended = campaign.status === CampaignStatus.CANCELLED && campaign.cancelledBy === "admin";
      if (await this.donationsService.voidUnpaidPledge(donation, campaign.title, cancelReason, suspended)) result.voided += 1;
    }
  }

  /**
   * Cam kết đang chờ thanh toán: nhắc một lần khi còn `PAYMENT_REMINDER_DAYS_LEFT` ngày,
   * quá `PAYMENT_WINDOW_DAYS` ngày chưa trả thì hủy (bỏ khỏi tiến độ, trả suất quà).
   */
  private async followUpUnpaid(result: SettlementResult, now: Date): Promise<void> {
    const expireBefore = new Date(now.getTime() - PAYMENT_WINDOW_DAYS * DAY_MS);
    const remindBefore = new Date(now.getTime() - (PAYMENT_WINDOW_DAYS - PAYMENT_REMINDER_DAYS_LEFT) * DAY_MS);
    const overdue = await this.donationRepo.find({
      where: { status: DonationStatus.AWAITING_PAYMENT, paymentRequestedAt: LessThan(expireBefore) },
      relations: { campaign: true },
      order: { paymentRequestedAt: "ASC" },
      take: BATCH_SIZE,
    });
    for (const donation of overdue) {
      if (await this.donationsService.expireUnpaid(donation, donation.campaign?.title ?? "")) result.paymentExpired += 1;
    }
    const due = await this.donationRepo.find({
      where: {
        status: DonationStatus.AWAITING_PAYMENT,
        paymentRequestedAt: Between(expireBefore, remindBefore),
        paymentRemindedAt: IsNull(),
      },
      take: BATCH_SIZE,
    });
    for (const donation of due) {
      if (await this.donationsService.remindPayment(donation, now)) result.paymentReminded += 1;
    }
  }

  private async expireChargeFailures(result: SettlementResult, now: Date): Promise<void> {
    const cutoff = new Date(now.getTime() - CHARGE_RETRY_DAYS * DAY_MS);
    const stale = await this.donationRepo.find({
      where: { status: DonationStatus.CHARGE_FAILED, chargeFailedAt: LessThan(cutoff) },
      relations: { campaign: true },
      take: BATCH_SIZE,
    });
    for (const donation of stale) {
      if (await this.donationsService.expireChargeFailure(donation, donation.campaign?.title ?? "")) {
        result.expiredFailures += 1;
      }
    }
  }

  /**
   * HOÀN TIỀN NGOẠI LỆ — trường hợp duy nhất hệ thống tự mở hồ sơ hoàn (xem chính sách ở FinanceService).
   * Với cam kết, chiến dịch không đạt chỉ cần giải phóng (`released`), không có tiền để hoàn. Hồ sơ hoàn chỉ
   * cần khi tiền ĐÃ THU (`completed`) mà chiến dịch bị chuyển sang thất bại/hủy/từ chối trước khi giải ngân,
   * ví dụ admin dừng chiến dịch gian lận. Hệ thống chỉ tạo hồ sơ `pending`, KHÔNG tự hoàn: admin kiểm tra,
   * chuyển khoản trả lại rồi duyệt (hoặc từ chối). Khoản SePay cần tài khoản nhận → báo người ủng hộ bổ sung.
   * Không tạo lại nếu khoản đã từng có hồ sơ (kể cả bị từ chối). `ended` không tự tạo; admin hoàn trực tiếp nếu cần.
   */
  private async createAutoRefundRequests(result: SettlementResult): Promise<void> {
    const candidates = await this.donationRepo
      .createQueryBuilder("d")
      .innerJoinAndSelect("d.campaign", "c")
      .leftJoin(RefundRequest, "r", "r.donation_id = d.id")
      .where("d.status = :status", { status: DonationStatus.COMPLETED })
      .andWhere("c.status IN (:...failed)", { failed: FAILED_STATUSES })
      .andWhere("r.id IS NULL")
      .orderBy("d.created_at", "ASC")
      .take(BATCH_SIZE)
      .getMany();

    for (const donation of candidates) {
      const saved = await this.refundRepo.save(
        this.refundRepo.create({
          donationId: donation.id,
          userId: donation.userId,
          reason: AUTO_REFUND_REASON,
          status: RefundRequestStatus.PENDING,
          bankName: null,
          bankAccountNumber: null,
          bankAccountName: null,
        }),
      );
      result.refundRequests += 1;
      await this.auditService.record({
        action: "refund.auto-request",
        entity: "refund_request",
        entityId: saved.id,
        newValues: { donationId: donation.id, amount: Number(donation.amount), campaignId: donation.campaignId },
      });
      const needsBank = donation.paymentMethod === "sepay";
      await this.notificationsService
        .notify({
          userId: donation.userId,
          type: NotificationType.SYSTEM,
          title: needsBank ? "Bổ sung tài khoản để nhận hoàn tiền" : "Khoản ủng hộ sẽ được hoàn",
          message: needsBank
            ? `Chiến dịch "${donation.campaign.title}" đã dừng trước khi giải ngân. Hệ thống đã tạo hồ sơ hoàn ${Number(donation.amount).toLocaleString("vi-VN")} ₫ cho bạn — vui lòng bổ sung tài khoản ngân hàng nhận hoàn ở biên nhận.`
            : `Chiến dịch "${donation.campaign.title}" đã dừng trước khi giải ngân. Hệ thống đã tạo hồ sơ hoàn ${Number(donation.amount).toLocaleString("vi-VN")} ₫ cho bạn, quản trị viên sẽ xử lý sớm.`,
          link: `/bien-nhan/${donation.id}`,
          relatedId: saved.id,
          email: true,
          emailCategory: "pledge_settlement",
        })
        .catch(() => undefined);
    }
  }
}
