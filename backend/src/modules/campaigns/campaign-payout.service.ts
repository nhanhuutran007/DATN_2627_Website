import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { AuditService } from "../../common/audit/audit.service";
import { NotificationType } from "../notifications/entities/notification.entity";
import { NotificationsService } from "../notifications/notifications.service";
import { Organization } from "../organizations/entities/organization.entity";
import { OrganizationAccessService } from "../organizations/organization-access.service";
import { UserBankAccount } from "../users/entities/user-bank-account.entity";
import { User, UserRole } from "../users/entities/user.entity";
import { CampaignDisbursement } from "./entities/campaign-disbursement.entity";
import { CampaignPayoutAccount } from "./entities/campaign-payout-account.entity";
import { Campaign, CampaignStatus } from "./entities/campaign.entity";

export type PayoutAccountInput = { bankName: string; bankAccountNumber: string; bankAccountName: string };

export type PayoutAccountView = {
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
  updatedAt: Date;
};

export type PayoutDisbursementView = {
  amount: number;
  donationCount: number;
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
  transferReference: string;
  proofUrl: string | null;
  disbursedAt: Date;
};

/** Dự án đã chốt kết quả: không cho chủ dự án tự đổi tài khoản nhận tiền nữa. */
const PAYOUT_LOCKED_STATUSES: CampaignStatus[] = [
  CampaignStatus.SUCCESS,
  CampaignStatus.ENDED,
  CampaignStatus.FAILED,
  CampaignStatus.CANCELLED,
];

const maskAccount = (value: string) => `•••• ${value.slice(-4)}`;
const sameAccount = (
  a: { bankName?: string | null; bankAccountNumber?: string | null; bankAccountName?: string | null },
  b: PayoutAccountInput,
) =>
  (a.bankName ?? "").trim().toLowerCase() === b.bankName.trim().toLowerCase() &&
  a.bankAccountNumber === b.bankAccountNumber &&
  (a.bankAccountName ?? "").toUpperCase() === b.bankAccountName.toUpperCase();
const describe = (a: PayoutAccountInput) => `${a.bankName} ${maskAccount(a.bankAccountNumber)} (${a.bankAccountName})`;

/**
 * Tài khoản nhận tiền của chiến dịch. Chủ dự án khai báo/đổi (cần mã OTP vì đổi tài khoản là
 * cách chiếm tiền phổ biến khi lộ phiên đăng nhập); admin xem đầy đủ để chuyển khoản tay.
 * Mỗi lần đổi đều ghi nhật ký và gửi email báo chủ dự án.
 */
@Injectable()
export class CampaignPayoutService {
  constructor(
    @InjectRepository(CampaignPayoutAccount)
    private readonly payoutRepo: Repository<CampaignPayoutAccount>,
    @InjectRepository(Campaign)
    private readonly campaignRepo: Repository<Campaign>,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    @Optional()
    @InjectRepository(CampaignDisbursement)
    private readonly disbursementRepo: Repository<CampaignDisbursement> | null = null,
    @Optional()
    @InjectRepository(UserBankAccount)
    private readonly userBankRepo: Repository<UserBankAccount> | null = null,
    @Optional()
    @InjectRepository(Organization)
    private readonly organizationRepo: Repository<Organization> | null = null,
    @Optional()
    @Inject(OrganizationAccessService)
    private readonly access: OrganizationAccessService | null = null,
  ) {}

  /** Chủ dự án, admin hoặc người đại diện tổ chức thụ hưởng (xem trước khi phát hành); `null` = chưa khai báo. */
  async get(campaignId: string, viewer: Pick<User, "id" | "role">): Promise<PayoutAccountView | null> {
    const campaign = await this.getCampaign(campaignId);
    if (campaign.ownerId !== viewer.id && viewer.role !== UserRole.ADMIN && !(await this.isRepresentative(campaign, viewer))) {
      throw new NotFoundException("Campaign not found");
    }
    // Người tạo đã rời đội ngũ tổ chức không xem tài khoản ngân hàng của tổ chức nữa.
    if (campaign.ownerId === viewer.id && this.access && (await this.access.isFormerTeamOwner(campaign))) {
      throw new NotFoundException("Campaign not found");
    }
    const account = await this.payoutRepo.findOne({ where: { campaignId } });
    return account ? this.toView(account) : null;
  }

