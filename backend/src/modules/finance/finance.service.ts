import { createHash } from "node:crypto";

import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Between, DataSource, FindOptionsWhere, In, Like, Repository } from "typeorm";

import { AuditService, truncateForAudit } from "../../common/audit/audit.service";
import { rangeFilter, vnDateRange, vnDay, vnDayEnd, vnDayStart } from "../../common/query/range";
import type { PaymentGateway } from "../../integrations/payment/payment.gateway";
import { CampaignDisbursement } from "../campaigns/entities/campaign-disbursement.entity";
import { Campaign } from "../campaigns/entities/campaign.entity";
import { COUNTED_DONATION_STATUSES, Donation, DonationStatus, RefundMethod } from "../donations/entities/donation.entity";
import { MediaFile, MediaPurpose } from "../media/entities/media-file.entity";
import { MEDIA_URL_PREFIX } from "../media/media.service";
import { NotificationType } from "../notifications/entities/notification.entity";
import { NotificationsService } from "../notifications/notifications.service";
import { RewardTier } from "../rewards/entities/reward-tier.entity";
import { User } from "../users/entities/user.entity";
import { toCsv } from "./csv";
import {
  CampaignRecalculation,
  CampaignReconciliation,
  ReconciliationQueryDto,
  ReconciliationReport,
  RefundExportQueryDto,
  RefundQueryDto,
} from "./dto/finance.dto";
import { RefundRequest, RefundRequestStatus } from "./entities/refund-request.entity";

export type AutoRefundEvent = {
  /** `pledge_released`: cam kết bị hủy khi dự án không đạt; `auto_refund`: khoản đã thu được tự hoàn. */
  kind: "pledge_released" | "auto_refund";
  donationId: string;
  campaignTitle: string;
  donorName: string;
  amount: number;
  /** `pledge_cancelled`: cam kết không bị trừ tiền; `gateway`: hoàn qua cổng. */
  destination: "pledge_cancelled" | "gateway";
  at: string;
};

export type AutoRefundSummary = {
  releasedPledges: { count: number; amount: number };
  autoRefunds: { count: number; amount: number };
  /** Yêu cầu hoàn còn chờ admin kiểm tra và duyệt thủ công. */
  pendingManual: number;
  recent: AutoRefundEvent[];
};

const DAY_MS = 86_400_000;

export type RefundRequestList = { items: RefundRequest[]; total: number; offset: number; limit: number };

/** Thông tin chuyển khoản hoàn thủ công do admin nhập khi hoàn khoản qua SePay. */
export type ManualTransferInput = { transferReference?: string; proofMediaId?: string };

/** Kênh không hoàn được qua API (SePay không có API hoàn tiền) → admin chuyển khoản trả lại thủ công. */
export function needsManualRefund(paymentMethod?: string | null): boolean {
  return paymentMethod === "sepay";
}

/** Che số tài khoản trong audit log, chỉ giữ 4 số cuối. */
function maskAccount(accountNumber: string): string {
  return `***${accountNumber.slice(-4)}`;
}

function money(value: number): string {
  return `${Number(value).toLocaleString("vi-VN")} ₫`;
}

/** Mã giả danh ổn định cho người ủng hộ trong file xuất (không lộ tên/email). */
export function pseudonym(userId: string): string {
  return `NUH-${createHash("sha256").update(userId).digest("hex").slice(0, 10).toUpperCase()}`;
}

/**
 * Khoảng ngày [from 00:00, to 23:59:59.999] theo giờ Việt Nam (UTC+7) — khớp với
 * ngày người quản trị chọn trên lịch; mặc định 30 ngày gần nhất.
 */
export function resolveRange(query: { from?: string; to?: string }, now = new Date()): { from: Date; to: Date } {
  const to = query.to ? new Date(`${query.to.slice(0, 10)}T23:59:59.999+07:00`) : now;
  const from = query.from
    ? new Date(`${query.from.slice(0, 10)}T00:00:00.000+07:00`)
    : new Date(to.getTime() - 30 * DAY_MS);
  return { from, to };
}

