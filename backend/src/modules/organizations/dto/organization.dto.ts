import { Transform, Type, type TransformFnParams } from "class-transformer";
import {
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from "class-validator";

import { PROVINCES } from "../../../common/constants/provinces";
import { IsImageUrl } from "../../../common/validators/is-image-url";
import { OrganizationStatus, OrganizationType } from "../entities/organization.entity";

const trim = ({ value }: TransformFnParams): unknown => (typeof value === "string" ? value.trim() : value);
const PHONE = /^\+?[0-9 .-]{8,20}$/;
/** Chuẩn hóa giống `RefundBankInfoDto`: số tài khoản bỏ khoảng trắng/dấu, tên chủ tài khoản viết hoa. */
const accountDigits = ({ value }: TransformFnParams): unknown => (typeof value === "string" ? value.replace(/[\s.-]/g, "") : value);
const accountName = ({ value }: TransformFnParams): unknown =>
  typeof value === "string" ? value.trim().replace(/\s+/g, " ").toUpperCase() : value;
const ACCOUNT_NUMBER = /^\d{6,19}$/;
const ACCOUNT_NAME = /^[\p{L} ]+$/u;

/** Thông tin giới thiệu: người đại diện sửa được cả khi tổ chức đã xác minh. */
class OrganizationProfileFields {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  category?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(50, { message: "Sứ mệnh cần ít nhất 50 ký tự để người ủng hộ hiểu tổ chức." })
  @MaxLength(3000)
  mission?: string;

  @IsOptional()
  @Transform(trim)
  @ValidateIf((_, value) => value !== "")
  @IsUrl({ protocols: ["http", "https"], require_protocol: true }, { message: "Website phải bắt đầu bằng http:// hoặc https://" })
  @MaxLength(300)
  website?: string;

  @IsOptional()
  @Transform(trim)
  @IsEmail({}, { message: "Email liên hệ không hợp lệ." })
  @MaxLength(200)
  email?: string;

  @IsOptional()
  @Transform(trim)
  @Matches(PHONE, { message: "Số điện thoại không hợp lệ." })
  phone?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  address?: string;

  @IsOptional()
  @IsIn(PROVINCES, { message: "Tỉnh/thành phải là một trong 34 tỉnh/thành phố" })
  province?: string;

  @IsOptional()
  @IsImageUrl()
  logoUrl?: string;
}

/** Hồ sơ đăng ký tổ chức (người đại diện gửi để admin xác minh). */
export class CreateOrganizationDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  name!: string;

  @IsEnum(OrganizationType)
  type!: OrganizationType;

  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(100)
  registrationNumber!: string;

  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  issuedBy!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  category?: string;

  @Transform(trim)
  @IsString()
  @MinLength(50, { message: "Sứ mệnh cần ít nhất 50 ký tự để người ủng hộ hiểu tổ chức." })
  @MaxLength(3000)
  mission!: string;

  @IsOptional()
  @Transform(trim)
  @ValidateIf((_, value) => value !== "")
  @IsUrl({ protocols: ["http", "https"], require_protocol: true }, { message: "Website phải bắt đầu bằng http:// hoặc https://" })
  @MaxLength(300)
  website?: string;

  @Transform(trim)
  @IsEmail({}, { message: "Email liên hệ không hợp lệ." })
  @MaxLength(200)
  email!: string;

  @Transform(trim)
  @Matches(PHONE, { message: "Số điện thoại không hợp lệ." })
  phone!: string;

  @Transform(trim)
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  address!: string;

  @IsIn(PROVINCES, { message: "Tỉnh/thành phải là một trong 34 tỉnh/thành phố" })
  province!: string;

  @IsOptional()
  @IsImageUrl()
  logoUrl?: string;

  @IsImageUrl({ message: "Vui lòng tải lên ảnh giấy phép/quyết định thành lập." })
  documentUrl!: string;

  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  representativeTitle!: string;

  /** Tài khoản ngân hàng đứng tên tổ chức: dự án gây quỹ cho tổ chức chỉ nhận tiền vào đây. */
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: "Tên ngân hàng cần ít nhất 2 ký tự." })
  @MaxLength(100)
  bankName!: string;

  @Transform(accountDigits)
  @IsString()
  @Matches(ACCOUNT_NUMBER, { message: "Số tài khoản chỉ gồm 6–19 chữ số." })
  bankAccountNumber!: string;

  @Transform(accountName)
  @IsString()
  @MinLength(3, { message: "Tên chủ tài khoản cần từ 3 đến 70 ký tự." })
  @MaxLength(70, { message: "Tên chủ tài khoản cần từ 3 đến 70 ký tự." })
  @Matches(ACCOUNT_NAME, { message: "Tên chủ tài khoản chỉ gồm chữ cái và khoảng trắng, không chứa chữ số." })
  bankAccountName!: string;
}

