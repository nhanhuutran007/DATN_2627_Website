import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { InjectDataSource, InjectRepository } from "@nestjs/typeorm";
import { DataSource, In, Repository } from "typeorm";

import { AuditService } from "../../common/audit/audit.service";
import type { EmailGateway } from "../../integrations/email/email.gateway";
import { CampaignDisbursement } from "../campaigns/entities/campaign-disbursement.entity";
import { CampaignPayoutAccount } from "../campaigns/entities/campaign-payout-account.entity";
import { Campaign } from "../campaigns/entities/campaign.entity";
import { MediaFile, MediaPurpose } from "../media/entities/media-file.entity";
import { MEDIA_URL_PREFIX } from "../media/media.service";
import { NotificationType } from "../notifications/entities/notification.entity";
import { NotificationsService } from "../notifications/notifications.service";
import { User, UserRole } from "../users/entities/user.entity";
import { RequestBankChangeDto, ReviewBankChangeDto } from "./dto/organization.dto";
import { BankChangeStatus, OrganizationBankChange } from "./entities/organization-bank-change.entity";
import { Organization, OrganizationStatus } from "./entities/organization.entity";
import { CONTACT_COOLDOWN_DAYS, bankChangeBlockedUntil } from "./organization-contact";

type BankAccount = { bankName: string; bankAccountNumber: string; bankAccountName: string };

export type BankChangeView = {
  id: string;
  status: BankChangeStatus;
  organization: {
    id: string;
    slug: string;
    name: string;
    email: string;
    phone: string;
    status: OrganizationStatus;
    /** Lần đổi email/điện thoại liên hệ gần nhất: admin cảnh giác nếu vừa đổi trước khi xin đổi tài khoản. */
    contactChangedAt: Date | null;
  };
  requester: { id: string; name: string; email: string } | null;
  oldAccount: BankAccount | null;
  newAccount: BankAccount;
  documentUrl: string;
  reason: string;
  reviewNotes: string | null;
  reviewedAt: Date | null;
  syncedCampaigns: number;
  createdAt: Date;
};

const MIN_NOTES = 10;
const maskAccount = (value: string) => `•••• ${value.slice(-4)}`;
const describe = (a: BankAccount) => `${a.bankName} ${maskAccount(a.bankAccountNumber)} (${a.bankAccountName})`;
const sameAccount = (a: Partial<BankAccount>, b: BankAccount) =>
  (a.bankName ?? "").trim().toLowerCase() === b.bankName.trim().toLowerCase() &&
  a.bankAccountNumber === b.bankAccountNumber &&
  (a.bankAccountName ?? "").toUpperCase() === b.bankAccountName.toUpperCase();

function accountOf(organization: Pick<Organization, "bankName" | "bankAccountNumber" | "bankAccountName">): BankAccount | null {
  if (!organization.bankName || !organization.bankAccountNumber || !organization.bankAccountName) return null;
  return { bankName: organization.bankName, bankAccountNumber: organization.bankAccountNumber, bankAccountName: organization.bankAccountName };
}

/**
 * Đổi tài khoản ngân hàng của tổ chức đã xác minh. Tài khoản bị khóa sau khi xác minh vì đổi nơi nhận tiền
 * là cách chiếm tiền phổ biến, nên:
 * 1. chỉ người đại diện gửi yêu cầu, kèm OTP (ở controller) và ảnh văn bản đề nghị có dấu của tổ chức;
 * 2. admin so tài khoản cũ/mới rồi duyệt (kèm OTP) hoặc từ chối có lý do; mọi bước ghi nhật ký;
 * 3. duyệt thì cập nhật tài khoản tổ chức và tài khoản nhận tiền của mọi dự án chưa giải ngân, báo người
 *    đại diện, người tạo các dự án đó và gửi về email của tổ chức (chủ tài khoản thật biết nếu bị mạo danh);
 * 4. trong lúc chờ, các dự án của tổ chức tạm khóa giải ngân (xem `DisbursementsService`).
 */
@Injectable()
export class OrganizationBankChangesService {
  private readonly logger = new Logger(OrganizationBankChangesService.name);

  constructor(
    @InjectRepository(OrganizationBankChange)
    private readonly changeRepo: Repository<OrganizationBankChange>,
    @InjectRepository(Organization)
    private readonly organizationRepo: Repository<Organization>,
    @InjectRepository(Campaign)
    private readonly campaignRepo: Repository<Campaign>,
    @InjectRepository(CampaignDisbursement)
    private readonly disbursementRepo: Repository<CampaignDisbursement>,
    @InjectRepository(MediaFile)
    private readonly mediaRepo: Repository<MediaFile>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    @Inject("EmailGateway")
    private readonly emailGateway: EmailGateway,
  ) {}

