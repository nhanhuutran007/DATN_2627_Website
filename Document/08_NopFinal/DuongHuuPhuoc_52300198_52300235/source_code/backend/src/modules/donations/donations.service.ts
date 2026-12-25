import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, EntityManager, In, IsNull, Not, Raw, Repository } from "typeorm";

import {
  PaymentGateway,
  WEBHOOK_MAX_SKEW_MS,
} from "../../integrations/payment/payment.gateway";
import { frontendBaseUrl } from "../../integrations/email/email.gateway";
import {
  generateTransferCode,
  parseSepayIpn,
  type SepayCheckoutForm,
  SepayGateway,
} from "../../integrations/payment/sepay";
import { AuditService } from "../../common/audit/audit.service";
import { Campaign, CampaignStatus } from "../campaigns/entities/campaign.entity";
import { CampaignFollow } from "../follows/entities/campaign-follow.entity";
import { NotificationType } from "../notifications/entities/notification.entity";
import { type Organization, isOrganizationHalted } from "../organizations/entities/organization.entity";
import { OrganizationModerationService } from "../campaigns/organization-moderation.service";
import { SYSTEM_ACTOR } from "../../common/system-actor";
import { donationGroupText, NotificationsService } from "../notifications/notifications.service";
import { RewardTier } from "../rewards/entities/reward-tier.entity";
import { RewardRecipient } from "./entities/reward-recipient.entity";
import { User, UserRole, UserStatus } from "../users/entities/user.entity";
import { CreateDonationDto, UpdatePledgeDto, WebhookDonationDto, type WebhookStatus } from "./dto/donation.dto";
import { COUNTED_DONATION_STATUSES, Donation, DonationStatus } from "./entities/donation.entity";
import { finalHoursLockApplies, PLEDGE_FINAL_LOCK_HOURS } from "./pledge-limits";
import { computePledgeStanding, OPEN_PLEDGE_STATUSES, standingNotice, type PledgeStanding } from "./pledge-policy";

export type BackerQuality = {
  backers: number;
  /** Người ủng hộ đã từng thanh toán thật ít nhất một lần trên Góp Mầm. */
  verifiedBackers: number;
  verifiedRatio: number | null;
  committedAmount: number;
  paidAmount: number;
  /** Chiến dịch đã tới bước mời thanh toán (đạt mục tiêu). */
  paymentPhase: boolean;
};
export const BACKER_QUALITY_MIN = 3;

/** Kết quả trừ tiền một khoản cam kết (ví demo). */
type ChargeResult = { success: true; transactionId: string } | { success: false; error: string };

/** Hạn thử trừ lại sau khi trừ tiền cam kết thất bại (như Kickstarter: 7 ngày). */
export const CHARGE_RETRY_DAYS = 7;
/**
 * Hạn thanh toán sau khi chiến dịch đạt mục tiêu (như Kickstarter: người ủng hộ có 7 ngày
 * để xử lý thanh toán, quá hạn thì cam kết bị hủy).
 */
export const PAYMENT_WINDOW_DAYS = 7;
/** Nhắc một lần khi còn chừng này ngày. */
export const PAYMENT_REMINDER_DAYS_LEFT = 2;
const DAY_MS = 86_400_000;

/** Hạn chót thanh toán của một cam kết đã được yêu cầu trả. */
export function paymentDeadline(donation: Pick<Donation, "paymentRequestedAt">): Date {
  const requestedAt = donation.paymentRequestedAt ? new Date(donation.paymentRequestedAt) : new Date();
  return new Date(requestedAt.getTime() + PAYMENT_WINDOW_DAYS * DAY_MS);
}

/** Trang thanh toán của một khoản cam kết (link trong thông báo/email). */
function paymentLink(donation: Pick<Donation, "id" | "campaignId">): string {
  return `/du-an/${donation.campaignId}/ung-ho?donation=${donation.id}`;
}

/**
 * Kênh trả sau (QR SePay khi đạt mục tiêu): SePay. Ví demo (dữ liệu cũ) theo mô hình tất cả
 * hoặc không — chỉ cam kết, trừ tiền khi chiến dịch đạt mục tiêu.
 */
export function isPledgeMethod(paymentMethod?: string | null): boolean {
  return paymentMethod !== "sepay";
}

/**
 * Chiến dịch còn nhận/giữ cam kết: đang chạy và chưa tới hạn, hoặc đang tạm dừng. Tạm dừng dừng đồng hồ gây quỹ
 * (hạn được bù khi cho tiếp tục) nên không xét hạn gốc: tạm dừng kéo qua hạn gốc, người ủng hộ vẫn rút/đổi được cam kết.
 */
function campaignOpenForPledges(campaign: Campaign | null, now = new Date()): boolean {
  if (!campaign) return false;
  if (campaign.status === CampaignStatus.PAUSED) return true;
  return campaign.status === CampaignStatus.ACTIVE && new Date(campaign.endDate).getTime() > now.getTime();
}

/** Lỗi trùng khóa unique của MySQL/MariaDB. */
function isDuplicateEntry(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === "ER_DUP_ENTRY";
}

function money(value: number | string): string {
  return `${Number(value).toLocaleString("vi-VN")} ₫`;
}

function vnDate(value: Date | string): string {
  return new Date(value).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
}

export type DonationReceipt = {
  receiptNumber: string;
  donationId: string;
  status: DonationStatus;
  amount: number;
  currency: string;
  paymentMethod: string | null;
  transactionId: string | null;
  completedAt: Date | null;
  donorName: string;
  isAnonymous: boolean;
  campaign: { id: string; title: string };
  rewardTitle: string | null;
  refund: {
    refundedAt: Date | null;
    reference: string | null;
    reason: string | null;
    /** `manual_transfer`: hoàn thủ công qua chuyển khoản (khoản qua SePay). */
    method: string | null;
    proofUrl: string | null;
  } | null;
};

/** Kênh thanh toán đang bật, để frontend chỉ hiện lựa chọn dùng được. */
export type PaymentOptions = {
  /** Cổng SePay (QR chuyển khoản thật); null khi chưa cấu hình merchant. */
  sepay: { env: "sandbox" | "production" } | null;
  /** Ví demo: người ủng hộ tự bấm xác nhận (không có tiền thật). */
  demoWallet: boolean;
};

type PaymentSource =
  | "payment-webhook"
  | "demo-wallet"
  | "sepay-ipn"
  | "sepay-sync"
  /** Tạo cam kết trả sau (SePay khi đạt mục tiêu): ghi nhận `pledged`, chưa thu tiền. */
  | "pledge"
  /** Thanh toán thử cam kết khi chưa cấu hình SePay (chỉ môi trường demo). */
  | "demo-pledge-payment";

/** Kết quả đối soát một đơn với SePay. */
export type SepaySyncResult = {
  donation: Donation;
  /** Trạng thái đơn phía SePay; null nếu không cần hỏi hoặc SePay không có đơn. */
  sepayStatus: string | null;
  /** true khi lần đối soát này ghi nhận thanh toán. */
  applied: boolean;
};

/** Đơn có thể đã thu tiền mà hệ thống chưa biết (IPN lỡ) — đáng hỏi lại SePay. */
const SYNCABLE_STATUSES = [
  DonationStatus.PENDING,
  DonationStatus.AWAITING_PAYMENT,
  DonationStatus.EXPIRED,
  DonationStatus.CANCELLED,
];

/** Phản hồi cho SePay: luôn 200 khi đã xác thực để SePay không gửi lại vô ích. */
export type SepayIpnResult = { success: true; applied: boolean };

const STATUS_FROM_GATEWAY: Record<WebhookStatus, DonationStatus> = {
  completed: DonationStatus.COMPLETED,
  failed: DonationStatus.FAILED,
  cancelled: DonationStatus.CANCELLED,
  expired: DonationStatus.EXPIRED,
};

/**
 * Trạng thái được phép chuyển sang khi nhận kết quả thanh toán. Thanh toán
 * thành công đến muộn (sau khi đơn đã hết hạn/bị hủy phía hệ thống) vẫn được
 * ghi nhận vì tiền đã thực sự chuyển — bỏ qua sẽ làm lệch đối soát; admin có
 * thể hoàn tiền nếu cần. Các kết quả không thu tiền chỉ áp dụng cho đơn `pending`.
 */
function transitionSources(next: DonationStatus): DonationStatus[] {
  if (next === DonationStatus.COMPLETED) {
    return [DonationStatus.PENDING, DonationStatus.AWAITING_PAYMENT, DonationStatus.EXPIRED, DonationStatus.CANCELLED];
  }
  // Ghi nhận cam kết ngay sau khi đơn quá hạn chờ vẫn nhận; đơn người dùng đã hủy thì không.
  if (next === DonationStatus.PLEDGED) {
    return [DonationStatus.PENDING, DonationStatus.EXPIRED];
  }
  return [DonationStatus.PENDING];
}

/** "completed" từ cổng/ví nghĩa là đã thu tiền (SePay) hoặc đã lưu phương thức (cam kết). */
function nextStatusFor(status: WebhookStatus, paymentMethod?: string | null): DonationStatus {
  if (status === "completed" && isPledgeMethod(paymentMethod)) {
    return DonationStatus.PLEDGED;
  }
  return STATUS_FROM_GATEWAY[status];
}

@Injectable()
export class DonationsService {
  constructor(
    @InjectRepository(Donation)
    private readonly donationRepo: Repository<Donation>,
    @InjectRepository(Campaign)
    private readonly campaignRepo: Repository<Campaign>,
    private readonly dataSource: DataSource,
    @Inject("PaymentGateway") private readonly paymentGateway: PaymentGateway,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    @Optional()
    @Inject("SepayGateway")
    private readonly sepay: SepayGateway | null = null,
    @Optional()
    // Kiểu `X | null` làm metadata thành Object: phải chỉ rõ token, nếu không Nest âm thầm inject null.
    @Inject(OrganizationModerationService)
    private readonly organizationModeration: OrganizationModerationService | null = null,
  ) {}

  /**
   * Ví demo chỉ dùng khi chưa nhận tiền thật: SePay chạy production thì tắt hẳn để
   * không ai tự "xác nhận" khoản ủng hộ không có tiền làm sai số liệu quỹ.
   */
  private demoWalletEnabled(): boolean {
    return this.paymentGateway.mode === "demo" && this.sepay?.env !== "production";
  }

