import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  SerializeOptions,
  UseGuards,
} from "@nestjs/common";

import { RateLimit, RateLimitGuard } from "../../common/rate-limit/rate-limit.module";
import { GetCurrentUser } from "../auth/decorators/get-current-user.decorator";
import { StepUpPurpose } from "../auth/entities/step-up-code.entity";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { NonAdminGuard } from "../auth/guards/non-admin.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { RequireStepUp, StepUpGuard } from "../auth/guards/step-up.guard";
import { CategoriesService } from "../categories/categories.service";
import { USER_PRIVATE_GROUP, User, UserRole } from "../users/entities/user.entity";
import {
  AdminBankChangeQueryDto,
  AdminOrganizationQueryDto,
  CreateOrganizationDto,
  OrganizationQueryDto,
  RequestBankChangeDto,
  ReviewBankChangeDto,
  TransferRepresentativeDto,
  UpdateOrganizationDto,
} from "./dto/organization.dto";
import { BankChangeStatus } from "./entities/organization-bank-change.entity";
import { OrganizationBankChangesService } from "./organization-bank-changes.service";
import { OrganizationsService } from "./organizations.service";

/** Danh bạ tổ chức đã xác minh (công khai) và hồ sơ của người đại diện. */
@Controller("organizations")
export class OrganizationsController {
  constructor(
    private readonly organizationsService: OrganizationsService,
    private readonly categoriesService: CategoriesService,
    private readonly bankChangesService: OrganizationBankChangesService,
  ) {}

  @Get()
  list(@Query() query: OrganizationQueryDto) {
    return this.organizationsService.listPublic(query);
  }

  /** Hồ sơ mình đại diện (mọi trạng thái), kèm ảnh giấy phép và ghi chú của admin. */
  @Get("mine")
  @UseGuards(JwtAuthGuard)
  @SerializeOptions({ groups: [USER_PRIVATE_GROUP] })
  mine(@GetCurrentUser() user: User) {
    return this.organizationsService.listMine(user);
  }

  /** Tổ chức đã xác minh mình được tạo dự án cho (đại diện/cộng tác viên), kèm tài khoản ngân hàng. */
  @Get("fundable")
  @UseGuards(JwtAuthGuard)
  fundable(@GetCurrentUser() user: User) {
    return this.organizationsService.listFundable(user);
  }

  @Get(":slug")
  findOne(@Param("slug") slug: string) {
    return this.organizationsService.findPublic(slug);
  }

  @Post()
  @UseGuards(JwtAuthGuard, NonAdminGuard, RateLimitGuard)
  @RateLimit({ limit: 5, windowMs: 3_600_000, keyPrefix: "organization-create" })
  @SerializeOptions({ groups: [USER_PRIVATE_GROUP] })
  async create(@Body() dto: CreateOrganizationDto, @GetCurrentUser() user: User) {
    if (dto.category) await this.categoriesService.assertUsable(dto.category);
    return this.organizationsService.create(dto, user);
  }

  @Patch(":id")
  @UseGuards(JwtAuthGuard)
  @SerializeOptions({ groups: [USER_PRIVATE_GROUP] })
  async update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrganizationDto,
    @GetCurrentUser() user: User,
  ) {
    if (dto.category) await this.categoriesService.assertUsable(dto.category);
    return this.organizationsService.update(id, dto, user);
  }

  /** Yêu cầu đổi tài khoản ngân hàng gần nhất (người đại diện xem trạng thái). */
  @Get(":id/bank-change")
  @UseGuards(JwtAuthGuard)
  latestBankChange(@Param("id", ParseUUIDPipe) id: string, @GetCurrentUser() user: User) {
    return this.bankChangesService.latest(id, user);
  }

  /** Người đại diện yêu cầu đổi tài khoản ngân hàng (cần OTP); admin duyệt. */
  @Post(":id/bank-change")
  @UseGuards(JwtAuthGuard, NonAdminGuard, StepUpGuard, RateLimitGuard)
  @RequireStepUp(StepUpPurpose.ORGANIZATION_BANK)
  @RateLimit({ limit: 5, windowMs: 86_400_000, keyPrefix: "organization-bank-change" })
  requestBankChange(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: RequestBankChangeDto,
    @GetCurrentUser() user: User,
  ) {
    return this.bankChangesService.request(id, dto, user);
  }

  @Delete(":id/bank-change")
  @UseGuards(JwtAuthGuard)
  cancelBankChange(@Param("id", ParseUUIDPipe) id: string, @GetCurrentUser() user: User) {
    return this.bankChangesService.cancel(id, user);
  }
}

/** Xác minh tổ chức: admin xem giấy phép rồi quyết định (human-in-the-loop). */
@Controller("admin/organizations")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@SerializeOptions({ groups: [USER_PRIVATE_GROUP] })
export class AdminOrganizationsController {
  constructor(
    private readonly organizationsService: OrganizationsService,
    private readonly bankChangesService: OrganizationBankChangesService,
  ) {}

  @Get()
  list(@Query() query: AdminOrganizationQueryDto) {
    return this.organizationsService.adminList(query);
  }

  /** Yêu cầu đổi tài khoản ngân hàng của tổ chức (mặc định: đang chờ). Khai báo trước `:id` để không bị nuốt. */
  @Get("bank-changes")
  listBankChanges(@Query() query: AdminBankChangeQueryDto) {
    return this.bankChangesService.adminList(query.status as BankChangeStatus | undefined);
  }

  /** Duyệt (cần OTP) hoặc từ chối yêu cầu đổi tài khoản; duyệt thì đồng bộ tài khoản các dự án chưa giải ngân. */
  @Patch("bank-changes/:changeId")
  @UseGuards(StepUpGuard)
  @RequireStepUp(StepUpPurpose.ADMIN_ORGANIZATION_BANK)
  reviewBankChange(
    @Param("changeId", ParseUUIDPipe) changeId: string,
    @Body() dto: ReviewBankChangeDto,
    @GetCurrentUser() admin: User,
  ) {
    return this.bankChangesService.review(changeId, dto, admin);
  }

  // `PATCH :id/review` nằm ở `AdminOrganizationReviewController` (module chiến dịch) vì tạm ngưng/thu hồi tổ chức
  // kéo theo tạm dừng/đình chỉ dự án của tổ chức.

  /** Chuyển người đại diện sau khi đối chiếu giấy ủy quyền. */
  @Patch(":id/representative")
  transferRepresentative(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: TransferRepresentativeDto,
    @GetCurrentUser() admin: User,
  ) {
    return this.organizationsService.transferRepresentative(id, dto, admin);
  }
}
