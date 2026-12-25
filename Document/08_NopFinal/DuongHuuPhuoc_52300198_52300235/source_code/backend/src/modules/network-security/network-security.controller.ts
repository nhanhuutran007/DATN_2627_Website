import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";

import { GetCurrentUser } from "../auth/decorators/get-current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import { StepUpPurpose } from "../auth/entities/step-up-code.entity";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { RequireStepUp, StepUpGuard } from "../auth/guards/step-up.guard";
import { User, UserRole } from "../users/entities/user.entity";
import { CloseNetworkAlertDto, CreateNetworkBlockDto, NetworkAlertQueryDto } from "./dto/network-security.dto";
import { NetworkSecurityService } from "./network-security.service";

@Controller("admin/network-security")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class NetworkSecurityController {
  constructor(private readonly service: NetworkSecurityService) {}

  @Get("alerts")
  alerts(@Query() query: NetworkAlertQueryDto) {
    return this.service.list(query);
  }

  @Patch("alerts/:id")
  close(@Param("id", ParseUUIDPipe) id: string, @Body() dto: CloseNetworkAlertDto, @GetCurrentUser() user: User) {
    return this.service.close(id, dto, user);
  }

  @Get("blocks")
  blocks() {
    return this.service.listBlocks();
  }

  /** Chặn IP ở tường lửa có thời hạn: ảnh hưởng mọi người dùng chung IP nên cần OTP. */
  @Post("blocks")
  @UseGuards(StepUpGuard)
  @RequireStepUp(StepUpPurpose.ADMIN_NETWORK)
  block(@Body() dto: CreateNetworkBlockDto, @GetCurrentUser() user: User) {
    return this.service.block(dto, user);
  }

  /** Gỡ chặn không cần OTP: thao tác khôi phục truy cập phải nhanh. */
  @Delete("blocks/:id")
  @HttpCode(204)
  async lift(@Param("id", ParseUUIDPipe) id: string, @GetCurrentUser() user: User): Promise<void> {
    await this.service.lift(id, user);
  }
}