  paymentOptions(): PaymentOptions {
    // Mô hình trả sau: chỉ còn cam kết + QR SePay khi đạt mục tiêu.
    return {
      sepay: this.sepay ? { env: this.sepay.env } : null,
      // Chưa cấu hình SePay ở môi trường demo: cho "thanh toán thử" cam kết đang chờ trả.
      demoWallet: !this.sepay && this.demoWalletEnabled(),
    };
  }

  private chargeRetryDeadline(donation: Donation): Date {
    const failedAt = donation.chargeFailedAt ? new Date(donation.chargeFailedAt) : new Date();
    return new Date(failedAt.getTime() + CHARGE_RETRY_DAYS * DAY_MS);
  }

  /**
   * Trừ tiền một khoản cam kết (chiến dịch đã đạt mục tiêu). Gọi bởi job tất toán hoặc khi
   * người ủng hộ bấm "Thử trừ lại". Cam kết SePay chuyển sang chờ quét QR. Số liệu chiến dịch
   * không đổi (cam kết đã được tính); chỉ trạng thái chuyển `completed` hoặc `charge_failed`.
   */
  async chargePledge(donationId: string, now = new Date(), actorId?: string): Promise<Donation> {
    const donation = await this.donationRepo.findOne({ where: { id: donationId } });
    if (!donation) {
      throw new NotFoundException("Donation not found");
    }
    const from = donation.status;
    if (from !== DonationStatus.PLEDGED && from !== DonationStatus.CHARGE_FAILED) {
      return donation;
    }
    if (donation.paymentMethod === "sepay") {
      return from === DonationStatus.PLEDGED ? this.requestPayment(donation, now) : donation;
    }
    // Cam kết ví demo (dữ liệu cũ): trừ qua cổng demo. Cập nhật có điều kiện theo trạng thái
    // nên job chạy chồng không trừ hai lần.
    const tx = await this.paymentGateway.createTransaction({
      amount: Number(donation.amount),
      currency: donation.currency ?? "VND",
      metadata: { donationId: donation.id, pledgeCharge: true },
    });
    const result: ChargeResult = tx.success ? { success: true, transactionId: tx.transactionId } : { success: false, error: "Ví demo từ chối" };

    if (result.success) {
      const updated = await this.donationRepo.update(
        { id: donation.id, status: from },
        {
          status: DonationStatus.COMPLETED,
          transactionId: result.transactionId,
          completedAt: now,
          lastChargeError: null,
        },
      );
      if (!updated.affected) {
        return (await this.donationRepo.findOne({ where: { id: donation.id } })) ?? donation;
      }
      const charged = { ...donation, status: DonationStatus.COMPLETED, transactionId: result.transactionId, completedAt: now, lastChargeError: null } as Donation;
      await this.auditService.record({
        userId: actorId,
        action: "donation.pledge.charged",
        entity: "donation",
        entityId: donation.id,
        oldValues: { status: from },
        newValues: { status: DonationStatus.COMPLETED, amount: Number(donation.amount), campaignId: donation.campaignId, transactionId: result.transactionId },
      });
      await this.notifyPledgeCharged(charged).catch(() => undefined);
      return charged;
    }

    const chargeFailedAt = donation.chargeFailedAt ?? now;
    const lastChargeError = result.error.slice(0, 255);
    const updated = await this.donationRepo.update(
      { id: donation.id, status: from },
      { status: DonationStatus.CHARGE_FAILED, chargeFailedAt, lastChargeError },
    );
    if (!updated.affected) {
      return (await this.donationRepo.findOne({ where: { id: donation.id } })) ?? donation;
    }
    const failed = { ...donation, status: DonationStatus.CHARGE_FAILED, chargeFailedAt, lastChargeError } as Donation;
    await this.auditService.record({
      userId: actorId,
      action: "donation.pledge.charge-failed",
      entity: "donation",
      entityId: donation.id,
      oldValues: { status: from },
      newValues: { status: DonationStatus.CHARGE_FAILED, error: lastChargeError },
    });
    await this.notifyChargeFailed(failed).catch(() => undefined);
    return failed;
  }

  /**
   * Chiến dịch đạt mục tiêu: hệ thống không giữ tiền nên không tự trừ được — chuyển cam kết
   * sang `awaiting_payment` và gửi thông báo + email mời người ủng hộ quét QR SePay trong
   * `PAYMENT_WINDOW_DAYS` ngày. Khoản vẫn được tính vào tiến độ cho tới khi trả hoặc quá hạn.
   */
  private async requestPayment(donation: Donation, now: Date): Promise<Donation> {
    const updated = await this.donationRepo.update(
      { id: donation.id, status: DonationStatus.PLEDGED },
      { status: DonationStatus.AWAITING_PAYMENT, paymentRequestedAt: now },
    );
    if (!updated.affected) {
      return (await this.donationRepo.findOne({ where: { id: donation.id } })) ?? donation;
    }
    const awaiting = { ...donation, status: DonationStatus.AWAITING_PAYMENT, paymentRequestedAt: now } as Donation;
    const deadline = paymentDeadline(awaiting);
    await this.auditService.record({
      action: "donation.pledge.payment-requested",
      entity: "donation",
      entityId: donation.id,
      oldValues: { status: DonationStatus.PLEDGED },
      newValues: { status: DonationStatus.AWAITING_PAYMENT, amount: Number(donation.amount), campaignId: donation.campaignId, deadline },
    });
    const campaign = await this.campaignRepo.findOne({ where: { id: donation.campaignId } });
    await this.notificationsService
      .notify({
        userId: donation.userId,
        type: NotificationType.SYSTEM,
        title: "Dự án đã đạt mục tiêu — mời bạn thanh toán",
        message: `Chiến dịch "${campaign?.title ?? ""}" đã đạt mục tiêu! Vui lòng thanh toán khoản cam kết ${money(donation.amount)} bằng QR SePay trước ${vnDate(deadline)}. Quá hạn, cam kết sẽ tự hủy.`,
        link: paymentLink(donation),
        relatedId: donation.id,
        email: true,
        emailCategory: "pledge_settlement",
      })
      .catch(() => undefined);
    return awaiting;
  }

  /** Nhắc một lần khi sắp hết hạn thanh toán. */
  async remindPayment(donation: Donation, now = new Date()): Promise<boolean> {
    const updated = await this.donationRepo.update(
      { id: donation.id, status: DonationStatus.AWAITING_PAYMENT, paymentRemindedAt: IsNull() },
      { paymentRemindedAt: now },
    );
    if (!updated.affected) return false;
    const campaign = await this.campaignRepo.findOne({ where: { id: donation.campaignId } });
    await this.notificationsService
      .notify({
        userId: donation.userId,
        type: NotificationType.SYSTEM,
        title: "Sắp hết hạn thanh toán cam kết",
        message: `Khoản cam kết ${money(donation.amount)} cho "${campaign?.title ?? ""}" cần thanh toán trước ${vnDate(paymentDeadline(donation))}, nếu không sẽ tự hủy.`,
        link: paymentLink(donation),
        relatedId: donation.id,
        email: true,
        emailCategory: "pledge_settlement",
      })
      .catch(() => undefined);
    return true;
  }

  /** Quá hạn thanh toán: hủy cam kết, bỏ khỏi tiến độ chiến dịch và trả suất quà. */
  async expireUnpaid(donation: Donation, campaignTitle: string): Promise<boolean> {
    const expired = await this.uncountPledge(donation, DonationStatus.AWAITING_PAYMENT, DonationStatus.EXPIRED);
    if (!expired) return false;
    await this.auditService.record({
      action: "donation.pledge.payment-expired",
      entity: "donation",
      entityId: donation.id,
      oldValues: { status: DonationStatus.AWAITING_PAYMENT },
      newValues: { status: DonationStatus.EXPIRED, amount: Number(donation.amount), campaignId: donation.campaignId, windowDays: PAYMENT_WINDOW_DAYS },
    });
    // Báo luôn hậu quả của lần bỏ này (nhắc / giới hạn / khóa tài khoản).
    const { owner, standing } = await this.standingAfterAbandon(donation.userId);
    const notice = standing ? standingNotice(standing) : "";
    await this.notificationsService
      .notify({
        userId: donation.userId,
        type: NotificationType.SYSTEM,
        title: "Khoản cam kết đã bị hủy",
        message: `Khoản cam kết ${money(donation.amount)} cho "${campaignTitle}" chưa được thanh toán sau ${PAYMENT_WINDOW_DAYS} ngày nên đã tự hủy. Bạn không bị trừ tiền.${notice}`,
        link: `/du-an/${donation.campaignId}`,
        relatedId: donation.id,
        email: true,
        emailCategory: "pledge_settlement",
      })
      .catch(() => undefined);
    // Gửi email trước rồi mới khóa (để người dùng biết lý do).
    if (owner && standing?.tier === "blocked") {
      await this.lockForAbandonedPledges(owner, standing.abandoned).catch(() => undefined);
    }
    return true;
  }

  /**
   * Bỏ cam kết tới ngưỡng: khóa tài khoản (thu hồi mọi phiên) và hủy các cam kết còn mở để
   * tiến độ các dự án không còn bị phồng bởi những khoản sẽ không được trả.
   * Admin mở khóa thì số lần bỏ được tính lại từ đầu.
   */
  private async lockForAbandonedPledges(owner: User, abandoned: number): Promise<void> {
    if (owner.role === UserRole.ADMIN || owner.status === UserStatus.BANNED) return;
    const locked = await this.dataSource
      .getRepository(User)
      .update({ id: owner.id, status: Not(UserStatus.BANNED) }, { status: UserStatus.BANNED, sessionsRevokedAt: new Date() });
    if (!locked.affected) return;
    const open = await this.donationRepo.find({ where: { userId: owner.id, status: In(OPEN_PLEDGE_STATUSES) } });
    let cancelled = 0;
    for (const pledge of open) {
      if (await this.uncountPledge(pledge, pledge.status, DonationStatus.CANCELLED)) cancelled += 1;
    }
    // Như khi admin khóa tay: tạm ngưng tổ chức người này đại diện và tạm dừng dự án đang gây quỹ của họ
    // (người tạo không đăng nhập được thì không quản lý, báo cáo được). Lỗi ở đây không hoàn tác việc khóa.
    const cascade = this.organizationModeration
      ? await this.organizationModeration
          .cascadeUserBan(owner.id, SYSTEM_ACTOR, `Tài khoản bị khóa tự động vì bỏ ${abandoned} cam kết không thanh toán.`)
          .catch(() => null)
      : null;
    await this.auditService.record({
      action: "user.pledge.banned",
      entity: "user",
      entityId: owner.id,
      oldValues: { status: owner.status },
      newValues: {
        status: UserStatus.BANNED,
        abandoned,
        cancelledPledges: cancelled,
        ...(cascade?.suspendedOrganizations ? { suspendedOrganizations: cascade.suspendedOrganizations } : {}),
        ...(cascade?.pausedCampaigns ? { pausedCampaigns: cascade.pausedCampaigns } : {}),
      },
    });
  }