/**
 * CHÍNH SÁCH HOÀN TIỀN (thu gọn theo mô hình Kickstarter, 12/2026)
 *
 * Góp Mầm gây quỹ "tất cả hoặc không": người ủng hộ chỉ cam kết, tiền chỉ được thu (QR SePay) sau khi
 * chiến dịch đạt mục tiêu. Vì vậy hoàn tiền KHÔNG còn là quyền người ủng hộ tự yêu cầu:
 *  - Trước khi chiến dịch kết thúc: người ủng hộ tự hủy cam kết (chưa trừ tiền nên không cần hoàn).
 *  - Chiến dịch không đạt mục tiêu / bị hủy: cam kết tự được giải phóng (`released`), không trừ tiền.
 *  - Chiến dịch thành công: giống Kickstarter, nền tảng không hoàn tiền theo yêu cầu.
 *
 * Hoàn tiền chỉ còn là nghiệp vụ NGOẠI LỆ do admin thực hiện, khi tiền đã vào tài khoản nhưng chưa giải ngân:
 *  1. Chiến dịch bị dừng (gian lận, vi phạm) sau khi đã thu tiền → `PledgeSettlementService` tự tạo hồ sơ
 *     hoàn cho từng khoản, admin duyệt (chuyển khoản trả lại, nhập mã giao dịch thật) hoặc từ chối.
 *  2. Sự cố thanh toán (khoản bị ghi nhận trùng...) → admin hoàn trực tiếp (`refundDonation`).
 * Đã giải ngân cho chủ dự án thì không hoàn qua hệ thống được. Mọi thao tác cần OTP và ghi audit.
 *
 * Đã gỡ: API người ủng hộ tự yêu cầu hoàn (quy tắc 7 ngày) và tác vụ định kỳ tự động hoàn tiền.
 */
// Hoàn tiền ngoại lệ do admin xử lý + đối soát; mọi thao tác tiền có audit.
@Injectable()
export class FinanceService {
  private readonly logger = new Logger(FinanceService.name);

  constructor(
    @InjectRepository(RefundRequest)
    private readonly refundRepo: Repository<RefundRequest>,
    @InjectRepository(Donation)
    private readonly donationRepo: Repository<Donation>,
    @InjectRepository(Campaign)
    private readonly campaignRepo: Repository<Campaign>,
    private readonly dataSource: DataSource,
    @Inject("PaymentGateway")
    private readonly paymentGateway: PaymentGateway,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    @InjectRepository(MediaFile)
    private readonly mediaRepo: Repository<MediaFile>,
    @Optional()
    @InjectRepository(CampaignDisbursement)
    private readonly disbursementRepo: Repository<CampaignDisbursement> | null = null,
  ) {}

  // ---------- Hồ sơ hoàn tiền (chỉ admin xử lý, xem CHÍNH SÁCH HOÀN TIỀN phía trên lớp) ----------

