import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, Optional } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { InjectRepository } from "@nestjs/typeorm";
import { FindOptionsWhere, In, IsNull, Like, MoreThan, Not, Repository } from "typeorm";

import { AuditService } from "../../common/audit/audit.service";
import type { AiFraudResponse } from "../../integrations/ai/ai.types";
import { AiService, amountMaxToMedianRatio, busiestDonor, logAmountZScore } from "../ai/ai.service";
import { Campaign, CampaignStatus } from "../campaigns/entities/campaign.entity";
import {
  COUNTED_DONATION_STATUSES,
  Donation,
  DonationStatus,
} from "../donations/entities/donation.entity";
import { User, UserRole, UserStatus } from "../users/entities/user.entity";
import {
  RiskQueryDto,
  UpdateRiskStatusDto,
} from "./dto/admin.dto";
import { CampaignRiskScan } from "./entities/campaign-risk-scan.entity";
import {
  RiskAlert,
  RiskAlertLevel,
  RiskAlertStatus,
  RiskEntityType,
  RiskMethod,
  RiskReason,
} from "./entities/risk-alert.entity";
import { type PledgeReview, PledgeIntegrityService } from "./pledge-integrity.service";
import { worseThanDecided } from "./risk-alert-decision";
import { topSignals, withoutUnlisted } from "./risk-top-signal";
import { ExclusiveJob, JOB_LEASE } from "../../common/scheduler/exclusive-job.decorator";

const SCAN_STATUSES = [
  CampaignStatus.PENDING,
  CampaignStatus.APPROVED,
  CampaignStatus.ACTIVE,
  // Đã thành công nhưng chưa giải ngân: vẫn soi để admin biết trước khi chuyển tiền.
  CampaignStatus.SUCCESS,
];

/**
 * Dự án còn có thể phải xem xét: lần quét không được tự đóng cảnh báo chưa chấm lại. Gồm cả dự án admin vừa tạm
 * dừng để kiểm tra (không chấm lúc đang dừng), nếu không cảnh báo sẽ biến mất trước khi admin kết luận.
 */
const UNDER_REVIEW_STATUSES = [...SCAN_STATUSES, CampaignStatus.PAUSED];

/** Ngưỡng mức cảnh báo của dịch vụ AI (dùng cho dấu hiệu tài khoản clone). */
function integrityLevel(score: number): RiskAlertLevel {
  return score >= 0.7 ? RiskAlertLevel.HIGH : score >= 0.35 ? RiskAlertLevel.MEDIUM : RiskAlertLevel.LOW;
}
const LEVEL_RANK: Record<RiskAlertLevel, number> = {
  [RiskAlertLevel.LOW]: 0,
  [RiskAlertLevel.MEDIUM]: 1,
  [RiskAlertLevel.HIGH]: 2,
};

/** Bằng chứng ghi phần điểm chưa gắn vào nguyên nhân nào (ai-service `_attach_contributions`). */
const UNLISTED_CONTRIBUTION_KEYS = ["rule_unlisted_contribution", "ml_unlisted_contribution"];

/**
 * Điểm cuối do một nhóm luật quyết định (vd. luật tài khoản clone cao hơn điểm của dịch vụ AI): luật
 * nặng nhất của nhóm nhận toàn bộ điểm, mọi nguyên nhân khác góp 0.
 */
export function attributeWholeScore(
  reasons: RiskReason[],
  evidences: Record<string, number>,
  deciding: ReadonlyArray<{ group: string; weight: number }>,
  score: number,
): { reasons: RiskReason[]; evidences: Record<string, number> } {
  const top = [...deciding].sort((a, b) => b.weight - a.weight)[0]?.group;
  const cleaned = { ...evidences };
  for (const key of UNLISTED_CONTRIBUTION_KEYS) delete cleaned[key];
  return {
    reasons: reasons.map((reason) => ({ ...reason, contribution: reason.group === top ? score : 0 })),
    evidences: cleaned,
  };
}

const HOUR_MS = 3_600_000;
/** Quét nhanh giữa các lần quét định kỳ: chiến dịch có từ chừng này cam kết mới trong 1 giờ. */
const BURST_MIN_PLEDGES = 5;
/** Số chiến dịch tối đa mỗi lần quét nhanh. */
const BURST_SCAN_LIMIT = 20;