  /** Yêu cầu gần nhất của tổ chức (mọi trạng thái), cho người đại diện và admin; null nếu chưa có. */
  async latest(organizationId: string, user: Pick<User, "id" | "role">): Promise<BankChangeView | null> {
    const organization = await this.getOrganization(organizationId);
    if (organization.representativeId !== user.id && user.role !== UserRole.ADMIN) {
      throw new ForbiddenException("Chỉ người đại diện tổ chức xem được yêu cầu đổi tài khoản.");
    }
    const change = await this.changeRepo.findOne({
      where: { organizationId },
      relations: { requester: true },
      order: { createdAt: "DESC" },
    });
    return change ? this.toView(change, organization) : null;
  }

  async request(organizationId: string, dto: RequestBankChangeDto, user: User): Promise<BankChangeView> {
    const organization = await this.getOrganization(organizationId);
    if (organization.representativeId !== user.id) {
      throw new ForbiddenException("Chỉ người đại diện tổ chức được yêu cầu đổi tài khoản ngân hàng.");
    }
    if (organization.status === OrganizationStatus.SUSPENDED) {
      throw new ConflictException("Tổ chức đang bị tạm ngưng nên chưa đổi được tài khoản ngân hàng. Vui lòng liên hệ Góp Mầm.");
    }
    if (organization.status !== OrganizationStatus.VERIFIED) {
      throw new ConflictException("Hồ sơ chưa được xác minh: bạn sửa tài khoản ngân hàng trực tiếp trong hồ sơ tổ chức.");
    }
    const current = accountOf(organization);
    if (!current) {
      throw new BadRequestException("Tổ chức chưa khai báo tài khoản ngân hàng: bạn khai báo trực tiếp trong hồ sơ tổ chức.");
    }
    const next: BankAccount = { bankName: dto.bankName, bankAccountNumber: dto.bankAccountNumber, bankAccountName: dto.bankAccountName };
    if (sameAccount(current, next)) {
      throw new BadRequestException("Tài khoản mới trùng với tài khoản hiện tại của tổ chức.");
    }
    const blockedUntil = bankChangeBlockedUntil(organization.contactChangedAt);
    if (blockedUntil) {
      throw new ConflictException(
        `Email hoặc số điện thoại liên hệ của tổ chức vừa đổi. Để email cũ kịp nhận cảnh báo, bạn gửi được yêu cầu đổi tài khoản sau ${CONTACT_COOLDOWN_DAYS} ngày, từ ${blockedUntil.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}.`,
      );
    }
    if (await this.changeRepo.exists({ where: { organizationId, status: BankChangeStatus.PENDING } })) {
      throw new ConflictException("Tổ chức đang có một yêu cầu đổi tài khoản chờ duyệt. Hủy yêu cầu đó nếu muốn gửi lại.");
    }
    await this.assertOwnDocument(dto.documentUrl, user);

    const saved = await this.changeRepo.save(
      this.changeRepo.create({
        organizationId,
        requestedBy: user.id,
        oldBankName: current.bankName,
        oldBankAccountNumber: current.bankAccountNumber,
        oldBankAccountName: current.bankAccountName,
        ...next,
        documentUrl: dto.documentUrl,
        reason: dto.reason,
        status: BankChangeStatus.PENDING,
        syncedCampaigns: 0,
      }),
    );
    await this.auditService.record({
      userId: user.id,
      action: "organization.bank_change.request",
      entity: "organization",
      entityId: organizationId,
      oldValues: { account: describe(current) },
      newValues: { requestId: saved.id, account: describe(next), reason: dto.reason },
    });

    const message = `Yêu cầu đổi tài khoản nhận tiền của tổ chức "${organization.name}" từ ${describe(current)} sang ${describe(next)} đã được gửi. Trong lúc chờ quản trị viên duyệt, các dự án của tổ chức tạm dừng giải ngân. Nếu không phải bạn thực hiện, hãy đổi mật khẩu và liên hệ Góp Mầm ngay.`;
    await this.notificationsService
      .notify({
        userId: user.id,
        type: NotificationType.SYSTEM,
        title: "Đã gửi yêu cầu đổi tài khoản ngân hàng",
        message,
        link: "/to-chuc/cua-toi",
        relatedId: organizationId,
        email: true,
        emailCategory: "organizations",
      })
      .catch(() => undefined);
    await this.emailOrganization(organization, user, "Yêu cầu đổi tài khoản ngân hàng của tổ chức", [
      message.replace("đã được gửi", `vừa được ${user.name} gửi lên Góp Mầm`),
    ]);
    await this.notifyAdmins(
      "Yêu cầu đổi tài khoản ngân hàng tổ chức",
      `${organization.name} yêu cầu đổi tài khoản nhận tiền sang ${describe(next)}. Đối chiếu văn bản đề nghị trước khi duyệt.`,
      saved.id,
    );
    saved.requester = user;
    return this.toView(saved, organization);
  }