  /** Người ủng hộ thử trừ lại khoản cam kết thất bại (vd. đã nạp thêm tiền vào thẻ). */
  async retryCharge(donationId: string, user: User, now = new Date()): Promise<Donation> {
    const donation = await this.donationRepo.findOne({ where: { id: donationId } });
    if (!donation || donation.userId !== user.id) {
      throw new NotFoundException("Donation not found");
    }
    if (donation.status !== DonationStatus.CHARGE_FAILED) {
      throw new ConflictException("Chỉ thử lại được khoản cam kết trừ tiền thất bại.");
    }
    if (now.getTime() > this.chargeRetryDeadline(donation).getTime()) {
      throw new ConflictException("Đã quá hạn cập nhật thanh toán cho khoản cam kết này.");
    }
    return this.chargePledge(donation.id, now, user.id);
  }

  /**
   * Chiến dịch không đạt mục tiêu/bị hủy: giải phóng cam kết, không trừ tiền. `cancelReason` có
   * giá trị khi chiến dịch bị hủy (lời nhắn nói rõ "đã bị hủy" kèm lý do thay vì "không đạt mục tiêu");
   * `suspended` = Góp Mầm đình chỉ do vi phạm, không phải chủ dự án tự hủy.
   */
  async releasePledge(
    donation: Donation,
    campaignTitle: string,
    cancelReason?: string | null,
    suspended = false,
  ): Promise<boolean> {
    const released = await this.uncountPledge(donation, DonationStatus.PLEDGED, DonationStatus.RELEASED);
    if (!released) return false;
    await this.auditService.record({
      action: "donation.pledge.released",
      entity: "donation",
      entityId: donation.id,
      oldValues: { status: DonationStatus.PLEDGED },
      newValues: { status: DonationStatus.RELEASED, amount: Number(donation.amount), campaignId: donation.campaignId },
    });
    await this.notificationsService
      .notify({
        userId: donation.userId,
        type: NotificationType.CAMPAIGN_ENDED,
        title: suspended ? "Dự án bạn ủng hộ đã bị đình chỉ" : cancelReason ? "Dự án bạn ủng hộ đã bị hủy" : "Bạn không bị trừ tiền",
        message: suspended
          ? `Góp Mầm đã đình chỉ chiến dịch "${campaignTitle}"${cancelReason ? ` (lý do: ${cancelReason})` : ""} nên khoản cam kết ${money(donation.amount)} của bạn đã được hủy. Không có khoản tiền nào bị trừ.`
          : cancelReason
          ? `Chủ dự án đã hủy chiến dịch "${campaignTitle}" (lý do: ${cancelReason}) nên khoản cam kết ${money(donation.amount)} của bạn đã được hủy. Không có khoản tiền nào bị trừ.`
          : `Chiến dịch "${campaignTitle}" không đạt mục tiêu nên khoản cam kết ${money(donation.amount)} của bạn đã được hủy. Không có khoản tiền nào bị trừ.`,
        link: `/du-an/${donation.campaignId}`,
        relatedId: donation.id,
        email: true,
        emailCategory: "pledge_settlement",
      })
      .catch(() => undefined);
    return true;
  }

  /**
   * Chiến dịch đã thành công rồi bị đình chỉ/hủy trong lúc đang thu tiền: khoản đang chờ thanh toán chuyển sang
   * `cancelled` (vẫn nhận nếu tiền tới muộn, khi đó hệ thống tự mở hồ sơ hoàn), khoản trừ thẻ thất bại sang `failed`.
   * Không tính là bỏ cam kết. Báo người ủng hộ không cần thanh toán nữa.
   */
  async voidUnpaidPledge(
    donation: Donation,
    campaignTitle: string,
    cancelReason?: string | null,
    suspended = false,
  ): Promise<boolean> {
    const from = donation.status;
    if (from !== DonationStatus.AWAITING_PAYMENT && from !== DonationStatus.CHARGE_FAILED) return false;
    const to = from === DonationStatus.AWAITING_PAYMENT ? DonationStatus.CANCELLED : DonationStatus.FAILED;
    if (!(await this.uncountPledge(donation, from, to))) return false;
    await this.auditService.record({
      action: "donation.pledge.void-stopped",
      entity: "donation",
      entityId: donation.id,
      oldValues: { status: from },
      newValues: { status: to, amount: Number(donation.amount), campaignId: donation.campaignId },
    });
    const amount = money(donation.amount);
    const tail = `nên khoản cam kết ${amount} của bạn đã được hủy, bạn không cần thanh toán nữa. Nếu đã chuyển khoản, bạn sẽ được hoàn tiền.`;
    await this.notificationsService
      .notify({
        userId: donation.userId,
        type: NotificationType.CAMPAIGN_ENDED,
        title: suspended ? "Dự án bạn ủng hộ đã bị đình chỉ" : "Dự án bạn ủng hộ đã bị hủy",
        message: suspended
          ? `Góp Mầm đã đình chỉ chiến dịch "${campaignTitle}" (lý do: ${cancelReason ?? "vi phạm quy tắc"}) ${tail}`
          : `Chiến dịch "${campaignTitle}" đã bị hủy ${tail}`,
        link: `/du-an/${donation.campaignId}`,
        relatedId: donation.id,
        email: true,
        emailCategory: "pledge_settlement",
      })
      .catch(() => undefined);
    return true;
  }

  /** Quá hạn thử lại: bỏ khoản cam kết, trừ khỏi số liệu chiến dịch, trả suất quà. */
  async expireChargeFailure(donation: Donation, campaignTitle: string): Promise<boolean> {
    const expired = await this.uncountPledge(donation, DonationStatus.CHARGE_FAILED, DonationStatus.FAILED);
    if (!expired) return false;
    await this.auditService.record({
      action: "donation.pledge.charge-expired",
      entity: "donation",
      entityId: donation.id,
      oldValues: { status: DonationStatus.CHARGE_FAILED },
      newValues: { status: DonationStatus.FAILED, amount: Number(donation.amount), campaignId: donation.campaignId, retryDays: CHARGE_RETRY_DAYS },
    });
    await this.notificationsService
      .notify({
        userId: donation.userId,
        type: NotificationType.SYSTEM,
        title: "Khoản cam kết đã bị hủy",
        message: `Không trừ được tiền cho khoản cam kết ${money(donation.amount)} của chiến dịch "${campaignTitle}" sau ${CHARGE_RETRY_DAYS} ngày nên khoản này đã bị hủy. Bạn không bị trừ tiền.`,
        link: `/du-an/${donation.campaignId}`,
        relatedId: donation.id,
        email: true,
        emailCategory: "pledge_settlement",
      })
      .catch(() => undefined);
    return true;
  }

  /**
   * Bỏ một khoản đang được tính (cam kết) khỏi số liệu chiến dịch trong một transaction:
   * đổi trạng thái có điều kiện, trừ `currentAmount`/`backerCount`, trả lại suất quà.
   */
  private async uncountPledge(
    donation: Donation,
    from: DonationStatus,
    to: DonationStatus,
    manager?: EntityManager,
  ): Promise<boolean> {
    const run = async (m: EntityManager) => {
      const result = await m.update(Donation, { id: donation.id, status: from }, { status: to });
      if (!result.affected) return false;
      await m
        .createQueryBuilder()
        .update(Campaign)
        .set({
          currentAmount: () => "GREATEST(current_amount - :amount, 0)",
          backerCount: () => "GREATEST(backer_count - 1, 0)",
        })
        .where("id = :id", { id: donation.campaignId })
        .setParameter("amount", Number(donation.amount))
        .execute();
      if (donation.rewardTierId) {
        await m
          .createQueryBuilder()
          .update(RewardTier)
          .set({ claimedCount: () => "claimed_count - 1" })
          .where("id = :id", { id: donation.rewardTierId })
          .andWhere("claimed_count > 0")
          .execute();
      }
      return true;
    };
    return manager ? run(manager) : this.dataSource.transaction(run);
  }

  /**
   * Form thanh toán SePay cho đơn `pending` của chính người ủng hộ. `order_invoice_number`
   * là `transferCode` của đơn để IPN tìm lại đúng đơn. URL trả về chỉ để hiển thị.
   */
  async createSepayCheckout(donationId: string, user: User): Promise<SepayCheckoutForm> {
    if (!this.sepay) {
      throw new NotFoundException("Cổng SePay chưa được cấu hình");
    }
    const donation = await this.donationRepo.findOne({ where: { id: donationId } });
    if (!donation || donation.userId !== user.id) {
      throw new NotFoundException("Donation not found");
    }
    if (donation.status !== DonationStatus.PENDING && donation.status !== DonationStatus.AWAITING_PAYMENT) {
      throw new ConflictException(
        donation.status === DonationStatus.PLEDGED
          ? "Dự án chưa đạt mục tiêu nên chưa cần thanh toán. Bạn sẽ nhận thông báo khi tới lúc trả."
          : "Giao dịch không còn chờ thanh toán.",
      );
    }
    if (donation.status === DonationStatus.AWAITING_PAYMENT && Date.now() > paymentDeadline(donation).getTime()) {
      throw new ConflictException("Đã quá hạn thanh toán cho khoản cam kết này.");
    }
    if (donation.paymentMethod !== "sepay" || !donation.transferCode) {
      throw new ConflictException("Giao dịch này không thanh toán qua SePay");
    }
    const returnUrl = (result: string) =>
      `${frontendBaseUrl()}/du-an/${encodeURIComponent(donation.campaignId)}/ung-ho?donation=${donation.id}&payment=${result}`;
    return this.sepay.buildCheckout({
      invoiceNumber: donation.transferCode,
      amount: Math.round(Number(donation.amount)),
      description: `Ung ho Gop Mam ${donation.transferCode}`,
      successUrl: returnUrl("success"),
      errorUrl: returnUrl("error"),
      cancelUrl: returnUrl("cancel"),
    });
  }

