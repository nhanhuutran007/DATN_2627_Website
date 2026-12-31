import {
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
import { Brackets, In, IsNull, MoreThanOrEqual, Not, Repository, SelectQueryBuilder } from "typeorm";

import { AuditService, truncateForAudit } from "../../common/audit/audit.service";
import { sanitizeRichText } from "../../common/html/rich-text";
import { RiskAlert, RiskAlertLevel, RiskAlertStatus, RiskEntityType, RiskMethod } from "../admin/entities/risk-alert.entity";
import { combineUserReasons } from "../admin/user-alert";
import { Donation, DonationStatus } from "../donations/entities/donation.entity";
import { RefundRequest, RefundRequestStatus } from "../finance/entities/refund-request.entity";
import { CampaignDisbursement } from "./entities/campaign-disbursement.entity";
import { actorUserId, isSystemActor, type SystemActor } from "../../common/system-actor";
import { NotificationType } from "../notifications/entities/notification.entity";
import { NotificationsService } from "../notifications/notifications.service";
import { Organization, OrganizationStatus, isOrganizationHalted } from "../organizations/entities/organization.entity";
import { OrganizationAccessService } from "../organizations/organization-access.service";
import { Milestone } from "../progress/entities/milestone.entity";
import { AutomationSettingsService } from "../support/automation-settings.service";
import { User, UserRole, UserStatus } from "../users/entities/user.entity";
import { assertVerifiedCreator } from "../users/creator-verification";
import { MIN_MODERATION_REASON, moderationCodeLabel } from "./campaign-moderation";
import {
  draftDurationProblem,
  type DurationProblem,
  MAX_CAMPAIGN_DURATION_DAYS,
  MIN_CAMPAIGN_DURATION_DAYS,
  publishDurationProblem,
  publishEndDate,
} from "./campaign-duration";
import { milestoneScheduleProblem, shiftMilestones } from "./campaign-milestones";
import { campaignStatusNotifications } from "./campaign-notifications";
import { isPrelaunch } from "./campaign-prelaunch";
import { CampaignScreeningService, type ScreeningView } from "./campaign-screening.service";
import {
  CampaignQueryDto,
  CancelCampaignDto,
  CreateCampaignDto,
  ModerateCampaignDto,
  UpdateCampaignDto,
} from "./dto/campaign.dto";
import { CampaignPayoutAccount } from "./entities/campaign-payout-account.entity";
import { Campaign, CampaignStatus } from "./entities/campaign.entity";

/** Đã phát hành (chủ dự án bấm "Phát hành" sau khi được duyệt). `approved` chưa công khai. */
const PUBLIC_STATUSES = [
  CampaignStatus.ACTIVE,
  CampaignStatus.SUCCESS,
  CampaignStatus.ENDED,
];

/** Hồ sơ chưa phát hành (kể cả đã duyệt nhưng chủ dự án chưa bấm phát hành): chỉ chủ dự án/admin xem. */
const UNPUBLISHED_STATUSES = [
  CampaignStatus.DRAFT,
  CampaignStatus.PENDING,
  CampaignStatus.NEEDS_INFO,
  CampaignStatus.REJECTED,
  CampaignStatus.APPROVED,
];

/** Dự án cộng tác viên tạo mà người đại diện tổ chức theo dõi trong "Tổ chức của tôi". */
const COLLABORATOR_QUEUE_STATUSES = [
  CampaignStatus.DRAFT,
  CampaignStatus.NEEDS_INFO,
  CampaignStatus.REJECTED,
  CampaignStatus.PENDING,
  CampaignStatus.APPROVED,
  CampaignStatus.ACTIVE,
  CampaignStatus.PAUSED,
];

/** Thông tin liên hệ của một chiến dịch công khai (nút "Liên hệ"); trường rỗng = chưa công khai. */
export type CampaignContact = {
  owner: { name: string; email: string | null; phone: string | null; address: string | null };
  organization: { name: string; slug: string; email: string; phone: string; address: string; website: string | null } | null;
};

const OWNER_EDITABLE_STATUSES = [
  CampaignStatus.DRAFT,
  CampaignStatus.REJECTED,
  CampaignStatus.NEEDS_INFO,
];

/** Chủ dự án tự hủy được: chờ duyệt, đã duyệt (chưa phát hành), đang gây quỹ. `paused` do admin dừng để xem xét nên không cho tự hủy. */
const OWNER_CANCELLABLE_STATUSES = [CampaignStatus.PENDING, CampaignStatus.APPROVED, CampaignStatus.ACTIVE];

/** Khoản đã/đang thu tiền thật: còn khoản nào thì phải nhờ admin xử lý (có thể phải hoàn tiền). */
const MONEY_IN_FLIGHT_STATUSES = [DonationStatus.COMPLETED, DonationStatus.AWAITING_PAYMENT, DonationStatus.CHARGE_FAILED];

/** Chặn hủy phút chót: còn ≤ N ngày mà đã đạt ≥ tỉ lệ này của mục tiêu. */
export const CANCEL_LOCK_DAYS = 3;
export const CANCEL_LOCK_PROGRESS = 0.8;

/** Cửa sổ đếm số lần chủ dự án tự hủy để tạo cảnh báo rủi ro. */
const CANCEL_RISK_WINDOW_DAYS = 180;
const CANCEL_RISK_MIN_COUNT = 2;

const SUBMITTABLE_STATUSES = [
  CampaignStatus.DRAFT,
  CampaignStatus.REJECTED,
  CampaignStatus.NEEDS_INFO,
];

/**
 * Ma trận chuyển trạng thái cho phép khi admin duyệt (`moderate`), theo vòng đời
 * README: draft → pending ⇄ needs_info → approved → active → (paused ⇄ active)
 * → success | failed → ended; từ pending có thể rejected. Chuyển ngoài bảng này
 * bị từ chối, kể cả khi status đích hợp lệ theo DTO.
 * approved → active KHÔNG thuộc admin: chủ dự án tự bấm phát hành (`publish`).
 * approved → needs_info | rejected: thu hồi quyết định duyệt trước khi phát hành.
 * active | paused → cancelled: đình chỉ do vi phạm (như Kickstarter suspend) — cam kết bị hủy, khoản đã thu
 * được mở hồ sơ hoàn, dù chiến dịch đã đạt mục tiêu. Khác `ended` (đóng bình thường, đạt mục tiêu thì vẫn trừ tiền).
 */
const MODERATE_TRANSITIONS: Record<CampaignStatus, CampaignStatus[]> = {
  [CampaignStatus.DRAFT]: [],
  [CampaignStatus.PENDING]: [
    CampaignStatus.APPROVED,
    CampaignStatus.REJECTED,
    CampaignStatus.NEEDS_INFO,
  ],
  [CampaignStatus.APPROVED]: [CampaignStatus.NEEDS_INFO, CampaignStatus.REJECTED],
  [CampaignStatus.REJECTED]: [],
  [CampaignStatus.NEEDS_INFO]: [],
  [CampaignStatus.ACTIVE]: [CampaignStatus.PAUSED, CampaignStatus.ENDED, CampaignStatus.CANCELLED],
  [CampaignStatus.PAUSED]: [CampaignStatus.ACTIVE, CampaignStatus.CANCELLED],
  // Đình chỉ được cả dự án đã thành công khi chưa giải ngân (phát hiện gian lận lúc đang thu tiền cam kết).
  [CampaignStatus.SUCCESS]: [CampaignStatus.ENDED, CampaignStatus.CANCELLED],
  [CampaignStatus.FAILED]: [CampaignStatus.ENDED],
  [CampaignStatus.CANCELLED]: [],
  [CampaignStatus.ENDED]: [],
};

/** Chiến dịch đã công khai (người dùng nhìn thấy được), dùng cho thống kê. */
const STATS_STATUSES = [
  CampaignStatus.ACTIVE,
  CampaignStatus.PAUSED,
  CampaignStatus.SUCCESS,
  CampaignStatus.FAILED,
  CampaignStatus.ENDED,
];

const DAY_MS = 86_400_000;

/** Các cột `moderate` được ghi (cập nhật có điều kiện, không đụng quan hệ). */
type ModerationPatch = Partial<
  Pick<
    Campaign,
    | "status"
    | "rejectionReason"
    | "moderationCode"
    | "pausedAt"
    | "endDate"
    | "cancelReason"
    | "cancelledAt"
    | "cancelledFrom"
    | "cancelledBy"
    | "isFeatured"
  >
>;

/** Tỷ lệ hoàn thành (%) theo số tiền đã xác nhận; NULLIF tránh chia cho 0. */
const PROGRESS_PERCENT_SQL = "(c.currentAmount * 100 / NULLIF(c.goalAmount, 0))";

/** Thoát ký tự đại diện của LIKE để từ khóa như "100%" được tìm đúng nghĩa đen. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

export type PlatformStats = {
  /** Tổng tiền đã ghi nhận — chỉ tăng khi giao dịch được cổng thanh toán xác nhận. */
  totalRaised: number;
  totalBackers: number;
  publicCampaigns: number;
  activeCampaigns: number;
  successfulCampaigns: number;
};