  /** Người đại diện hủy yêu cầu đang chờ (vd. nhập nhầm tài khoản). */
  async cancel(organizationId: string, user: User): Promise<void> {
    const organization = await this.getOrganization(organizationId);
    if (organization.representativeId !== user.id) {
      throw new ForbiddenException("Chỉ người đại diện tổ chức được hủy yêu cầu đổi tài khoản.");
    }
    const pending = await this.changeRepo.findOne({ where: { organizationId, status: BankChangeStatus.PENDING } });
    if (!pending) throw new NotFoundException("Không có yêu cầu đổi tài khoản nào đang chờ duyệt.");
    const result = await this.changeRepo.update(
      { id: pending.id, status: BankChangeStatus.PENDING },
      { status: BankChangeStatus.CANCELLED },
    );
    if (!result.affected) throw new ConflictException("Yêu cầu vừa được quản trị viên xử lý, vui lòng tải lại trang.");
    await this.auditService.record({
      userId: user.id,
      action: "organization.bank_change.cancel",
      entity: "organization",
      entityId: organizationId,
      oldValues: { requestId: pending.id, status: BankChangeStatus.PENDING },
      newValues: { status: BankChangeStatus.CANCELLED },
    });
  }

  /** Hàng chờ của admin; mặc định yêu cầu đang chờ, cũ nhất trước. */
  async adminList(status: BankChangeStatus = BankChangeStatus.PENDING): Promise<BankChangeView[]> {
    const rows = await this.changeRepo.find({
      where: { status },
      relations: { requester: true, organization: true },
      order: { createdAt: status === BankChangeStatus.PENDING ? "ASC" : "DESC" },
      take: 100,
    });
    return rows.map((row) => this.toView(row, row.organization as Organization));
  }

  async review(id: string, dto: ReviewBankChangeDto, admin: User): Promise<BankChangeView> {
    const change = await this.changeRepo.findOne({ where: { id }, relations: { requester: true } });
    if (!change) throw new NotFoundException("Không tìm thấy yêu cầu đổi tài khoản.");
    if (change.status !== BankChangeStatus.PENDING) throw new ConflictException("Yêu cầu này đã được xử lý.");
    const organization = await this.getOrganization(change.organizationId);
    if (organization.representativeId === admin.id) {
      throw new ForbiddenException("Không tự duyệt yêu cầu của tổ chức mình đại diện.");
    }
    const notes = dto.notes?.trim() ?? "";
    return dto.decision === "rejected"
      ? this.reject(change, organization, notes, admin)
      : this.approve(change, organization, notes, admin);
  }

  private async reject(change: OrganizationBankChange, organization: Organization, notes: string, admin: User): Promise<BankChangeView> {
    if (notes.length < MIN_NOTES) {
      throw new BadRequestException("Cần ghi rõ lý do từ chối (ít nhất 10 ký tự) để người đại diện biết phải làm gì.");
    }
    const reviewedAt = new Date();
    const result = await this.changeRepo.update(
      { id: change.id, status: BankChangeStatus.PENDING },
      { status: BankChangeStatus.REJECTED, reviewedBy: admin.id, reviewedAt, reviewNotes: notes },
    );
    if (!result.affected) throw new ConflictException("Yêu cầu vừa được xử lý hoặc bị hủy.");
    Object.assign(change, { status: BankChangeStatus.REJECTED, reviewedBy: admin.id, reviewedAt, reviewNotes: notes });
    await this.auditService.record({
      userId: admin.id,
      action: "organization.bank_change.reject",
      entity: "organization",
      entityId: organization.id,
      oldValues: { requestId: change.id, status: BankChangeStatus.PENDING },
      newValues: { status: BankChangeStatus.REJECTED, notes },
    });
    await this.notificationsService
      .notify({
        userId: organization.representativeId,
        type: NotificationType.SYSTEM,
        title: "Yêu cầu đổi tài khoản ngân hàng chưa được duyệt",
        message: `Yêu cầu đổi tài khoản của tổ chức "${organization.name}" chưa được duyệt. Lý do: ${notes} Tổ chức tiếp tục nhận tiền vào tài khoản cũ và việc giải ngân được mở lại.`,
        link: "/to-chuc/cua-toi",
        relatedId: organization.id,
        email: true,
        emailCategory: "organizations",
      })
      .catch(() => undefined);
    return this.toView(change, organization);
  }