/**
 * Người đại diện cập nhật hồ sơ. Thông tin pháp lý (tên, loại, số giấy phép, nơi cấp, ảnh giấy phép,
 * chức vụ) chỉ sửa được khi hồ sơ chưa được xác minh; sửa lúc `needs_info`/`rejected` là gửi lại để duyệt.
 */
export class UpdateOrganizationDto extends OrganizationProfileFields {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsEnum(OrganizationType)
  type?: OrganizationType;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(100)
  registrationNumber?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  issuedBy?: string;

  @IsOptional()
  @IsImageUrl()
  documentUrl?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  representativeTitle?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: "Tên ngân hàng cần ít nhất 2 ký tự." })
  @MaxLength(100)
  bankName?: string;

  @IsOptional()
  @Transform(accountDigits)
  @IsString()
  @Matches(ACCOUNT_NUMBER, { message: "Số tài khoản chỉ gồm 6–19 chữ số." })
  bankAccountNumber?: string;

  @IsOptional()
  @Transform(accountName)
  @IsString()
  @MinLength(3, { message: "Tên chủ tài khoản cần từ 3 đến 70 ký tự." })
  @MaxLength(70, { message: "Tên chủ tài khoản cần từ 3 đến 70 ký tự." })
  @Matches(ACCOUNT_NAME, { message: "Tên chủ tài khoản chỉ gồm chữ cái và khoảng trắng, không chứa chữ số." })
  bankAccountName?: string;
}

export const REVIEW_DECISIONS = [
  OrganizationStatus.VERIFIED,
  OrganizationStatus.NEEDS_INFO,
  OrganizationStatus.REJECTED,
  OrganizationStatus.SUSPENDED,
  OrganizationStatus.REVOKED,
] as const;

/** Admin chuyển người đại diện (người cũ nghỉ việc, mất tài khoản, bị khóa) sau khi xem giấy ủy quyền. */
export class TransferRepresentativeDto {
  @Transform(({ value }: TransformFnParams): unknown => (typeof value === "string" ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: "Email người đại diện mới không hợp lệ." })
  @MaxLength(200)
  email!: string;

  /** Chức danh của người đại diện mới trong tổ chức. */
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  representativeTitle!: string;

  /** Lý do và giấy tờ đã đối chiếu (lưu nhật ký thao tác, gửi cho tổ chức). */
  @Transform(trim)
  @IsString()
  @MinLength(10, { message: "Cần ghi rõ lý do (ít nhất 10 ký tự)." })
  @MaxLength(1000)
  reason!: string;
}

export class ReviewOrganizationDto {
  @IsIn(REVIEW_DECISIONS)
  status!: (typeof REVIEW_DECISIONS)[number];

  /** Bắt buộc (≥ 10 ký tự) khi không phải xác minh: người đại diện cần biết phải sửa gì. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class OrganizationQueryDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsEnum(OrganizationType)
  type?: OrganizationType;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}

export class AdminOrganizationQueryDto extends OrganizationQueryDto {
  @IsOptional()
  @IsIn([...Object.values(OrganizationStatus), "open"])
  status?: OrganizationStatus | "open";
}

/** Người đại diện yêu cầu đổi tài khoản ngân hàng của tổ chức đã xác minh (cần OTP, admin duyệt). */
export class RequestBankChangeDto {
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: "Tên ngân hàng cần ít nhất 2 ký tự." })
  @MaxLength(100)
  bankName!: string;

  @Transform(accountDigits)
  @IsString()
  @Matches(ACCOUNT_NUMBER, { message: "Số tài khoản chỉ gồm 6–19 chữ số." })
  bankAccountNumber!: string;

  @Transform(accountName)
  @IsString()
  @MinLength(3, { message: "Tên chủ tài khoản cần từ 3 đến 70 ký tự." })
  @MaxLength(70, { message: "Tên chủ tài khoản cần từ 3 đến 70 ký tự." })
  @Matches(ACCOUNT_NAME, { message: "Tên chủ tài khoản chỉ gồm chữ cái và khoảng trắng, không chứa chữ số." })
  bankAccountName!: string;

  /** Ảnh văn bản đề nghị đổi tài khoản có chữ ký và dấu của tổ chức. */
  @IsImageUrl({ message: "Vui lòng tải lên ảnh văn bản đề nghị đổi tài khoản có dấu của tổ chức." })
  documentUrl!: string;

  @Transform(trim)
  @IsString()
  @MinLength(10, { message: "Lý do đổi tài khoản cần ít nhất 10 ký tự." })
  @MaxLength(1000)
  reason!: string;
}

export const BANK_CHANGE_DECISIONS = ["approved", "rejected"] as const;

export class ReviewBankChangeDto {
  @IsIn(BANK_CHANGE_DECISIONS)
  decision!: (typeof BANK_CHANGE_DECISIONS)[number];

  /** Bắt buộc (≥ 10 ký tự) khi từ chối. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class AdminBankChangeQueryDto {
  @IsOptional()
  @IsIn(["pending", "approved", "rejected", "cancelled"])
  status?: "pending" | "approved" | "rejected" | "cancelled";
}