export type CampaignListResult = {
  items: Campaign[];
  total: number;
  limit: number;
  offset: number;
};

@Injectable()
export class CampaignsService {
  private readonly logger = new Logger(CampaignsService.name);

  constructor(
    @InjectRepository(Campaign)
    private readonly campaignRepo: Repository<Campaign>,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    @Optional()
    @Inject(CampaignScreeningService)
    private readonly screeningService: CampaignScreeningService | null = null,
    @Optional()
    @Inject(AutomationSettingsService)
    private readonly automationSettings: AutomationSettingsService | null = null,
    @Optional()
    @InjectRepository(CampaignPayoutAccount)
    private readonly payoutRepo: Repository<CampaignPayoutAccount> | null = null,
    @Optional()
    @InjectRepository(Donation)
    private readonly donationRepo: Repository<Donation> | null = null,
    @Optional()
    @InjectRepository(RiskAlert)
    private readonly riskAlertRepo: Repository<RiskAlert> | null = null,
    @Optional()
    @Inject(OrganizationAccessService)
    private readonly access: OrganizationAccessService | null = null,
    @Optional()
    @InjectRepository(Milestone)
    private readonly milestoneRepo: Repository<Milestone> | null = null,
  ) {}

  async findAll(
    query: CampaignQueryDto,
    ownerId?: string,
  ): Promise<CampaignListResult> {
    const limit = query.limit ?? 9;
    const offset = query.offset ?? 0;
    const statuses = query.status?.length ? query.status : undefined;

    // Danh sách công khai chỉ được lọc trong các trạng thái đã công khai; nếu
    // không, `?status=draft` sẽ lộ hồ sơ nháp/chờ duyệt của người khác.
    if (!ownerId && !query.upcoming && statuses?.some((status) => !STATS_STATUSES.includes(status))) {
      throw new BadRequestException(
        `status must be one of: ${STATS_STATUSES.join(", ")}`,
      );
    }
    if (query.minGoal !== undefined && query.maxGoal !== undefined && query.minGoal > query.maxGoal) {
      throw new BadRequestException("minGoal must not exceed maxGoal");
    }
    if (
      query.minProgress !== undefined &&
      query.maxProgress !== undefined &&
      query.minProgress > query.maxProgress
    ) {
      throw new BadRequestException("minProgress must not exceed maxProgress");
    }

    // Bước 1: lọc + sắp xếp + phân trang trên riêng bảng campaigns (lấy id).
    // Không join milestones ở bước này vì quan hệ 1-n làm lệch LIMIT/OFFSET và
    // TypeORM không phân trang được khi ORDER BY theo biểu thức (tỷ lệ %).
    const qb = this.campaignRepo.createQueryBuilder("c").select("c.id", "id");
    this.applyListFilters(qb, query, statuses, ownerId);
    this.applyListOrder(qb, query.sort);

    const [rows, total] = await Promise.all([
      qb.clone().offset(offset).limit(limit).getRawMany<{ id: string }>(),
      qb.clone().getCount(),
    ]);
    const ids = rows.map((row) => row.id);
    if (ids.length === 0) {
      return { items: [], total, limit, offset };
    }

    // Bước 2: nạp đủ quan hệ cho đúng trang đó rồi giữ thứ tự của bước 1.
    const loaded = await this.campaignRepo.find({
      where: { id: In(ids) },
      relations: { owner: true, milestones: true, organization: true },
    });
    const byId = new Map(loaded.map((campaign) => [campaign.id, campaign]));
    const items = ids
      .map((id) => byId.get(id))
      .filter((campaign): campaign is Campaign => campaign !== undefined);

    return { items, total, limit, offset };
  }

  private applyListFilters(
    qb: SelectQueryBuilder<Campaign>,
    query: CampaignQueryDto,
    statuses: CampaignStatus[] | undefined,
    ownerId?: string,
  ): void {
    if (ownerId) {
      qb.where("c.ownerId = :ownerId", { ownerId });
      if (statuses) qb.andWhere("c.status IN (:...statuses)", { statuses });
    } else if (query.upcoming) {
      // "Sắp ra mắt": chỉ hồ sơ đã duyệt mà chủ dự án tự bật trang sắp ra mắt.
      qb.where("c.status = :approved", { approved: CampaignStatus.APPROVED }).andWhere("c.prelaunchAt IS NOT NULL");
      if (query.category) qb.andWhere("c.category = :category", { category: query.category });
    } else {
      qb.where("c.status IN (:...statuses)", { statuses: statuses ?? PUBLIC_STATUSES });
      if (query.category) qb.andWhere("c.category = :category", { category: query.category });
    }
    if (query.featured) qb.andWhere("c.isFeatured = :featured", { featured: true });
    // Dự án mô phỏng chỉ dành cho AI học, không lẫn vào danh sách công khai hay của chủ dự án.
    qb.andWhere("c.isSimulated = :simulated", { simulated: false });
    if (query.organizationId) {
      qb.andWhere("c.organizationId = :organizationId", { organizationId: query.organizationId });
    }
    if (query.forOrganization) {
      qb.andWhere(
        "EXISTS (SELECT 1 FROM organizations o WHERE o.id = c.organization_id AND o.status = :verifiedOrg AND o.deleted_at IS NULL)",
        { verifiedOrg: OrganizationStatus.VERIFIED },
      );
    }

    const q = query.q?.trim();
    if (q) {
      qb.andWhere(
        new Brackets((sub) => {
          const like = { q: `%${escapeLike(q)}%` };
          sub
            .where("c.title LIKE :q", like)
            .orWhere("c.description LIKE :q", like)
            .orWhere("c.location LIKE :q", like);
        }),
      );
    }

    const location = query.location?.trim();
    if (location) {
      qb.andWhere("c.location LIKE :location", { location: `%${escapeLike(location)}%` });
    }
    if (query.minGoal !== undefined) qb.andWhere("c.goalAmount >= :minGoal", { minGoal: query.minGoal });
    if (query.maxGoal !== undefined) qb.andWhere("c.goalAmount <= :maxGoal", { maxGoal: query.maxGoal });
    if (query.minProgress !== undefined) {
      qb.andWhere(`${PROGRESS_PERCENT_SQL} >= :minProgress`, { minProgress: query.minProgress });
    }
    if (query.maxProgress !== undefined) {
      qb.andWhere(`${PROGRESS_PERCENT_SQL} <= :maxProgress`, { maxProgress: query.maxProgress });
    }

    const now = new Date();
    if (query.endingWithinDays !== undefined) {
      qb.andWhere("c.status = :activeStatus", { activeStatus: CampaignStatus.ACTIVE })
        .andWhere("c.endDate >= :now", { now })
        .andWhere("c.endDate <= :endingBefore", {
          endingBefore: new Date(now.getTime() + query.endingWithinDays * DAY_MS),
        });
    } else if (query.sort === "ending") {
      // "Sắp hết hạn" chỉ có nghĩa với chiến dịch chưa quá hạn.
      qb.andWhere("c.endDate >= :now", { now });
    }
    if (query.launchedWithinDays !== undefined) {
      qb.andWhere("c.status = :launchedStatus", { launchedStatus: CampaignStatus.ACTIVE }).andWhere(
        "c.startDate >= :launchedAfter",
        { launchedAfter: new Date(now.getTime() - query.launchedWithinDays * DAY_MS) },
      );
    }
  }