  /**
   * Các tài khoản (khác nhau) chủ dự án đã khai báo ở những chiến dịch trước, mới nhất trước —
   * để form tạo chiến dịch gợi ý dùng lại (như Kickstarter), mỗi chiến dịch vẫn lưu riêng.
   * Tài khoản ngân hàng trong hồ sơ (Cài đặt → Ngân hàng) luôn đứng đầu để được điền sẵn.
   */
  async listMine(owner: Pick<User, "id">): Promise<Array<Omit<PayoutAccountView, "updatedAt">>> {
    const rows = await this.payoutRepo
      .createQueryBuilder("p")
      .innerJoin(Campaign, "c", "c.id = p.campaign_id")
      .where("c.owner_id = :ownerId", { ownerId: owner.id })
      .orderBy("p.updated_at", "DESC")
      .take(50)
      .getMany();
    const profile = await this.userBankRepo?.findOne({ where: { userId: owner.id } });
    const seen = new Set<string>();
    const result: Array<Omit<PayoutAccountView, "updatedAt">> = [];
    for (const row of profile ? [profile, ...rows] : rows) {
      const key = `${row.bankName}|${row.bankAccountNumber}|${row.bankAccountName}`.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ bankName: row.bankName, bankAccountNumber: row.bankAccountNumber, bankAccountName: row.bankAccountName });
    }
    return result.slice(0, 5);
  }

  /** Lần giải ngân của chiến dịch (chủ dự án hoặc admin); `null` = chưa giải ngân. */
  async disbursement(campaignId: string, viewer: Pick<User, "id" | "role">): Promise<PayoutDisbursementView | null> {
    await this.get(campaignId, viewer);
    const row = await this.disbursementRepo?.findOne({ where: { campaignId } });
    return row
      ? {
          amount: Number(row.amount),
          donationCount: row.donationCount,
          bankName: row.bankName,
          bankAccountNumber: row.bankAccountNumber,
          bankAccountName: row.bankAccountName,
          transferReference: row.transferReference,
          proofUrl: row.proofUrl ?? null,
          disbursedAt: row.disbursedAt,
        }
      : null;
  }

  async set(campaignId: string, input: PayoutAccountInput, owner: Pick<User, "id">): Promise<PayoutAccountView> {
    const campaign = await this.getCampaign(campaignId);
    if (campaign.ownerId !== owner.id) {
      throw new ForbiddenException("Chỉ chủ dự án được khai báo tài khoản nhận tiền.");
    }
    // Như Kickstarter: dự án đã chốt kết quả thì khóa tài khoản nhận tiền — tiền sắp (hoặc đã) được chuyển vào tài khoản
    // đã khai báo, đổi lúc này là dấu hiệu chiếm tài khoản. Cần đổi thật thì liên hệ Góp Mầm để admin xác minh.
    if (PAYOUT_LOCKED_STATUSES.includes(campaign.status)) {
      throw new ConflictException(
        "Dự án đã kết thúc nên tài khoản nhận tiền đã được khóa. Nếu cần đổi, vui lòng liên hệ Góp Mầm để được xác minh.",
      );
    }
    // Dự án gây quỹ cho tổ chức: tiền chỉ được chuyển vào tài khoản đứng tên tổ chức.
    if (campaign.organizationId && this.organizationRepo) {
      const organization = await this.organizationRepo.findOneBy({ id: campaign.organizationId });
      if (!organization || !sameAccount(organization, input)) {
        throw new BadRequestException("Dự án gây quỹ cho tổ chức chỉ nhận tiền vào tài khoản ngân hàng của tổ chức.");
      }
    }
    const previous = await this.payoutRepo.findOne({ where: { campaignId } });
    await this.payoutRepo.save(
      this.payoutRepo.create({
        campaignId,
        bankName: input.bankName,
        bankAccountNumber: input.bankAccountNumber,
        bankAccountName: input.bankAccountName,
        updatedBy: owner.id,
      }),
    );
    await this.auditService.record({
      userId: owner.id,
      action: previous ? "campaign.payout.update" : "campaign.payout.create",
      entity: "campaign",
      entityId: campaignId,
      ...(previous ? { oldValues: { account: describe(previous) } } : {}),
      newValues: { account: describe(input) },
    });
    await this.notificationsService
      .notify({
        userId: owner.id,
        type: NotificationType.SYSTEM,
        title: previous ? "Đã đổi tài khoản nhận tiền" : "Đã lưu tài khoản nhận tiền",
        message: `Tài khoản nhận tiền của “${campaign.title}” là ${describe(input)}. Nếu không phải bạn thực hiện, hãy đổi mật khẩu và liên hệ Góp Mầm ngay.`,
        link: "/dashboard",
        relatedId: campaignId,
        email: true,
        emailCategory: "campaign_owner",
      })
      .catch(() => undefined);
    // Đọc lại để có `updated_at` đúng của bản ghi vừa lưu.
    const saved = await this.payoutRepo.findOneOrFail({ where: { campaignId } });
    return this.toView(saved);
  }

  /**
   * Dự án gây quỹ cho tổ chức: đặt tài khoản nhận tiền đúng bằng tài khoản của tổ chức (không cần OTP vì
   * tài khoản do tổ chức khai báo, người tạo dự án không chọn được). Không đổi gì nếu đã khớp.
   */
  async useOrganizationAccount(
    campaignId: string,
    organization: Pick<Organization, "name" | "bankName" | "bankAccountNumber" | "bankAccountName">,
    actor: Pick<User, "id">,
  ): Promise<void> {
    if (!organization.bankName || !organization.bankAccountNumber || !organization.bankAccountName) return;
    const input: PayoutAccountInput = {
      bankName: organization.bankName,
      bankAccountNumber: organization.bankAccountNumber,
      bankAccountName: organization.bankAccountName,
    };
    const previous = await this.payoutRepo.findOne({ where: { campaignId } });
    if (previous && sameAccount(previous, input)) return;
    await this.payoutRepo.save(this.payoutRepo.create({ campaignId, ...input, updatedBy: actor.id }));
    await this.auditService.record({
      userId: actor.id,
      action: "campaign.payout.organization",
      entity: "campaign",
      entityId: campaignId,
      ...(previous ? { oldValues: { account: describe(previous) } } : {}),
      newValues: { account: describe(input), organization: organization.name },
    });
  }

  /**
   * Dự án bỏ gắn tổ chức (chuyển thành dự án cá nhân): xóa tài khoản nhận tiền nếu đó là tài khoản của tổ chức
   * cũ, để người tạo phải tự khai báo tài khoản của mình (kèm OTP) trước khi gửi duyệt.
   */
  async releaseOrganizationAccount(campaignId: string, organizationId: string, actor: Pick<User, "id">): Promise<void> {
    const previous = await this.payoutRepo.findOne({ where: { campaignId } });
    if (!previous || !this.organizationRepo) return;
    const organization = await this.organizationRepo.findOneBy({ id: organizationId });
    if (!organization?.bankName || !organization.bankAccountNumber || !organization.bankAccountName) return;
    const orgAccount: PayoutAccountInput = {
      bankName: organization.bankName,
      bankAccountNumber: organization.bankAccountNumber,
      bankAccountName: organization.bankAccountName,
    };
    if (!sameAccount(previous, orgAccount)) return;
    await this.payoutRepo.delete({ campaignId });
    await this.auditService.record({
      userId: actor.id,
      action: "campaign.payout.organization_removed",
      entity: "campaign",
      entityId: campaignId,
      oldValues: { account: describe(previous), organization: organization.name },
    });
  }

  private async getCampaign(id: string): Promise<Campaign> {
    const campaign = await this.campaignRepo.findOne({ where: { id } });
    if (!campaign) throw new NotFoundException("Campaign not found");
    return campaign;
  }

  private async isRepresentative(campaign: Campaign, viewer: Pick<User, "id">): Promise<boolean> {
    if (!campaign.organizationId || !this.organizationRepo) return false;
    const organization = await this.organizationRepo.findOneBy({ id: campaign.organizationId });
    return organization?.representativeId === viewer.id;
  }

  private toView(account: CampaignPayoutAccount): PayoutAccountView {
    return {
      bankName: account.bankName,
      bankAccountNumber: account.bankAccountNumber,
      bankAccountName: account.bankAccountName,
      updatedAt: account.updatedAt,
    };
  }
}
