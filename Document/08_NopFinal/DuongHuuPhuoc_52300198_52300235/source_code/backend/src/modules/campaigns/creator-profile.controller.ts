import { Controller, Get, Param, ParseUUIDPipe, UseGuards } from "@nestjs/common";

import { RateLimit, RateLimitGuard } from "../../common/rate-limit/rate-limit.module";
import { CreatorProfileService } from "./creator-profile.service";

/** Hồ sơ công khai của người tạo dự án: huy hiệu, số liệu, các chiến dịch đã phát hành. */
@Controller("creators")
export class CreatorProfileController {
  constructor(private readonly creatorProfileService: CreatorProfileService) {}

  @Get(":id")
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 60, windowMs: 60_000, keyPrefix: "creator-profile" })
  get(@Param("id", ParseUUIDPipe) id: string) {
    return this.creatorProfileService.get(id);
  }
}