  /**
   * Đối soát với API tra cứu của SePay khi IPN không tới: nguồn sự thật là SePay
   * (gọi từ server bằng secret key), không phải trình duyệt. Người ủng hộ đối soát
   * được đơn của mình (màn hình chờ tự gọi), admin đối soát được mọi đơn.
   */
  async syncSepayDonation(donationId: string, user: User): Promise<SepaySyncResult> {
    if (!this.sepay) {
      throw new NotFoundException("Cổng SePay chưa được cấu hình");
    }
    const donation = await this.donationRepo.findOne({ where: { id: donationId } });
    if (!donation || (donation.userId !== user.id && user.role !== UserRole.ADMIN)) {
      throw new NotFoundException("Donation not found");
    }
    if (donation.paymentMethod !== "sepay" || !donation.transferCode) {
      throw new ConflictException("Giao dịch này không thanh toán qua SePay");
    }
    if (!SYNCABLE_STATUSES.includes(donation.status)) {
      return { donation, sepayStatus: null, applied: false };
    }

    let order;
    try {
      order = await this.sepay.fetchOrder(donation.transferCode);
    } catch {
      throw new ServiceUnavailableException("Không kết nối được SePay. Vui lòng thử lại sau.");
    }
    if (!order) {
      return { donation, sepayStatus: null, applied: false };
    }
    const paid = order.orderStatus === "CAPTURED";
    const amountMatches = order.currency === "VND" && Math.round(order.amount) === Math.round(Number(donation.amount));
    if (!paid) {
      return { donation, sepayStatus: order.orderStatus, applied: false };
    }
    if (!amountMatches) {
      await this.auditService.record({
        userId: user.id,
        action: "donation.sepay.amount-mismatch",
        entity: "donation",
        entityId: donation.id,
        newValues: { source: "sepay-sync", amount: order.amount, currency: order.currency, expectedAmount: Number(donation.amount), orderId: order.orderId },
      });
      return { donation, sepayStatus: order.orderStatus, applied: false };
    }
    const result = await this.applyPaymentResult(
      {
        donationId: donation.id,
        status: "completed",
        transactionId: `SEPAY-${order.orderId}`.slice(0, 255),
        timestamp: Date.now(),
      },
      "sepay-sync",
      user.id,
    );
    return { donation: result, sepayStatus: order.orderStatus, applied: result.status === DonationStatus.COMPLETED };
  }

  /**
   * IPN của SePay. Xác thực `X-Secret-Key` TRƯỚC mọi truy vấn; chỉ `ORDER_PAID` +
   * `CAPTURED` với đúng số tiền/tiền tệ mới được ghi nhận. Sai lệch (số tiền khác,
   * hủy giao dịch đã thu) chỉ ghi audit để admin xử lý — không tự đổi số liệu quỹ.
   */
  async handleSepayIpn(body: unknown, secretKey: string | undefined): Promise<SepayIpnResult> {
    if (!this.sepay || !this.sepay.verifyIpnSecret(secretKey)) {
      await this.auditService.record({
        action: "donation.sepay.rejected",
        entity: "donation",
        newValues: { reason: this.sepay ? "invalid-secret" : "sepay-disabled" },
      });
      throw new UnauthorizedException("Invalid IPN secret");
    }
    const ipn = parseSepayIpn(body);
    if (!ipn) {
      throw new BadRequestException("Invalid IPN payload");
    }
    const donation = await this.donationRepo.findOne({ where: { transferCode: ipn.invoiceNumber } });
    if (!donation) {
      await this.auditService.record({
        action: "donation.sepay.unmatched",
        entity: "donation",
        newValues: { invoiceNumber: ipn.invoiceNumber, amount: ipn.amount, transactionId: ipn.transactionId },
      });
      return { success: true, applied: false };
    }
    const paid = ipn.notificationType === "ORDER_PAID" && ipn.orderStatus === "CAPTURED";
    const amountMatches = ipn.currency === "VND" && Math.round(ipn.amount) === Math.round(Number(donation.amount));
    if (!paid || !amountMatches) {
      await this.auditService.record({
        action: paid ? "donation.sepay.amount-mismatch" : "donation.sepay.ignored",
        entity: "donation",
        entityId: donation.id,
        newValues: {
          notificationType: ipn.notificationType,
          orderStatus: ipn.orderStatus,
          amount: ipn.amount,
          currency: ipn.currency,
          expectedAmount: Number(donation.amount),
          transactionId: ipn.transactionId,
        },
      });
      return { success: true, applied: false };
    }
    const result = await this.applyPaymentResult(
      {
        donationId: donation.id,
        status: "completed",
        transactionId: `SEPAY-${ipn.transactionId}`.slice(0, 255),
        timestamp: Date.now(),
      },
      "sepay-ipn",
    );
    return { success: true, applied: result.status === DonationStatus.COMPLETED };
  }

  /**
   * Khoản đã tạo bằng khóa idempotency này (gửi lại cùng yêu cầu). Khóa là duy nhất toàn bảng nên
   * khóa trùng của người khác bị từ chối thay vì trả về khoản ủng hộ của họ.
   */
  private async findByIdempotencyKey(idempotencyKey: string, user: User): Promise<Donation | null> {
    const existing = await this.donationRepo.findOne({ where: { idempotencyKey } });
    if (existing && existing.userId !== user.id) {
      throw new ConflictException("Mã giao dịch không hợp lệ. Vui lòng tải lại trang rồi thử lại.");
    }
    return existing;
  }

  async create(dto: CreateDonationDto, user: User): Promise<Donation> {
    const existing = await this.findByIdempotencyKey(dto.idempotencyKey, user);
    if (existing) {
      return existing;
    }

    const campaign = await this.campaignRepo.findOne({
      where: { id: dto.campaignId },
      relations: { organization: true },
    });
    if (!campaign) {
      throw new NotFoundException("Campaign not found");
    }
    if (campaign.status !== CampaignStatus.ACTIVE) {
      throw new ConflictException("Campaign is not accepting donations");
    }
    // Tổ chức thụ hưởng bị admin tạm ngưng: dừng nhận khoản mới cho tới khi tổ chức được xác minh lại.
    if (campaign.organizationId && isOrganizationHalted((campaign.organization as Organization | null | undefined)?.status)) {
      throw new ConflictException("Tổ chức thụ hưởng đang bị tạm ngưng nên dự án tạm dừng nhận ủng hộ.");
    }

    const endDate = new Date(campaign.endDate);
    if (endDate.getTime() <= Date.now()) {
      throw new ConflictException("Campaign has ended");
    }
    // Như Kickstarter: người tạo (và người đại diện phát hành dự án của tổ chức) không tự ủng hộ dự án của mình
    // — cam kết không giữ tiền trước nên tự cam kết sẽ làm phồng tiến độ.
    const representativeId = (campaign.organization as Organization | null | undefined)?.representativeId ?? null;
    if (campaign.ownerId === user.id || representativeId === user.id) {
      throw new ForbiddenException("Bạn không thể tự cam kết ủng hộ dự án do mình tạo hoặc phát hành.");
    }

    let rewardNeedsShipping = false;
    if (dto.rewardTierId) {
      const tier = await this.assertRewardTierAvailable(dto.rewardTierId, campaign.id, dto.amount);
      rewardNeedsShipping = tier.requiresShipping ?? true;
      if (rewardNeedsShipping && !dto.rewardRecipient) {
        throw new BadRequestException("Vui lòng nhập họ tên, số điện thoại và địa chỉ người nhận quà.");
      }
    }

    // Mô hình trả sau: chỉ tạo cam kết, không thu tiền. Đạt mục tiêu mới yêu cầu quét QR SePay.
    const paymentMethod = dto.paymentMethod ?? "sepay";
    if (paymentMethod !== "sepay") {
      throw new BadRequestException("Chỉ hỗ trợ cam kết ủng hộ, thanh toán qua SePay khi dự án đạt mục tiêu.");
    }
    return this.withPledgeLock(user.id, () => this.recordPledge(dto, user, paymentMethod, rewardNeedsShipping));
  }

