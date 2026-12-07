import { CampaignStatus, type Campaign } from "./entities/campaign.entity";

/**
 * Trang "Sắp ra mắt" (như pre-launch page của Kickstarter): chiến dịch đã được duyệt, chủ dự án tự bật
 * trang này trước khi bấm "Phát hành". Ai cũng xem được trang và bấm "Báo tôi khi mở gây quỹ"; chưa nhận
 * ủng hộ, bình luận hay báo cáo. Phát hành xong thì `prelaunchAt` giữ lại để đo người theo dõi trước khi mở.
 */
export function isPrelaunch(campaign: Pick<Campaign, "status" | "prelaunchAt">): boolean {
  return campaign.status === CampaignStatus.APPROVED && Boolean(campaign.prelaunchAt);
}
