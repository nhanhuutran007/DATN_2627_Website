import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  SerializeOptions,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";

import { RateLimit, RateLimitGuard } from "../../common/rate-limit/rate-limit.module";
import { GetCurrentUser } from "../auth/decorators/get-current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { NonAdminGuard } from "../auth/guards/non-admin.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { RequireStepUp, StepUpGuard } from "../auth/guards/step-up.guard";
import { StepUpPurpose } from "../auth/entities/step-up-code.entity";
import { USER_PRIVATE_GROUP, User, UserRole } from "../users/entities/user.entity";
import {
  AutoRefundSummaryQueryDto,
  DirectRefundDto,
  RefundBankInfoDto,
  ReconciliationQueryDto,
  RefundExportQueryDto,
  RefundQueryDto,
  ReviewRefundDto,
} from "./dto/finance.dto";
import { FinanceService } from "./finance.service";

@Controller()
@UseGuards(JwtAuthGuard)
export class FinanceController {
  constructor(private readonly financeService: FinanceService) {}

  /*
   * Không có API "người ủng hộ tự yêu cầu hoàn tiền" (đã gỡ `POST /donations/:id/refund-request`).
   * Theo mô hình Kickstarter: trước khi chiến dịch kết thúc thì hủy cam kết; chiến dịch không đạt thì
   * cam kết tự được giải phóng, không trừ tiền. Hoàn tiền chỉ còn là nghiệp vụ ngoại lệ do admin xử lý
   * (xem chú thích đầu FinanceService). Người ủng hộ chỉ xem hồ sơ hoàn của mình và bổ sung tài khoản nhận.
   */

  /** Hồ sơ hoàn tiền của chính người dùng (do hệ thống tạo hoặc từ trước khi đổi chính sách). */
  @Get("refund-requests/mine")
  listMine(@GetCurrentUser() user: User) {
    return this.financeService.listMine(user);
  }

  /** Bổ sung tài khoản nhận hoàn cho hồ sơ hệ thống tạo (khoản SePay của chiến dịch bị dừng trước giải ngân); cần mã OTP. */
  @Patch("refund-requests/:id/bank")
  @UseGuards(NonAdminGuard, RateLimitGuard, StepUpGuard)
  @RequireStepUp(StepUpPurpose.REFUND_REQUEST)
  @RateLimit({ limit: 5, windowMs: 60 * 60_000, keyPrefix: "refund-bank" })
  updateBank(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: RefundBankInfoDto,
    @GetCurrentUser() user: User,
  ) {
    return this.financeService.updateBankInfo(id, dto, user);
  }
}

@Controller("admin")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@SerializeOptions({ groups: [USER_PRIVATE_GROUP] })
export class AdminFinanceController {
  constructor(private readonly financeService: FinanceService) {}

  @Get("refunds")
  listRefunds(@Query() query: RefundQueryDto) {
    return this.financeService.adminList(query);
  }

  /** Theo dõi cam kết được giải phóng khi dự án không đạt mục tiêu và số hồ sơ hoàn đang chờ admin xử lý. */
  @Get("refunds/auto-summary")
  autoRefundSummary(@Query() query: AutoRefundSummaryQueryDto) {
    return this.financeService.autoRefundSummary(query);
  }

  /** CSV yêu cầu hoàn kèm tài khoản nhận để chuyển khoản trả lại (có dữ liệu cá nhân, ghi audit). */
  @Get("refunds/export")
  @UseGuards(StepUpGuard)
  @RequireStepUp(StepUpPurpose.ADMIN_REFUND)
  async exportRefunds(
    @Query() query: RefundExportQueryDto,
    @GetCurrentUser() admin: User,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.financeService.exportRefundsCsv(query, admin);
    res.set({
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file.filename}"`,
      "Cache-Control": "no-store",
    });
    res.send(file.content);
  }

  @Patch("refunds/:id/approve")
  @UseGuards(StepUpGuard)
  @RequireStepUp(StepUpPurpose.ADMIN_REFUND)
  approve(@Param("id", ParseUUIDPipe) id: string, @Body() dto: ReviewRefundDto, @GetCurrentUser() admin: User) {
    return this.financeService.approve(id, dto.adminNotes, admin, dto);
  }

  @Patch("refunds/:id/reject")
  reject(@Param("id", ParseUUIDPipe) id: string, @Body() dto: ReviewRefundDto, @GetCurrentUser() admin: User) {
    return this.financeService.reject(id, dto.adminNotes, admin);
  }

  /**
   * Admin hoàn trực tiếp một khoản đã thu (ngoại lệ: chiến dịch gian lận/vi phạm bị dừng trước khi giải ngân,
   * khoản bị ghi nhận trùng...). Bắt buộc lý do, OTP; khoản SePay bắt buộc mã chuyển khoản thật.
   */
  @Post("donations/:id/refund")
  @UseGuards(StepUpGuard)
  @RequireStepUp(StepUpPurpose.ADMIN_REFUND)
  refund(@Param("id", ParseUUIDPipe) id: string, @Body() dto: DirectRefundDto, @GetCurrentUser() admin: User) {
    return this.financeService.refundDonation(id, dto.reason, admin, { manual: dto });
  }

  @Get("reconciliation")
  reconcile(@Query() query: ReconciliationQueryDto) {
    return this.financeService.reconcile(query);
  }

  /** Tính lại số tiền, lượt ủng hộ và suất quà của chiến dịch từ sổ giao dịch (khi đối soát báo lệch). */
  @Post("reconciliation/campaigns/:id/recalculate")
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 30, windowMs: 60_000, keyPrefix: "reconcile-recalc" })
  recalculate(@Param("id", ParseUUIDPipe) id: string, @GetCurrentUser() admin: User) {
    return this.financeService.recalculateCampaign(id, admin);
  }

  @Get("reconciliation/export")
  async export(@Query() query: ReconciliationQueryDto, @GetCurrentUser() admin: User, @Res() res: Response): Promise<void> {
    const file = await this.financeService.exportCsv(query, admin);
    res.set({
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file.filename}"`,
      "Cache-Control": "no-store",
    });
    res.send(file.content);
  }
}