  private async approve(change: OrganizationBankChange, organization: Organization, notes: string, admin: User): Promise<BankChangeView> {
    if (organization.status !== OrganizationStatus.VERIFIED) {
      throw new ConflictException("Tổ chức không còn ở trạng thái đã xác minh. Mở lại tổ chức trước khi duyệt đổi tài khoản.");
    }
    const next: BankAccount = {
      bankName: change.bankName,
      bankAccountNumber: change.bankAccountNumber,
      bankAccountName: change.bankAccountName,
    };
    const previous = accountOf(organization);
    const reviewedAt = new Date();

    // Một giao dịch: duyệt yêu cầu (có điều kiện theo trạng thái), đổi tài khoản tổ chức và đồng bộ tài khoản
    // nhận tiền của các dự án chưa giải ngân. Dự án đã giải ngân giữ nguyên để khớp chứng từ đã chuyển.
    const synced = await this.dataSource.transaction(async (manager) => {
      const changes = manager.getRepository(OrganizationBankChange);
      const claimed = await changes.update(
        { id: change.id, status: BankChangeStatus.PENDING },
        { status: BankChangeStatus.APPROVED, reviewedBy: admin.id, reviewedAt, reviewNotes: notes || null },
      );
      if (!claimed.affected) throw new ConflictException("Yêu cầu vừa được xử lý hoặc bị hủy.");
      await manager.getRepository(Organization).update({ id: organization.id }, next);

      const campaigns = await manager.getRepository(Campaign).find({
        where: { organizationId: organization.id },
        select: { id: true, title: true, ownerId: true },
      });
      const ids = campaigns.map((campaign) => campaign.id);
      const disbursed = ids.length
        ? new Set(
            (await manager.getRepository(CampaignDisbursement).find({ where: { campaignId: In(ids) }, select: { campaignId: true } })).map(
              (row) => row.campaignId,
            ),
          )
        : new Set<string>();
      const open = campaigns.filter((campaign) => !disbursed.has(campaign.id));
      const payouts = manager.getRepository(CampaignPayoutAccount);
      const existing = open.length
        ? await payouts.find({ where: { campaignId: In(open.map((campaign) => campaign.id)) }, select: { campaignId: true } })
        : [];
      if (existing.length) {
        await payouts.update({ campaignId: In(existing.map((row) => row.campaignId)) }, { ...next, updatedBy: admin.id });
      }
      await changes.update({ id: change.id }, { syncedCampaigns: existing.length });
      const syncedIds = new Set(existing.map((row) => row.campaignId));
      return open.filter((campaign) => syncedIds.has(campaign.id));
    });

    Object.assign(organization, next);
    Object.assign(change, {
      status: BankChangeStatus.APPROVED,
      reviewedBy: admin.id,
      reviewedAt,
      reviewNotes: notes || null,
      syncedCampaigns: synced.length,
    });
    await this.auditService.record({
      userId: admin.id,
      action: "organization.bank_change.approve",
      entity: "organization",
      entityId: organization.id,
      oldValues: { account: previous ? describe(previous) : null },
      newValues: { requestId: change.id, account: describe(next), syncedCampaignIds: synced.map((campaign) => campaign.id), notes: notes || null },
    });

    const message = `Tài khoản nhận tiền của tổ chức "${organization.name}" đã được đổi sang ${describe(next)}. ${synced.length} dự án chưa giải ngân đã chuyển sang tài khoản mới; việc giải ngân được mở lại.`;
    await this.notificationsService
      .notify({
        userId: organization.representativeId,
        type: NotificationType.SYSTEM,
        title: "Đã đổi tài khoản ngân hàng của tổ chức",
        message: `${message} Nếu không phải bạn yêu cầu, hãy liên hệ Góp Mầm ngay.`,
        link: "/to-chuc/cua-toi",
        relatedId: organization.id,
        email: true,
        emailCategory: "organizations",
      })
      .catch(() => undefined);
    const owners = [...new Set(synced.map((campaign) => campaign.ownerId))].filter((id) => id !== organization.representativeId);
    if (owners.length) {
      await this.notificationsService
        .notify(
          owners.map((userId) => ({
            userId,
            type: NotificationType.SYSTEM,
            title: "Tài khoản nhận tiền của dự án đã đổi",
            message: `Tổ chức "${organization.name}" đã đổi tài khoản ngân hàng. Dự án bạn tạo cho tổ chức sẽ nhận tiền vào ${describe(next)}.`,
            link: "/dashboard",
            relatedId: organization.id,
            email: true,
            emailCategory: "campaign_owner" as const,
          })),
        )
        .catch(() => undefined);
    }
    const requester = (change.requester as User | undefined) ?? null;
    await this.emailOrganization(organization, requester, "Tài khoản ngân hàng của tổ chức đã được đổi", [
      `${message} Nếu tổ chức không yêu cầu thay đổi này, hãy liên hệ Góp Mầm ngay để được tạm khóa giải ngân.`,
    ]);
    return this.toView(change, organization);
  }

