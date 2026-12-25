import { CampaignStatus } from "../campaigns/entities/campaign.entity";
import { DonationStatus, OUTSTANDING_DONATION_STATUSES } from "../donations/entities/donation.entity";
import { OrganizationStatus } from "../organizations/entities/organization.entity";

/**
 * Chiến dịch còn cần chủ dự án thao tác (gửi duyệt, phát hành, bổ sung hồ sơ, tạm dừng/hủy).
 * Tài khoản quản trị bị NonAdminGuard chặn các thao tác này, nên cấp quyền admin lúc này sẽ làm chiến dịch kẹt.
 */
export const OPEN_CAMPAIGN_STATUSES: readonly CampaignStatus[] = [
  CampaignStatus.DRAFT,
  CampaignStatus.PENDING,
  CampaignStatus.NEEDS_INFO,
  CampaignStatus.APPROVED,
  CampaignStatus.ACTIVE,
  CampaignStatus.PAUSED,
];

/** Chiến dịch đã khép lại nhưng còn tiền chưa giải ngân (như DisbursementsService). */
const CLOSED_WITH_PAYOUT_STATUSES: readonly CampaignStatus[] = [CampaignStatus.SUCCESS, CampaignStatus.ENDED];
const MONEY_DONATION_STATUSES: readonly DonationStatus[] = [DonationStatus.COMPLETED, ...OUTSTANDING_DONATION_STATUSES];

export type SqlQuery = (sql: string, params: unknown[]) => Promise<Array<{ n: number | string }>>;

const placeholders = (values: readonly unknown[]) => values.map(() => "?").join(", ");

/**
 * Lý do chưa cấp quyền quản trị được cho tài khoản (rỗng = cấp được).
 *
 * Tài khoản quản trị chỉ dùng để quản trị (NonAdminGuard) và không được tự duyệt, tự giải ngân, tự xác minh
 * tổ chức của mình. Nếu tài khoản còn chiến dịch dở dang, tiền chờ giải ngân hay vai trò trong tổ chức thì
 * cấp quyền sẽ để lại chiến dịch/tổ chức không ai thao tác được và tạo xung đột lợi ích.
 */
export async function adminGrantBlockers(query: SqlQuery, userId: string): Promise<string[]> {
  const count = async (sql: string, params: unknown[]) => Number((await query(sql, params))[0]?.n ?? 0);
  const [openCampaigns, awaitingPayout, organizations, memberships] = await Promise.all([
    count(
      `SELECT COUNT(*) AS n FROM \`campaigns\` WHERE \`owner_id\` = ? AND \`status\` IN (${placeholders(OPEN_CAMPAIGN_STATUSES)})`,
      [userId, ...OPEN_CAMPAIGN_STATUSES],
    ),
    count(
      `SELECT COUNT(*) AS n FROM \`campaigns\` c WHERE c.\`owner_id\` = ? AND c.\`is_simulated\` = 0` +
        ` AND c.\`status\` IN (${placeholders(CLOSED_WITH_PAYOUT_STATUSES)})` +
        " AND NOT EXISTS (SELECT 1 FROM `campaign_disbursements` cd WHERE cd.`campaign_id` = c.`id`)" +
        ` AND EXISTS (SELECT 1 FROM \`donations\` d WHERE d.\`campaign_id\` = c.\`id\` AND d.\`status\` IN (${placeholders(MONEY_DONATION_STATUSES)}))`,
      [userId, ...CLOSED_WITH_PAYOUT_STATUSES, ...MONEY_DONATION_STATUSES],
    ),
    count(
      "SELECT COUNT(*) AS n FROM `organizations` WHERE `representative_id` = ? AND `status` <> ?",
      [userId, OrganizationStatus.REJECTED],
    ),
    count("SELECT COUNT(*) AS n FROM `organization_members` WHERE `user_id` = ?", [userId]),
  ]);

  const blockers: string[] = [];
  if (openCampaigns > 0) blockers.push(`còn ${openCampaigns} chiến dịch chưa kết thúc (nháp, chờ duyệt hoặc đang gây quỹ)`);
  if (awaitingPayout > 0) blockers.push(`còn ${awaitingPayout} chiến dịch đã kết thúc nhưng chưa giải ngân`);
  if (organizations > 0) blockers.push(`đang đại diện ${organizations} tổ chức`);
  if (memberships > 0) blockers.push(`là cộng tác viên (hoặc được mời) của ${memberships} tổ chức`);
  return blockers;
}

export function adminGrantBlockedMessage(blockers: readonly string[]): string {
  return (
    `Chưa cấp quyền quản trị được: tài khoản này ${blockers.join("; ")}. ` +
    "Tài khoản quản trị không làm chủ dự án hay đại diện tổ chức được. Hãy chờ các việc trên hoàn tất (hoặc hủy, " +
    "chuyển giao) rồi cấp lại, hoặc dùng một tài khoản riêng cho việc quản trị."
  );
}