/** Cảnh báo trả cho trang quản trị: kèm dự án (hoặc tài khoản) bị cảnh báo để thao tác ngay trên thẻ. */
export type RiskAlertItem = RiskAlert & {
  campaign?: { ownerId: string; status: CampaignStatus };
  account?: { email: string; role: UserRole; status: UserStatus };
};

export type GenerateWarningsResult = {
  aiAvailable: boolean;
  scanned: number;
  flagged: number;
};

@Injectable()
export class RiskAlertService {
  private readonly logger = new Logger(RiskAlertService.name);

  constructor(
    @InjectRepository(Campaign)
    private readonly campaignRepo: Repository<Campaign>,
    @InjectRepository(Donation)
    private readonly donationRepo: Repository<Donation>,
    @InjectRepository(RiskAlert)
    private readonly riskAlertRepo: Repository<RiskAlert>,
    private readonly aiService: AiService,
    private readonly auditService: AuditService,
    @Optional()
    @Inject(PledgeIntegrityService)
    private readonly integrity: PledgeIntegrityService | null = null,
    @Optional()
    @InjectRepository(CampaignRiskScan)
    private readonly scanRepo: Repository<CampaignRiskScan> | null = null,
    @Optional()
    @InjectRepository(User)
    private readonly userRepo: Repository<User> | null = null,
  ) {}

  /** Quét định kỳ để cảnh báo (và chặn giải ngân) không phụ thuộc admin bấm "Quét". */
  @Cron(CronExpression.EVERY_6_HOURS)
  @ExclusiveJob("risk-alert.scan", JOB_LEASE.EVERY_6_HOURS)
  async scheduledScan(): Promise<void> {
    try {
      const result = await this.generateWarnings(null, 50);
      if (result.flagged > 0) this.logger.log(`Risk scan: ${JSON.stringify(result)}`);
    } catch (error) {
      this.logger.error(`Quét cảnh báo rủi ro định kỳ thất bại: ${(error as Error).message}`);
    }
  }

  /**
   * Quét nhanh chiến dịch đang nhận cam kết dồn dập (từ BURST_MIN_PLEDGES cam kết trong 1 giờ, có cam kết
   * mới sau lần chấm trước), không chờ tới lượt quét 6 giờ.
   */
  @Cron(CronExpression.EVERY_10_MINUTES)
  @ExclusiveJob("risk-alert.burst-scan", JOB_LEASE.EVERY_10_MINUTES)
  async scheduledBurstScan(): Promise<void> {
    try {
      const campaigns = await this.burstCampaigns();
      if (campaigns.length === 0) return;
      const result = await this.scanCampaigns(null, campaigns);
      this.logger.log(`Risk burst scan: ${JSON.stringify(result)}`);
    } catch (error) {
      this.logger.error(`Quét nhanh cảnh báo rủi ro thất bại: ${(error as Error).message}`);
    }
  }

  /** Người cần xem của một chiến dịch: tài khoản nghi là clone và người mà cảnh báo đang mở chỉ thẳng (tính lúc xem). */
  async pledgeSuspects(campaignId: string): Promise<PledgeReview> {
    if (!this.integrity) throw new NotFoundException("Chưa bật phân tích cam kết");
    const alert = await this.riskAlertRepo.findOneBy({
      entityType: RiskEntityType.CAMPAIGN,
      entityId: campaignId,
      method: Not(RiskMethod.RECEIPT),
      status: RiskAlertStatus.OPEN,
    });
    return this.integrity.review(campaignId, alert);
  }

  /** `admin` = null: lần quét tự động của hệ thống. */
  async generateWarnings(admin: Pick<User, "id"> | null, limit = 20): Promise<GenerateWarningsResult> {
    return this.scanCampaigns(admin, await this.selectCampaigns(limit));
  }