  /**
   * Chạy `fn` trong khóa riêng của người dùng (`GET_LOCK` của MySQL/MariaDB): hai yêu cầu cam kết song
   * song của cùng một người không cùng vượt qua kiểm tra "mỗi dự án một cam kết" / số cam kết tối đa.
   * Nguồn dữ liệu không mở được kết nối riêng (mock trong test) thì chạy thẳng.
   */
  private async withPledgeLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    if (typeof this.dataSource.createQueryRunner !== "function") return fn();
    const runner = this.dataSource.createQueryRunner();
    const lockName = `gopmam:pledge:${userId}`;
    await runner.connect();
    try {
      const [row] = (await runner.query("SELECT GET_LOCK(?, 10) AS acquired", [lockName])) as Array<{ acquired: number | string | null }>;
      if (Number(row?.acquired) !== 1) {
        throw new ServiceUnavailableException("Hệ thống đang bận xử lý cam kết trước của bạn. Vui lòng thử lại.");
      }
      try {
        return await fn();
      } finally {
        await runner.query("SELECT RELEASE_LOCK(?)", [lockName]).catch(() => undefined);
      }
    } finally {
      await runner.release();
    }
  }

  /** Kiểm tra quyền cam kết rồi ghi cam kết (gọi trong `withPledgeLock`). */
  private async recordPledge(
    dto: CreateDonationDto,
    user: User,
    paymentMethod: string,
    rewardNeedsShipping: boolean,
  ): Promise<Donation> {
    await this.assertCanPledge(user, dto.campaignId);
    const donation = this.donationRepo.create({
      userId: user.id,
      campaignId: dto.campaignId,
      amount: dto.amount,
      currency: "VND",
      status: DonationStatus.PENDING,
      paymentMethod,
      // Mã nội dung chuyển khoản dùng làm `order_invoice_number` khi người ủng hộ trả qua SePay.
      transferCode: generateTransferCode(),
      idempotencyKey: dto.idempotencyKey,
      // Lời động viên hiển thị công khai: bỏ khoảng trắng thừa, chuỗi rỗng coi như không có.
      message: dto.message?.trim() || undefined,
      isAnonymous: dto.isAnonymous ?? true,
      rewardTierId: dto.rewardTierId ?? null,
      refSource: dto.refSource ?? null,
    });

    let saved: Donation;
    try {
      saved = await this.donationRepo.save(donation);
    } catch (error) {
      // Hai yêu cầu cùng khóa idempotency gửi đồng thời: bên thua trả lại bản ghi bên thắng đã tạo.
      if (!isDuplicateEntry(error)) throw error;
      const winner = await this.findByIdempotencyKey(dto.idempotencyKey, user);
      if (!winner) throw error;
      return winner;
    }
    // Quà không cần giao (quà số, ghi danh…): không lưu địa chỉ dù trình duyệt có gửi.
    if (dto.rewardTierId && dto.rewardRecipient && rewardNeedsShipping) {
      await this.dataSource.getRepository(RewardRecipient).save({
        donationId: saved.id,
        recipientName: dto.rewardRecipient.name.trim(),
        phone: dto.rewardRecipient.phone.trim(),
        address: dto.rewardRecipient.address.trim(),
      });
    }
    // Ghi nhận cam kết ngay (không có bước thanh toán): tính vào tiến độ, giữ suất quà.
    return this.applyPaymentResult(
      { donationId: saved.id, status: "completed", timestamp: Date.now() },
      "pledge",
      user.id,
    );
  }

  /**
   * Admin hủy cam kết chưa trả của các tài khoản nghi là clone ở một chiến dịch: trừ khỏi tiến độ,
   * trả suất quà. Khoản đã thanh toán không đụng tới (hoàn tiền đi theo luồng hoàn tiền).
   */
  async voidSuspectPledges(campaignId: string, userIds: string[], admin: Pick<User, "id">, reason: string): Promise<{ cancelled: number; amount: number }> {
    if (userIds.length === 0) return { cancelled: 0, amount: 0 };
    const open = await this.donationRepo.find({
      where: { campaignId, userId: In(userIds), status: In([DonationStatus.PLEDGED, DonationStatus.AWAITING_PAYMENT, DonationStatus.CHARGE_FAILED]) },
    });
    let cancelled = 0;
    let amount = 0;
    for (const pledge of open) {
      if (!(await this.uncountPledge(pledge, pledge.status, DonationStatus.CANCELLED))) continue;
      cancelled += 1;
      amount += Number(pledge.amount);
      await this.auditService.record({
        userId: admin.id,
        action: "donation.pledge.voided",
        entity: "donation",
        entityId: pledge.id,
        oldValues: { status: pledge.status },
        newValues: { status: DonationStatus.CANCELLED, amount: Number(pledge.amount), campaignId, reason },
      });
      await this.notificationsService
        .notify({
          userId: pledge.userId,
          type: NotificationType.SYSTEM,
          title: "Khoản cam kết đã bị hủy",
          message: `Khoản cam kết ${money(pledge.amount)} của bạn đã bị quản trị viên hủy do có dấu hiệu bất thường. Bạn không bị trừ tiền.`,
          link: `/du-an/${campaignId}`,
          relatedId: pledge.id,
        })
        .catch(() => undefined);
    }
    return { cancelled, amount };
  }

  /**
   * Chỉ số công khai về người ủng hộ của một chiến dịch: bao nhiêu người từng thanh toán thật
   * trên Góp Mầm (tài khoản clone chỉ cam kết, không bao giờ trả), và — khi đã tới bước thanh
   * toán — số đã thanh toán so với số đã cam kết. Không lộ danh tính ai.
   */
  async backerQuality(campaignId: string): Promise<BackerQuality> {
    const counted = [...COUNTED_DONATION_STATUSES];
    const [row] = await this.dataSource.query(
      `SELECT COUNT(*) AS backers, COALESCE(SUM(p.paid_before), 0) AS verified
         FROM (SELECT d.user_id,
                      EXISTS(SELECT 1 FROM donations x WHERE x.user_id = d.user_id AND x.status = ?) AS paid_before
                 FROM donations d WHERE d.campaign_id = ? AND d.status IN (?) GROUP BY d.user_id) p`,
      [DonationStatus.COMPLETED, campaignId, counted],
    );
    const [totals] = await this.dataSource.query(
      `SELECT COALESCE(SUM(CASE WHEN status IN (?) THEN amount ELSE 0 END), 0) AS committed,
              COALESCE(SUM(CASE WHEN status = ? THEN amount ELSE 0 END), 0) AS paid,
              SUM(payment_requested_at IS NOT NULL) AS requested
         FROM donations WHERE campaign_id = ?`,
      [counted, DonationStatus.COMPLETED, campaignId],
    );
    const backers = Number(row?.backers ?? 0);
    const verified = Number(row?.verified ?? 0);
    return {
      backers,
      verifiedBackers: verified,
      // Quá ít người thì tỷ lệ không có ý nghĩa (và dễ đoán ra từng người).
      verifiedRatio: backers >= BACKER_QUALITY_MIN ? Math.round((verified / backers) * 100) / 100 : null,
      committedAmount: Number(totals?.committed ?? 0),
      paidAmount: Number(totals?.paid ?? 0),
      paymentPhase: Number(totals?.requested ?? 0) > 0,
    };
  }

  /** Quyền cam kết trả sau của chính người dùng (số lần bỏ, giới hạn đang áp dụng). */
  pledgeStanding(user: User): Promise<PledgeStanding> {
    return computePledgeStanding(this.donationRepo, user);
  }

  /** Bậc của người dùng ngay sau một lần bỏ cam kết; lỗi khi đếm thì bỏ qua (không chặn việc hủy). */
  private async standingAfterAbandon(userId: string): Promise<{ owner: User | null; standing: PledgeStanding | null }> {
    try {
      const owner = await this.dataSource.getRepository(User).findOne({ where: { id: userId } });
      return { owner, standing: owner ? await computePledgeStanding(this.donationRepo, owner) : null };
    } catch {
      return { owner: null, standing: null };
    }
  }

  /**
   * Trước khi nhận cam kết trả sau: đã xác minh email, mỗi dự án chỉ 1 cam kết chưa trả,
   * và chưa vượt số dự án được cam kết cùng lúc (giảm dần theo số lần bỏ cam kết).
   */
  private async assertCanPledge(user: User, campaignId: string): Promise<void> {
    if (!user.emailVerified) {
      throw new ForbiddenException("Vui lòng xác minh email trước khi cam kết ủng hộ.");
    }
    const sameCampaign = await this.donationRepo.count({
      where: { userId: user.id, campaignId, status: In(OPEN_PLEDGE_STATUSES) },
    });
    if (sameCampaign > 0) {
      throw new ConflictException(
        "Bạn đã có một cam kết chưa thanh toán cho dự án này. Muốn đổi số tiền, hãy dùng nút \"Đổi số tiền\" ở cam kết hiện có (khi dự án còn đang gây quỹ).",
      );
    }
    const standing = await computePledgeStanding(this.donationRepo, user);
    if (standing.tier === "blocked") {
      throw new ForbiddenException(
        `Bạn đã bỏ ${standing.abandoned} cam kết không thanh toán nên không thể cam kết thêm. Vui lòng liên hệ quản trị viên Góp Mầm.`,
      );
    }
    if (!standing.canPledge) {
      const reason =
        standing.tier === "limited"
          ? `Vì đã bỏ ${standing.abandoned} cam kết, bạn chỉ giữ được 1 cam kết chưa thanh toán cùng lúc.`
          : standing.newAccount
            ? `Tài khoản mới chỉ giữ được ${standing.maxOpenCampaigns} cam kết chưa thanh toán cùng lúc.`
            : `Bạn chỉ giữ được tối đa ${standing.maxOpenCampaigns} cam kết chưa thanh toán cùng lúc.`;
      throw new ConflictException(`${reason} Hãy thanh toán hoặc chờ các dự án đó kết thúc rồi cam kết tiếp.`);
    }
  }

  /**
   * Kiểm tra lúc tạo giao dịch (suất chỉ bị trừ khi thanh toán được xác nhận,
   * xem applyPaymentResult): mức thuộc chiến dịch, đang nhận, đủ tiền, còn suất.
   */
  private async assertRewardTierAvailable(tierId: string, campaignId: string, amount: number): Promise<RewardTier> {
    const tier = await this.dataSource.getRepository(RewardTier).findOne({ where: { id: tierId } });
    if (!tier || tier.campaignId !== campaignId || !tier.isActive) {
      throw new NotFoundException("Reward tier not found");
    }
    if (tier.availableUntil && new Date(tier.availableUntil).getTime() <= Date.now()) {
      throw new ConflictException(`Mức quà "${tier.title}" đã hết hạn chọn.`);
    }
    if (Number(amount) < Number(tier.minAmount)) {
      throw new BadRequestException(
        `Mức quà "${tier.title}" cần ủng hộ tối thiểu ${Number(tier.minAmount).toLocaleString("vi-VN")} ₫.`,
      );
    }
    if (tier.quantityLimit != null && tier.claimedCount >= tier.quantityLimit) {
      throw new ConflictException(`Mức quà "${tier.title}" đã hết suất.`);
    }
    return tier;
  }

  /**
   * Webhook từ cổng thanh toán. Chữ ký được kiểm tra TRƯỚC mọi truy vấn để không
   * lộ việc khoản tài trợ có tồn tại hay không; chữ ký sai bị ghi audit.
   * `timestamp` nằm trong nội dung được ký nên cũng chống được replay: một
   * webhook hợp lệ nhưng quá cũ bị từ chối dù chữ ký khớp.
   */
  async handleWebhook(
    dto: WebhookDonationDto,
    signature: string | undefined,
  ): Promise<Donation> {
    const valid = this.paymentGateway.verifyWebhookSignature(
      {
        donationId: dto.donationId,
        status: dto.status,
        transactionId: dto.transactionId,
        timestamp: dto.timestamp,
      },
      signature ?? "",
    );
    if (!valid) {
      await this.auditService.record({
        action: "donation.webhook.rejected",
        entity: "donation",
        entityId: dto.donationId,
        newValues: { reason: "invalid-signature", claimedStatus: dto.status },
      });
      throw new UnauthorizedException("Invalid webhook signature");
    }

    if (Math.abs(Date.now() - dto.timestamp) > WEBHOOK_MAX_SKEW_MS) {
      await this.auditService.record({
        action: "donation.webhook.rejected",
        entity: "donation",
        entityId: dto.donationId,
        newValues: { reason: "stale-timestamp", claimedStatus: dto.status },
      });
      throw new UnauthorizedException("Webhook timestamp is too old");
    }

    // Webhook này chỉ phục vụ ví demo. Đơn trả bằng tiền thật (SePay) chỉ được xác nhận qua IPN
    // của cổng, kể cả khi khóa ký webhook bị lộ hay để mặc định.
    const target = await this.donationRepo.findOne({ where: { id: dto.donationId }, select: { id: true, paymentMethod: true } });
    if (target && !isPledgeMethod(target.paymentMethod)) {
      await this.auditService.record({
        action: "donation.webhook.rejected",
        entity: "donation",
        entityId: dto.donationId,
        newValues: { reason: "real-payment-method", paymentMethod: target.paymentMethod, claimedStatus: dto.status },
      });
      throw new ForbiddenException("Giao dịch SePay chỉ được xác nhận bởi cổng thanh toán");
    }

    return this.applyPaymentResult(dto, "payment-webhook");
  }

  /**
   * Mô phỏng cổng sandbox gọi lại cho ví demo. Chỉ chủ khoản tài trợ đã đăng nhập
   * mới xác nhận được, và chỉ khi cổng đang ở chế độ demo (không dùng với cổng thật).
   */
  async confirmDemoPayment(
    donationId: string,
    status: "completed" | "failed",
    user: User,
  ): Promise<Donation> {
    if (!this.demoWalletEnabled()) {
      throw new ForbiddenException(
        "Client-side confirmation is only available with the demo wallet",
      );
    }
    const donation = await this.donationRepo.findOne({
      where: { id: donationId },
    });
    if (!donation || donation.userId !== user.id) {
      throw new NotFoundException("Donation not found");
    }
    if (donation.paymentMethod === "sepay") {
      // Chưa cấu hình SePay (máy dev/demo): cho thanh toán thử cam kết đang chờ trả để chạy hết luồng.
      if (!this.sepay && status === "completed" && donation.status === DonationStatus.AWAITING_PAYMENT) {
        if (Date.now() > paymentDeadline(donation).getTime()) {
          throw new ConflictException("Đã quá hạn thanh toán cho khoản cam kết này.");
        }
        return this.applyPaymentResult(
          { donationId, status: "completed", transactionId: `DEMO-${donation.transferCode ?? donation.id.slice(0, 8)}`, timestamp: Date.now() },
          "demo-pledge-payment",
          user.id,
        );
      }
      // Tiền thật: chỉ IPN có xác thực của SePay mới được xác nhận đơn.
      throw new ForbiddenException("Giao dịch SePay chỉ được xác nhận bởi cổng thanh toán");
    }
    if (donation.status === DonationStatus.EXPIRED || donation.status === DonationStatus.CANCELLED) {
      // Ví demo mô phỏng người dùng bấm thanh toán: cổng không cho trả đơn đã hết hạn/hủy.
      throw new ConflictException(
        donation.status === DonationStatus.EXPIRED
          ? "Giao dịch đã hết hạn thanh toán. Vui lòng tạo giao dịch mới."
          : "Giao dịch đã bị hủy. Vui lòng tạo giao dịch mới.",
      );
    }
    return this.applyPaymentResult(
      {
        donationId,
        status,
        transactionId: donation.transactionId,
        timestamp: Date.now(),
      },
      "demo-wallet",
      user.id,
    );
  }

  /**
   * Ghi kết quả thanh toán. Với kênh trả ngay (SePay) "completed" là đã thu tiền; với
   * kênh cam kết (ví demo) "completed" là đã ghi nhận cam kết → `pledged`, chưa trừ.
   * Cả hai đều được cộng vào tiến độ chiến dịch và giữ suất quà.
   */
  private async applyPaymentResult(
    dto: WebhookDonationDto,
    source: PaymentSource,
    actorId?: string,
  ): Promise<Donation> {
    const donation = await this.donationRepo.findOne({
      where: { id: dto.donationId },
    });
    if (!donation) {
      throw new NotFoundException("Donation not found");
    }
    const nextStatus = source === "pledge" ? DonationStatus.PLEDGED : nextStatusFor(dto.status, donation.paymentMethod);
    const sources = transitionSources(nextStatus);
    const previousStatus = donation.status;
    if (!sources.includes(previousStatus)) {
      // Đã xử lý rồi (hoặc chuyển không hợp lệ, vd. hủy một đơn đã thành công): idempotent.
      return donation;
    }
    if (nextStatus === DonationStatus.PLEDGED) {
      const campaign = await this.campaignRepo.findOne({ where: { id: donation.campaignId } });
      if (!campaignOpenForPledges(campaign)) {
        // Chiến dịch đã chốt kết quả trong lúc người ủng hộ đang xác nhận: không nhận cam
        // kết muộn (sẽ làm lệch kết quả đã chốt). Chưa trừ tiền nên không cần hoàn.
        const closed = await this.donationRepo.update(
          { id: donation.id, status: previousStatus },
          { status: DonationStatus.FAILED, lastChargeError: "Chiến dịch đã kết thúc trước khi xác nhận cam kết" },
        );
        if (closed.affected) {
          await this.auditService.record({
            userId: actorId,
            action: "donation.pledge.rejected",
            entity: "donation",
            entityId: donation.id,
            oldValues: { status: previousStatus },
            newValues: { status: DonationStatus.FAILED, reason: "campaign-closed", source },
          });
          return { ...donation, status: DonationStatus.FAILED } as Donation;
        }
        return (await this.donationRepo.findOne({ where: { id: donation.id } })) ?? donation;
      }
    }
    // Cam kết đang chờ thanh toán đã được tính vào tiến độ (và giữ suất quà) từ lúc cam kết:
    // trả xong chỉ đổi trạng thái, không cộng lần nữa.
    const counted =
      (nextStatus === DonationStatus.COMPLETED || nextStatus === DonationStatus.PLEDGED) &&
      !COUNTED_DONATION_STATUSES.includes(previousStatus);
    const nextTransactionId = dto.transactionId ?? donation.transactionId;
    const completedAt =
      nextStatus === DonationStatus.COMPLETED
        ? new Date()
        : donation.completedAt;
    const pledgedAt = nextStatus === DonationStatus.PLEDGED ? new Date() : donation.pledgedAt;

    const outcome = await this.dataSource.transaction(async (manager) => {
      // Update có điều kiện trên chính cột `status`: chỉ ghi khi donation vẫn
      // còn ở đúng trạng thái đã đọc. Guard ở trên đọc ngoài transaction nên
      // không đủ để chống race — nếu update vô điều kiện, hai webhook (hoặc
      // webhook đua với xác nhận ví demo/job hết hạn) cùng đọc rồi cùng ghi sẽ
      // cùng cộng tiền/backer trùng lặp cho một donation.
      const updateResult = await manager.update(
        Donation,
        { id: donation.id, status: previousStatus },
        {
          status: nextStatus,
          transactionId: nextTransactionId,
          completedAt,
          ...(nextStatus === DonationStatus.PLEDGED ? { pledgedAt } : {}),
        },
      );

      if (!updateResult.affected) {
        // Một request khác đã xử lý donation này trước — trả lại bản ghi hiện
        // tại, không cộng tiền/backer lần nữa, không ghi audit trùng.
        const current = await manager.findOne(Donation, {
          where: { id: donation.id },
        });
        return { applied: false as const, donation: current ?? donation };
      }

      let rewardDropped = false;
      if (counted && donation.rewardTierId) {
        // Trừ suất có điều kiện: hai giao dịch đua nhau không vượt giới hạn.
        const claim = await manager
          .createQueryBuilder()
          .update(RewardTier)
          .set({ claimedCount: () => "claimed_count + 1" })
          .where("id = :id", { id: donation.rewardTierId })
          .andWhere("(quantity_limit IS NULL OR claimed_count < quantity_limit)")
          .execute();
        if (!claim.affected) {
          // Hết suất đúng lúc xác nhận: vẫn ghi nhận tiền, không kèm quà.
          rewardDropped = true;
          await manager.update(Donation, { id: donation.id }, { rewardTierId: null });
        }
      }

      if (counted) {
        await manager.increment(
          Campaign,
          { id: donation.campaignId },
          "currentAmount",
          donation.amount,
        );
        await manager.increment(
          Campaign,
          { id: donation.campaignId },
          "backerCount",
          1,
        );
      }

      return {
        applied: true as const,
        rewardDropped,
        donation: {
          ...donation,
          status: nextStatus,
          transactionId: nextTransactionId,
          completedAt,
          ...(nextStatus === DonationStatus.PLEDGED ? { pledgedAt } : {}),
          rewardTierId: rewardDropped ? null : donation.rewardTierId,
        } as Donation,
      };
    });

    if (!outcome.applied) {
      return outcome.donation;
    }

    const result = outcome.donation;
    await this.auditService.record({
      userId: actorId,
      action: `donation.payment.${result.status}`,
      entity: "donation",
      entityId: result.id,
      oldValues: { status: previousStatus },
      newValues: {
        status: result.status,
        amount: result.amount,
        campaignId: result.campaignId,
        transactionId: result.transactionId ?? null,
        source,
        // Thanh toán thành công sau khi đơn đã hết hạn/bị hủy: cần admin xem xét.
        ...(previousStatus === DonationStatus.EXPIRED || previousStatus === DonationStatus.CANCELLED
          ? { lateCompletion: true }
          : {}),
      },
    });
    if (result.status === DonationStatus.COMPLETED || result.status === DonationStatus.PLEDGED) {
      // Giao dịch đã commit: lỗi khi gửi thông báo không được làm hỏng phản hồi thanh toán.
      // Trả tiền cho cam kết đã báo chủ dự án lúc cam kết: không báo "khoản ủng hộ mới" lần nữa.
      await this.notifyDonationCompleted(result, outcome.rewardDropped, counted).catch(() => undefined);
      await this.autoFollow(result).catch(() => undefined);
    }
    return result;
  }

  /**
   * Ủng hộ (hoặc cam kết) thành công thì tự động theo dõi dự án để nhận cập nhật và
   * lời nhắc. INSERT IGNORE: đã theo dõi rồi thì giữ nguyên. Chủ dự án không theo dõi
   * chính dự án của mình (đã nhận mọi thông báo).
   */
  private async autoFollow(donation: Donation): Promise<void> {
    const campaign = await this.campaignRepo.findOne({ where: { id: donation.campaignId } });
    if (!campaign || campaign.ownerId === donation.userId) return;
    await this.dataSource
      .createQueryBuilder()
      .insert()
      .into(CampaignFollow)
      .values({ userId: donation.userId, campaignId: donation.campaignId })
      .orIgnore()
      .execute();
  }

  /** Báo người ủng hộ: khoản cam kết đã được trừ tiền vì chiến dịch đạt mục tiêu. */
  private async notifyPledgeCharged(donation: Donation): Promise<void> {
    const campaign = await this.campaignRepo.findOne({ where: { id: donation.campaignId } });
    await this.notificationsService.notify({
      userId: donation.userId,
      type: NotificationType.DONATION_CONFIRMED,
      title: "Đã trừ tiền khoản ủng hộ",
      message: `Chiến dịch "${campaign?.title ?? ""}" đã đạt mục tiêu nên khoản cam kết ${money(donation.amount)} của bạn vừa được trừ tiền. Cảm ơn bạn!`,
      link: `/bien-nhan/${donation.id}`,
      relatedId: donation.id,
      email: true,
      emailCategory: "pledge_settlement",
    });
  }

  /** Báo người ủng hộ: trừ tiền thất bại, cần thử lại trước hạn. */
  private async notifyChargeFailed(donation: Donation): Promise<void> {
    const campaign = await this.campaignRepo.findOne({ where: { id: donation.campaignId } });
    const deadline = this.chargeRetryDeadline(donation);
    const link = `/du-an/${donation.campaignId}/ung-ho?donation=${donation.id}&payment=success`;
    await this.notificationsService.notify({
      userId: donation.userId,
      type: NotificationType.SYSTEM,
      title: "Chưa trừ được tiền khoản ủng hộ",
      message: `Chiến dịch "${campaign?.title ?? ""}" đã đạt mục tiêu nhưng chưa trừ được ${money(donation.amount)}. Vui lòng thử thanh toán lại trước ${vnDate(deadline)}, nếu không khoản cam kết sẽ bị hủy.`,
      link,
      relatedId: donation.id,
      email: true,
      emailCategory: "pledge_settlement",
      chargeFailed: {
        campaignTitle: campaign?.title ?? "",
        amount: Number(donation.amount),
        reason: donation.lastChargeError,
        deadline,
        graceDays: CHARGE_RETRY_DAYS,
        fixLink: link,
      },
    });
  }

  /** Báo người ủng hộ và chủ dự án; không nêu tên người ủng hộ (tôn trọng ẩn danh). */
  private async notifyDonationCompleted(donation: Donation, rewardDropped: boolean, notifyOwner = true): Promise<void> {
    const campaign = await this.campaignRepo.findOne({ where: { id: donation.campaignId } });
    if (!campaign) return;
    const amount = `${Number(donation.amount).toLocaleString("vi-VN")} ₫`;
    const tier = donation.rewardTierId
      ? await this.dataSource.getRepository(RewardTier).findOne({ where: { id: donation.rewardTierId } })
      : null;
    const rewardNote = tier
      ? ` Phần quà: ${tier.title}.`
      : rewardDropped
        ? " Mức quà bạn chọn vừa hết suất nên khoản ủng hộ được ghi nhận không kèm quà."
        : "";
    const pledged = donation.status === DonationStatus.PLEDGED;
    await this.notificationsService.notify([
      pledged
        ? {
            userId: donation.userId,
            type: NotificationType.DONATION_CONFIRMED,
            title: "Đã ghi nhận cam kết ủng hộ",
            // Thông báo trong ứng dụng: một câu. Hướng dẫn đầy đủ (hạn thanh toán, rút/đổi cam kết) chỉ trong email.
            message: `Cam kết ${amount} cho "${campaign.title}" đã được ghi nhận. Bạn chưa phải trả tiền.${rewardNote}`,
            emailSubject: `Đã ghi nhận cam kết ${amount} cho "${campaign.title}"`,
            emailParagraphs: [
              `Cảm ơn bạn! Cam kết ${amount} cho chiến dịch "${campaign.title}" đã được ghi nhận và tính vào tiến độ dự án. Hôm nay bạn chưa phải trả tiền.${rewardNote}`,
              `Nếu chiến dịch đạt mục tiêu khi kết thúc (${vnDate(campaign.endDate)}), bạn sẽ nhận thông báo và email mời thanh toán ${amount} bằng QR SePay, có ${PAYMENT_WINDOW_DAYS} ngày để trả. Nếu không đạt mục tiêu, cam kết tự hủy và không phát sinh thanh toán.`,
              `Bạn có thể đổi số tiền hoặc rút cam kết trước khi chiến dịch kết thúc, trừ 24 giờ cuối nếu việc đó làm dự án rơi xuống dưới mục tiêu.`,
            ],
            link: `/du-an/${campaign.id}`,
            relatedId: donation.id,
            email: true,
          }
        : {
            userId: donation.userId,
            type: NotificationType.DONATION_CONFIRMED,
            title: "Ủng hộ thành công",
            message: `Khoản ủng hộ ${amount} cho chiến dịch "${campaign.title}" đã được xác nhận.${rewardNote} Cảm ơn bạn!`,
            link: `/bien-nhan/${donation.id}`,
            relatedId: donation.id,
            email: true,
          },
      ...(notifyOwner && campaign.ownerId !== donation.userId
        ? [
            {
              userId: campaign.ownerId,
              type: NotificationType.DONATION_RECEIVED,
              ...donationGroupText(campaign.title, 1, Number(donation.amount)),
              link: "/dashboard",
              relatedId: campaign.id,
              email: true,
              // Nhiều khoản liên tiếp gộp thành một thông báo chưa đọc: "Có N khoản ủng hộ mới, tổng …"
              donationGroup: { campaignTitle: campaign.title, amount: Number(donation.amount) },
            },
          ]
        : []),
    ]);
  }

  async findById(id: string): Promise<Donation> {
    const donation = await this.donationRepo.findOne({
      where: { id },
      relations: { user: true, campaign: true },
    });
    if (!donation) {
      throw new NotFoundException("Donation not found");
    }
    return donation;
  }

  /**
   * Chi tiết một khoản ủng hộ: chỉ người ủng hộ hoặc admin. Người khác nhận 404
   * (không tiết lộ khoản ủng hộ có tồn tại).
   */
  async findForUser(id: string, user: User): Promise<Donation> {
    const donation = await this.donationRepo.findOne({
      where: { id },
      relations: { user: true, campaign: true, rewardTier: true },
    });
    if (!donation || (donation.userId !== user.id && user.role !== UserRole.ADMIN)) {
      throw new NotFoundException("Donation not found");
    }
    return donation;
  }

  /** Biên nhận (in/lưu PDF ở trình duyệt). Không phải hóa đơn thuế. */
  async getReceipt(id: string, user: User): Promise<DonationReceipt> {
    const d = await this.findForUser(id, user);
    if (d.status !== DonationStatus.COMPLETED && d.status !== DonationStatus.REFUNDED) {
      throw new ConflictException("Biên nhận chỉ có cho khoản ủng hộ đã xác nhận.");
    }
    const issued = d.completedAt ? new Date(d.completedAt) : new Date(d.createdAt);
    const ymd = issued.toISOString().slice(0, 10).replace(/-/g, "");
    return {
      receiptNumber: `GM-${ymd}-${d.id.slice(0, 8).toUpperCase()}`,
      donationId: d.id,
      status: d.status,
      amount: Number(d.amount),
      currency: d.currency,
      paymentMethod: d.paymentMethod ?? null,
      transactionId: d.transactionId ?? null,
      completedAt: d.completedAt ?? null,
      donorName: d.user?.name ?? "Người ủng hộ",
      isAnonymous: d.isAnonymous,
      campaign: { id: d.campaignId, title: d.campaign?.title ?? "" },
      rewardTitle: d.rewardTier?.title ?? null,
      refund: d.status === DonationStatus.REFUNDED
        ? {
            refundedAt: d.refundedAt ?? null,
            reference: d.refundReference ?? null,
            reason: d.refundReason ?? null,
            method: d.refundMethod ?? null,
            proofUrl: d.refundProofUrl ?? null,
          }
        : null,
    };
  }

  /**
   * Người ủng hộ tự hủy đơn chưa thanh toán. Idempotent với đơn đã hủy; đơn đã
   * có kết quả khác (thành công, thất bại, hết hạn, hoàn tiền) không hủy được.
   */
  async cancel(donationId: string, user: User): Promise<Donation> {
    const donation = await this.donationRepo.findOne({ where: { id: donationId } });
    if (!donation || donation.userId !== user.id) {
      throw new NotFoundException("Donation not found");
    }
    if (donation.status === DonationStatus.CANCELLED) {
      return donation;
    }
    if (donation.status === DonationStatus.PLEDGED) {
      return this.cancelPledge(donation, user);
    }
    if (donation.status === DonationStatus.AWAITING_PAYMENT) {
      // Như Kickstarter: sau khi dự án kết thúc thành công không rút cam kết được; không trả thì tự hủy khi quá hạn.
      throw new ConflictException("Dự án đã kết thúc nên không rút được cam kết. Khoản chưa thanh toán sẽ tự hủy khi quá hạn.");
    }
    // Có điều kiện: không đè lên kết quả thanh toán vừa về cùng lúc.
    const result = await this.donationRepo.update(
      { id: donation.id, status: DonationStatus.PENDING },
      { status: DonationStatus.CANCELLED },
    );
    if (!result.affected) {
      throw new ConflictException("Chỉ hủy được giao dịch đang chờ thanh toán.");
    }
    await this.auditService.record({
      userId: user.id,
      action: "donation.cancel",
      entity: "donation",
      entityId: donation.id,
      oldValues: { status: DonationStatus.PENDING },
      newValues: { status: DonationStatus.CANCELLED, amount: donation.amount, campaignId: donation.campaignId },
    });
    return { ...donation, status: DonationStatus.CANCELLED } as Donation;
  }

  /**
   * Rút cam kết trước hạn chiến dịch (như Kickstarter): chưa trừ tiền nên chỉ cần bỏ
   * khỏi tiến độ và trả suất quà. Sau hạn (đang/đã trừ tiền) thì không rút được.
   */
  private async cancelPledge(donation: Donation, user: User, now = new Date()): Promise<Donation> {
    const campaign = await this.campaignRepo.findOne({ where: { id: donation.campaignId } });
    if (!campaignOpenForPledges(campaign, now)) {
      throw new ConflictException("Chiến dịch đã kết thúc nên không rút được cam kết.");
    }
    if (campaign && finalHoursLockApplies(campaign, Number(donation.amount), now)) {
      throw new ConflictException(
        `Trong ${PLEDGE_FINAL_LOCK_HOURS} giờ cuối, bạn không thể rút cam kết nếu việc đó làm dự án rơi xuống dưới mục tiêu.`,
      );
    }
    const cancelled = await this.uncountPledge(donation, DonationStatus.PLEDGED, DonationStatus.CANCELLED);
    if (!cancelled) {
      throw new ConflictException("Khoản cam kết vừa được xử lý. Vui lòng tải lại trang.");
    }
    await this.auditService.record({
      userId: user.id,
      action: "donation.pledge.cancel",
      entity: "donation",
      entityId: donation.id,
      oldValues: { status: DonationStatus.PLEDGED },
      newValues: { status: DonationStatus.CANCELLED, amount: donation.amount, campaignId: donation.campaignId },
    });
    return { ...donation, status: DonationStatus.CANCELLED } as Donation;
  }

  /**
   * Đổi số tiền một cam kết đang mở (như "Manage pledge" của Kickstarter): chỉ trước hạn chiến dịch;
   * tăng chỉ khi chiến dịch đang nhận ủng hộ; giảm thì theo quy tắc 24 giờ cuối như khi rút; số tiền
   * mới vẫn phải đủ mức tối thiểu của quà đã chọn (muốn đổi quà: rút rồi cam kết lại). Tiến độ chiến
   * dịch cộng/trừ đúng phần chênh trong cùng transaction với cập nhật có điều kiện.
   */
  async updatePledge(donationId: string, dto: UpdatePledgeDto, user: User, now = new Date()): Promise<Donation> {
    const donation = await this.donationRepo.findOne({ where: { id: donationId } });
    if (!donation || donation.userId !== user.id) {
      throw new NotFoundException("Donation not found");
    }
    if (donation.status !== DonationStatus.PLEDGED) {
      throw new ConflictException("Chỉ đổi được khoản cam kết khi dự án chưa kết thúc.");
    }
    const campaign = await this.campaignRepo.findOne({ where: { id: donation.campaignId } });
    if (!campaign || !campaignOpenForPledges(campaign, now)) {
      throw new ConflictException("Chiến dịch đã kết thúc nên không đổi được cam kết.");
    }
    const oldAmount = Number(donation.amount);
    const newAmount = dto.amount;
    if (newAmount === oldAmount) return donation;
    const delta = newAmount - oldAmount;
    if (delta > 0 && campaign.status !== CampaignStatus.ACTIVE) {
      throw new ConflictException("Chiến dịch đang tạm dừng nên chưa tăng được cam kết.");
    }
    if (delta < 0 && finalHoursLockApplies(campaign, -delta, now)) {
      throw new ConflictException(
        `Trong ${PLEDGE_FINAL_LOCK_HOURS} giờ cuối, bạn không thể giảm cam kết nếu việc đó làm dự án rơi xuống dưới mục tiêu.`,
      );
    }
    if (donation.rewardTierId) {
      const tier = await this.dataSource.getRepository(RewardTier).findOne({ where: { id: donation.rewardTierId } });
      if (tier && newAmount < Number(tier.minAmount)) {
        throw new BadRequestException(
          `Mức quà "${tier.title}" cần tối thiểu ${money(tier.minAmount)}. Muốn đổi quà, hãy rút cam kết rồi cam kết lại.`,
        );
      }
    }

    const changed = await this.dataSource.transaction(async (m) => {
      // Có điều kiện trên trạng thái + số tiền đã đọc: hai lần sửa đồng thời không cộng lệch tiến độ.
      const result = await m.update(
        Donation,
        { id: donation.id, status: DonationStatus.PLEDGED, amount: donation.amount },
        { amount: newAmount },
      );
      if (!result.affected) return false;
      await m
        .createQueryBuilder()
        .update(Campaign)
        .set({ currentAmount: () => "GREATEST(current_amount + :amount, 0)" })
        .where("id = :id", { id: donation.campaignId })
        .setParameter("amount", delta)
        .execute();
      return true;
    });
    if (!changed) {
      throw new ConflictException("Khoản cam kết vừa được xử lý. Vui lòng tải lại trang.");
    }
    await this.auditService.record({
      userId: user.id,
      action: "donation.pledge.update",
      entity: "donation",
      entityId: donation.id,
      oldValues: { amount: oldAmount },
      newValues: { amount: newAmount, campaignId: donation.campaignId },
    });
    return { ...donation, amount: newAmount } as Donation;
  }

  async findMine(userId: string): Promise<Donation[]> {
    return this.donationRepo.find({
      where: { userId },
      relations: { campaign: true, rewardTier: true },
      order: { createdAt: "DESC" },
    });
  }

  /**
   * Sổ cái công khai của một chiến dịch: mọi khoản đang tính vào tiến độ (cam kết chưa thu và khoản
   * đã thu), xếp theo lúc cam kết, kèm tổng đã cam kết / đã thu. Đối tượng trả về thu gọn (không email,
   * không lời nhắn, mã giao dịch bị che).
   * Người chọn ẩn danh hiển thị `donorName = null`. `sort=top`: khoản lớn nhất trước.
   */
  async listPublicLedger(campaignId: string, limit = 20, sort: LedgerSort = "recent"): Promise<PublicLedger> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign || !LEDGER_VISIBLE_STATUSES.includes(campaign.status)) {
      throw new NotFoundException("Campaign not found");
    }

    const take = Math.min(Math.max(1, limit), 50);
    // Gồm cam kết chưa trừ tiền (đánh dấu `pledged`) — khớp với tiến độ đang hiển thị.
    const [[donations, total], committed, collected, collectedCount] = await Promise.all([
      this.donationRepo.findAndCount({
        where: { campaignId, status: In([...COUNTED_DONATION_STATUSES]) },
        relations: { user: true },
        order:
          sort === "top"
            ? { amount: "DESC", createdAt: "DESC" }
            : { createdAt: "DESC" },
        take,
      }),
      this.donationRepo.sum("amount", { campaignId, status: In([...COUNTED_DONATION_STATUSES]) }),
      this.donationRepo.sum("amount", { campaignId, status: DonationStatus.COMPLETED }),
      this.donationRepo.countBy({ campaignId, status: DonationStatus.COMPLETED }),
    ]);

    return {
      total,
      summary: {
        phase: ledgerPhase(campaign.status, total, collectedCount),
        committedAmount: Number(committed ?? 0),
        collectedAmount: Number(collected ?? 0),
        collectedCount,
      },
      items: donations.map((donation) => ({
        id: donation.id,
        donorName: donation.isAnonymous ? null : (donation.user?.name ?? null),
        amount: Number(donation.amount),
        currency: donation.currency,
        paymentMethod: donation.paymentMethod ?? null,
        status: ledgerEntryStatus(donation.status),
        reference: maskReference(donation.transactionId ?? donation.id),
        pledgedAt: donation.pledgedAt ?? donation.createdAt,
        completedAt: donation.status === DonationStatus.COMPLETED ? (donation.completedAt ?? null) : null,
      })),
    };
  }

  /**
   * "Lời động viên" công khai: lời nhắn người ủng hộ để lại cùng khoản đã xác nhận
   * (form ủng hộ ghi rõ lời nhắn sẽ hiển thị công khai). Chỉ trả tên (hoặc null nếu
   * ẩn danh), số tiền, lời nhắn và thời điểm — không email, không mã giao dịch.
   */
  async listSupportMessages(campaignId: string, offset = 0, limit = 10): Promise<SupportMessagePage> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign || !LEDGER_VISIBLE_STATUSES.includes(campaign.status)) {
      throw new NotFoundException("Campaign not found");
    }

    const [donations, total] = await this.donationRepo.findAndCount({
      where: {
        campaignId,
        status: In([...COUNTED_DONATION_STATUSES]),
        message: Raw((column) => `${column} IS NOT NULL AND TRIM(${column}) <> ''`),
      },
      relations: { user: true },
      order: { createdAt: "DESC" },
      skip: Math.max(0, offset),
      take: Math.min(Math.max(1, limit), 50),
    });

    return {
      total,
      items: donations.map((donation) => ({
        id: donation.id,
        donorName: donation.isAnonymous ? null : (donation.user?.name ?? null),
        amount: Number(donation.amount),
        message: (donation.message ?? "").trim(),
        createdAt: donation.pledgedAt ?? donation.createdAt,
      })),
    };
  }
}

