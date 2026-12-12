import { Transform, Type, type TransformFnParams } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from "class-validator";

import { PROVINCES } from "../../../common/constants/provinces";

import { IsImageUrl } from "../../../common/validators/is-image-url";
import { IsCampaignVideoUrl, normalizeVideoUrl } from "../../../common/validators/is-video-url";
import { MODERATION_CODES, type ModerationCode } from "../campaign-moderation";
import { CampaignStatus } from "../entities/campaign.entity";

/** Mục tiêu gây quỹ: tối thiểu khớp wizard tạo dự án; tối đa để không tràn cột `decimal(15,2)`. */
export const MIN_GOAL_AMOUNT = 1_000_000;
export const MAX_GOAL_AMOUNT = 10_000_000_000;

export class CreateCampaignDto {
  @IsString()
  @MaxLength(200)
  title!: string;

  @IsString()
  // Nội dung HTML từ trình soạn thảo (ảnh lưu dạng link, không nhúng base64).
  @MaxLength(200000)
  description!: string;

  @IsString()
  @MaxLength(100)
  category!: string;

  @IsInt({ message: "Mục tiêu phải là số nguyên (đồng)." })
  @Min(MIN_GOAL_AMOUNT, { message: `Mục tiêu tối thiểu là ${MIN_GOAL_AMOUNT.toLocaleString("vi-VN")} ₫.` })
  @Max(MAX_GOAL_AMOUNT, { message: `Mục tiêu tối đa là ${MAX_GOAL_AMOUNT.toLocaleString("vi-VN")} ₫.` })
  goalAmount!: number;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsDateString()
  endDate!: string;

  @IsOptional()
  @IsImageUrl()
  imageUrl?: string;

  /** Link YouTube (chuẩn hóa về `youtube.com/watch?v=…`) hoặc video đã tải lên `/media/videos`. */
  @IsOptional()
  @Transform(({ value }: TransformFnParams) => (typeof value === "string" ? normalizeVideoUrl(value) : value))
  @IsCampaignVideoUrl()
  @MaxLength(500)
  videoUrl?: string;

  @IsOptional()
  @IsIn(PROVINCES, { message: "Địa điểm phải là một trong 34 tỉnh/thành phố" })
  location?: string;

  /** Gây quỹ cho một tổ chức đã xác minh (bỏ trống = gây quỹ cá nhân). */
  @IsOptional()
  @IsUUID()
  organizationId?: string;
}

export class UpdateCampaignDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string;

  @IsOptional()
  @IsInt({ message: "Mục tiêu phải là số nguyên (đồng)." })
  @Min(MIN_GOAL_AMOUNT, { message: `Mục tiêu tối thiểu là ${MIN_GOAL_AMOUNT.toLocaleString("vi-VN")} ₫.` })
  @Max(MAX_GOAL_AMOUNT, { message: `Mục tiêu tối đa là ${MAX_GOAL_AMOUNT.toLocaleString("vi-VN")} ₫.` })
  goalAmount?: number;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsImageUrl()
  imageUrl?: string;

  /** Link YouTube hoặc video đã tải lên; `null` = bỏ video. */
  @IsOptional()
  @Transform(({ value }: TransformFnParams) => (typeof value === "string" ? normalizeVideoUrl(value) : value))
  @ValidateIf((_, value) => value !== null)
  @IsCampaignVideoUrl()
  @MaxLength(500)
  videoUrl?: string | null;

  @IsOptional()
  @IsIn(PROVINCES, { message: "Địa điểm phải là một trong 34 tỉnh/thành phố" })
  location?: string;

  /** `null` = chuyển về gây quỹ cá nhân. */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  organizationId?: string | null;
}

/** `?status=active,success` hoặc `?status=active&status=success` → mảng trạng thái. */
function toStatusList({ value }: TransformFnParams): unknown {
  if (value === undefined || value === null || value === "") return undefined;
  const parts = (Array.isArray(value) ? value : [value]).flatMap((item: unknown) =>
    typeof item === "string" ? item.split(",") : [item],
  );
  return parts.map((item) => (typeof item === "string" ? item.trim() : item)).filter((item) => item !== "");
}

