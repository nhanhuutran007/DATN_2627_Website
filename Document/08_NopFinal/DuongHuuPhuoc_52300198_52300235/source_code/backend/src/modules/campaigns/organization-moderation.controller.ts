import { Body, Controller, Param, ParseUUIDPipe, Patch, SerializeOptions, UseGuards } from "@nestjs/common";

import { GetCurrentUser } from "../auth/decorators/get-current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { ReviewOrganizationDto } from "../organizations/dto/organization.dto";
import { USER_PRIVATE_GROUP, User, UserRole } from "../users/entities/user.entity";
import { OrganizationModerationService } from "./organization-moderation.service";

/** Xác minh / yêu cầu bổ sung / từ chối / tạm ngưng / thu hồi tổ chức (human-in-the-loop). */
@Controller("admin/organizations")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@SerializeOptions({ groups: [USER_PRIVATE_GROUP] })
export class AdminOrganizationReviewController {
  constructor(private readonly organizationModeration: OrganizationModerationService) {}

  @Patch(":id/review")
  review(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ReviewOrganizationDto,
    @GetCurrentUser() admin: User,
  ) {
    return this.organizationModeration.review(id, dto, admin);
  }
}