  /**
   * Chiến dịch cho một lần quét: trước hết là chiến dịch có cam kết/thanh toán mới (tạo hoặc đổi trạng thái)
   * sau lần chấm trước, rồi chiến dịch chưa chấm bao giờ, rồi chiến dịch lâu chưa chấm nhất — nhờ xoay vòng
   * nên chiến dịch ít người ủng hộ cũng lần lượt được quét, không chỉ top theo số người ủng hộ.
   */
  private async selectCampaigns(limit: number): Promise<Campaign[]> {
    const take = Math.max(1, limit);
    if (!this.scanRepo) {
      return this.campaignRepo.find({ where: { status: In(SCAN_STATUSES) }, order: { backerCount: "DESC" }, take });
    }
    const rows: Array<{ id: string }> = await this.scanRepo.query(
      `SELECT c.id AS id FROM campaigns c
         LEFT JOIN campaign_risk_scans s ON s.campaign_id = c.id
        WHERE c.status IN (?)
        ORDER BY EXISTS (
                   SELECT 1 FROM donations d
                    WHERE d.campaign_id = c.id AND d.updated_at > COALESCE(s.scanned_at, '1970-01-01')
                 ) DESC,
                 s.scanned_at IS NULL DESC, s.scanned_at ASC, c.backer_count DESC
        LIMIT ?`,
      [SCAN_STATUSES, take],
    );
    return this.loadInOrder(rows.map((row) => row.id));
  }

  /** Chiến dịch đang nhận cam kết dồn dập và có cam kết mới sau lần chấm trước. */
  private async burstCampaigns(now = new Date()): Promise<Campaign[]> {
    if (!this.scanRepo) return [];
    const rows: Array<{ id: string }> = await this.scanRepo.query(
      `SELECT d.campaign_id AS id FROM donations d
         JOIN campaigns c ON c.id = d.campaign_id
         LEFT JOIN campaign_risk_scans s ON s.campaign_id = d.campaign_id
        WHERE c.status IN (?) AND d.created_at > ?
        GROUP BY d.campaign_id, s.scanned_at
       HAVING COUNT(*) >= ? AND MAX(d.created_at) > COALESCE(s.scanned_at, '1970-01-01')
        ORDER BY COUNT(*) DESC
        LIMIT ?`,
      [SCAN_STATUSES, new Date(now.getTime() - HOUR_MS), BURST_MIN_PLEDGES, BURST_SCAN_LIMIT],
    );
    return this.loadInOrder(rows.map((row) => row.id));
  }

  private async loadInOrder(ids: string[]): Promise<Campaign[]> {
    if (ids.length === 0) return [];
    const found = await this.campaignRepo.find({ where: { id: In(ids) } });
    const byId = new Map(found.map((campaign) => [campaign.id, campaign]));
    return ids.map((id) => byId.get(id)).filter((campaign): campaign is Campaign => Boolean(campaign));
  }

  /** Ghi thời điểm chấm để lần quét sau ưu tiên chiến dịch khác. */
  private async markScanned(campaignIds: string[], at: Date): Promise<void> {
    if (!this.scanRepo || campaignIds.length === 0) return;
    await this.scanRepo
      .upsert(
        campaignIds.map((campaignId) => ({ campaignId, scannedAt: at })),
        ["campaignId"],
      )
      .catch((error: unknown) => this.logger.warn(`Không ghi được thời điểm quét rủi ro: ${(error as Error).message}`));
  }

