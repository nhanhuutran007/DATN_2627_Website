import { In, Repository } from "typeorm";

import { COUNTED_DONATION_STATUSES, Donation, DonationStatus } from "../donations/entities/donation.entity";
import { Campaign, CampaignStatus } from "./entities/campaign.entity";

/**
 * Tổng đã huy động gộp: cam kết còn hiệu lực + khoản đã thu + khoản đã hoàn. Khác `currentAmount`
 * (bị trừ khi hoàn), con số này không giảm khi hoàn tiền nên dùng được để biết chiến dịch từng đạt
 * mục tiêu hay chưa. Tính cả cam kết chưa trả, cùng tiêu chí job hết hạn dùng để chốt success/failed.
 */
export async function grossRaised(donationRepo: Repository<Donation>, campaignId: string): Promise<number> {
  const total = await donationRepo.sum("amount", {
    campaignId,
    status: In([...COUNTED_DONATION_STATUSES, DonationStatus.REFUNDED]),
  });
  return Number(total ?? 0);
}

/** Chiến dịch `ended` (admin đóng, hay kết thúc sớm) có đạt mục tiêu không — dùng chung cho tất toán và báo cáo. */
export async function endedReachedGoal(
  campaign: Pick<Campaign, "id" | "goalAmount">,
  donationRepo: Repository<Donation>,
): Promise<boolean> {
  return (await grossRaised(donationRepo, campaign.id)) >= Number(campaign.goalAmount);
}

/**
 * Chiến dịch đã khép lại mà không đạt mục tiêu: `failed`/`cancelled`, hoặc
 * `ended` với tổng gộp < mục tiêu.
 * Cam kết của các chiến dịch này được giải phóng; khoản đã thu (nếu có) được mở hồ sơ hoàn do admin xử lý.
 */
export async function closedWithoutReachingGoal(
  campaign: Campaign,
  donationRepo: Repository<Donation>,
): Promise<boolean> {
  if (campaign.status === CampaignStatus.FAILED || campaign.status === CampaignStatus.CANCELLED) {
    return true;
  }
  if (campaign.status !== CampaignStatus.ENDED) {
    return false;
  }
  return !(await endedReachedGoal(campaign, donationRepo));
}
