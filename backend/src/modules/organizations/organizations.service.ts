import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { InjectRepository, getRepositoryToken } from "@nestjs/typeorm";
import { In, Like, Not, Repository, type FindOptionsWhere } from "typeorm";

import { AuditService } from "../../common/audit/audit.service";
import { Campaign, CampaignStatus } from "../campaigns/entities/campaign.entity";
import { MediaFile, MediaPurpose } from "../media/entities/media-file.entity";
import { MEDIA_URL_PREFIX } from "../media/media.service";
import { NotificationType } from "../notifications/entities/notification.entity";
import { NotificationsService } from "../notifications/notifications.service";
import type { EmailGateway } from "../../integrations/email/email.gateway";
import { BankChangeStatus, OrganizationBankChange } from "./entities/organization-bank-change.entity";
import { CONTACT_COOLDOWN_DAYS } from "./organization-contact";
import { OrganizationAccessService } from "./organization-access.service";
import { actorUserId, type SystemActor } from "../../common/system-actor";
import { isVerifiedCreator } from "../users/creator-verification";
import { User, UserRole, UserStatus } from "../users/entities/user.entity";
import {
  AdminOrganizationQueryDto,
  CreateOrganizationDto,
  OrganizationQueryDto,
  ReviewOrganizationDto,
  TransferRepresentativeDto,
  UpdateOrganizationDto,
} from "./dto/organization.dto";
import { OrganizationMember } from "./entities/organization-member.entity";
import { Organization, OrganizationStatus } from "./entities/organization.entity";

/** Một tài khoản đại diện tối đa chừng này tổ chức (không tính hồ sơ bị từ chối). */
export const MAX_ORGANIZATIONS_PER_USER = 3;

/** Trùng đường dẫn cố định của frontend (`/to-chuc/dang-ky`, `/to-chuc/cua-toi`). */
const RESERVED_SLUGS = ["dang-ky", "cua-toi"];

/** Thông tin pháp lý: khóa sau khi xác minh, muốn đổi phải liên hệ admin. */
const LEGAL_FIELDS = ["name", "type", "registrationNumber", "issuedBy", "documentUrl", "representativeTitle"] as const;

/**
 * Tài khoản nhận tiền của tổ chức: khóa sau khi xác minh (đổi nơi nhận tiền là cách chiếm tiền phổ biến),
 * trừ khi hồ sơ cũ chưa khai báo thì người đại diện được bổ sung lần đầu.
 */
const BANK_FIELDS = ["bankName", "bankAccountNumber", "bankAccountName"] as const;

/**
 * Liên hệ chính thức của tổ chức: email là nơi nhận cảnh báo đổi tài khoản ngân hàng, số điện thoại để admin gọi
 * xác nhận. Chỉ người đại diện đổi được; đổi sau khi xác minh thì báo về email cũ và ghi `contactChangedAt`.
 */
const CONTACT_FIELDS = ["email", "phone"] as const;

/**
 * Hồ sơ còn "sống" (chặn trùng số giấy phép); hồ sơ bị từ chối hoặc bị thu hồi không giữ chỗ — giấy phép bị
 * kẻ gian dùng trước thì tổ chức thật vẫn đăng ký lại được.
 */
const ACTIVE_STATUSES = [
  OrganizationStatus.PENDING,
  OrganizationStatus.NEEDS_INFO,
  OrganizationStatus.VERIFIED,
  OrganizationStatus.SUSPENDED,
];

/**
 * Chiến dịch hiện trong danh sách công khai (khớp `PUBLIC_STATUSES` của CampaignsService) — số chiến dịch
 * và tổng đã huy động trên trang tổ chức phải khớp đúng các chiến dịch người xem thấy.
 */
const PUBLISHED_CAMPAIGN_STATUSES = [
  CampaignStatus.ACTIVE,
  CampaignStatus.SUCCESS,
  CampaignStatus.ENDED,
];

/**
 * Ma trận quyết định của admin: chờ xác minh → xác minh / yêu cầu bổ sung / từ chối;
 * đang chờ bổ sung vẫn xác minh hoặc từ chối được; đã xác minh ⇄ tạm ngưng; đã xác minh hoặc đang tạm ngưng
 * thì thu hồi được (vĩnh viễn, không mở lại).
 */