  private async scanCampaigns(admin: Pick<User, "id"> | null, selected: Campaign[]): Promise<GenerateWarningsResult> {
    const scanStartedAt = new Date();
    let campaigns = selected;
    // Chiến dịch đang có cảnh báo mở luôn được chấm lại, kể cả khi nằm ngoài top theo số người ủng
    // hộ: nếu không, cảnh báo của chiến dịch ít người ủng hộ (vd. một báo động giả) sẽ không bao giờ
    // được cập nhật hay tự đóng.
    const flaggedIds = [
      ...new Set(
        ((await this.riskAlertRepo.findBy({
          entityType: RiskEntityType.CAMPAIGN,
          method: Not(RiskMethod.RECEIPT),
          status: RiskAlertStatus.OPEN,
        })) ?? [])
          .map((alert) => alert.entityId)
          .filter((id): id is string => Boolean(id) && !campaigns.some((campaign) => campaign.id === id)),
      ),
    ];
    if (flaggedIds.length > 0) {
      const extra = await this.campaignRepo.find({ where: { id: In(flaggedIds), status: In(SCAN_STATUSES) } });
      const seen = new Set(campaigns.map((campaign) => campaign.id));
      campaigns = [...campaigns, ...(extra ?? []).filter((campaign) => !seen.has(campaign.id))];
    }
    if (this.integrity) {
      const disbursed = await this.integrity.disbursedIds(campaigns.map((c) => c.id)).catch(() => new Set<string>());
      campaigns = campaigns.filter((c) => !disbursed.has(c.id));
    }

    let aiAvailable = true;
    const keptIds: string[] = [];
    /** Chiến dịch vẫn còn dấu hiệu nhưng admin đã quyết định và không có gì xấu thêm. */
    const decidedCampaignIds: string[] = [];

    for (const campaign of campaigns) {
      const integrity = this.integrity ? await this.integrity.analyze(campaign.id).catch(() => null) : null;
      const result = await this.aiService.getFraudScore({ campaignId: campaign.id }, integrity?.features ?? {});

      let level: RiskAlertLevel;
      let score: number;
      let method: RiskMethod;
      let reasons: RiskReason[];
      let evidences: Record<string, number>;

      if (result.available) {
        const data = result.data;
        level = customToLevel(data.level);
        score = Math.round(data.riskScore * 100) / 100;
        method = data.method === "RULE" ? RiskMethod.RULE : RiskMethod.AI;
        reasons = data.reasons.map((reason) => ({
          group: reason.group,
          label: reason.label,
          weight: reason.weight,
          ...(reason.subject ? { subject: reason.subject } : {}),
          ...(typeof reason.contribution === "number" ? { contribution: reason.contribution } : {}),
        }));
        evidences = data.evidences;
      } else {
        aiAvailable = false;
        const fallback = await this.ruleFallback(campaign.id, campaign.ownerId);
        level = fallback.level;
        score = fallback.score;
        method = RiskMethod.RULE;
        reasons = fallback.reasons;
        evidences = fallback.evidences;
      }

      // Dấu hiệu tài khoản clone luôn được tính ở backend: vẫn có khi AI chưa chạy hoặc bản AI cũ chưa có luật.
      if (integrity && integrity.reasons.length > 0) {
        const known = new Set(reasons.map((reason) => reason.group));
        const added = integrity.reasons
          .filter((reason) => !known.has(reason.group))
          .map((reason) => ({ ...reason, contribution: 0 }));
        reasons = [...reasons, ...added].sort((a, b) => b.weight - a.weight);
        const integrityScore = Math.round(integrity.score * 100) / 100;
        evidences = { ...evidences, ...integrity.features };
        if (integrityScore > score) {
          // Điểm lấy từ luật tài khoản clone: luật nặng nhất của nó quyết định toàn bộ điểm.
          score = integrityScore;
          ({ reasons, evidences } = attributeWholeScore(reasons, evidences, integrity.reasons, score));
          // L của công thức điểm (trang admin thay số vào công thức) là luật clone nặng nhất.
          evidences.score_rule = Math.max(evidences.score_rule ?? 0, Math.round(integrity.score * 1e6) / 1e6);
          // Điểm cuối là thẳng L, không qua công thức gộp với mô hình: trang admin không được tính lại.
          evidences.score_integrity_override = 1;
        }
        const fromIntegrity = integrityLevel(integrity.score);
        if (LEVEL_RANK[fromIntegrity] > LEVEL_RANK[level]) level = fromIntegrity;
      }

      if (level === RiskAlertLevel.LOW) continue;

      const alert = await this.upsertCampaignAlert(
        campaign,
        level,
        score,
        method,
        reasons,
        evidences,
      );
      if (alert) keptIds.push(alert.id);
      else decidedCampaignIds.push(campaign.id);
    }

    // Chỉ đóng cảnh báo cũ khi lần quét thực sự chấm lại được chiến dịch nào đó
    if (campaigns.length > 0) await this.resolveStaleOpenAlerts(admin, keptIds, campaigns.map((c) => c.id));
    // Mốc là lúc bắt đầu quét: cam kết đến trong lúc đang quét vẫn được tính là "mới" ở lần sau.
    await this.markScanned(campaigns.map((c) => c.id), scanStartedAt);

    const summary = {
      aiAvailable,
      scanned: campaigns.length,
      flagged: keptIds.length,
    };
    await this.auditService.record({
      userId: admin?.id,
      action: "risk_alert.generate",
      entity: "risk_alert",
      newValues: { ...summary, alertIds: keptIds, ...(decidedCampaignIds.length > 0 ? { decidedCampaignIds } : {}) },
    });
    return summary;
  }