export class CampaignQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string;

  /** Chỉ chiến dịch gây quỹ cho tổ chức này. */
  @IsOptional()
  @IsUUID()
  organizationId?: string;

  /** Chỉ chiến dịch gây quỹ cho một tổ chức đang ở trạng thái đã xác minh. */
  @IsOptional()
  @Transform(({ value }) => value === true || value === "true" || value === "1")
  @IsBoolean()
  forOrganization?: boolean;

  /** Một hoặc nhiều trạng thái (cách nhau bởi dấu phẩy). */
  @IsOptional()
  @Transform(toStatusList)
  @IsArray()
  @ArrayMaxSize(11)
  @IsEnum(CampaignStatus, { each: true })
  status?: CampaignStatus[];

  /** Địa điểm chứa chuỗi này (không phân biệt hoa thường). */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  location?: string;

  /** Khoảng mục tiêu vốn (VNĐ). */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minGoal?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maxGoal?: number;

  /** Khoảng tỷ lệ hoàn thành (%), tính từ số tiền đã xác nhận / mục tiêu. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1000)
  minProgress?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1000)
  maxProgress?: number;

  /** Chỉ chiến dịch đang gây quỹ và kết thúc trong N ngày tới. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  endingWithinDays?: number;

  /** Chỉ chiến dịch đang gây quỹ, phát hành trong N ngày qua ("Mới mở"). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  launchedWithinDays?: number;

  /** Chỉ dự án "Góp Mầm chọn" (admin đánh dấu nổi bật). */
  @IsOptional()
  @Transform(({ value }) => value === true || value === "true" || value === "1")
  @IsBoolean()
  featured?: boolean;

  /**
   * Chỉ dự án "Sắp ra mắt": đã duyệt, chủ dự án bật trang sắp ra mắt, chưa phát hành.
   * Khi bật thì bỏ qua `status`.
   */
  @IsOptional()
  @Transform(({ value }) => value === true || value === "true" || value === "1")
  @IsBoolean()
  upcoming?: boolean;

  @IsOptional()
  @IsIn(["featured", "popular", "ending", "newest", "progress", "latest"])
  sort?: string = "popular";

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number = 0;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 9;
}

/** Chủ dự án bật/tắt trang "Sắp ra mắt" cho chiến dịch đã duyệt, chưa phát hành. */
export class SetPrelaunchDto {
  @IsBoolean()
  enabled!: boolean;
}

export class PublishCampaignDto {
  /** Ngày kết thúc mới (tùy chọn) khi ngày đã chọn không còn trong 7–60 ngày kể từ lúc phát hành. */
  @IsOptional()
  @IsDateString()
  endDate?: string;
}

/** Chủ dự án tự hủy chiến dịch: lý do bắt buộc, hiện công khai trên trang dự án. */
export class CancelCampaignDto {
  @Transform(({ value }: TransformFnParams) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(10, { message: "Vui lòng nêu lý do hủy (ít nhất 10 ký tự)." })
  @MaxLength(500, { message: "Lý do hủy tối đa 500 ký tự." })
  reason!: string;
}

export class ModerateCampaignDto {
  @IsIn([
    CampaignStatus.APPROVED,
    CampaignStatus.ACTIVE,
    CampaignStatus.PAUSED,
    CampaignStatus.REJECTED,
    CampaignStatus.NEEDS_INFO,
    CampaignStatus.ENDED,
    CampaignStatus.CANCELLED,
  ])
  status!: CampaignStatus;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;

  /** Quy tắc bị vi phạm (bắt buộc khi từ chối hoặc đình chỉ). */
  @IsOptional()
  @IsIn(MODERATION_CODES)
  code?: ModerationCode;
}
export class CampaignStatsQueryDto {
  /** Số ngày gần nhất cho chuỗi theo ngày. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(7)
  @Max(90)
  days?: number = 30;
}
