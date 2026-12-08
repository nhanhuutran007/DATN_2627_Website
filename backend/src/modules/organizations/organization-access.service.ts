import { ForbiddenException, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import type { Campaign } from "../campaigns/entities/campaign.entity";
import { User, UserRole } from "../users/entities/user.entity";
import { MemberStatus, OrganizationMember, OrgPermission, PERMISSION_COLUMN } from "./entities/organization-member.entity";
import { Organization, OrganizationStatus } from "./entities/organization.entity";

/**
 * Kiểm tra quyền dùng chung cho mọi module quản lý chiến dịch. Chủ chiến dịch và admin
 * luôn được phép. Người đại diện tổ chức được làm mọi việc trên mọi chiến dịch của tổ chức,
 * kể cả chiến dịch do cộng tác viên tạo (người đại diện là người phát hành và chịu trách nhiệm),
 * và vẫn được khi tổ chức bị tạm ngưng để tiếp tục báo cáo tiến độ, chi tiêu.
 * Với chiến dịch của tổ chức (không bị tạm ngưng) do chính người đại diện tạo, cộng tác viên
 * đang hoạt động có quyền nào thì làm được việc đó. Cộng tác viên có quyền `createCampaigns` tạo
 * được chiến dịch cho tổ chức (xem `assertCanReceiveCampaigns`); họ toàn quyền trên chiến dịch đó chừng nào
 * còn trong đội ngũ và tổ chức không bị tạm ngưng. Bị gỡ hoặc tự rời thì mất quyền (dự án vẫn mang danh tổ
 * chức), người đại diện tiếp quản.
 */
@Injectable()
export class OrganizationAccessService {
  constructor(
    @InjectRepository(OrganizationMember)
    private readonly memberRepo: Repository<OrganizationMember>,
    @InjectRepository(Organization)
    private readonly organizationRepo: Repository<Organization>,
  ) {}

  async canOnCampaign(
    campaign: Pick<Campaign, "ownerId" | "organizationId">,
    user: Pick<User, "id" | "role">,
    permission: OrgPermission,
  ): Promise<boolean> {
    if (user.role === UserRole.ADMIN) return true;
    if (!campaign.organizationId) return campaign.ownerId === user.id;
    const organization = await this.organizationRepo.findOneBy({ id: campaign.organizationId });
    if (!organization) return campaign.ownerId === user.id;
    if (organization.representativeId === user.id) return true;
    if (organization.status === OrganizationStatus.SUSPENDED) return false;
    // Cộng tác viên tạo dự án cho tổ chức: toàn quyền trên dự án của mình khi còn trong đội ngũ.
    if (campaign.ownerId === user.id) return !!(await this.activeMember(organization.id, user.id));
    // Chỉ chiến dịch người đại diện tạo mới là chiến dịch chung của đội ngũ.
    if (organization.representativeId !== campaign.ownerId) return false;
    const member = await this.activeMember(organization.id, user.id);
    return !!member && member[PERMISSION_COLUMN[permission]] === true;
  }

  /**
   * Dự án mang danh tổ chức do người không còn trong đội ngũ tạo (bị gỡ hoặc tự rời): người tạo không còn
   * quản lý được, chỉ người đại diện và admin.
   */
  async isFormerTeamOwner(campaign: Pick<Campaign, "ownerId" | "organizationId">): Promise<boolean> {
    if (!campaign.organizationId) return false;
    const organization = await this.organizationRepo.findOneBy({ id: campaign.organizationId });
    if (!organization || organization.representativeId === campaign.ownerId) return false;
    return !(await this.activeMember(organization.id, campaign.ownerId));
  }

  async assertCanOnCampaign(
    campaign: Pick<Campaign, "ownerId" | "organizationId">,
    user: Pick<User, "id" | "role">,
    permission: OrgPermission,
    message = "Bạn không có quyền thực hiện thao tác này trên chiến dịch.",
  ): Promise<void> {
    if (!(await this.canOnCampaign(campaign, user, permission))) {
      throw new ForbiddenException(message);
    }
  }

  /** Người đại diện, hoặc cộng tác viên đang hoạt động có quyền sửa hồ sơ. */
  async canEditProfile(organization: Organization, user: Pick<User, "id">): Promise<"representative" | "collaborator" | null> {
    if (organization.representativeId === user.id) return "representative";
    const member = await this.activeMember(organization.id, user.id);
    return member?.canEditProfile ? "collaborator" : null;
  }

  activeMember(organizationId: string, userId: string): Promise<OrganizationMember | null> {
    return this.memberRepo.findOne({ where: { organizationId, userId, status: MemberStatus.ACTIVE } });
  }

  /** Tổ chức mà người dùng đang là cộng tác viên (đã nhận lời mời). */
  async activeOrganizationIds(userId: string): Promise<string[]> {
    const rows = await this.memberRepo.find({ where: { userId, status: MemberStatus.ACTIVE }, select: { organizationId: true } });
    return rows.map((row) => row.organizationId);
  }

  /** Tổ chức mà người dùng là cộng tác viên đang hoạt động có quyền tạo dự án. */
  async campaignCreatorOrganizationIds(userId: string): Promise<string[]> {
    const rows = await this.memberRepo.find({
      where: { userId, status: MemberStatus.ACTIVE, canCreateCampaigns: true },
      select: { organizationId: true },
    });
    return rows.map((row) => row.organizationId);
  }
}