  async list(query: RiskQueryDto) {
    const limit = query.limit ?? 20;
    const offset = query.offset ?? 0;

    const base: FindOptionsWhere<RiskAlert> = {};
    if (query.status) base.status = query.status;
    if (query.level) base.level = query.level;
    if (query.entityType) base.entityType = query.entityType;
    if (query.method) base.method = query.method;
    if (query.closedBy) {
      base.status = query.status ?? Not(RiskAlertStatus.OPEN);
      base.resolvedBy = query.closedBy === "admin" ? Not(IsNull()) : IsNull();
    }
    const keyword = query.q?.trim();
    const where = keyword
      ? [
          { ...base, entityName: Like(`%${keyword}%`) },
          { ...base, entityId: Like(`${keyword.toLowerCase()}%`) },
        ]
      : base;

    const [items, total] = await this.riskAlertRepo.findAndCount({
      where,
      // Mỗi lần quét tạo cảnh báo cùng thời điểm: xếp theo điểm để rủi ro cao nhất lên đầu hàng chờ.
      order: { score: "DESC", createdAt: "DESC" },
      skip: offset,
      take: limit,
    });
    return { items: await this.withContext(items), total, limit, offset };
  }

  /** Bổ sung lúc đọc, không ghi lại vào cảnh báo đã lưu. */
  private async withContext(alerts: RiskAlert[]): Promise<RiskAlertItem[]> {
    const campaignIds = [...new Set(alerts.filter((a) => a.entityType === RiskEntityType.CAMPAIGN).map((a) => a.entityId))];
    const accountIds = alerts.filter((a) => a.entityType === RiskEntityType.USER).map((a) => a.entityId);
    const subjectIds = alerts.flatMap((a) => (a.reasons ?? []).flatMap((r) => r.subject?.userId ?? []));
    const userIds = [...new Set([...accountIds, ...subjectIds])];
    const [campaigns, users] = await Promise.all([
      campaignIds.length > 0
        ? this.campaignRepo.find({ where: { id: In(campaignIds) }, select: { id: true, ownerId: true, status: true } })
        : [],
      userIds.length > 0 && this.userRepo
        ? this.userRepo.find({
            where: { id: In(userIds) },
            select: { id: true, name: true, email: true, role: true, status: true, deletedAt: true },
          })
        : null,
    ]);
    const campaignOf = new Map(campaigns.map(({ id, ownerId, status }) => [id, { ownerId, status }]));
    const userOf = new Map((users ?? []).map((user) => [user.id, user]));

    return alerts.map((alert) => {
      let { reasons, evidences } = alert;
      if (alert.entityType === RiskEntityType.CAMPAIGN && alert.method !== RiskMethod.RECEIPT && (reasons ?? []).length === 0) {
        const [top] = topSignals(evidences ?? {});
        if (top) {
          reasons = [top];
          evidences = withoutUnlisted(evidences, top);
        }
      }
      if (users) {
        // Tên lấy từ tài khoản hiện tại; tài khoản đã xóa thì chỉ còn mã, không khôi phục tên cũ.
        reasons = (reasons ?? []).map((reason) => {
          if (!reason.subject) return reason;
          const user = userOf.get(reason.subject.userId);
          const { userId } = reason.subject;
          return { ...reason, subject: user && !user.deletedAt ? { userId, name: user.name } : { userId, name: "", deleted: true } };
        });
      }
      if (alert.entityType === RiskEntityType.USER) {
        const user = userOf.get(alert.entityId);
        const account = user && { email: user.email, role: user.role, status: user.status };
        return { ...alert, reasons, evidences, ...(account ? { account } : {}) };
      }
      const campaign = campaignOf.get(alert.entityId);
      return { ...alert, reasons, evidences, ...(campaign ? { campaign } : {}) };
    });
  }