  /**
   * Gửi về email liên hệ của tổ chức (khác email tài khoản người đại diện): nếu tài khoản người đại diện bị
   * chiếm, tổ chức vẫn biết có người đổi nơi nhận tiền. Bỏ qua khi trùng email người đại diện (đã nhận rồi).
   */
  private async emailOrganization(organization: Organization, representative: Pick<User, "email"> | null, subject: string, paragraphs: string[]): Promise<void> {
    if (!organization.email) return;
    if (representative?.email && representative.email.toLowerCase() === organization.email.toLowerCase()) return;
    await this.emailGateway
      .sendNotification({ to: organization.email, name: organization.name, subject, paragraphs, category: "organizations" })
      .catch((error: Error) => this.logger.error(`Không gửi được email tới tổ chức ${organization.id}: ${error.message}`));
  }

  private async notifyAdmins(title: string, message: string, relatedId: string): Promise<void> {
    const admins = await this.userRepo.find({ where: { role: UserRole.ADMIN }, select: { id: true } }).catch(() => []);
    if (admins.length === 0) return;
    await this.notificationsService
      .notify(
        admins.map((admin) => ({ userId: admin.id, type: NotificationType.SYSTEM, title, message, link: "/admin/to-chuc", relatedId })),
      )
      .catch(() => undefined);
  }

  /** Văn bản đề nghị phải là ảnh chính người đại diện tải lên Góp Mầm (không dùng ảnh của người khác). */
  private async assertOwnDocument(documentUrl: string, user: Pick<User, "id">): Promise<void> {
    if (!documentUrl.startsWith(MEDIA_URL_PREFIX)) {
      throw new BadRequestException("Vui lòng tải ảnh văn bản đề nghị lên Góp Mầm.");
    }
    const media = await this.mediaRepo.findOne({
      where: { storageKey: documentUrl.slice(MEDIA_URL_PREFIX.length) },
      select: { id: true, ownerId: true, purpose: true },
    });
    if (!media || media.ownerId !== user.id || media.purpose !== MediaPurpose.ORGANIZATION_DOCUMENT) {
      throw new BadRequestException("Ảnh văn bản đề nghị không hợp lệ, vui lòng tải lên lại.");
    }
  }

  private async getOrganization(id: string): Promise<Organization> {
    const organization = await this.organizationRepo.findOneBy({ id });
    if (!organization) throw new NotFoundException("Organization not found");
    return organization;
  }

  private toView(change: OrganizationBankChange, organization: Organization): BankChangeView {
    const requester = change.requester as User | undefined;
    return {
      id: change.id,
      status: change.status,
      organization: {
        id: organization.id,
        slug: organization.slug,
        name: organization.name,
        email: organization.email,
        phone: organization.phone,
        status: organization.status,
        contactChangedAt: organization.contactChangedAt ?? null,
      },
      requester: requester ? { id: requester.id, name: requester.name, email: requester.email } : null,
      oldAccount: change.oldBankAccountNumber
        ? { bankName: change.oldBankName ?? "", bankAccountNumber: change.oldBankAccountNumber, bankAccountName: change.oldBankAccountName ?? "" }
        : null,
      newAccount: { bankName: change.bankName, bankAccountNumber: change.bankAccountNumber, bankAccountName: change.bankAccountName },
      documentUrl: change.documentUrl,
      reason: change.reason,
      reviewNotes: change.reviewNotes ?? null,
      reviewedAt: change.reviewedAt ?? null,
      syncedCampaigns: change.syncedCampaigns ?? 0,
      createdAt: change.createdAt,
    };
  }
}
