import { Transform, type TransformFnParams } from "class-transformer";
import {
  Equals,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from "class-validator";

import { IsImageUrl } from "../../../common/validators/is-image-url";
import { UserRole } from "../entities/user.entity";

const trim = ({ value }: TransformFnParams): unknown => (typeof value === "string" ? value.trim() : value);

export class CreateUserDto {
  @IsString()
  @MinLength(2)
  name!: string;

  @IsString()
  email!: string;

  @IsString()
  passwordHash!: string;

  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;
}

// Độ dài tối đa khớp cột trong bảng `users` để lỗi trả 400 thay vì lỗi SQL.
export class UpdateUserDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: "Họ tên cần ít nhất 2 ký tự." })
  @MaxLength(100, { message: "Họ tên tối đa 100 ký tự." })
  name?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500, { message: "Giới thiệu tối đa 500 ký tự." })
  bio?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^$|^\+?[0-9 .-]{8,20}$/, { message: "Số điện thoại không hợp lệ." })
  phone?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255, { message: "Tên tổ chức tối đa 255 ký tự." })
  organization?: string;

  /** Liên hệ công khai cho nút "Liên hệ" ở trang dự án; rỗng = không công khai. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255, { message: "Email liên hệ tối đa 255 ký tự." })
  @Matches(/^$|^[^\s@]+@[^\s@]+\.[^\s@]+$/, { message: "Email liên hệ không hợp lệ." })
  contactEmail?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^$|^\+?[0-9 .-]{8,20}$/, { message: "Số điện thoại liên hệ không hợp lệ." })
  contactPhone?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300, { message: "Địa chỉ liên hệ tối đa 300 ký tự." })
  contactAddress?: string;

  /** Rỗng = gỡ ảnh đại diện. */
  @IsOptional()
  @ValidateIf((_, value) => value !== "")
  @IsImageUrl()
  @MaxLength(255, { message: "Đường dẫn ảnh quá dài." })
  avatar?: string;
}

export class UpdateRoleDto {
  @IsEnum(UserRole)
  role!: UserRole;
}

/** Xác minh người tạo dự án (một lần, trước khi gửi duyệt dự án đầu tiên). */
export class CreatorVerificationDto {
  @Transform(trim)
  @IsString()
  @MinLength(4, { message: "Họ tên pháp lý cần ít nhất 4 ký tự." })
  @MaxLength(100, { message: "Họ tên pháp lý tối đa 100 ký tự." })
  @Matches(/^\S+(\s+\S+)+$/, { message: "Nhập đầy đủ họ và tên như trên giấy tờ tùy thân." })
  legalName!: string;

  @Transform(trim)
  @IsString()
  @Matches(/^\+?[0-9 .-]{8,20}$/, { message: "Số điện thoại không hợp lệ." })
  phone!: string;

  @Equals(true, { message: "Vui lòng đồng ý điều khoản dành cho người tạo dự án." })
  acceptTerms!: boolean;
}

export class UpdateAiConsentDto {
  @IsBoolean()
  consent!: boolean;
}

/** Tự xóa tài khoản: lý do tùy chọn (giúp Góp Mầm cải thiện), không bắt buộc. */
export class DeleteAccountDto {
  @IsOptional()
  @IsString()
  @MaxLength(500, { message: "Lý do tối đa 500 ký tự." })
  reason?: string;
}
