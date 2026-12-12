import { Injectable, Logger } from "@nestjs/common";

import { AuditService } from "../../common/audit/audit.service";
import { ReviewOrganizationDto } from "../organizations/dto/organization.dto";
import { Organization, OrganizationStatus } from "../organizations/entities/organization.entity";
import { OrganizationsService } from "../organizations/organizations.service";
import { actorUserId, type SystemActor } from "../../common/system-actor";
import type { User } from "../users/entities/user.entity";
import { CampaignsService } from "./campaigns.service";

export type OrganizationReviewResult = Organization & {
  /** Dự án của tổ chức bị tạm dừng (tạm ngưng tổ chức) / đình chỉ hoặc từ chối (thu hồi xác minh). */
  campaignsPaused?: number;
  campaignsSuspended?: number;
  campaignsRejected?: number;
};

/**
 * Quyết định của admin về tổ chức kéo theo dự án mang danh tổ chức. Nằm ở module chiến dịch vì cần cả
 * `OrganizationsService` lẫn `CampaignsService` (module tổ chức không phụ thuộc module chiến dịch).
 */
@Injectable()
export class OrganizationModerationService {
  private readonly logger = new Logger(OrganizationModerationService.name);

  constructor(
    private readonly organizationsService: OrganizationsService,
    private readonly campaignsService: CampaignsService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Tạm ngưng → tạm dừng dự án đang gây quỹ của tổ chức (đồng hồ dừng, không tự kết thúc và trừ tiền).
   * Thu hồi xác minh → đình chỉ dự án đang gây quỹ (hủy cam kết) và từ chối hồ sơ chưa phát hành.
   */
  async review(id: string, dto: ReviewOrganizationDto, admin: User | SystemActor): Promise<OrganizationReviewResult> {
    const saved: OrganizationReviewResult = await this.organizationsService.review(id, dto, admin);
    if (saved.status === OrganizationStatus.SUSPENDED) {
      const paused = await this.campaignsService.pauseCampaignsOfOrganization(saved.id, admin, dto.notes);
      saved.campaignsPaused = paused;
      if (paused) await this.recordCascade(admin, saved, { campaignsPaused: paused });
    } else if (saved.status === OrganizationStatus.REVOKED) {
      const closed = await this.campaignsService.closeCampaignsOfOrganization(saved.id, admin, dto.notes);
      saved.campaignsSuspended = closed.suspended;
      saved.campaignsRejected = closed.rejected;
      if (closed.suspended || closed.rejected) {
        await this.recordCascade(admin, saved, { campaignsSuspended: closed.suspended, campaignsRejected: closed.rejected });
      }
    }
    return saved;
  }

  /**
   * Khóa tài khoản người đại diện: tạm ngưng các tổ chức người đó đại diện (kéo theo tạm dừng dự án của tổ chức,
   * kể cả dự án do cộng tác viên tạo). Mở khóa không tự mở lại tổ chức — admin xem rồi mở lại hoặc đổi người đại diện.
   */
  async suspendOrganizationsOfBannedRepresentative(
    userId: string,
    admin: User | SystemActor,
    banReason?: string | null,
  ): Promise<number> {
    const organizations = await this.organizationsService.verifiedOrganizationsOf(userId);
    const notes = `Tài khoản người đại diện đang bị khóa để xem xét.${banReason?.trim() ? ` ${banReason.trim()}` : ""}`.slice(0, 1000);
    let suspended = 0;
    for (const organization of organizations) {
      try {
        await this.review(organization.id, { status: OrganizationStatus.SUSPENDED, notes }, admin);
        suspended += 1;
      } catch (error) {
        this.logger.warn(`Không tạm ngưng được tổ chức ${organization.id} khi khóa người đại diện: ${(error as Error).message}`);
      }
    }
    return suspended;
  }

  /**
   * Tài khoản bị khóa (admin khóa tay hoặc hệ thống tự khóa vì bỏ cam kết): tạm ngưng tổ chức người đó đại diện
   * (kéo theo tạm dừng dự án của tổ chức) rồi tạm dừng dự án đang gây quỹ của chính người đó, gỡ trang sắp ra mắt.
   */
  async cascadeUserBan(
    userId: string,
    actor: User | SystemActor,
    reason?: string | null,
  ): Promise<{ suspendedOrganizations: number; pausedCampaigns: number }> {
    const suspendedOrganizations = await this.suspendOrganizationsOfBannedRepresentative(userId, actor, reason);
    const pausedCampaigns = await this.campaignsService.pauseCampaignsOfBannedOwner(userId, actor, reason);
    return { suspendedOrganizations, pausedCampaigns };
  }

  private recordCascade(admin: User | SystemActor, organization: Organization, newValues: Record<string, number>): Promise<unknown> {
    return this.auditService.record({
      userId: actorUserId(admin),
      action: "organization.review.cascade",
      entity: "organization",
      entityId: organization.id,
      newValues: { status: organization.status, ...newValues },
    });
  }
}