const REVIEW_TRANSITIONS: Record<OrganizationStatus, OrganizationStatus[]> = {
  [OrganizationStatus.PENDING]: [OrganizationStatus.VERIFIED, OrganizationStatus.NEEDS_INFO, OrganizationStatus.REJECTED],
  [OrganizationStatus.NEEDS_INFO]: [OrganizationStatus.VERIFIED, OrganizationStatus.REJECTED],
  [OrganizationStatus.VERIFIED]: [OrganizationStatus.SUSPENDED, OrganizationStatus.REVOKED],
  [OrganizationStatus.SUSPENDED]: [OrganizationStatus.VERIFIED, OrganizationStatus.REVOKED],
  [OrganizationStatus.REJECTED]: [],
  [OrganizationStatus.REVOKED]: [],
};

/** Đổi được người đại diện khi hồ sơ còn hiệu lực (không đổi cho hồ sơ bị từ chối/thu hồi). */
const TRANSFERABLE_STATUSES = [
  OrganizationStatus.PENDING,
  OrganizationStatus.NEEDS_INFO,
  OrganizationStatus.VERIFIED,
  OrganizationStatus.SUSPENDED,
];

const REVIEW_MESSAGES: Record<OrganizationStatus, { title: string; message: string } | null> = {
  [OrganizationStatus.VERIFIED]: {
    title: "Tổ chức đã được xác minh",
    message: "Trang tổ chức đã hiển thị công khai và mọi người có thể bắt đầu gây quỹ cho tổ chức của bạn.",
  },
  [OrganizationStatus.NEEDS_INFO]: {
    title: "Hồ sơ tổ chức cần bổ sung",
    message: "Quản trị viên cần thêm thông tin để xác minh tổ chức. Xem ghi chú và cập nhật hồ sơ.",
  },
  [OrganizationStatus.REJECTED]: {
    title: "Hồ sơ tổ chức chưa được chấp nhận",
    message: "Hồ sơ đăng ký tổ chức không đạt yêu cầu xác minh. Xem lý do trong trang tổ chức của bạn.",
  },
  [OrganizationStatus.SUSPENDED]: {
    title: "Tổ chức tạm ngưng nhận gây quỹ",
    message:
      "Trang tổ chức tạm ẩn, không nhận chiến dịch mới và các dự án đang gây quỹ của tổ chức được tạm dừng (thời gian tạm dừng được bù khi mở lại). Xem lý do trong trang tổ chức của bạn.",
  },
  [OrganizationStatus.REVOKED]: {
    title: "Tổ chức đã bị thu hồi xác minh",
    message:
      "Góp Mầm đã thu hồi xác minh của tổ chức. Các dự án mang danh tổ chức bị đình chỉ hoặc từ chối, cam kết của người ủng hộ được hủy và không ai bị trừ tiền.",
  },
  [OrganizationStatus.PENDING]: null,
};

export type FundableOrganization = {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  province: string;
  role: "representative" | "collaborator";
  bankName: string | null;
  bankAccountNumber: string | null;
  bankAccountName: string | null;
};

export type OrganizationStats = { campaignCount: number; totalRaised: number };
export type OrganizationWithStats = Organization & OrganizationStats;
export type OrganizationList<T = Organization> = { items: T[]; total: number; limit: number; offset: number };

/** Chuỗi URL từ tên tiếng Việt: "Quỹ Bảo trợ Trẻ em" → "quy-bao-tro-tre-em". */
export function slugify(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120)
    .replace(/-+$/g, "");
  return slug || "to-chuc";
}