export const LEDGER_SORTS = ["recent", "top"] as const;
export type LedgerSort = (typeof LEDGER_SORTS)[number];

const LEDGER_VISIBLE_STATUSES = [
  CampaignStatus.ACTIVE,
  CampaignStatus.PAUSED,
  CampaignStatus.SUCCESS,
  CampaignStatus.FAILED,
  CampaignStatus.ENDED,
];

export type PublicLedgerEntry = {
  id: string;
  donorName: string | null;
  amount: number;
  currency: string;
  paymentMethod: string | null;
  status: LedgerEntryStatus;
  reference: string;
  /** Lúc cam kết ủng hộ. */
  pledgedAt: Date;
  /** Lúc thu được tiền; null khi chưa thu. */
  completedAt: Date | null;
};

/**
 * `pledged`: cam kết, chưa thu (dự án còn gây quỹ) · `awaiting_payment`: dự án đã đạt mục tiêu, đang chờ người
 * ủng hộ trả · `completed`: đã thu tiền.
 */
export type LedgerEntryStatus = "pledged" | "awaiting_payment" | "completed";

function ledgerEntryStatus(status: DonationStatus): LedgerEntryStatus {
  if (status === DonationStatus.COMPLETED) return "completed";
  return status === DonationStatus.PLEDGED ? "pledged" : "awaiting_payment";
}

