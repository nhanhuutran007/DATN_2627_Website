import { Type } from "class-transformer";
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";

import { MAX_PLEDGE_AMOUNT, MIN_PLEDGE_AMOUNT } from "../pledge-limits";
import { REFERRAL_SOURCES, type ReferralSource } from "../referral-source";

/** Người nhận quà: bắt buộc khi chọn mức quà để chủ dự án gửi được quà (TC_DON_007). */
export class RewardRecipientDto {
  @IsString()
  @MinLength(2, { message: "Vui lòng nhập họ tên người nhận quà." })
  @MaxLength(120)
  name!: string;

  @IsString()
  @Matches(/^\+?[0-9 .-]{8,20}$/, { message: "Số điện thoại người nhận quà không hợp lệ." })
  phone!: string;

  @IsString()
  @MinLength(10, { message: "Vui lòng nhập địa chỉ nhận quà đầy đủ (số nhà, đường, phường/xã, tỉnh/thành)." })
  @MaxLength(300)
  address!: string;
}

export class CreateDonationDto {
  @IsUUID()
  campaignId!: string;

  @IsInt({ message: "Số tiền phải là số nguyên (đồng)." })
  @Min(MIN_PLEDGE_AMOUNT)
  @Max(MAX_PLEDGE_AMOUNT, { message: `Mỗi khoản cam kết tối đa ${MAX_PLEDGE_AMOUNT.toLocaleString("vi-VN")} ₫.` })
  amount!: number;

  /**
   * Chỉ còn `sepay`: tạo cam kết, không thu tiền lúc ủng hộ; chiến dịch đạt mục tiêu mới
   * yêu cầu quét QR SePay. Ví demo (`wallet`) đã ngừng
   * nhận khoản mới (dữ liệu cũ vẫn được tất toán như trước).
   */
  @IsOptional()
  @IsIn(["sepay"], { message: "Chỉ hỗ trợ cam kết ủng hộ, thanh toán qua SePay khi dự án đạt mục tiêu." })
  paymentMethod: string = "sepay";

  @IsOptional()
  @IsString()
  @MaxLength(500)
  message?: string;

  @IsOptional()
  @IsBoolean()
  isAnonymous?: boolean;

  @IsString()
  @MaxLength(255)
  idempotencyKey!: string;

  /** Nguồn đưa người ủng hộ tới trang dự án; giá trị lạ bị từ chối. */
  @IsOptional()
  @IsIn(REFERRAL_SOURCES as unknown as string[])
  refSource?: ReferralSource;

  /** Chọn mức quà (số tiền phải ≥ mức tối thiểu, mức còn suất). */
  @IsOptional()
  @IsUUID()
  rewardTierId?: string;

  /** Bắt buộc khi có `rewardTierId`; chỉ chủ dự án và admin xem được. */
  @IsOptional()
  @ValidateNested()
  @Type(() => RewardRecipientDto)
  rewardRecipient?: RewardRecipientDto;
}

export class ConfirmDonationDto {
  @IsIn(["completed", "failed"])
  status!: "completed" | "failed";
}

/** Kết quả cổng thanh toán có thể báo về qua webhook. */
export const WEBHOOK_STATUSES = ["completed", "failed", "cancelled", "expired"] as const;
export type WebhookStatus = (typeof WEBHOOK_STATUSES)[number];

export class WebhookDonationDto {
  @IsUUID()
  donationId!: string;

  @IsIn(WEBHOOK_STATUSES)
  status!: WebhookStatus;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  transactionId?: string;

  /** Epoch ms lúc cổng thanh toán tạo webhook; dùng để chống replay. */
  @IsInt()
  @IsPositive()
  timestamp!: number;
}

/** Đổi số tiền một khoản cam kết đang mở (như "Manage pledge" của Kickstarter). */
export class UpdatePledgeDto {
  @IsInt({ message: "Số tiền phải là số nguyên (đồng)." })
  @Min(MIN_PLEDGE_AMOUNT)
  @Max(MAX_PLEDGE_AMOUNT, { message: `Mỗi khoản cam kết tối đa ${MAX_PLEDGE_AMOUNT.toLocaleString("vi-VN")} ₫.` })
  amount!: number;
}
