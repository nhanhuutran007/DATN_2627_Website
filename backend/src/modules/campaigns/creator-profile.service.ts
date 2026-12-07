import { Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, Repository } from "typeorm";

import { COUNTED_DONATION_STATUSES, DonationStatus } from "../donations/entities/donation.entity";
import { Organization, OrganizationStatus } from "../organizations/entities/organization.entity";
import { CampaignPost } from "../posts/entities/campaign-post.entity";
import { User, UserStatus } from "../users/entities/user.entity";
import { Campaign, CampaignStatus } from "./entities/campaign.entity";

/** Chiến dịch hiện trên hồ sơ công khai (đã phát hành). */
const PROFILE_STATUSES = [
  CampaignStatus.ACTIVE,
  CampaignStatus.PAUSED,
  CampaignStatus.SUCCESS,
  CampaignStatus.FAILED,
  CampaignStatus.ENDED,
];

/** Khoản ủng hộ tính cho "Người ủng hộ tích cực": đang cam kết/đã thu, kể cả đã hoàn vì dự án thất bại. */
const BACKED_STATUSES = [...COUNTED_DONATION_STATUSES, DonationStatus.REFUNDED, DonationStatus.RELEASED];

const YEAR_MS = 365 * 86_400_000;

/** Ngưỡng huy hiệu (như Kickstarter: Repeat Creator ≥ 2 dự án, Superbacker ≥ 25 dự án/năm — Góp Mầm hạ còn 10). */
export const BADGE_RULES = {
  repeatCreator: 2,
  fundedCreator: 1,
  regularUpdates: 3,
  superbacker: 10,
} as const;

export type CreatorBadge =
  | "repeat_creator"
  | "funded_creator"
  | "regular_updates"
  | "superbacker"
  | "verified_organization";

export type CreatorStats = {
  /** Chiến dịch đã phát hành. */
  launched: number;
  /** Chiến dịch đã đạt mục tiêu. */
  successful: number;
  /** Bài cập nhật đã đăng trên các chiến dịch của mình. */
  updates: number;
  /** Số dự án đã ủng hộ công khai (không ẩn danh) trong 12 tháng qua. */
  backedLastYear: number;
};

export type CreatorProfile = {
  id: string;
  name: string;
  avatar: string | null;
  bio: string | null;
  joinedAt: Date;
  stats: CreatorStats;
  badges: CreatorBadge[];
  /** Tổ chức đã xác minh do người này đại diện. */
  organizations: Array<{ slug: string; name: string }>;
  campaigns: Campaign[];
};

/** Huy hiệu tự tính từ số liệu, không ai gán tay: mỗi huy hiệu có ngưỡng rõ ràng ở `BADGE_RULES`. */
export function creatorBadges(stats: CreatorStats, representsVerifiedOrganization: boolean): CreatorBadge[] {
  const badges: CreatorBadge[] = [];
  if (representsVerifiedOrganization) badges.push("verified_organization");
  if (stats.successful >= BADGE_RULES.fundedCreator) badges.push("funded_creator");
  if (stats.launched >= BADGE_RULES.repeatCreator) badges.push("repeat_creator");
  if (stats.updates >= BADGE_RULES.regularUpdates) badges.push("regular_updates");
  if (stats.backedLastYear >= BADGE_RULES.superbacker) badges.push("superbacker");
  return badges;
}

/** Đạt mục tiêu: `success`, hoặc `ended` với số đã huy động ≥ mục tiêu. */
function reachedGoal(campaign: Campaign): boolean {
  if (campaign.status === CampaignStatus.SUCCESS) return true;
  return campaign.status === CampaignStatus.ENDED && Number(campaign.currentAmount) >= Number(campaign.goalAmount);
}

/**
 * Hồ sơ công khai của người tạo dự án (như trang profile Kickstarter): chỉ có khi người đó đã phát hành
 * ít nhất một chiến dịch; không có email, số điện thoại hay khoản ủng hộ ẩn danh.
 */
@Injectable()
export class CreatorProfileService {
  constructor(
    @InjectRepository(Campaign)
    private readonly campaignRepo: Repository<Campaign>,
  ) {}

  async get(userId: string, now = new Date()): Promise<CreatorProfile> {
    const manager = this.campaignRepo.manager;
    const user = await manager.getRepository(User).findOne({ where: { id: userId } });
    if (!user || user.deletedAt || user.status === UserStatus.BANNED) throw new NotFoundException("Creator not found");

    const campaigns = await this.campaignRepo.find({
      where: { ownerId: userId, status: In(PROFILE_STATUSES), isSimulated: false },
      relations: { owner: true, organization: true },
      order: { startDate: "DESC" },
    });
    if (campaigns.length === 0) throw new NotFoundException("Creator not found");

    const ids = campaigns.map((campaign) => campaign.id);
    const [updates, backedRow, organizations] = await Promise.all([
      manager.getRepository(CampaignPost).count({ where: { campaignId: In(ids) } }),
      manager
        .createQueryBuilder()
        .select("COUNT(DISTINCT d.campaign_id)", "count")
        .from("donations", "d")
        .innerJoin("campaigns", "c", "c.id = d.campaign_id AND c.is_simulated = 0")
        .where("d.user_id = :userId", { userId })
        .andWhere("d.is_anonymous = 0")
        .andWhere("d.status IN (:...statuses)", { statuses: BACKED_STATUSES })
        .andWhere("d.created_at >= :since", { since: new Date(now.getTime() - YEAR_MS) })
        .getRawOne<{ count: string | number }>(),
      manager.getRepository(Organization).find({
        select: { slug: true, name: true },
        where: { representativeId: userId, status: OrganizationStatus.VERIFIED },
      }),
    ]);

    const stats: CreatorStats = {
      launched: campaigns.length,
      successful: campaigns.filter(reachedGoal).length,
      updates,
      backedLastYear: Number(backedRow?.count ?? 0),
    };
    return {
      id: user.id,
      name: user.name,
      avatar: user.avatar ?? null,
      bio: user.bio ?? null,
      joinedAt: user.createdAt,
      stats,
      badges: creatorBadges(stats, organizations.length > 0),
      organizations: organizations.map((org) => ({ slug: org.slug, name: org.name })),
      campaigns,
    };
  }
}
