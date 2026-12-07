import { Body, Controller, Get, Patch, UseGuards } from "@nestjs/common";

import { GetCurrentUser } from "../auth/decorators/get-current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { AutomationSettingsService } from "../support/automation-settings.service";
import { UpdateAutomationSettingsDto } from "../support/dto/automation-settings.dto";
import { User, UserRole } from "../users/entities/user.entity";
import { CampaignsService } from "./campaigns.service";

/**
 * Cấu hình duyệt tự động chiến dịch; mỗi lần lưu ghi nhật ký kiểm toán. Đặt ở module chiến dịch để khi admin
 * bật chế độ tự duyệt rủi ro thấp thì chấm lại ngay các hồ sơ đang chờ và trả về số hồ sơ đã tự duyệt.
 */
@Controller("admin/automation-settings")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminAutomationSettingsController {
  constructor(
    private readonly automationSettings: AutomationSettingsService,
    private readonly campaignsService: CampaignsService,
  ) {}

  @Get()
  get() {
    return this.automationSettings.get();
  }

  @Patch()
  async update(@Body() dto: UpdateAutomationSettingsDto, @GetCurrentUser() admin: User) {
    const settings = await this.automationSettings.update(dto, admin);
    if (dto.campaignReviewMode !== "auto_low_risk" || settings.campaignReviewMode !== "auto_low_risk") return settings;
    return { ...settings, autoReview: await this.campaignsService.autoReviewPending() };
  }
}