/**
 * Giai đoạn tiền của dự án (tất cả hoặc không): `pledging` đang nhận cam kết · `collecting` đạt mục tiêu, đang thu ·
 * `collected` đã thu xong · `released` không đạt, cam kết đã hủy và không ai bị trừ tiền.
 */
export type LedgerPhase = "pledging" | "collecting" | "collected" | "released";

export function ledgerPhase(status: CampaignStatus, total: number, collectedCount: number): LedgerPhase {
  if (status === CampaignStatus.ACTIVE || status === CampaignStatus.PAUSED) return "pledging";
  if (status === CampaignStatus.FAILED || total === 0) return "released";
  return collectedCount < total ? "collecting" : "collected";
}

export type PublicLedger = {
  items: PublicLedgerEntry[];
  total: number;
  summary: {
    phase: LedgerPhase;
    /** Tổng đang tính vào tiến độ: cam kết chưa thu + đã thu. */
    committedAmount: number;
    collectedAmount: number;
    collectedCount: number;
  };
};

export type SupportMessage = {
  id: string;
  donorName: string | null;
  amount: number;
  message: string;
  createdAt: Date;
};

export type SupportMessagePage = {
  items: SupportMessage[];
  total: number;
};

/** Chỉ giữ 6 ký tự cuối để đối chiếu, không lộ toàn bộ mã giao dịch. */
function maskReference(value: string): string {
  const tail = value.replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase();
  return `•••${tail}`;
}
