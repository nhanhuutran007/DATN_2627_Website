import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  SerializeOptions,
  UseGuards,
} from "@nestjs/common";

import { StepUpPurpose } from "../auth/entities/step-up-code.entity";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RequireStepUp, StepUpGuard } from "../auth/guards/step-up.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { Roles } from "../auth/decorators/roles.decorator";
import { GetCurrentUser } from "../auth/decorators/get-current-user.decorator";
import { NonAdminGuard } from "../auth/guards/non-admin.guard";
import { RefundBankInfoDto } from "../finance/dto/finance.dto";
import { USER_PRIVATE_GROUP, User, UserRole } from "./entities/user.entity";
import { AccountDeletionService } from "./account-deletion.service";
import { CreatorVerificationService } from "./creator-verification";
import { CreatorVerificationDto, DeleteAccountDto, UpdateAiConsentDto, UpdateUserDto, UpdateRoleDto } from "./dto/user.dto";
import { UserBankAccountService } from "./user-bank-account.service";
import { UsersService } from "./users.service";

@Controller("users")
@UseGuards(JwtAuthGuard, RolesGuard)
// Mọi route ở đây chỉ dành cho chính chủ hoặc admin → được thấy email/phone
@SerializeOptions({ groups: [USER_PRIVATE_GROUP] })
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly bankAccountService: UserBankAccountService,
    private readonly accountDeletion: AccountDeletionService,
    private readonly creatorVerification: CreatorVerificationService,
  ) {}

  @Get()
  @Roles(UserRole.ADMIN)
  findAll() {
    return this.usersService.findAll();
  }

  @Get("me")
  getMe(@GetCurrentUser() user: User) {
    return user;
  }

  /** Đồng ý / rút lại đồng ý ghi nhận hành vi cho gợi ý AI (chỉ chính chủ). */
  @Patch("me/ai-consent")
  updateAiConsent(@Body() dto: UpdateAiConsentDto, @GetCurrentUser() user: User) {
    return this.usersService.updateAiConsent(user, dto.consent);
  }

  /** Trạng thái xác minh người tạo dự án + số dự án đã phát hành/đã ủng hộ (nguồn của nhãn hiển thị). */
  @Get("me/creator-verification")
  creatorVerificationStatus(@GetCurrentUser() user: User) {
    return this.creatorVerification.status(user);
  }

  /** Xác minh người tạo (bắt buộc trước khi gửi duyệt dự án); cần email đã xác minh. */
  @Post("me/creator-verification")
  verifyCreator(@Body() dto: CreatorVerificationDto, @GetCurrentUser() user: User) {
    return this.creatorVerification.verify(user, dto);
  }

  /** Tài khoản ngân hàng mặc định của chính mình (`null` = chưa lưu). */
  @Get("me/bank-account")
  async getBankAccount(@GetCurrentUser() user: User) {
    return { account: await this.bankAccountService.get(user) };
  }

  /** Lưu/đổi cần mã OTP gửi email (đổi nơi nhận tiền). */
  @Put("me/bank-account")
  @UseGuards(NonAdminGuard, StepUpGuard)
  @RequireStepUp(StepUpPurpose.ACCOUNT_BANK)
  setBankAccount(@Body() dto: RefundBankInfoDto, @GetCurrentUser() user: User) {
    return this.bankAccountService.set(user, dto);
  }

  @Delete("me/bank-account")
  @UseGuards(NonAdminGuard, StepUpGuard)
  @RequireStepUp(StepUpPurpose.ACCOUNT_BANK)
  async removeBankAccount(@GetCurrentUser() user: User) {
    await this.bankAccountService.remove(user);
    return { ok: true };
  }

  /** Những việc cần xong trước khi tự xóa tài khoản (hiện ở Cài đặt › Xóa tài khoản). */
  @Get("me/deletion-check")
  deletionCheck(@GetCurrentUser() user: User) {
    return this.accountDeletion.check(user);
  }

  /**
   * Tự xóa tài khoản (cần OTP): ẩn danh hóa, giải phóng email, thu hồi mọi phiên; hệ thống giữ
   * mã băm định danh để chặn tài khoản vi phạm quay lại và mang số lần bỏ cam kết sang tài khoản mới.
   */
  @Delete("me")
  @UseGuards(StepUpGuard)
  @RequireStepUp(StepUpPurpose.DELETE_ACCOUNT)
  async deleteMe(@Body() dto: DeleteAccountDto, @GetCurrentUser() user: User) {
    await this.accountDeletion.deleteSelf(user, dto.reason?.trim() || null);
    return { ok: true };
  }

  @Get(":id")
  @Roles(UserRole.ADMIN)
  findOne(@Param("id", ParseUUIDPipe) id: string) {
    return this.usersService.getById(id);
  }

  @Patch(":id")
  update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
    @GetCurrentUser() currentUser: User,
  ) {
    if (currentUser.id !== id && currentUser.role !== UserRole.ADMIN) {
      throw new ForbiddenException("You can only update your own profile");
    }
    return this.usersService.update(id, dto, currentUser);
  }

  /** Đổi vai trò (kể cả cấp/thu quyền admin): cần OTP như các thao tác admin nhạy cảm khác. */
  @Patch(":id/role")
  @Roles(UserRole.ADMIN)
  @UseGuards(StepUpGuard)
  @RequireStepUp(StepUpPurpose.ADMIN_USERS)
  updateRole(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoleDto,
    @GetCurrentUser() currentUser: User,
  ) {
    return this.usersService.updateRole(id, dto, currentUser);
  }

  /** Chỉ xóa được tài khoản chưa có hoạt động; tài khoản đã có lịch sử thì khóa thay vì xóa. */
  @Delete(":id")
  @Roles(UserRole.ADMIN)
  @UseGuards(StepUpGuard)
  @RequireStepUp(StepUpPurpose.ADMIN_USERS)
  remove(@Param("id", ParseUUIDPipe) id: string, @GetCurrentUser() currentUser: User) {
    return this.usersService.remove(id, currentUser);
  }
}