export function hasBankAccount(organization: Pick<Organization, "bankName" | "bankAccountNumber" | "bankAccountName">): boolean {
  return Boolean(organization.bankName && organization.bankAccountNumber && organization.bankAccountName);
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

@Injectable()
export class OrganizationsService {
  constructor(
    @InjectRepository(Organization)
    private readonly organizationRepo: Repository<Organization>,
    @InjectRepository(Campaign)
    private readonly campaignRepo: Repository<Campaign>,
    @InjectRepository(MediaFile)
    private readonly mediaRepo: Repository<MediaFile>,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    @Optional()
    // Kiểu `X | null` làm metadata thành Object: phải chỉ rõ token, nếu không Nest âm thầm inject null.
    @Inject(OrganizationAccessService)
    private readonly access: OrganizationAccessService | null = null,
    @Optional()
    @Inject("EmailGateway")
    private readonly emailGateway: EmailGateway | null = null,
    @Optional()
    @Inject(getRepositoryToken(OrganizationBankChange))
    private readonly bankChangeRepo: Repository<OrganizationBankChange> | null = null,
  ) {}

  /** Danh bạ công khai: chỉ tổ chức đã xác minh, kèm số chiến dịch và tổng đã huy động. */
  async listPublic(query: OrganizationQueryDto): Promise<OrganizationList<OrganizationWithStats>> {
    const limit = query.limit ?? 12;
    const offset = query.offset ?? 0;
    const where: FindOptionsWhere<Organization> = {
      status: OrganizationStatus.VERIFIED,
      ...(query.type ? { type: query.type } : {}),
      ...(query.q ? { name: Like(`%${escapeLike(query.q)}%`) } : {}),
    };
    const [items, total] = await this.organizationRepo.findAndCount({
      where,
      order: { verifiedAt: "DESC", name: "ASC" },
      skip: offset,
      take: limit,
    });
    return { items: await this.withStats(items), total, limit, offset };
  }

  /** Trang tổ chức công khai theo slug (hoặc id); chưa xác minh thì coi như không tồn tại. */
  async findPublic(slugOrId: string): Promise<OrganizationWithStats> {
    const organization = await this.organizationRepo.findOne({
      where: [
        { slug: slugOrId, status: OrganizationStatus.VERIFIED },
        { id: slugOrId, status: OrganizationStatus.VERIFIED },
      ],
    });
    if (!organization) {
      throw new NotFoundException("Organization not found");
    }
    const [withStats] = await this.withStats([organization]);
    return withStats;
  }

  listMine(user: User): Promise<Organization[]> {
    return this.organizationRepo.find({ where: { representativeId: user.id }, order: { createdAt: "DESC" } });
  }

  async create(dto: CreateOrganizationDto, user: User): Promise<Organization> {
    const owned = await this.organizationRepo.count({
      where: { representativeId: user.id, status: Not(OrganizationStatus.REJECTED) },
    });
    if (owned >= MAX_ORGANIZATIONS_PER_USER) {
      throw new ConflictException(`Mỗi tài khoản đại diện tối đa ${MAX_ORGANIZATIONS_PER_USER} tổ chức.`);
    }
    await this.assertRegistrationAvailable(dto.registrationNumber);
    await this.assertDocumentAvailable(dto.documentUrl);

    const saved = await this.organizationRepo.save(
      this.organizationRepo.create({
        ...dto,
        slug: await this.uniqueSlug(dto.name),
        category: dto.category || null,
        website: dto.website || null,
        logoUrl: dto.logoUrl || null,
        representativeId: user.id,
        status: OrganizationStatus.PENDING,
        submittedAt: new Date(),
      }),
    );
    await this.auditService.record({
      userId: user.id,
      action: "organization.create",
      entity: "organization",
      entityId: saved.id,
      newValues: { name: saved.name, registrationNumber: saved.registrationNumber, type: saved.type },
    });
    return saved;
  }

  /**
   * Người đại diện sửa hồ sơ. Đã xác minh/tạm ngưng: chỉ sửa thông tin giới thiệu.
   * Đang chờ bổ sung hoặc bị từ chối: lưu là gửi lại hồ sơ (về `pending`) để admin xét tiếp.
   */
  async update(id: string, dto: UpdateOrganizationDto, user: User): Promise<Organization> {
    const organization = await this.findEditable(id, user);
    const locked = organization.status === OrganizationStatus.VERIFIED || organization.status === OrganizationStatus.SUSPENDED;
    const isRepresentative = organization.representativeId === user.id;

    const current = organization as unknown as Record<string, unknown>;
    const oldValues: Record<string, unknown> = {};
    const newValues: Record<string, unknown> = {};
    for (const [field, raw] of Object.entries(dto)) {
      if (raw === undefined) continue;
      const value = raw === "" && ["website", "logoUrl", "category"].includes(field) ? null : raw;
      if (current[field] === value) continue;
      if (locked && (LEGAL_FIELDS as readonly string[]).includes(field)) {
        throw new BadRequestException("Thông tin pháp lý đã được xác minh, vui lòng liên hệ quản trị viên để thay đổi.");
      }
      if ((BANK_FIELDS as readonly string[]).includes(field)) {
        // Nơi nhận tiền của tổ chức: chỉ người đại diện khai báo, kể cả lần đầu với hồ sơ cũ chưa có tài khoản.
        if (!isRepresentative) {
          throw new ForbiddenException("Chỉ người đại diện được khai báo tài khoản ngân hàng của tổ chức.");
        }
        if (locked && hasBankAccount(organization)) {
          throw new BadRequestException(
            "Tài khoản ngân hàng của tổ chức đã được xác minh. Gửi yêu cầu đổi tài khoản ở trang Tổ chức của tôi để quản trị viên duyệt.",
          );
        }
      }
      if ((CONTACT_FIELDS as readonly string[]).includes(field) && !isRepresentative) {
        throw new ForbiddenException("Chỉ người đại diện được đổi email và số điện thoại liên hệ của tổ chức.");
      }
      oldValues[field] = current[field] ?? null;
      newValues[field] = value;
    }
    if (Object.keys(newValues).length === 0) {
      return organization;
    }
    const contactChanged = locked && CONTACT_FIELDS.some((field) => newValues[field] !== undefined);
    if (contactChanged && this.bankChangeRepo) {
      const pending = await this.bankChangeRepo.exists({
        where: { organizationId: organization.id, status: BankChangeStatus.PENDING },
      });
      if (pending) {
        throw new ConflictException(
          "Tổ chức đang có yêu cầu đổi tài khoản ngân hàng chờ duyệt. Hủy yêu cầu đó trước khi đổi email hoặc số điện thoại liên hệ.",
        );
      }
    }
    const previousEmail = organization.email;
    if (newValues.registrationNumber !== undefined) {
      await this.assertRegistrationAvailable(newValues.registrationNumber as string, organization.id);
    }
    if (newValues.documentUrl !== undefined) {
      await this.assertDocumentAvailable(newValues.documentUrl as string, organization.id);
    }

    Object.assign(organization, newValues);
    if (newValues.name !== undefined && !organization.verifiedAt) {
      organization.slug = await this.uniqueSlug(organization.name, organization.id);
    }
    const resubmitted =
      organization.status === OrganizationStatus.NEEDS_INFO || organization.status === OrganizationStatus.REJECTED;
    if (resubmitted) {
      organization.status = OrganizationStatus.PENDING;
      organization.submittedAt = new Date();
    }
    if (contactChanged) organization.contactChangedAt = new Date();
    const saved = await this.organizationRepo.save(organization);
    await this.auditService.record({
      userId: user.id,
      action: resubmitted ? "organization.resubmit" : "organization.update",
      entity: "organization",
      entityId: saved.id,
      oldValues,
      newValues,
    });
    if (contactChanged) await this.notifyContactChanged(saved, previousEmail, newValues, user);
    return saved;
  }

  /**
   * Liên hệ của tổ chức đã xác minh vừa đổi: báo về email CŨ (nếu tài khoản người đại diện bị chiếm, tổ chức vẫn
   * biết) và báo người đại diện. Không làm hỏng việc lưu nếu gửi lỗi.
   */
  private async notifyContactChanged(
    organization: Organization,
    previousEmail: string,
    changed: Record<string, unknown>,
    actor: User,
  ): Promise<void> {
    const parts = [
      changed.email !== undefined ? `email liên hệ sang ${String(changed.email)}` : null,
      changed.phone !== undefined ? `số điện thoại liên hệ sang ${String(changed.phone)}` : null,
    ].filter(Boolean);
    const message = `Tổ chức "${organization.name}" vừa đổi ${parts.join(" và ")} (người thực hiện: ${actor.name}). Trong ${CONTACT_COOLDOWN_DAYS} ngày tới tổ chức chưa gửi được yêu cầu đổi tài khoản ngân hàng. Nếu tổ chức không thực hiện thay đổi này, hãy liên hệ Góp Mầm ngay.`;
    await this.notificationsService
      .notify({
        userId: organization.representativeId,
        type: NotificationType.SYSTEM,
        title: "Đã đổi liên hệ của tổ chức",
        message,
        link: "/to-chuc/cua-toi",
        relatedId: organization.id,
        email: true,
        emailCategory: "organizations",
      })
      .catch(() => undefined);
    if (this.emailGateway && previousEmail && previousEmail.toLowerCase() !== (actor.email ?? "").toLowerCase()) {
      await this.emailGateway
        .sendNotification({
          to: previousEmail,
          name: organization.name,
          subject: "Liên hệ của tổ chức trên Góp Mầm vừa thay đổi",
          paragraphs: [message],
          category: "organizations",
        })
        .catch(() => undefined);
    }
  }

  /** Hàng chờ của admin; `open` = đang chờ admin xử lý (cũ nhất trước). */
  async adminList(query: AdminOrganizationQueryDto): Promise<OrganizationList<OrganizationWithStats>> {
    const limit = query.limit ?? 20;
    const offset = query.offset ?? 0;
    const status = query.status === "open" ? OrganizationStatus.PENDING : query.status;
    const where: FindOptionsWhere<Organization> = {
      ...(status ? { status } : {}),
      ...(query.type ? { type: query.type } : {}),
      ...(query.q ? { name: Like(`%${escapeLike(query.q)}%`) } : {}),
    };
    const [items, total] = await this.organizationRepo.findAndCount({
      where,
      relations: { representative: true },
      order: status === OrganizationStatus.PENDING ? { submittedAt: "ASC" } : { submittedAt: "DESC" },
      skip: offset,
      take: limit,
    });
    return { items: await this.withStats(items), total, limit, offset };
  }

  async review(id: string, dto: ReviewOrganizationDto, admin: User | SystemActor): Promise<Organization> {
    const organization = await this.organizationRepo.findOneBy({ id });
    if (!organization) {
      throw new NotFoundException("Organization not found");
    }
    // Xung đột lợi ích: admin không tự xác minh tổ chức mình đại diện.
    const adminId = actorUserId(admin);
    if (adminId && organization.representativeId === adminId) {
      throw new ForbiddenException("Admins cannot review their own organizations");
    }
    if (!REVIEW_TRANSITIONS[organization.status].includes(dto.status)) {
      throw new ConflictException(`Cannot move organization from "${organization.status}" to "${dto.status}"`);
    }
    const notes = dto.notes?.trim() ?? "";
    if (dto.status !== OrganizationStatus.VERIFIED && notes.length < 10) {
      throw new BadRequestException("Cần ghi rõ lý do (ít nhất 10 ký tự) để người đại diện biết phải làm gì.");
    }

    const previousStatus = organization.status;
    const now = new Date();
    const patch: Pick<Organization, "status" | "reviewNotes" | "reviewedBy" | "reviewedAt"> & Partial<Pick<Organization, "verifiedAt">> = {
      status: dto.status,
      reviewNotes: notes || null,
      reviewedBy: adminId ?? null,
      reviewedAt: now,
    };
    if (dto.status === OrganizationStatus.VERIFIED && !organization.verifiedAt) {
      patch.verifiedAt = now;
    }
    // Cập nhật có điều kiện theo trạng thái vừa đọc: hai admin xử lý cùng lúc (hoặc người đại diện vừa gửi lại hồ sơ)
    // thì quyết định sau không ghi đè quyết định trước.
    const result = await this.organizationRepo.update({ id: organization.id, status: previousStatus }, patch);
    if (!result.affected) {
      throw new ConflictException("Hồ sơ tổ chức vừa được người khác cập nhật. Vui lòng tải lại trang.");
    }
    const saved = Object.assign(organization, patch);
    await this.auditService.record({
      userId: adminId,
      action: "organization.review",
      entity: "organization",
      entityId: saved.id,
      oldValues: { status: previousStatus },
      newValues: { status: saved.status, notes: notes || null },
    });

    const content = REVIEW_MESSAGES[saved.status];
    if (content) {
      // Quyết định đã lưu: gửi thông báo lỗi thì không làm hỏng thao tác của admin.
      await this.notificationsService
        .notify({
          userId: saved.representativeId,
          type: NotificationType.SYSTEM,
          title: `${content.title}: ${saved.name}`,
          message: notes ? `${content.message} Ghi chú: ${notes}` : content.message,
          link: saved.status === OrganizationStatus.VERIFIED ? `/to-chuc/${saved.slug}` : "/to-chuc/cua-toi",
          relatedId: saved.id,
          email: true,
          emailCategory: "organizations",
        })
        .catch(() => undefined);
    }
    return saved;
  }

  /** Tổ chức đã xác minh do người dùng đại diện (dùng khi khóa tài khoản người đại diện). */
  verifiedOrganizationsOf(userId: string): Promise<Organization[]> {
    return this.organizationRepo.find({ where: { representativeId: userId, status: OrganizationStatus.VERIFIED } });
  }

  /**
   * Admin chuyển người đại diện sau khi đối chiếu giấy ủy quyền (người cũ nghỉ việc, mất tài khoản, bị khóa).
   * Người mới phải là tài khoản đang hoạt động đã xác minh người tạo. Người cũ mất mọi quyền với tổ chức (dự án họ
   * tạo cho tổ chức do người mới tiếp quản); yêu cầu đổi tài khoản ngân hàng đang chờ bị hủy, và như khi đổi liên hệ,
   * 7 ngày tới chưa gửi được yêu cầu đổi tài khoản ngân hàng. Báo người cũ, người mới và email liên hệ của tổ chức.
   */
  async transferRepresentative(id: string, dto: TransferRepresentativeDto, admin: User): Promise<Organization> {
    const organization = await this.organizationRepo.findOneBy({ id });
    if (!organization) throw new NotFoundException("Organization not found");
    if (!TRANSFERABLE_STATUSES.includes(organization.status)) {
      throw new ConflictException("Chỉ đổi được người đại diện của hồ sơ tổ chức còn hiệu lực.");
    }
    const userRepo = this.organizationRepo.manager.getRepository(User);
    const next = await userRepo.findOne({ where: { email: dto.email } });
    if (!next || next.status !== UserStatus.ACTIVE || next.role === UserRole.ADMIN) {
      throw new NotFoundException("Không tìm thấy tài khoản Góp Mầm đang hoạt động với email này.");
    }
    if (next.id === organization.representativeId) {
      throw new BadRequestException("Người này đang là người đại diện của tổ chức.");
    }
    if (!isVerifiedCreator(next)) {
      throw new BadRequestException("Người đại diện mới phải xác minh người tạo (họ tên pháp lý, số điện thoại) trước.");
    }
    const owned = await this.organizationRepo.count({
      where: { representativeId: next.id, status: Not(OrganizationStatus.REJECTED) },
    });
    if (owned >= MAX_ORGANIZATIONS_PER_USER) {
      throw new ConflictException(`Người này đã đại diện tối đa ${MAX_ORGANIZATIONS_PER_USER} tổ chức.`);
    }

    const previousId = organization.representativeId;
    const previousTitle = organization.representativeTitle;
    const now = new Date();
    const locked = organization.status === OrganizationStatus.VERIFIED || organization.status === OrganizationStatus.SUSPENDED;
    let cancelledBankChanges = 0;
    await this.organizationRepo.manager.transaction(async (manager) => {
      const result = await manager.getRepository(Organization).update(
        { id: organization.id, representativeId: previousId },
        {
          representativeId: next.id,
          representativeTitle: dto.representativeTitle,
          ...(locked ? { contactChangedAt: now } : {}),
        },
      );
      if (!result.affected) throw new ConflictException("Hồ sơ tổ chức vừa được người khác cập nhật. Vui lòng tải lại trang.");
      // Người mới đang là cộng tác viên (hoặc có lời mời chờ): nay có mọi quyền nên bỏ bản ghi cộng tác.
      await manager.getRepository(OrganizationMember).delete({ organizationId: organization.id, userId: next.id });
      // Yêu cầu đổi tài khoản do người cũ gửi: người mới phải tự gửi lại nếu cần.
      const cancelled = await manager.getRepository(OrganizationBankChange).update(
        { organizationId: organization.id, status: BankChangeStatus.PENDING },
        { status: BankChangeStatus.CANCELLED, reviewedBy: admin.id, reviewedAt: now, reviewNotes: "Hủy do đổi người đại diện." },
      );
      cancelledBankChanges = cancelled.affected ?? 0;
    });
    Object.assign(organization, {
      representativeId: next.id,
      representativeTitle: dto.representativeTitle,
      ...(locked ? { contactChangedAt: now } : {}),
    });

    const previous = await userRepo.findOne({ where: { id: previousId } });
    await this.auditService.record({
      userId: admin.id,
      action: "organization.representative.transfer",
      entity: "organization",
      entityId: organization.id,
      oldValues: { representativeId: previousId, representativeTitle: previousTitle },
      newValues: {
        representativeId: next.id,
        representativeTitle: dto.representativeTitle,
        reason: dto.reason,
        ...(cancelledBankChanges ? { cancelledBankChanges } : {}),
      },
    });

    const summary = `Góp Mầm đã chuyển người đại diện của tổ chức "${organization.name}" từ ${previous?.name ?? "người đại diện cũ"} sang ${next.name} (${dto.representativeTitle}). Lý do: ${dto.reason}`;
    await this.notificationsService
      .notify({
        userId: next.id,
        type: NotificationType.SYSTEM,
        title: "Bạn là người đại diện mới của tổ chức",
        message: `${summary} Bạn quản lý hồ sơ, cộng tác viên và các dự án mang danh tổ chức từ bây giờ.`,
        link: "/to-chuc/cua-toi",
        relatedId: organization.id,
        email: true,
        emailCategory: "organizations",
      })
      .catch(() => undefined);
    await this.notificationsService
      .notify({
        userId: previousId,
        type: NotificationType.SYSTEM,
        title: "Bạn không còn là người đại diện của tổ chức",
        message: `${summary} Nếu có nhầm lẫn, hãy liên hệ Góp Mầm ngay.`,
        link: "/to-chuc/cua-toi",
        relatedId: organization.id,
        email: true,
        emailCategory: "organizations",
      })
      .catch(() => undefined);
    if (this.emailGateway && organization.email) {
      await this.emailGateway
        .sendNotification({
          to: organization.email,
          name: organization.name,
          subject: "Người đại diện của tổ chức trên Góp Mầm vừa thay đổi",
          paragraphs: [summary, "Nếu tổ chức không yêu cầu thay đổi này, hãy liên hệ Góp Mầm ngay."],
          category: "organizations",
        })
        .catch(() => undefined);
    }
    return organization;
  }

  /**
   * Tổ chức nhận được chiến dịch gây quỹ: phải đã xác minh, đã khai báo tài khoản ngân hàng, và người tạo
   * phải là người đại diện hoặc cộng tác viên đang hoạt động được giao quyền "Tạo dự án". Người ngoài không được lấy danh
   * nghĩa tổ chức để quyên góp. Trả về tổ chức (kèm tài khoản) để chiến dịch dùng đúng tài khoản đó.
   */
  async assertCanReceiveCampaigns(organizationId: string, user: Pick<User, "id">): Promise<Organization> {
    const organization = await this.organizationRepo.findOneBy({ id: organizationId });
    if (!organization || organization.status !== OrganizationStatus.VERIFIED) {
      throw new BadRequestException("Tổ chức không tồn tại hoặc chưa được xác minh để nhận gây quỹ.");
    }
    if (!(await this.canCreateCampaignsFor(organization, user))) {
      throw new ForbiddenException(
        "Chỉ người đại diện và cộng tác viên được giao quyền tạo dự án mới được tạo dự án gây quỹ cho tổ chức này.",
      );
    }
    if (!hasBankAccount(organization)) {
      throw new BadRequestException(
        "Tổ chức chưa khai báo tài khoản ngân hàng. Người đại diện cần cập nhật hồ sơ tổ chức trước khi tạo dự án.",
      );
    }
    return organization;
  }

  /** Tổ chức đã xác minh mà người dùng được tạo dự án cho (đại diện hoặc cộng tác viên có quyền tạo dự án). */
  async listFundable(user: Pick<User, "id">): Promise<FundableOrganization[]> {
    const memberOf = this.access ? await this.access.campaignCreatorOrganizationIds(user.id) : [];
    const rows = await this.organizationRepo.find({
      where: [
        { representativeId: user.id, status: OrganizationStatus.VERIFIED },
        ...(memberOf.length ? [{ id: In(memberOf), status: OrganizationStatus.VERIFIED }] : []),
      ],
      order: { name: "ASC" },
    });
    // Đối tượng thường (không qua nhóm serialize riêng tư): cộng tác viên không cần thấy ảnh giấy phép.
    return rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      logoUrl: row.logoUrl ?? null,
      province: row.province,
      role: row.representativeId === user.id ? "representative" : "collaborator",
      bankName: row.bankName ?? null,
      bankAccountNumber: row.bankAccountNumber ?? null,
      bankAccountName: row.bankAccountName ?? null,
    }));
  }

  private async canCreateCampaignsFor(organization: Organization, user: Pick<User, "id">): Promise<boolean> {
    if (organization.representativeId === user.id) return true;
    const member = this.access ? await this.access.activeMember(organization.id, user.id) : null;
    return !!member?.canCreateCampaigns;
  }

  /**
   * Người đại diện sửa mọi lúc. Cộng tác viên có quyền "Sửa hồ sơ" chỉ sửa được khi
   * tổ chức đã xác minh (phần pháp lý bị khóa sẵn), không thay người đại diện gửi lại hồ sơ.
   */
  private async findEditable(id: string, user: User): Promise<Organization> {
    const organization = await this.organizationRepo.findOneBy({ id });
    if (!organization) {
      throw new NotFoundException("Organization not found");
    }
    if (organization.status === OrganizationStatus.REVOKED) {
      throw new ConflictException("Tổ chức đã bị thu hồi xác minh nên không sửa hoặc gửi lại hồ sơ được. Vui lòng liên hệ Góp Mầm.");
    }
    if (organization.representativeId === user.id) return organization;
    if (
      this.access &&
      organization.status === OrganizationStatus.VERIFIED &&
      (await this.access.canEditProfile(organization, user)) === "collaborator"
    ) {
      return organization;
    }
    throw new ForbiddenException("Only the organization representative can edit it");
  }

  private async findOwned(id: string, user: User): Promise<Organization> {
    const organization = await this.organizationRepo.findOneBy({ id });
    if (!organization) {
      throw new NotFoundException("Organization not found");
    }
    if (organization.representativeId !== user.id) {
      throw new ForbiddenException("Only the organization representative can edit it");
    }
    return organization;
  }

  private async assertRegistrationAvailable(registrationNumber: string, exceptId?: string): Promise<void> {
    const existing = await this.organizationRepo.findOne({
      where: { registrationNumber: registrationNumber.trim(), status: In(ACTIVE_STATUSES) },
      select: { id: true },
    });
    if (existing && existing.id !== exceptId) {
      throw new ConflictException("Số giấy phép này đã được một hồ sơ tổ chức khác đăng ký.");
    }
  }

  /**
   * Một ảnh giấy phép chỉ dùng cho một hồ sơ còn hiệu lực: trùng đường dẫn, hoặc ảnh tải lên lại
   * trùng từng byte (SHA-256 `content_hash` lúc tải `organization_document`). Ảnh tải trước khi có
   * dấu vân (không có hash) chỉ so được theo đường dẫn.
   */
  private async assertDocumentAvailable(documentUrl: string, exceptId?: string): Promise<void> {
    const urls = new Set([documentUrl]);
    if (documentUrl.startsWith(MEDIA_URL_PREFIX)) {
      const media = await this.mediaRepo.findOne({
        where: { storageKey: documentUrl.slice(MEDIA_URL_PREFIX.length) },
        select: { id: true, contentHash: true },
      });
      if (media?.contentHash) {
        const sameImage = await this.mediaRepo.find({
          where: { contentHash: media.contentHash, purpose: MediaPurpose.ORGANIZATION_DOCUMENT },
          select: { id: true, storageKey: true },
        });
        for (const file of sameImage) urls.add(`${MEDIA_URL_PREFIX}${file.storageKey}`);
      }
    }
    const existing = await this.organizationRepo.findOne({
      where: { documentUrl: In([...urls]), status: In(ACTIVE_STATUSES), ...(exceptId ? { id: Not(exceptId) } : {}) },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException("Ảnh giấy phép này đã được dùng cho một hồ sơ tổ chức khác.");
    }
  }

  private async uniqueSlug(name: string, exceptId?: string): Promise<string> {
    const base = slugify(name);
    for (let suffix = 1; suffix < 100; suffix += 1) {
      const candidate = suffix === 1 ? base : `${base}-${suffix}`;
      if (RESERVED_SLUGS.includes(candidate)) continue;
      const taken = await this.organizationRepo.findOne({ where: { slug: candidate }, withDeleted: true, select: { id: true } });
      if (!taken || taken.id === exceptId) return candidate;
    }
    throw new ConflictException("Không tạo được đường dẫn cho tổ chức, vui lòng đổi tên.");
  }

  /** Gắn số chiến dịch đã công khai và tổng tiền đã xác nhận (một truy vấn GROUP BY cho cả trang). */
  private async withStats(items: Organization[]): Promise<OrganizationWithStats[]> {
    if (items.length === 0) return [];
    const rows = await this.campaignRepo
      .createQueryBuilder("c")
      .select("c.organizationId", "organizationId")
      .addSelect("COUNT(*)", "campaignCount")
      .addSelect("COALESCE(SUM(c.currentAmount), 0)", "totalRaised")
      .where("c.organizationId IN (:...ids)", { ids: items.map((item) => item.id) })
      .andWhere("c.status IN (:...statuses)", { statuses: PUBLISHED_CAMPAIGN_STATUSES })
      .groupBy("c.organizationId")
      .getRawMany<{ organizationId: string; campaignCount: string | number; totalRaised: string | number }>();
    const byId = new Map(rows.map((row) => [row.organizationId, row]));
    return items.map((item) => {
      const row = byId.get(item.id);
      return Object.assign(item, {
        campaignCount: Number(row?.campaignCount ?? 0),
        totalRaised: Number(row?.totalRaised ?? 0),
      });
    });
  }
}