  /**
   * Theo dõi cho admin: cam kết được giải phóng khi dự án không đạt mục tiêu (không trừ tiền) và số hồ sơ
   * hoàn đang chờ xử lý. `autoRefunds` chỉ còn số liệu lịch sử của cơ chế tự hoàn trước đây (đã gỡ).
   */
  async autoRefundSummary(range: { from?: string; to?: string } = {}, limit = 15): Promise<AutoRefundSummary> {
    // Lọc theo thời điểm hoàn: cam kết được nhả (updatedAt) / yêu cầu được tự duyệt (reviewedAt).
    const when = vnDateRange(range.from, range.to);
    const releasedSumQuery = this.donationRepo
      .createQueryBuilder("d")
      .select("COUNT(*)", "count")
      .addSelect("COALESCE(SUM(d.amount), 0)", "amount")
      .where("d.status = :status", { status: DonationStatus.RELEASED });
    if (range.from) releasedSumQuery.andWhere("d.updated_at >= :from", { from: vnDayStart(range.from) });
    if (range.to) releasedSumQuery.andWhere("d.updated_at <= :to", { to: vnDayEnd(range.to) });
    const [released, releasedSum, autoRefunds, pendingManual] = await Promise.all([
      this.donationRepo.find({
        where: { status: DonationStatus.RELEASED, ...(when ? { updatedAt: when } : {}) },
        relations: { campaign: true, user: true },
        order: { updatedAt: "DESC" },
        take: limit,
      }),
      releasedSumQuery.getRawOne<{ count: string | number; amount: string | number }>(),
      this.refundRepo.find({
        where: { status: RefundRequestStatus.APPROVED, adminNotes: Like("Tự động:%"), ...(when ? { reviewedAt: when } : {}) },
        relations: { donation: { campaign: true, user: true } },
        order: { reviewedAt: "DESC" },
      }),
      this.refundRepo.count({ where: { status: RefundRequestStatus.PENDING } }),
    ]);

    const releasedEvents: AutoRefundEvent[] = released.map((d) => ({
      kind: "pledge_released",
      donationId: d.id,
      campaignTitle: d.campaign?.title ?? "",
      donorName: d.user?.name ?? "",
      amount: Number(d.amount),
      destination: "pledge_cancelled",
      at: new Date(d.updatedAt).toISOString(),
    }));
    const refundEvents: AutoRefundEvent[] = autoRefunds.slice(0, limit).map((r) => ({
      kind: "auto_refund",
      donationId: r.donationId,
      campaignTitle: r.donation?.campaign?.title ?? "",
      donorName: r.donation?.user?.name ?? "",
      amount: Number(r.donation?.amount ?? 0),
      destination: "gateway",
      at: new Date(r.reviewedAt ?? r.updatedAt).toISOString(),
    }));

    return {
      releasedPledges: { count: Number(releasedSum?.count ?? 0), amount: Number(releasedSum?.amount ?? 0) },
      autoRefunds: {
        count: autoRefunds.length,
        amount: autoRefunds.reduce((sum, r) => sum + Number(r.donation?.amount ?? 0), 0),
      },
      pendingManual,
      recent: [...releasedEvents, ...refundEvents].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit),
    };
  }

  listMine(user: User): Promise<RefundRequest[]> {
    return this.refundRepo.find({
      where: { userId: user.id },
      relations: { donation: true },
      order: { createdAt: "DESC" },
      take: 100,
    });
  }

  async adminList(query: RefundQueryDto): Promise<RefundRequestList> {
    const offset = query.offset ?? 0;
    const limit = query.limit ?? 30;
    const createdAt = vnDateRange(query.from, query.to);
    const base: FindOptionsWhere<RefundRequest> = {
      ...(query.status ? { status: query.status } : {}),
      ...(createdAt ? { createdAt } : {}),
    };
    const amount = rangeFilter(query.minAmount, query.maxAmount, "amount");
    const keyword = query.q?.trim();
    const like = keyword ? Like(`%${keyword}%`) : undefined;
    const where: FindOptionsWhere<RefundRequest>[] = like
      ? [
          { ...base, reason: like, ...(amount ? { donation: { amount } } : {}) },
          { ...base, user: { name: like }, ...(amount ? { donation: { amount } } : {}) },
          { ...base, user: { email: like }, ...(amount ? { donation: { amount } } : {}) },
          { ...base, donation: { campaign: { title: like }, ...(amount ? { amount } : {}) } },
        ]
      : [{ ...base, ...(amount ? { donation: { amount } } : {}) }];
    const [items, total] = await this.refundRepo.findAndCount({
      where,
      relations: { donation: { campaign: true }, user: true },
      order: { createdAt: "DESC" },
      skip: offset,
      take: limit,
    });
    return { items, total, offset, limit };
  }

  /**
   * Người ủng hộ bổ sung tài khoản nhận hoàn cho hồ sơ đang chờ do hệ thống tạo (chiến dịch bị dừng
   * sau khi đã thu tiền). SePay không có API hoàn nên admin cần tài khoản này để chuyển khoản trả lại.
   */
  async updateBankInfo(
    id: string,
    input: { bankName: string; bankAccountNumber: string; bankAccountName: string },
    user: User,
  ): Promise<RefundRequest> {
    const request = await this.refundRepo.findOne({ where: { id } });
    if (!request || request.userId !== user.id) {
      throw new NotFoundException("Refund request not found");
    }
    if (request.status !== RefundRequestStatus.PENDING) {
      throw new ConflictException("Yêu cầu đã được xử lý.");
    }
    request.bankName = input.bankName;
    request.bankAccountNumber = input.bankAccountNumber;
    request.bankAccountName = input.bankAccountName;
    const saved = await this.refundRepo.save(request);
    await this.auditService.record({
      userId: user.id,
      action: "refund.bank-update",
      entity: "refund_request",
      entityId: id,
      newValues: { bankAccount: `${input.bankName} ${maskAccount(input.bankAccountNumber)}` },
    });
    return saved;
  }

  private async getPendingRequest(id: string): Promise<RefundRequest> {
    const request = await this.refundRepo.findOne({ where: { id } });
    if (!request) {
      throw new NotFoundException("Refund request not found");
    }
    if (request.status !== RefundRequestStatus.PENDING) {
      throw new ConflictException("Yêu cầu đã được xử lý.");
    }
    return request;
  }

  async approve(id: string, adminNotes: string, admin: User, manual: ManualTransferInput = {}): Promise<RefundRequest> {
    const request = await this.getPendingRequest(id);
    if (!request.bankAccountNumber) {
      const donation = await this.donationRepo.findOne({ where: { id: request.donationId } });
      if (donation && needsManualRefund(donation.paymentMethod)) {
        throw new BadRequestException("Người ủng hộ chưa bổ sung tài khoản nhận hoàn nên chưa chuyển khoản hoàn được.");
      }
    }
    await this.refundDonation(request.donationId, `Duyệt yêu cầu hoàn: ${adminNotes}`, admin, { viaRequest: true, manual });
    request.status = RefundRequestStatus.APPROVED;
    request.adminNotes = adminNotes;
    request.reviewedBy = admin.id;
    request.reviewedAt = new Date();
    const saved = await this.refundRepo.save(request);
    await this.auditService.record({
      userId: admin.id,
      action: "refund.approve",
      entity: "refund_request",
      entityId: id,
      oldValues: { status: RefundRequestStatus.PENDING },
      newValues: { status: RefundRequestStatus.APPROVED, adminNotes: truncateForAudit(adminNotes) },
    });
    return saved;
  }

  async reject(id: string, adminNotes: string, admin: User): Promise<RefundRequest> {
    const request = await this.getPendingRequest(id);
    request.status = RefundRequestStatus.REJECTED;
    request.adminNotes = adminNotes;
    request.reviewedBy = admin.id;
    request.reviewedAt = new Date();
    const saved = await this.refundRepo.save(request);
    await this.auditService.record({
      userId: admin.id,
      action: "refund.reject",
      entity: "refund_request",
      entityId: id,
      oldValues: { status: RefundRequestStatus.PENDING },
      newValues: { status: RefundRequestStatus.REJECTED, adminNotes: truncateForAudit(adminNotes) },
    });
    await this.notificationsService.notify({
      userId: request.userId,
      type: NotificationType.REFUND_REJECTED,
      title: "Yêu cầu hoàn tiền chưa được chấp nhận",
      message: `Quản trị viên đã xem xét và chưa chấp nhận yêu cầu hoàn tiền. Lý do: ${adminNotes}`,
      link: `/bien-nhan/${request.donationId}`,
      relatedId: id,
      email: true,
    });
    return saved;
  }

  // ---------- Hoàn tiền ----------

  /**
   * Hoàn toàn bộ một khoản đã xác nhận. Trong 1 transaction: đổi trạng thái có
   * điều kiện (chống hoàn 2 lần), gọi cổng thanh toán (lỗi → rollback), trừ số
   * liệu chiến dịch và trả lại suất quà. Khoản qua SePay (không có API hoàn) không
   * gọi cổng: admin đã chuyển khoản trả lại và phải nhập mã giao dịch thật.
   */
  async refundDonation(
    donationId: string,
    reason: string,
    /** `null` = hệ thống (hoàn tiền tự động). */
    actor: User | null,
    options: { viaRequest?: boolean; manual?: ManualTransferInput } = {},
  ): Promise<Donation> {
    const viaRequest = options.viaRequest ?? false;
    const donation = await this.donationRepo.findOne({ where: { id: donationId } });
    if (!donation) {
      throw new NotFoundException("Donation not found");
    }
    if (donation.status !== DonationStatus.COMPLETED) {
      throw new ConflictException("Chỉ hoàn được khoản ủng hộ đã xác nhận và chưa hoàn.");
    }
    // Đã gom tiền chuyển cho chủ dự án: Góp Mầm không còn giữ khoản này để hoàn.
    if (this.disbursementRepo && (await this.disbursementRepo.count({ where: { campaignId: donation.campaignId } })) > 0) {
      throw new ConflictException("Chiến dịch đã được giải ngân cho chủ dự án nên không hoàn tiền qua hệ thống được.");
    }
    const amount = Number(donation.amount);
    const refundedAt = new Date();
    const manualTransfer = needsManualRefund(donation.paymentMethod);
    const transferReference = options.manual?.transferReference?.trim();
    if (manualTransfer && !transferReference) {
      throw new BadRequestException(
        "Khoản ủng hộ qua SePay phải chuyển khoản hoàn thủ công: nhập mã giao dịch chuyển khoản đã thực hiện.",
      );
    }
    const refundMethod = manualTransfer ? RefundMethod.MANUAL_TRANSFER : RefundMethod.GATEWAY;
    const refundProofUrl =
      manualTransfer && options.manual?.proofMediaId && actor
        ? await this.resolveRefundProof(options.manual.proofMediaId, actor)
        : null;

    // Admin hoàn thẳng (trang Giao dịch, thẻ cảnh báo) trong khi hồ sơ hoàn do hệ thống mở còn chờ: đóng luôn hồ sơ đó.
    // Nếu để chờ thì không duyệt được nữa (khoản đã hoàn), chỉ còn cách từ chối và người ủng hộ nhận tin sai.
    const pendingRequest = viaRequest
      ? null
      : await this.refundRepo.findOne({ where: { donationId, status: RefundRequestStatus.PENDING } });

    const refundReference = await this.dataSource.transaction(async (manager) => {
      const claimed = await manager.update(
        Donation,
        { id: donationId, status: DonationStatus.COMPLETED },
        { status: DonationStatus.REFUNDED, refundedAt, refundReason: reason.slice(0, 500) },
      );
      if (!claimed.affected) {
        throw new ConflictException("Khoản ủng hộ vừa được xử lý bởi yêu cầu khác.");
      }
      let refundId: string;
      if (manualTransfer && transferReference) {
        refundId = transferReference;
      } else {
        const result = await this.paymentGateway.refundTransaction({
          transactionId: donation.transactionId ?? donation.id,
          amount,
          reason,
        });
        if (!result.success) {
          throw new BadGatewayException("Cổng thanh toán từ chối hoàn tiền. Vui lòng thử lại sau.");
        }
        refundId = result.refundId;
      }
      await manager.update(Donation, { id: donationId }, { refundReference: refundId, refundMethod, refundProofUrl });
      await manager
        .createQueryBuilder()
        .update(Campaign)
        .set({
          currentAmount: () => "GREATEST(current_amount - :amount, 0)",
          backerCount: () => "GREATEST(backer_count - 1, 0)",
        })
        .where("id = :id", { id: donation.campaignId })
        .setParameter("amount", amount)
        .execute();
      if (donation.rewardTierId) {
        await manager
          .createQueryBuilder()
          .update(RewardTier)
          .set({ claimedCount: () => "claimed_count - 1" })
          .where("id = :id", { id: donation.rewardTierId })
          .andWhere("claimed_count > 0")
          .execute();
      }
      if (pendingRequest) {
        await manager.update(
          RefundRequest,
          { id: pendingRequest.id, status: RefundRequestStatus.PENDING },
          { status: RefundRequestStatus.APPROVED, adminNotes: reason, reviewedBy: actor?.id ?? null, reviewedAt: refundedAt },
        );
      }
      return refundId;
    });

    await this.auditService.record({
      userId: actor?.id ?? null,
      action: "donation.refund",
      entity: "donation",
      entityId: donationId,
      oldValues: { status: DonationStatus.COMPLETED },
      newValues: {
        status: DonationStatus.REFUNDED,
        amount,
        campaignId: donation.campaignId,
        refundReference,
        refundMethod,
        refundProofUrl,
        reason: truncateForAudit(reason),
        viaRequest,
      },
    });
    if (pendingRequest) {
      await this.auditService.record({
        userId: actor?.id ?? null,
        action: "refund.approve",
        entity: "refund_request",
        entityId: pendingRequest.id,
        oldValues: { status: RefundRequestStatus.PENDING },
        newValues: { status: RefundRequestStatus.APPROVED, adminNotes: truncateForAudit(reason) },
      });
    }
    await this.notifyRefunded(donation, amount, refundReference).catch((error: Error) =>
      this.logger.error(`Không gửi được thông báo hoàn tiền ${donationId}: ${error.message}`),
    );
    return {
      ...donation,
      status: DonationStatus.REFUNDED,
      refundedAt,
      refundReference,
      refundReason: reason,
      refundMethod,
      refundProofUrl,
    } as Donation;
  }

  /** Chứng từ hoàn phải là ảnh `refund_proof` do chính admin đang thao tác tải lên. */
  private async resolveRefundProof(mediaId: string, actor: User): Promise<string> {
    const file = await this.mediaRepo.findOne({ where: { id: mediaId } });
    if (!file || file.purpose !== MediaPurpose.REFUND_PROOF) {
      throw new BadRequestException("Chứng từ không tồn tại hoặc không phải ảnh chứng từ hoàn tiền.");
    }
    if (file.ownerId !== actor.id) {
      throw new ForbiddenException("Chỉ dùng được chứng từ do chính bạn tải lên.");
    }
    return `${MEDIA_URL_PREFIX}${file.storageKey}`;
  }

  private async notifyRefunded(donation: Donation, amount: number, reference: string): Promise<void> {
    const campaign = await this.campaignRepo.findOne({ where: { id: donation.campaignId } });
    const title = campaign?.title ?? "chiến dịch";
    await this.notificationsService.notify([
      {
        userId: donation.userId,
        type: NotificationType.REFUND_APPROVED,
        title: "Khoản ủng hộ đã được hoàn",
        message: needsManualRefund(donation.paymentMethod)
          ? `Khoản ${money(amount)} cho chiến dịch "${title}" đã được hoàn bằng chuyển khoản về tài khoản bạn cung cấp (mã giao dịch ${reference}).`
          : `Khoản ${money(amount)} cho chiến dịch "${title}" đã được hoàn qua cổng thanh toán.`,
        link: `/bien-nhan/${donation.id}`,
        relatedId: donation.id,
        email: true,
      },
      ...(campaign && campaign.ownerId !== donation.userId
        ? [
            {
              userId: campaign.ownerId,
              type: NotificationType.DONATION_REFUNDED,
              title: "Một khoản ủng hộ đã được hoàn",
              message: `Chiến dịch "${title}" vừa hoàn ${money(amount)} cho người ủng hộ; số tiền đã huy động được cập nhật.`,
              link: "/dashboard",
              relatedId: campaign.id,
            },
          ]
        : []),
    ]);
  }

  // ---------- Đối soát ----------

  async reconcile(query: ReconciliationQueryDto, now = new Date()): Promise<ReconciliationReport> {
    const { from, to } = resolveRange(query, now);
    const campaignFilter: FindOptionsWhere<Donation> = query.campaignId ? { campaignId: query.campaignId } : {};
    const completed = await this.donationRepo.find({
      where: {
        ...campaignFilter,
        status: In([DonationStatus.COMPLETED, DonationStatus.REFUNDED]),
        completedAt: Between(from, to),
      },
    });
    const refunded = await this.donationRepo.find({
      where: { ...campaignFilter, status: DonationStatus.REFUNDED, refundedAt: Between(from, to) },
    });

    const byCampaign = new Map<string, { completedCount: number; completedAmount: number; refundedCount: number; refundedAmount: number }>();
    const bucket = (id: string) => {
      const b = byCampaign.get(id) ?? { completedCount: 0, completedAmount: 0, refundedCount: 0, refundedAmount: 0 };
      byCampaign.set(id, b);
      return b;
    };
    for (const d of completed) {
      const b = bucket(d.campaignId);
      b.completedCount += 1;
      b.completedAmount += Number(d.amount);
    }
    for (const d of refunded) {
      const b = bucket(d.campaignId);
      b.refundedCount += 1;
      b.refundedAmount += Number(d.amount);
    }

    // Chiến dịch lệch sổ luôn được liệt kê, kể cả khi không có giao dịch trong kỳ: badge "lệch" ở
    // thanh bên xét mọi chiến dịch, nên trang này phải chỉ ra được đúng chiến dịch đó.
    const mismatched = (await this.mismatchedCampaignIds()).filter(
      (id) => !byCampaign.has(id) && (!query.campaignId || id === query.campaignId),
    );
    const outside = new Set(mismatched);
    for (const id of mismatched) bucket(id);

    const ids = [...byCampaign.keys()];
    const campaigns = ids.length ? await this.campaignRepo.find({ where: { id: In(ids) } }) : [];
    const ledgerRows: Array<{ campaignId: string; total: string | number; backers: string | number }> = ids.length
      ? await this.donationRepo
          .createQueryBuilder("d")
          .select("d.campaign_id", "campaignId")
          .addSelect("COALESCE(SUM(d.amount), 0)", "total")
          .addSelect("COUNT(*)", "backers")
          .where("d.campaign_id IN (:...ids)", { ids })
          // Tiến độ chiến dịch gồm cả cam kết chưa trừ tiền (gây quỹ tất cả hoặc không).
          .andWhere("d.status IN (:...statuses)", { statuses: COUNTED_DONATION_STATUSES })
          .groupBy("d.campaign_id")
          .getRawMany()
      : [];
    const ledger = new Map(ledgerRows.map((r) => [r.campaignId, { amount: Number(r.total), backers: Number(r.backers) }]));

    const rows: CampaignReconciliation[] = campaigns
      .map((c) => {
        const b = byCampaign.get(c.id)!;
        const l = ledger.get(c.id) ?? { amount: 0, backers: 0 };
        const recordedAmount = Number(c.currentAmount);
        return {
          campaignId: c.id,
          title: c.title,
          ...b,
          netAmount: b.completedAmount - b.refundedAmount,
          recordedAmount,
          recordedBackers: c.backerCount,
          ledgerAmount: l.amount,
          ledgerBackers: l.backers,
          mismatch: Math.abs(recordedAmount - l.amount) > 0.5 || c.backerCount !== l.backers,
          ...(outside.has(c.id) ? { outsidePeriod: true } : {}),
        };
      })
      .sort((a, b) => Number(b.mismatch) - Number(a.mismatch) || b.completedAmount - a.completedAmount);

    const totals = rows.reduce(
      (acc, r) => ({
        completedCount: acc.completedCount + r.completedCount,
        completedAmount: acc.completedAmount + r.completedAmount,
        refundedCount: acc.refundedCount + r.refundedCount,
        refundedAmount: acc.refundedAmount + r.refundedAmount,
        netAmount: acc.netAmount + r.netAmount,
      }),
      { completedCount: 0, completedAmount: 0, refundedCount: 0, refundedAmount: 0, netAmount: 0 },
    );
    return {
      from: vnDay(from),
      to: vnDay(to),
      totals,
      campaigns: rows,
      mismatches: rows.filter((r) => r.mismatch).length,
    };
  }

  /** Mọi chiến dịch có `currentAmount`/`backerCount` khác tổng các khoản được tính trong sổ giao dịch. */
  async mismatchedCampaignIds(): Promise<string[]> {
    const rows: Array<{ id: string }> = await this.campaignRepo
      .createQueryBuilder("c")
      .select("c.id", "id")
      .leftJoin(
        (qb) =>
          qb
            .select("d.campaign_id", "campaignId")
            .addSelect("SUM(d.amount)", "total")
            .addSelect("COUNT(*)", "backers")
            .from(Donation, "d")
            .where("d.status IN (:...statuses)", { statuses: COUNTED_DONATION_STATUSES })
            .groupBy("d.campaign_id"),
        "l",
        "l.campaignId = c.id",
      )
      .where("ABS(c.current_amount - COALESCE(l.total, 0)) > 0.5 OR c.backer_count <> COALESCE(l.backers, 0)")
      .getRawMany();
    return rows.map((r) => r.id);
  }

  /**
   * Đưa số liệu lưu trên chiến dịch (`currentAmount`, `backerCount`, số suất quà đã nhận) về đúng sổ
   * giao dịch. Sổ `donations` là nguồn sự thật; các con số trên chiến dịch chỉ là bộ đếm được cộng/trừ
   * mỗi khi một khoản đổi trạng thái qua API. Lệch xảy ra khi trạng thái khoản bị đổi ngoài API (sửa
   * thẳng CSDL, nhập dump). Khóa dòng chiến dịch để không chen ngang một khoản đang được ghi nhận.
   */
  async recalculateCampaign(campaignId: string, admin: User): Promise<CampaignRecalculation> {
    const result = await this.dataSource.transaction(async (m) => {
      const campaign = await m.findOne(Campaign, { where: { id: campaignId }, lock: { mode: "pessimistic_write" } });
      if (!campaign) throw new NotFoundException("Campaign not found");
      const ledger = await m
        .createQueryBuilder(Donation, "d")
        .select("COALESCE(SUM(d.amount), 0)", "total")
        .addSelect("COUNT(*)", "backers")
        .where("d.campaign_id = :id", { id: campaignId })
        .andWhere("d.status IN (:...statuses)", { statuses: COUNTED_DONATION_STATUSES })
        .getRawOne<{ total: string | number; backers: string | number }>();
      const before = { amount: Number(campaign.currentAmount), backers: Number(campaign.backerCount) };
      const after = { amount: Number(ledger?.total ?? 0), backers: Number(ledger?.backers ?? 0) };
      const changed = Math.abs(before.amount - after.amount) > 0.5 || before.backers !== after.backers;
      if (changed) {
        await m.update(Campaign, { id: campaignId }, { currentAmount: after.amount, backerCount: after.backers });
      }

      const claims: Array<{ tierId: string; n: string | number }> = await m
        .createQueryBuilder(Donation, "d")
        .select("d.reward_tier_id", "tierId")
        .addSelect("COUNT(*)", "n")
        .where("d.campaign_id = :id", { id: campaignId })
        .andWhere("d.reward_tier_id IS NOT NULL")
        .andWhere("d.status IN (:...statuses)", { statuses: COUNTED_DONATION_STATUSES })
        .groupBy("d.reward_tier_id")
        .getRawMany();
      const claimed = new Map(claims.map((c) => [c.tierId, Number(c.n)]));
      const tiers = await m.find(RewardTier, { where: { campaignId } });
      const tierFixes = tiers
        .filter((t) => t.claimedCount !== (claimed.get(t.id) ?? 0))
        .map((t) => ({ id: t.id, before: t.claimedCount, after: claimed.get(t.id) ?? 0 }));
      for (const fix of tierFixes) {
        await m.update(RewardTier, { id: fix.id }, { claimedCount: fix.after });
      }
      return { campaign, before, after, changed, tierFixes };
    });

    if (result.changed || result.tierFixes.length) {
      await this.auditService.record({
        userId: admin.id,
        action: "finance.reconcile.recalculate",
        entity: "campaign",
        entityId: campaignId,
        oldValues: { currentAmount: result.before.amount, backerCount: result.before.backers },
        newValues: {
          currentAmount: result.after.amount,
          backerCount: result.after.backers,
          ...(result.tierFixes.length ? { rewardTiers: result.tierFixes } : {}),
        },
      });
    }
    return {
      campaignId,
      title: result.campaign.title,
      before: result.before,
      after: result.after,
      rewardTiersFixed: result.tierFixes.length,
      changed: result.changed || result.tierFixes.length > 0,
    };
  }

  /** CSV giao dịch trong kỳ (xác nhận hoặc hoàn trong kỳ). Người ủng hộ được giả danh hóa. */
  async exportCsv(query: ReconciliationQueryDto, actor: User, now = new Date()): Promise<{ filename: string; content: string; rows: number }> {
    const { from, to } = resolveRange(query, now);
    const campaignFilter: FindOptionsWhere<Donation> = query.campaignId ? { campaignId: query.campaignId } : {};
    const donations = await this.donationRepo.find({
      where: [
        { ...campaignFilter, status: In([DonationStatus.COMPLETED, DonationStatus.REFUNDED]), completedAt: Between(from, to) },
        { ...campaignFilter, status: DonationStatus.REFUNDED, refundedAt: Between(from, to) },
      ],
      relations: { campaign: true, rewardTier: true },
      order: { completedAt: "ASC" },
    });
    const header = [
      "ma_giao_dich", "thoi_gian_xac_nhan", "ma_chien_dich", "chien_dich", "so_tien", "tien_te", "trang_thai",
      "kenh_thanh_toan", "ma_cong_thanh_toan", "nguoi_ung_ho", "an_danh", "muc_qua",
      "thoi_gian_hoan", "ma_hoan_tien", "ly_do_hoan",
    ];
    const rows = donations.map((d) => [
      d.id, d.completedAt ?? "", d.campaignId, d.campaign?.title ?? "", Number(d.amount), d.currency, d.status,
      d.paymentMethod ?? "", d.transactionId ?? "", pseudonym(d.userId), d.isAnonymous ? "co" : "khong",
      d.rewardTier?.title ?? "", d.refundedAt ?? "", d.refundReference ?? "", d.refundReason ?? "",
    ]);
    await this.auditService.record({
      userId: actor.id,
      action: "finance.export",
      entity: "donation",
      newValues: { from: from.toISOString(), to: to.toISOString(), campaignId: query.campaignId ?? null, rows: rows.length },
    });
    return { filename: `doi-soat_${vnDay(from)}_${vnDay(to)}.csv`, content: toCsv(header, rows), rows: rows.length };
  }

  /**
   * CSV danh sách yêu cầu hoàn kèm tài khoản nhận để admin chuyển khoản trả lại. Có dữ liệu cá nhân
   * (tên, email, số tài khoản) nên chỉ admin tải được và mỗi lần xuất đều ghi audit.
   */
  async exportRefundsCsv(
    query: RefundExportQueryDto,
    actor: User,
    now = new Date(),
  ): Promise<{ filename: string; content: string; rows: number }> {
    const createdAt = vnDateRange(query.from, query.to);
    const requests = await this.refundRepo.find({
      where: { ...(query.status ? { status: query.status } : {}), ...(createdAt ? { createdAt } : {}) },
      relations: { donation: { campaign: true }, user: true },
      order: { createdAt: "ASC" },
      take: 5000,
    });
    const header = [
      "ma_yeu_cau", "thoi_gian_yeu_cau", "trang_thai", "ma_khoan_ung_ho", "ma_noi_dung_ck", "kenh_thanh_toan",
      "can_chuyen_khoan_tay", "so_tien", "chien_dich", "nguoi_ung_ho", "email", "ngan_hang", "so_tai_khoan",
      "chu_tai_khoan", "ly_do", "ghi_chu_admin", "thoi_gian_xu_ly", "ma_hoan_tien",
    ];
    const rows = requests.map((r) => [
      r.id, r.createdAt, r.status, r.donationId, r.donation?.transferCode ?? "", r.donation?.paymentMethod ?? "",
      needsManualRefund(r.donation?.paymentMethod) ? "co" : "khong", Number(r.donation?.amount ?? 0),
      r.donation?.campaign?.title ?? "", r.user?.name ?? "", r.user?.email ?? "", r.bankName ?? "",
      r.bankAccountNumber ?? "", r.bankAccountName ?? "", r.reason, r.adminNotes ?? "", r.reviewedAt ?? "",
      r.donation?.refundReference ?? "",
    ]);
    await this.auditService.record({
      userId: actor.id,
      action: "finance.export_refunds",
      entity: "refund_request",
      newValues: { status: query.status ?? null, from: query.from ?? null, to: query.to ?? null, rows: rows.length },
    });
    const day = vnDay(now);
    const period = query.from || query.to ? `_${query.from?.slice(0, 10) ?? "dau"}_${query.to?.slice(0, 10) ?? "nay"}` : "";
    return { filename: `hoan-tien_${query.status ?? "tat-ca"}${period}_${day}.csv`, content: toCsv(header, rows), rows: rows.length };
  }
}