  private applyListOrder(qb: SelectQueryBuilder<Campaign>, sort?: string): void {
    switch (sort) {
      case "ending":
        qb.orderBy("c.endDate", "ASC");
        break;
      case "progress":
        qb.orderBy(PROGRESS_PERCENT_SQL, "DESC");
        break;
      case "newest":
      case "latest":
        qb.orderBy("c.createdAt", "DESC");
        break;
      case "featured":
        // Admin chọn trước (mới chọn trước), phần còn lại theo độ phổ biến.
        qb.orderBy("c.isFeatured", "DESC")
          .addOrderBy("c.featuredAt", "DESC")
          .addOrderBy("c.backerCount", "DESC");
        break;
      case "popular":
      default:
        qb.orderBy("c.backerCount", "DESC");
    }
    // Thứ tự ổn định giữa các trang khi giá trị sắp xếp bằng nhau.
    qb.addOrderBy("c.createdAt", "DESC").addOrderBy("c.id", "ASC");
  }

  async findById(id: string): Promise<Campaign> {
    const campaign = await this.campaignRepo.findOne({
      where: { id },
      relations: { owner: true, milestones: true, organization: true },
    });
    if (!campaign) {
      throw new NotFoundException("Campaign not found");
    }
    return campaign;
  }

  /**
   * Chi tiết cho `GET /campaigns/:id`: hồ sơ chưa phát hành (nháp, chờ duyệt, cần bổ sung, bị từ chối)
   * chỉ chủ dự án và admin xem được; người khác nhận 404 như không tồn tại để không lộ nội dung.
   */
  async findVisible(id: string, viewer: Pick<User, "id" | "role"> | null): Promise<Campaign> {
    const campaign = await this.findById(id);
    const privileged =
      viewer !== null &&
      (viewer.id === campaign.ownerId || viewer.role === UserRole.ADMIN || viewer.id === this.publisherIdOf(campaign));
    if (UNPUBLISHED_STATUSES.includes(campaign.status) && !privileged && !isPrelaunch(campaign)) {
      throw new NotFoundException("Campaign not found");
    }
    // Hồ sơ bị hủy khi chưa từng công khai (chờ duyệt/đã duyệt) vẫn là hồ sơ riêng; hủy/đình chỉ lúc đang chạy hay tạm dừng thì công khai.
    const wasPublic =
      campaign.cancelledFrom === CampaignStatus.ACTIVE ||
      campaign.cancelledFrom === CampaignStatus.PAUSED ||
      campaign.cancelledFrom === CampaignStatus.SUCCESS;
    if (campaign.status === CampaignStatus.CANCELLED && !wasPublic && !privileged) {
      throw new NotFoundException("Campaign not found");
    }
    return campaign;
  }

  /**
   * Liên hệ của chiến dịch đã công khai: phần chủ dự án tự công khai trong Cài đặt (không phải email đăng nhập
   * hay số điện thoại tài khoản) và liên hệ của tổ chức thụ hưởng nếu tổ chức còn được xác minh.
   */
  async getContact(id: string): Promise<CampaignContact> {
    const campaign = await this.campaignRepo.findOne({ where: { id }, relations: { owner: true, organization: true } });
    if (!campaign || !PUBLIC_STATUSES.includes(campaign.status)) {
      throw new NotFoundException("Campaign not found");
    }
    const owner = campaign.owner;
    const organization = campaign.organization as Organization | null | undefined;
    return {
      owner: {
        name: owner.name,
        email: owner.contactEmail || null,
        phone: owner.contactPhone || null,
        address: owner.contactAddress || null,
      },
      organization:
        organization && organization.status === OrganizationStatus.VERIFIED
          ? {
              name: organization.name,
              slug: organization.slug,
              email: organization.email,
              phone: organization.phone,
              address: organization.address,
              website: organization.website ?? null,
            }
          : null,
    };
  }

  /**
   * Ngày kết thúc của hồ sơ chưa phát hành: cách hôm nay 7–60 ngày. Thời gian gây quỹ thật tính từ lúc
   * chủ dự án phát hành nên được kiểm tra lại lúc đó.
   */
  private assertDraftDuration(endDate: string | Date): void {
    const problem = draftDurationProblem(new Date(endDate), new Date());
    if (problem === "too_short") {
      throw new BadRequestException(
        `Ngày kết thúc phải cách hôm nay ít nhất ${MIN_CAMPAIGN_DURATION_DAYS} ngày — hãy sửa ngày kết thúc (nhớ dự trù 2–3 ngày chờ duyệt)`,
      );
    }
    if (problem === "too_long") {
      throw new BadRequestException(
        `Thời gian gây quỹ tối đa ${MAX_CAMPAIGN_DURATION_DAYS} ngày (ngày kết thúc cách hôm nay tối đa ${MAX_CAMPAIGN_DURATION_DAYS} ngày)`,
      );
    }
  }

  private static publishDurationMessage(problem: DurationProblem): string {
    return problem === "too_short"
      ? `Còn chưa tới ${MIN_CAMPAIGN_DURATION_DAYS} ngày gây quỹ — hãy chọn ngày kết thúc mới (${MIN_CAMPAIGN_DURATION_DAYS}–${MAX_CAMPAIGN_DURATION_DAYS} ngày kể từ hôm nay)`
      : `Thời gian gây quỹ tối đa ${MAX_CAMPAIGN_DURATION_DAYS} ngày kể từ lúc phát hành — hãy chọn ngày kết thúc sớm hơn`;
  }

  async create(dto: CreateCampaignDto, owner: User): Promise<Campaign> {
    this.assertDraftDuration(dto.endDate);
    const campaign = this.campaignRepo.create({
      title: dto.title,
      description: sanitizeRichText(dto.description),
      category: dto.category,
      ownerId: owner.id,
      goalAmount: dto.goalAmount,
      currentAmount: 0,
      startDate: dto.startDate ? new Date(dto.startDate) : new Date(),
      endDate: new Date(dto.endDate),
      status: CampaignStatus.DRAFT,
      imageUrl: dto.imageUrl,
      videoUrl: dto.videoUrl ?? null,
      location: dto.location,
      organizationId: dto.organizationId ?? null,
      backerCount: 0,
      viewCount: 0,
    });
    return this.campaignRepo.save(campaign);
  }

  async update(
    id: string,
    dto: UpdateCampaignDto,
    currentUser: User,
  ): Promise<Campaign> {
    const campaign = await this.findById(id);
    this.assertCanManage(campaign, currentUser);
    // Người tạo đã rời đội ngũ: chỉ còn bỏ gắn tổ chức (chuyển thành dự án cá nhân) hoặc xóa bản nháp.
    if (dto.organizationId !== null) await this.assertOwnerStillOnTeam(campaign, currentUser);

    if (!OWNER_EDITABLE_STATUSES.includes(campaign.status)) {
      throw new ForbiddenException(
        "Only draft, rejected or needs-info campaigns can be edited before approval",
      );
    }
    // Người đại diện sửa giúp dự án của cộng tác viên nhưng không đổi đơn vị thụ hưởng (vd. biến thành dự án cá nhân của cộng tác viên).
    if (
      dto.organizationId !== undefined &&
      dto.organizationId !== campaign.organizationId &&
      campaign.ownerId !== currentUser.id &&
      currentUser.role !== UserRole.ADMIN
    ) {
      throw new ForbiddenException("Chỉ người tạo dự án mới đổi được đơn vị thụ hưởng.");
    }

    if (dto.endDate) this.assertDraftDuration(dto.endDate);
    if (dto.description !== undefined) dto.description = sanitizeRichText(dto.description);

    const current = campaign as unknown as Record<string, unknown>;
    const oldValues: Record<string, unknown> = {};
    const newValues: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(dto)) {
      oldValues[field] = truncateForAudit(current[field]);
      newValues[field] = truncateForAudit(value);
    }