  async updateStatus(
    id: string,
    dto: UpdateRiskStatusDto,
    admin: User,
  ): Promise<RiskAlert> {
    const alert = await this.riskAlertRepo.findOneBy({ id });
    if (!alert) {
      throw new NotFoundException("Risk alert not found");
    }

    const notes = dto.notes?.trim() ?? "";
    if (dto.status !== RiskAlertStatus.OPEN && notes.length < 5) {
      throw new BadRequestException("Cần ghi lý do (ít nhất 5 ký tự) khi xác nhận hoặc bỏ qua cảnh báo.");
    }

    const previousStatus = alert.status;
    if (dto.status !== RiskAlertStatus.OPEN && previousStatus !== RiskAlertStatus.OPEN) {
      // Trang mở từ trước: admin khác (hoặc lần quét) đã đóng cảnh báo này, không ghi đè quyết định cũ.
      throw new ConflictException("Cảnh báo này đã được xử lý hoặc tự đóng. Danh sách đã được tải lại.");
    }
    alert.status = dto.status;
    alert.resolvedBy = dto.status === RiskAlertStatus.OPEN ? null : admin.id;
    alert.resolvedAt = new Date();
    const saved = await this.riskAlertRepo.save(alert);
    await this.auditService.record({
      userId: admin.id,
      action: "risk_alert.status.update",
      entity: "risk_alert",
      entityId: saved.id,
      oldValues: { status: previousStatus },
      newValues: { status: saved.status, notes: notes || null },
    });
    return saved;
  }

  /** Trả null khi admin đã quyết định về đúng tình trạng này: không mở lại cảnh báo. */
  private async upsertCampaignAlert(
    campaign: Campaign,
    level: RiskAlertLevel,
    score: number,
    method: RiskMethod,
    reasons: RiskReason[],
    evidences: Record<string, number>,
  ): Promise<RiskAlert | null> {
    const existing = await this.riskAlertRepo.findOneBy({
      entityType: RiskEntityType.CAMPAIGN,
      entityId: campaign.id,
      method: Not(RiskMethod.RECEIPT),
      status: RiskAlertStatus.OPEN,
    });

    if (existing) {
      existing.level = level;
      existing.score = score;
      existing.method = method;
      existing.reasons = reasons;
      existing.evidences = evidences;
      return this.riskAlertRepo.save(existing);
    }

    const decided = await this.riskAlertRepo.findOne({
      where: {
        entityType: RiskEntityType.CAMPAIGN,
        entityId: campaign.id,
        method: Not(RiskMethod.RECEIPT),
        status: In([RiskAlertStatus.RESOLVED, RiskAlertStatus.DISMISSED]),
        resolvedBy: Not(IsNull()),
      },
      order: { resolvedAt: "DESC" },
    });
    if (decided && !worseThanDecided(decided, { level, score, method, reasons, evidences })) return null;

    return this.riskAlertRepo.save(
      this.riskAlertRepo.create({
        entityType: RiskEntityType.CAMPAIGN,
        entityId: campaign.id,
        entityName: campaign.title,
        level,
        score,
        method,
        reasons,
        evidences,
      }),
    );
  }

  private async resolveStaleOpenAlerts(admin: Pick<User, "id"> | null, keptIds: string[], scannedIds: string[]): Promise<void> {
    // Chỉ cảnh báo chiến dịch do lần quét này chấm; cảnh báo người dùng (vd. tự hủy nhiều chiến dịch) do admin tự đóng.
    const stale = await this.riskAlertRepo.findBy({
      entityType: RiskEntityType.CAMPAIGN,
      method: Not(RiskMethod.RECEIPT),
      status: RiskAlertStatus.OPEN,
    });
    // Chiến dịch chưa được chấm lại ở lần này (chưa tới lượt, hoặc đang tạm dừng): giữ cảnh báo, không đóng nhầm.
    const underReview = new Set(
      ((await this.campaignRepo.find({ select: { id: true }, where: { status: In(UNDER_REVIEW_STATUSES) } })) ?? []).map((c) => c.id),
    );
    for (const candidate of stale) {
      if (keptIds.includes(candidate.id)) continue;
      if (
        candidate.entityType === RiskEntityType.CAMPAIGN &&
        candidate.entityId &&
        underReview.has(candidate.entityId) &&
        !scannedIds.includes(candidate.entityId)
      ) {
        continue;
      }
      candidate.status = RiskAlertStatus.RESOLVED;
      // Để trống người đóng: không ai kết luận gì, kể cả khi admin là người bấm "Quét lại".
      candidate.resolvedBy = null;
      candidate.resolvedAt = new Date();
      await this.riskAlertRepo.save(candidate);
    }
  }