    Object.assign(campaign, dto);
    // Quan hệ đã nạp sẽ ghi đè cột khi save nếu không bỏ đi.
    if (dto.organizationId !== undefined) campaign.organization = undefined;
    const saved = await this.campaignRepo.save(campaign);
    await this.auditService.record({
      userId: currentUser.id,
      action: "campaign.update",
      entity: "campaign",
      entityId: saved.id,
      oldValues,
      newValues,
    });
    return saved;
  }

  async submitForReview(id: string, currentUser: User): Promise<Campaign> {
    const campaign = await this.findById(id);
    this.assertCanManage(campaign, currentUser);

    if (!SUBMITTABLE_STATUSES.includes(campaign.status)) {
      throw new ForbiddenException(
        "Only draft, rejected or needs-info campaigns can be submitted for review",
      );
    }

    // Như Kickstarter: không có vai trò "chủ dự án" — người gửi duyệt phải xác minh người tạo một lần.
    assertVerifiedCreator(currentUser);

    // Ngày kết thúc phải cách hôm nay 7–60 ngày (chủ dự án tự dự trù thời gian chờ duyệt).
    this.assertDraftDuration(campaign.endDate);

    // Ngày kết thúc có thể đã đổi sau khi lập mốc nên kiểm tra lại cả kế hoạch tại đây.
    const scheduleProblem = milestoneScheduleProblem(campaign.milestones ?? [], new Date(campaign.endDate));
    if (scheduleProblem) throw new BadRequestException(scheduleProblem);

    // Như Kickstarter: phải khai báo nơi nhận tiền trước khi gửi duyệt, để khi thành công admin giải ngân được ngay.
    if (this.payoutRepo && (await this.payoutRepo.count({ where: { campaignId: campaign.id } })) === 0) {
      throw new BadRequestException("Vui lòng khai báo tài khoản ngân hàng nhận tiền trước khi gửi duyệt.");
    }

    const previousStatus = campaign.status;
    campaign.status = CampaignStatus.PENDING;
    campaign.submittedAt = new Date();
    campaign.rejectionReason = undefined;
    const saved = await this.campaignRepo.save(campaign);
    await this.auditService.record({
      userId: currentUser.id,
      action: "campaign.submit",
      entity: "campaign",
      entityId: saved.id,
      oldValues: { status: previousStatus },
      newValues: { status: saved.status },
    });
    return this.runAutoReview(saved);
  }

  /**
   * Duyệt tự động sau khi gửi: chấm điểm hồ sơ cho hàng đợi admin. Chỉ khi admin bật chế độ
   * `auto_low_risk` và hồ sơ qua đủ các bước, rủi ro thấp thì hệ thống tự duyệt (pending → approved);
   * chủ dự án vẫn tự bấm "Phát hành" như khi admin duyệt tay.
   * Không bao giờ tự từ chối hay yêu cầu bổ sung — các trường hợp đó luôn để admin quyết định.
   * Lỗi khi chấm điểm không chặn việc gửi duyệt.
   */
  private async runAutoReview(campaign: Campaign): Promise<Campaign> {
    if (!this.screeningService) return campaign;
    let screening: ScreeningView;
    try {
      screening = await this.screeningService.screen(campaign.id);
    } catch (error) {
      this.logger.error(`Không chấm điểm được chiến dịch ${campaign.id}: ${(error as Error).message}`);
      return campaign;
    }
    if (!(await this.autoApproveEnabled())) return campaign;
    return (await this.autoApproveIfEligible(campaign, screening)) ?? campaign;
  }

  /**
   * Admin bấm "Kiểm tra lại" một hồ sơ: chấm lại theo dữ liệu hiện tại; nếu hồ sơ đang chờ duyệt, chế độ
   * tự duyệt đang bật và hồ sơ đủ điều kiện thì duyệt luôn (như khi chủ dự án vừa gửi).
   */
  async rescreen(id: string): Promise<ScreeningView> {
    if (!this.screeningService) throw new ConflictException("Duyệt tự động chưa được bật trên máy chủ");
    const screening = await this.screeningService.screen(id);
    if (!(await this.autoApproveEnabled())) return screening;
    const campaign = await this.campaignRepo.findOne({ where: { id } });
    if (!campaign || campaign.status !== CampaignStatus.PENDING) return screening;
    const approved = await this.autoApproveIfEligible(campaign, screening);
    return approved ? { ...screening, autoApproved: true } : screening;
  }

  /**
   * Chấm lại mọi hồ sơ đang chờ duyệt và tự duyệt hồ sơ đủ điều kiện. Chạy ngay khi admin bật chế độ
   * tự duyệt rủi ro thấp, để hồ sơ gửi trước lúc bật không phải chờ admin. Chế độ đang tắt thì không làm gì.
   * Lỗi chấm một hồ sơ không làm dừng các hồ sơ còn lại.
   */
  async autoReviewPending(): Promise<{ screened: number; approved: number; failed: number }> {
    const result = { screened: 0, approved: 0, failed: 0 };
    if (!this.screeningService || !(await this.autoApproveEnabled())) return result;
    const pending = await this.campaignRepo.find({
      where: { status: CampaignStatus.PENDING },
      order: { submittedAt: "ASC" },
    });
    for (const campaign of pending) {
      try {
        const screening = await this.screeningService.screen(campaign.id);
        result.screened += 1;
        if (await this.autoApproveIfEligible(campaign, screening)) result.approved += 1;
      } catch (error) {
        result.failed += 1;
        this.logger.error(`Không chấm lại được chiến dịch ${campaign.id}: ${(error as Error).message}`);
      }
    }
    return result;
  }

  private async autoApproveEnabled(): Promise<boolean> {
    const settings = this.automationSettings ? await this.automationSettings.get().catch(() => null) : null;
    return settings?.campaignReviewMode === "auto_low_risk";
  }

  /**
   * Duyệt hồ sơ đang chờ nếu kết quả chấm đề xuất duyệt nhanh (pending → approved, không phát hành).
   * Cập nhật có điều kiện theo trạng thái: admin vừa xử lý tay thì bỏ qua. Trả về null khi không duyệt.
   */
  private async autoApproveIfEligible(campaign: Campaign, screening: ScreeningView): Promise<Campaign | null> {
    if (!this.screeningService || screening.recommendation !== "auto_approve") return null;
    // Người tạo bị khóa: không tự duyệt, để admin xem xét.
    if (!(await this.ownerInGoodStanding(campaign))) return null;
    const approved = await this.campaignRepo.update(
      { id: campaign.id, status: CampaignStatus.PENDING },
      { status: CampaignStatus.APPROVED },
    );
    if (!approved.affected) return null;
    await this.screeningService.markAutoApproved(campaign.id);
    const saved = { ...campaign, status: CampaignStatus.APPROVED } as Campaign;
    await this.auditService.record({
      action: "campaign.auto_approve",
      entity: "campaign",
      entityId: campaign.id,
      oldValues: { status: CampaignStatus.PENDING },
      newValues: { status: CampaignStatus.APPROVED, score: screening.score, rulesVersion: screening.rulesVersion },
    });
    const notices = campaignStatusNotifications(saved, CampaignStatus.PENDING, CampaignStatus.APPROVED);
    if (notices.owner) await this.notificationsService.notify(notices.owner).catch(() => undefined);
    await this.notifyRepresentativeToPublish(saved).catch(() => undefined);
    return saved;
  }

  /**
   * Chủ dự án phát hành chiến dịch đã được duyệt (approved → active). Thời gian gây quỹ tính từ lúc
   * này: `startDate` = bây giờ, ngày kết thúc phải còn 7–60 ngày. Ngày kết thúc lấy từ lúc tạo; nếu
   * duyệt lâu làm ngày đó còn dưới 7 ngày thì tự dời, giữ số ngày gây quỹ đã dự định (`publishEndDate`),
   * hạn các mốc dời theo đúng số ngày đó (`shiftMilestones`).
   * Chỉ chủ dự án — admin duyệt nhưng không phát hành thay.
   */
  async publish(id: string, currentUser: User, endDate?: string): Promise<Campaign> {
    const campaign = await this.findById(id);
    this.assertCanPublish(campaign, currentUser, "Chỉ chủ dự án mới được phát hành chiến dịch");
    if (campaign.status !== CampaignStatus.APPROVED) {
      throw new ConflictException("Chỉ phát hành được chiến dịch đã được duyệt và chưa phát hành");
    }
    this.assertOrganizationNotSuspended(campaign);
    // Người đại diện phát hành giúp dự án của cộng tác viên: cộng tác viên bị khóa thì không phát hành.
    this.assertOwnerInGoodStanding(campaign);

    const now = new Date();
    // Chủ dự án chỉ chọn ngày kết thúc lúc tạo; duyệt lâu thì tự dời để giữ số ngày gây quỹ đã dự định.
    const nextEnd = endDate
      ? new Date(endDate)
      : publishEndDate(new Date(campaign.endDate), campaign.submittedAt ?? null, now);
    const problem = publishDurationProblem(nextEnd, now);
    if (problem) throw new BadRequestException(CampaignsService.publishDurationMessage(problem));

    const previous = { status: campaign.status, startDate: campaign.startDate, endDate: campaign.endDate };
    // Cập nhật có điều kiện: hai lần bấm đồng thời chỉ một lần thành công.
    const result = await this.campaignRepo.update(
      { id: campaign.id, status: CampaignStatus.APPROVED },
      { status: CampaignStatus.ACTIVE, startDate: now, endDate: nextEnd },
    );
    if (!result.affected) {
      throw new ConflictException("Chiến dịch vừa được phát hành hoặc đổi trạng thái");
    }
    const { days: milestoneShiftDays, moved } = shiftMilestones(campaign.milestones ?? [], new Date(previous.endDate), nextEnd);
    if (moved.length > 0 && this.milestoneRepo) {
      for (const milestone of moved) milestone.overdueNotifiedAt = null;
      await this.milestoneRepo.save(moved);
    }
    const saved = Object.assign(campaign, { status: CampaignStatus.ACTIVE, startDate: now, endDate: nextEnd });
    await this.auditService.record({
      userId: currentUser.id,
      action: "campaign.publish",
      entity: "campaign",
      entityId: saved.id,
      oldValues: previous,
      newValues: {
        status: saved.status,
        startDate: now,
        endDate: nextEnd,
        ...(milestoneShiftDays > 0 ? { milestoneShiftDays } : {}),
      },
    });
    if (milestoneShiftDays > 0) {
      await this.notificationsService
        .notify({
          userId: saved.ownerId,
          type: NotificationType.SYSTEM,
          title: "Hạn các mốc đã được dời",
          message: `Khi phát hành "${saved.title}", hạn các mốc được lùi ${milestoneShiftDays} ngày để luôn sau ngày kết thúc gây quỹ. Bạn có thể xem lại trong kế hoạch dự án.`,
          link: `/du-an/${saved.id}#ke-hoach`,
          relatedId: saved.id,
        })
        .catch(() => undefined);
    }
    // Người đại diện phát hành dự án do cộng tác viên tạo: báo cho người tạo.
    if (saved.ownerId !== currentUser.id) {
      const notices = campaignStatusNotifications(saved, CampaignStatus.APPROVED, CampaignStatus.ACTIVE);
      if (notices.owner) await this.notificationsService.notify(notices.owner).catch(() => undefined);
    }
    // Người đã bấm "Báo tôi khi mở gây quỹ" ở trang sắp ra mắt nhận thông báo + email.
    if (saved.prelaunchAt) {
      await this.notificationsService.notifyCampaignFollowers(saved.id, {
        type: NotificationType.SYSTEM,
        title: "Dự án bạn chờ đã mở gây quỹ",
        message: `"${saved.title}" đã chính thức mở gây quỹ. Ủng hộ sớm giúp dự án có đà ngay từ những ngày đầu.`,
        link: `/du-an/${saved.id}`,
        relatedId: saved.id,
        emailCategory: "follow_reminder",
      }, [saved.ownerId]);
    }
    return saved;
  }

  /**
   * Chủ dự án bật/tắt trang "Sắp ra mắt" cho chiến dịch đã duyệt, chưa phát hành. Tắt thì trang trở lại
   * riêng tư (người đã đăng ký vẫn được báo khi phát hành). Cập nhật có điều kiện theo trạng thái `approved`.
   */
  async setPrelaunch(id: string, currentUser: User, enabled: boolean): Promise<Campaign> {
    const campaign = await this.findById(id);
    this.assertCanPublish(campaign, currentUser, "Chỉ chủ dự án mới bật được trang sắp ra mắt");
    if (campaign.status !== CampaignStatus.APPROVED) {
      throw new ConflictException("Chỉ bật trang sắp ra mắt cho chiến dịch đã được duyệt và chưa phát hành");
    }
    if (enabled) {
      this.assertOrganizationNotSuspended(campaign);
      // Người đại diện bật giúp dự án của cộng tác viên đang bị khóa: không quảng bá.
      this.assertOwnerInGoodStanding(campaign);
    }
    const prelaunchAt = enabled ? (campaign.prelaunchAt ?? new Date()) : null;
    const result = await this.campaignRepo.update({ id: campaign.id, status: CampaignStatus.APPROVED }, { prelaunchAt });
    if (!result.affected) throw new ConflictException("Chiến dịch vừa đổi trạng thái, vui lòng tải lại trang");
    await this.auditService.record({
      userId: currentUser.id,
      action: "campaign.prelaunch",
      entity: "campaign",
      entityId: campaign.id,
      oldValues: { prelaunchAt: campaign.prelaunchAt ?? null },
      newValues: { prelaunchAt },
    });
    return Object.assign(campaign, { prelaunchAt });
  }

  async moderate(
    id: string,
    dto: ModerateCampaignDto,
    currentUser: User | SystemActor,
    loaded?: Campaign,
  ): Promise<Campaign> {
    const system = isSystemActor(currentUser);
    if (!system && currentUser.role !== UserRole.ADMIN) {
      throw new ForbiddenException("Only admins can moderate campaigns");
    }

    const campaign = loaded ?? (await this.findById(id));

    // Xung đột lợi ích: admin không được tự duyệt/điều chỉnh chiến dịch của chính mình.
    if (!system && campaign.ownerId === currentUser.id) {
      throw new ForbiddenException("Admins cannot moderate their own campaigns");
    }

    if (!MODERATE_TRANSITIONS[campaign.status].includes(dto.status)) {
      throw new ConflictException(
        `Cannot move campaign from "${campaign.status}" to "${dto.status}"`,
      );
    }

    // Đóng chiến dịch thất bại: xử lý hết yêu cầu hoàn tiền đang chờ trước, để
    // người ủng hộ không bị bỏ lại giữa chừng.
    if (campaign.status === CampaignStatus.FAILED && dto.status === CampaignStatus.ENDED) {
      const pendingRefunds = await this.campaignRepo.manager
        .getRepository(RefundRequest)
        .createQueryBuilder("r")
        .innerJoin("r.donation", "d")
        .where("d.campaignId = :campaignId", { campaignId: campaign.id })
        .andWhere("r.status = :status", { status: RefundRequestStatus.PENDING })
        .getCount();
      if (pendingRefunds > 0) {
        throw new ConflictException(
          `Còn ${pendingRefunds} yêu cầu hoàn tiền đang chờ xử lý; hãy duyệt hoặc từ chối trước khi đóng chiến dịch.`,
        );
      }
    }

    const suspending = dto.status === CampaignStatus.CANCELLED;
    // Đình chỉ dự án đã thành công: cam kết chưa trả được hủy, khoản đã thu tự mở hồ sơ hoàn. Đã giải ngân thì quá muộn.
    if (suspending && campaign.status === CampaignStatus.SUCCESS) {
      const disbursed = await this.campaignRepo.manager
        .getRepository(CampaignDisbursement)
        .exists({ where: { campaignId: campaign.id } });
      if (disbursed) {
        throw new ConflictException("Chiến dịch đã được giải ngân nên không đình chỉ được. Hãy xử lý qua báo cáo tiến độ và hoàn tiền thủ công.");
      }
    }
    const needsReason = [
      CampaignStatus.REJECTED,
      CampaignStatus.NEEDS_INFO,
      CampaignStatus.PAUSED,
      CampaignStatus.CANCELLED,
    ].includes(dto.status);
    const reason = dto.reason?.trim() ?? "";

    if (needsReason && reason.length < MIN_MODERATION_REASON) {
      throw new BadRequestException(
        `Vui lòng ghi lý do (tối thiểu ${MIN_MODERATION_REASON} ký tự) khi từ chối, yêu cầu bổ sung, tạm dừng hoặc đình chỉ chiến dịch.`,
      );
    }
    // Từ chối và đình chỉ phải dẫn chiếu một quy tắc cụ thể (như Kickstarter), để chủ dự án biết vi phạm gì và admin thống kê được.
    if ((dto.status === CampaignStatus.REJECTED || suspending) && !dto.code) {
      throw new BadRequestException("Vui lòng chọn quy tắc bị vi phạm khi từ chối hoặc đình chỉ chiến dịch.");
    }
    const code = needsReason ? (dto.code ?? null) : null;

    // Duyệt hoặc cho tiếp tục = cho phép chiến dịch nhận tiền: người tạo phải còn hợp lệ.
    if (dto.status === CampaignStatus.APPROVED || dto.status === CampaignStatus.ACTIVE) {
      this.assertOwnerInGoodStanding(campaign);
      this.assertOrganizationNotSuspended(
        campaign,
        dto.status === CampaignStatus.APPROVED
          ? "Tổ chức đang bị tạm ngưng nhận gây quỹ nên chưa duyệt được dự án mang danh tổ chức."
          : "Tổ chức thụ hưởng đang bị tạm ngưng nên chưa cho dự án tiếp tục được. Mở lại tổ chức trước.",
      );
    }

    const now = new Date();
    const previous = {
      status: campaign.status,
      rejectionReason: campaign.rejectionReason ?? null,
      moderationCode: campaign.moderationCode ?? null,
      endDate: campaign.endDate,
    };
    const patch: ModerationPatch = {
      status: dto.status,
      rejectionReason: needsReason && !suspending ? reason : null,
      moderationCode: code,
    };
    if (dto.status === CampaignStatus.PAUSED) patch.pausedAt = now;
    if (campaign.status === CampaignStatus.PAUSED) {
      patch.pausedAt = null;
      // Cho tiếp tục: bù đúng khoảng tạm dừng vào hạn gây quỹ, người ủng hộ và chủ dự án không mất ngày nào.
      if (dto.status === CampaignStatus.ACTIVE && campaign.pausedAt) {
        const pausedMs = Math.max(0, now.getTime() - new Date(campaign.pausedAt).getTime());
        patch.endDate = new Date(new Date(campaign.endDate).getTime() + pausedMs);
      }
    }
    if (suspending) {
      Object.assign(patch, {
        cancelReason: reason.slice(0, 500),
        cancelledAt: now,
        cancelledFrom: campaign.status,
        cancelledBy: "admin",
        isFeatured: false,
      } satisfies ModerationPatch);
    }

    // Cập nhật có điều kiện theo trạng thái vừa đọc: chủ dự án hủy hay admin khác xử lý cùng lúc thì không ghi đè.
    const result = await this.campaignRepo.update({ id: campaign.id, status: previous.status }, patch);
    if (!result.affected) {
      throw new ConflictException("Chiến dịch vừa được người khác cập nhật. Vui lòng tải lại trang.");
    }
    const saved = Object.assign(campaign, patch);
    await this.auditService.record({
      userId: actorUserId(currentUser),
      action: suspending ? "campaign.suspend" : "campaign.moderate",
      entity: "campaign",
      entityId: saved.id,
      oldValues: previous,
      newValues: {
        status: saved.status,
        rejectionReason: saved.rejectionReason ?? null,
        moderationCode: code,
        ...(patch.endDate ? { endDate: patch.endDate } : {}),
        ...(suspending ? { cancelReason: saved.cancelReason, cancelledFrom: saved.cancelledFrom } : {}),
      },
    });

    const ruleLabel = moderationCodeLabel(code);
    const notifyReason = needsReason ? (ruleLabel ? `${ruleLabel}. ${reason}` : reason) : undefined;
    const notices = campaignStatusNotifications(saved, previous.status, saved.status, notifyReason);
    if (notices.owner) await this.notificationsService.notify(notices.owner).catch(() => undefined);
    if (notices.backers) {
      await this.notificationsService
        .notifyCampaignBackers(saved.id, notices.backers, [saved.ownerId])
        .catch((error: unknown) => this.logger.warn(`Không gửi được thông báo cho người ủng hộ ${saved.id}: ${(error as Error).message}`));
    }
    if (saved.status === CampaignStatus.APPROVED) await this.notifyRepresentativeToPublish(saved).catch(() => undefined);
    return saved;
  }

  /**
   * Admin khóa tài khoản: tạm dừng mọi chiến dịch đang gây quỹ của người đó (như Kickstarter đình chỉ dự án của
   * tài khoản bị đình chỉ). Tạm dừng hoàn tác được — admin xem xét rồi cho tiếp tục hoặc đình chỉ hẳn. Hồ sơ chờ
   * duyệt/đã duyệt giữ nguyên nhưng không duyệt, phát hành hay cho tiếp tục được khi tài khoản còn bị khóa.
   */
  async pauseCampaignsOfBannedOwner(ownerId: string, admin: User | SystemActor, banReason?: string | null): Promise<number> {
    await this.hidePrelaunch({ ownerId });
    const active = await this.campaignRepo.find({
      where: { ownerId, status: CampaignStatus.ACTIVE },
      relations: { owner: true, organization: true },
    });
    const note = banReason?.trim() ? ` ${banReason.trim()}` : "";
    let paused = 0;
    for (const campaign of active) {
      try {
        await this.moderate(
          campaign.id,
          { status: CampaignStatus.PAUSED, reason: `Tài khoản người tạo đang bị khóa để xem xét.${note}`.slice(0, 1000) },
          admin,
          campaign,
        );
        paused += 1;
      } catch (error) {
        this.logger.warn(`Không tạm dừng được chiến dịch ${campaign.id} khi khóa tài khoản: ${(error as Error).message}`);
      }
    }
    return paused;
  }

  /**
   * Tổ chức thụ hưởng bị tạm ngưng: tạm dừng mọi dự án đang gây quỹ của tổ chức (dừng đồng hồ, không tự kết thúc
   * và trừ tiền khi tổ chức đang bị nghi vấn). Mở lại tổ chức không tự cho tiếp tục: admin xem từng dự án,
   * thời gian tạm dừng được bù khi cho tiếp tục.
   */
  async pauseCampaignsOfOrganization(organizationId: string, admin: User | SystemActor, notes?: string | null): Promise<number> {
    await this.hidePrelaunch({ organizationId });
    const active = await this.campaignRepo.find({
      where: { organizationId, status: CampaignStatus.ACTIVE },
      relations: { owner: true, organization: true },
    });
    const note = notes?.trim() ? ` ${notes.trim()}` : "";
    let paused = 0;
    for (const campaign of active) {
      try {
        await this.moderate(
          campaign.id,
          { status: CampaignStatus.PAUSED, reason: `Tổ chức thụ hưởng đang bị tạm ngưng để xem xét.${note}`.slice(0, 1000) },
          admin,
          campaign,
        );
        paused += 1;
      } catch (error) {
        this.logger.warn(`Không tạm dừng được chiến dịch ${campaign.id} khi tạm ngưng tổ chức: ${(error as Error).message}`);
      }
    }
    return paused;
  }

  /**
   * Tổ chức bị thu hồi xác minh: đình chỉ dự án đang gây quỹ/tạm dừng/đã thành công mà chưa giải ngân (cam kết
   * được hủy, khoản đã thu tự mở hồ sơ hoàn) và từ chối hồ sơ chờ duyệt hoặc đã duyệt chưa phát hành. Dự án đã giải
   * ngân giữ nguyên.
   */
  async closeCampaignsOfOrganization(
    organizationId: string,
    admin: User | SystemActor,
    notes?: string | null,
  ): Promise<{ suspended: number; rejected: number }> {
    const open = await this.campaignRepo.find({
      where: {
        organizationId,
        status: In([
          CampaignStatus.ACTIVE,
          CampaignStatus.PAUSED,
          CampaignStatus.SUCCESS,
          CampaignStatus.PENDING,
          CampaignStatus.APPROVED,
        ]),
      },
      relations: { owner: true, organization: true },
    });
    const reason = `Tổ chức thụ hưởng đã bị thu hồi xác minh.${notes?.trim() ? ` ${notes.trim()}` : ""}`.slice(0, 1000);
    const result = { suspended: 0, rejected: 0 };
    for (const campaign of open) {
      // Đã thành công nhưng chưa giải ngân cũng đình chỉ (moderate từ chối nếu đã giải ngân).
      const live =
        campaign.status === CampaignStatus.ACTIVE ||
        campaign.status === CampaignStatus.PAUSED ||
        campaign.status === CampaignStatus.SUCCESS;
      try {
        await this.moderate(
          campaign.id,
          { status: live ? CampaignStatus.CANCELLED : CampaignStatus.REJECTED, reason, code: "identity" },
          admin,
          campaign,
        );
        if (live) result.suspended += 1;
        else result.rejected += 1;
      } catch (error) {
        this.logger.warn(`Không đóng được chiến dịch ${campaign.id} khi thu hồi tổ chức: ${(error as Error).message}`);
      }
    }
    return result;
  }

  /**
   * Gỡ trang "Sắp ra mắt" (về riêng tư) của hồ sơ đã duyệt chưa phát hành khi người tạo bị khóa hoặc tổ chức bị tạm
   * ngưng: không quảng bá dự án đang bị xem xét. Người đã bấm "Báo tôi khi mở" vẫn được báo nếu sau này phát hành.
   */
  private async hidePrelaunch(where: { ownerId: string } | { organizationId: string }): Promise<void> {
    await this.campaignRepo.update({ ...where, status: CampaignStatus.APPROVED, prelaunchAt: Not(IsNull()) }, { prelaunchAt: null });
  }

  /** Người tạo bị khóa hoặc chưa xác minh thì không cho chiến dịch nhận tiền (duyệt, phát hành, cho tiếp tục). */
  private assertOwnerInGoodStanding(campaign: Campaign): void {
    const owner = campaign.owner as User | undefined;
    if (!owner) return;
    if (owner.status === UserStatus.BANNED) {
      throw new ConflictException("Tài khoản người tạo đang bị khóa nên chưa thể duyệt, phát hành hay mở lại chiến dịch.");
    }
  }

  /** Như `assertOwnerInGoodStanding` cho chiến dịch nạp không kèm quan hệ `owner` (duyệt tự động hàng loạt). */
  private async ownerInGoodStanding(campaign: Campaign): Promise<boolean> {
    const owner =
      (campaign.owner as User | undefined) ??
      (await this.campaignRepo.manager
        ?.getRepository(User)
        .findOne({ where: { id: campaign.ownerId }, select: { id: true, status: true } }));
    return !owner || owner.status !== UserStatus.BANNED;
  }

  async remove(id: string, currentUser: User): Promise<void> {
    const campaign = await this.findById(id);
    this.assertCanManage(campaign, currentUser, false);
    // Chỉ xóa được hồ sơ chưa từng công khai; chiến dịch đã phát hành có thể đã
    // nhận tiền nên phải kết thúc qua luồng kiểm duyệt (moderate → ended) để giữ sổ cái.
    if (!OWNER_EDITABLE_STATUSES.includes(campaign.status)) {
      throw new ConflictException(
        "Only draft, rejected or needs-info campaigns can be deleted; end published campaigns instead",
      );
    }
    const snapshot = {
      title: campaign.title,
      status: campaign.status,
      ownerId: campaign.ownerId,
      goalAmount: campaign.goalAmount,
    };
    const campaignId = campaign.id;
    await this.campaignRepo.remove(campaign);
    await this.auditService.record({
      userId: currentUser.id,
      action: "campaign.delete",
      entity: "campaign",
      entityId: campaignId,
      oldValues: snapshot,
    });
  }

  /**
   * Chủ dự án tự hủy chiến dịch (không xóa: trang dự án vẫn công khai với nhãn "Đã hủy" + lý do).
   * Cam kết chưa trả được job tất toán nhả trong vài phút (người ủng hộ không bị trừ tiền, có thông báo).
   * Không cho tự hủy khi đã có tiền thật (đã thu / đang chờ thanh toán) hoặc phút chót khi sắp đạt mục tiêu.
   */
  async cancelByOwner(id: string, dto: CancelCampaignDto, currentUser: User, now = new Date()): Promise<Campaign> {
    const campaign = await this.findById(id);
    if (campaign.ownerId !== currentUser.id) {
      throw new ForbiddenException("Chỉ chủ dự án mới được hủy chiến dịch");
    }
    await this.assertOwnerStillOnTeam(campaign, currentUser);
    if (campaign.status === CampaignStatus.PAUSED) {
      throw new ConflictException("Chiến dịch đang bị tạm dừng để quản trị viên xem xét. Vui lòng liên hệ quản trị viên Góp Mầm.");
    }
    if (!OWNER_CANCELLABLE_STATUSES.includes(campaign.status)) {
      throw new ConflictException(
        "Chỉ hủy được chiến dịch đang chờ duyệt, đã duyệt hoặc đang gây quỹ. Hồ sơ nháp/bị từ chối có thể xóa; chiến dịch đã kết thúc không hủy được.",
      );
    }
    if (campaign.status === CampaignStatus.ACTIVE) {
      if (this.donationRepo) {
        const moneyIn = await this.donationRepo.count({
          where: { campaignId: campaign.id, status: In(MONEY_IN_FLIGHT_STATUSES) },
        });
        if (moneyIn > 0) {
          throw new ConflictException(
            "Chiến dịch đã có khoản ủng hộ được thanh toán hoặc đang chờ thanh toán nên không tự hủy được. Vui lòng gửi yêu cầu tới quản trị viên để được hỗ trợ hoàn tiền.",
          );
        }
      }
      const daysLeft = (new Date(campaign.endDate).getTime() - now.getTime()) / 86_400_000;
      const goal = Number(campaign.goalAmount);
      const progress = goal > 0 ? Number(campaign.currentAmount) / goal : 0;
      if (daysLeft <= CANCEL_LOCK_DAYS && progress >= CANCEL_LOCK_PROGRESS) {
        throw new ConflictException(
          `Chiến dịch còn ${Math.max(0, Math.ceil(daysLeft))} ngày và đã đạt ${Math.floor(progress * 100)}% mục tiêu nên không thể tự hủy vào phút chót. Vui lòng liên hệ quản trị viên nếu có lý do đặc biệt.`,
        );
      }
    }

    const reason = dto.reason.trim().slice(0, 500);
    const previous = campaign.status;
    const result = await this.campaignRepo.update(
      { id: campaign.id, status: previous },
      { status: CampaignStatus.CANCELLED, cancelReason: reason, cancelledAt: now, cancelledFrom: previous, cancelledBy: "owner", isFeatured: false },
    );
    if (!result.affected) {
      throw new ConflictException("Chiến dịch vừa đổi trạng thái. Vui lòng tải lại trang.");
    }
    const saved = Object.assign(campaign, {
      status: CampaignStatus.CANCELLED,
      cancelReason: reason,
      cancelledAt: now,
      cancelledFrom: previous,
      cancelledBy: "owner" as const,
      isFeatured: false,
    });
    await this.auditService.record({
      userId: currentUser.id,
      action: "campaign.cancel",
      entity: "campaign",
      entityId: saved.id,
      oldValues: { status: previous },
      newValues: {
        status: CampaignStatus.CANCELLED,
        reason,
        backers: saved.backerCount,
        currentAmount: Number(saved.currentAmount),
        goalAmount: Number(saved.goalAmount),
      },
    });
    await this.notificationsService
      .notify({
        userId: saved.ownerId,
        type: NotificationType.CAMPAIGN_ENDED,
        title: "Bạn đã hủy chiến dịch",
        message:
          saved.backerCount > 0
            ? `Chiến dịch "${saved.title}" đã được hủy. ${saved.backerCount} khoản cam kết sẽ tự hủy trong vài phút và người ủng hộ được thông báo là không bị trừ tiền.`
            : `Chiến dịch "${saved.title}" đã được hủy.`,
        link: "/dashboard",
        relatedId: saved.id,
        email: true,
      })
      .catch(() => undefined);
    await this.flagRepeatedCancels(currentUser, now).catch((error: unknown) =>
      this.logger.warn(`Không tạo được cảnh báo hủy nhiều lần: ${(error as Error).message}`),
    );
    return saved;
  }

  /** Chủ dự án tự hủy từ `CANCEL_RISK_MIN_COUNT` chiến dịch trở lên trong 180 ngày: mở/cập nhật cảnh báo rủi ro cho admin. */
  private async flagRepeatedCancels(owner: User, now: Date): Promise<void> {
    if (!this.riskAlertRepo) return;
    const since = new Date(now.getTime() - CANCEL_RISK_WINDOW_DAYS * 86_400_000);
    const cancelled = await this.campaignRepo.find({
      // Chỉ đếm lần chủ dự án tự hủy, không tính lần admin đình chỉ.
      where: { ownerId: owner.id, status: CampaignStatus.CANCELLED, cancelledBy: "owner", cancelledAt: MoreThanOrEqual(since) },
      select: { id: true, title: true, cancelledAt: true, cancelReason: true },
      order: { cancelledAt: "DESC" },
    });
    if (cancelled.length < CANCEL_RISK_MIN_COUNT) return;
    const level = cancelled.length > CANCEL_RISK_MIN_COUNT ? RiskAlertLevel.HIGH : RiskAlertLevel.MEDIUM;
    const score = Math.min(1, cancelled.length / 4);
    const listed = cancelled.slice(0, 5);
    const reasons = listed.map((c) => ({
      group: "owner_cancel",
      label: `Tự hủy "${c.title}"${c.cancelReason ? ` — ${c.cancelReason}` : ""}`,
      weight: 1,
      // Điểm tăng theo số lần hủy nên các lần hủy được nêu góp phần bằng nhau.
      contribution: Math.round((score / listed.length) * 10_000) / 10_000,
    }));
    const evidences = { cancelled_campaigns_180d: cancelled.length };
    const existing = await this.riskAlertRepo.findOne({
      where: { entityType: RiskEntityType.USER, entityId: owner.id, method: RiskMethod.RULE, status: RiskAlertStatus.OPEN },
    });
    if (existing) {
      // Tài khoản đang bị nghi lách lệnh cấm: thêm dấu hiệu tự hủy, không được ghi đè mất dấu hiệu nặng hơn.
      const ban = (existing.reasons ?? []).filter((reason) => reason.group === "ban_evasion");
      Object.assign(existing, {
        ...(ban.length > 0 ? { level: RiskAlertLevel.HIGH, ...combineUserReasons(ban, reasons, score) } : { level, score, reasons }),
        evidences: { ...existing.evidences, ...evidences },
      });
      await this.riskAlertRepo.save(existing);
      return;
    }
    await this.riskAlertRepo.save(
      this.riskAlertRepo.create({
        entityType: RiskEntityType.USER,
        entityId: owner.id,
        entityName: owner.name ?? owner.email,
        level,
        score,
        method: RiskMethod.RULE,
        reasons,
        evidences,
      }),
    );
  }

  async getPlatformStats(): Promise<PlatformStats> {
    const row = await this.campaignRepo
      .createQueryBuilder("c")
      .select("COALESCE(SUM(c.currentAmount), 0)", "totalRaised")
      .addSelect("COALESCE(SUM(c.backerCount), 0)", "totalBackers")
      .addSelect("COUNT(*)", "publicCampaigns")
      .addSelect("SUM(CASE WHEN c.status = :active THEN 1 ELSE 0 END)", "activeCampaigns")
      .addSelect("SUM(CASE WHEN c.status = :success THEN 1 ELSE 0 END)", "successfulCampaigns")
      .where("c.status IN (:...statuses)", { statuses: STATS_STATUSES })
      // Số liệu công khai chỉ tính dự án thật.
      .andWhere("c.isSimulated = :simulated", { simulated: false })
      .setParameters({ active: CampaignStatus.ACTIVE, success: CampaignStatus.SUCCESS })
      .getRawOne<Record<keyof PlatformStats, string | number | null>>();

    const num = (value: string | number | null | undefined) => Number(value ?? 0) || 0;
    return {
      totalRaised: num(row?.totalRaised),
      totalBackers: num(row?.totalBackers),
      publicCampaigns: num(row?.publicCampaigns),
      activeCampaigns: num(row?.activeCampaigns),
      successfulCampaigns: num(row?.successfulCampaigns),
    };
  }

  /**
   * Người được phát hành (và bật trang sắp ra mắt): dự án của tổ chức thì chỉ người đại diện tổ chức —
   * cộng tác viên tạo và gửi duyệt được nhưng không tự đưa dự án mang danh tổ chức ra công khai;
   * dự án cá nhân thì chủ dự án.
   */
  publisherIdOf(campaign: Pick<Campaign, "ownerId" | "organizationId" | "organization">): string | null {
    if (!campaign.organizationId) return campaign.ownerId;
    const organization = campaign.organization as Organization | null | undefined;
    return organization?.representativeId ?? null;
  }

  private assertCanPublish(campaign: Campaign, user: User, ownerMessage: string): void {
    if (this.publisherIdOf(campaign) === user.id) return;
    if (campaign.organizationId && campaign.ownerId === user.id) {
      throw new ForbiddenException("Dự án của tổ chức chỉ người đại diện tổ chức mới được phát hành. Người đại diện đã nhận thông báo để phát hành.");
    }
    throw new ForbiddenException(ownerMessage);
  }

  /** Dự án tổ chức do cộng tác viên tạo vừa được duyệt: báo người đại diện vào phát hành. */
  private async notifyRepresentativeToPublish(campaign: Campaign): Promise<void> {
    const representativeId = this.publisherIdOf(campaign);
    if (!campaign.organizationId || !representativeId || representativeId === campaign.ownerId) return;
    const organization = campaign.organization as Organization | null | undefined;
    await this.notificationsService.notify({
      userId: representativeId,
      type: NotificationType.CAMPAIGN_APPROVED,
      title: "Dự án của tổ chức chờ bạn phát hành",
      message: `Dự án "${campaign.title}" do cộng tác viên tạo cho ${organization?.name ?? "tổ chức"} đã được duyệt. Vào Tổ chức của tôi để xem và phát hành.`,
      link: "/to-chuc/cua-toi",
      relatedId: campaign.id,
      email: true,
    });
  }

  /**
   * Dự án của các tổ chức mình đại diện do cộng tác viên tạo (trừ dự án đã đóng/hủy): người đại diện xem,
   * sửa hồ sơ trước khi duyệt, phát hành khi đã duyệt và quản lý khi đang gây quỹ.
   */
  async listCollaboratorCampaigns(user: Pick<User, "id">): Promise<Campaign[]> {
    return this.campaignRepo
      .createQueryBuilder("c")
      .innerJoinAndSelect("c.organization", "o")
      .leftJoinAndSelect("c.owner", "u")
      .where("c.status IN (:...statuses)", { statuses: COLLABORATOR_QUEUE_STATUSES })
      .andWhere("o.representativeId = :userId", { userId: user.id })
      .andWhere("c.ownerId <> :userId", { userId: user.id })
      .orderBy("c.updatedAt", "DESC")
      .getMany();
  }

  /**
   * Chủ dự án, admin, và (trừ khi `allowRepresentative = false`) người đại diện của tổ chức thụ hưởng:
   * người đại diện phát hành dự án mang danh tổ chức nên phải sửa/gửi duyệt được cả dự án cộng tác viên tạo.
   */
  private assertCanManage(campaign: Campaign, user: User, allowRepresentative = true): void {
    if (campaign.ownerId === user.id || user.role === UserRole.ADMIN) return;
    if (allowRepresentative && campaign.organizationId && this.publisherIdOf(campaign) === user.id) return;
    throw new ForbiddenException("You can only manage your own campaigns");
  }

  /**
   * Dự án mang danh tổ chức do cộng tác viên tạo: người tạo bị gỡ khỏi hoặc tự rời đội ngũ thì không còn thao
   * tác nhân danh tổ chức được nữa (người đại diện tiếp quản). Người đại diện và admin không bị chặn.
   */
  private async assertOwnerStillOnTeam(campaign: Campaign, user: User): Promise<void> {
    if (!this.access || campaign.ownerId !== user.id || user.role === UserRole.ADMIN) return;
    if (this.publisherIdOf(campaign) === user.id) return;
    if (await this.access.isFormerTeamOwner(campaign)) {
      throw new ForbiddenException(
        "Bạn không còn trong đội ngũ của tổ chức nên không thao tác trên dự án mang danh tổ chức được nữa. Người đại diện tổ chức tiếp quản dự án này.",
      );
    }
  }

  /** Tổ chức bị tạm ngưng thì không đưa thêm dự án mang danh tổ chức ra công khai. */
  private assertOrganizationNotSuspended(
    campaign: Campaign,
    message = "Tổ chức đang bị tạm ngưng nhận gây quỹ nên chưa phát hành được dự án. Vui lòng liên hệ Góp Mầm.",
  ): void {
    const organization = campaign.organization as Organization | null | undefined;
    if (campaign.organizationId && isOrganizationHalted(organization?.status)) {
      throw new ConflictException(message);
    }
  }
}