  private async ruleFallback(campaignId: string, ownerId?: string): Promise<{
    level: RiskAlertLevel;
    score: number;
    reasons: RiskReason[];
    evidences: Record<string, number>;
  }> {
    const lastHour = new Date(Date.now() - HOUR_MS);

    const [total, failed, recentDonations, completed] = await Promise.all([
      this.donationRepo.count({ where: { campaignId } }),
      this.donationRepo.count({
        where: { campaignId, status: DonationStatus.FAILED },
      }),
      this.donationRepo.find({
        where: { campaignId, createdAt: MoreThan(lastHour) },
        relations: { user: true },
        select: { id: true, userId: true, user: { id: true, name: true } },
      }),
      this.donationRepo.find({
        // Gồm cả cam kết chưa trừ tiền: với gây quỹ tất cả hoặc không, đó là dòng ủng hộ chính.
        where: { campaignId, status: In([...COUNTED_DONATION_STATUSES]) },
        select: { id: true, amount: true },
      }),
    ]);
    // Cùng cách tính với đặc trưng gửi sang dịch vụ AI: theo từng tài khoản, số tiền trên log
    const busiest = busiestDonor(recentDonations);
    const recent = busiest.count;
    const busiestName = recentDonations.find((donation) => donation.userId === busiest.userId)?.user?.name ?? "";
    const profileChanges = ownerId ? ((await this.aiService.countOwnerProfileChanges?.(ownerId)) ?? null) : null;
    const amounts = completed.map((donation) => Number(donation.amount) || 0);
    const zScore = logAmountZScore(amounts);

    const reasons: RiskReason[] = [];
    if (recent >= 3) {
      reasons.push({
        group: "frequency",
        label: "Một tài khoản ủng hộ nhiều lần trong thời gian ngắn",
        weight: 0.4,
        // Đếm trong 1 giờ trước lúc quét nên phải ghi lại ngay, sau này không tính lại được.
        ...(busiest.userId ? { subject: { userId: busiest.userId, name: busiestName } } : {}),
      });
    }
    if (failed >= 2) {
      reasons.push({ group: "payment", label: "Tỷ lệ thanh toán thất bại cao", weight: 0.35 });
    }
    if (zScore >= 2) {
      reasons.push({ group: "amount", label: "Giá trị tài trợ bất thường so với lịch sử", weight: 0.25 });
    }
    // Cùng luật với dịch vụ AI: trên 2 lần đổi thông tin nhạy cảm trong 7 ngày là mức cao nhất.
    if (profileChanges !== null && profileChanges >= 1) {
      reasons.push({
        group: "RULE_SUDDEN_PROFILE_CHANGE",
        label: "Thay đổi hồ sơ đột ngột",
        weight: profileChanges > 2 ? 1 : Math.round((profileChanges / 3) * 100) / 100,
      });
    }

    const evidences = {
      contribution_count_1h: recent,
      failed_payment_count: failed,
      total_payment_count: total,
      amount_z_score: Number(zScore.toFixed(6)),
      amount_max_median_ratio: amountMaxToMedianRatio(amounts),
      counted_payment_count: amounts.length,
      ...(profileChanges !== null ? { profile_change_frequency: profileChanges } : {}),
    };

    if (reasons.length === 0) {
      return { level: RiskAlertLevel.LOW, score: 0, reasons: [], evidences };
    }

    const weightSum = reasons.reduce((sum, reason) => sum + reason.weight, 0);
    const score = Math.round(Math.min(1, weightSum) * 100) / 100;
    // Điểm dự phòng là tổng trọng số (tối đa 1): mỗi luật góp đúng phần của nó.
    for (const reason of reasons) {
      reason.contribution = Math.round(((reason.weight * score) / weightSum) * 10_000) / 10_000;
    }
    const level =
      score >= 0.6
        ? RiskAlertLevel.HIGH
        : score >= 0.3
          ? RiskAlertLevel.MEDIUM
          : RiskAlertLevel.LOW;

    return { level, score, reasons, evidences };
  }
}

function customToLevel(level: AiFraudResponse["level"]): RiskAlertLevel {
  switch (level) {
    case "HIGH":
      return RiskAlertLevel.HIGH;
    case "MEDIUM":
      return RiskAlertLevel.MEDIUM;
    default:
      return RiskAlertLevel.LOW;
  }
}