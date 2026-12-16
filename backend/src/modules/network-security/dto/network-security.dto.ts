import { Type } from "class-transformer";
import { IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from "class-validator";

import { NetworkAlertStatus } from "../entities/network-alert.entity";

export class NetworkAlertQueryDto {
  @IsOptional()
  @IsEnum(NetworkAlertStatus)
  status?: NetworkAlertStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number = 0;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 10;
}

export class CloseNetworkAlertDto {
  @IsIn([NetworkAlertStatus.RESOLVED, NetworkAlertStatus.DISMISSED])
  status!: NetworkAlertStatus.RESOLVED | NetworkAlertStatus.DISMISSED;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** Thời hạn chặn tính bằng giờ. Không có lựa chọn vĩnh viễn: IP công khai hay đổi chủ. */
export const BLOCK_HOURS = [1, 24, 168] as const;

export class CreateNetworkBlockDto {
  @IsUUID()
  alertId!: string;

  @IsIn(BLOCK_HOURS)
  hours!: (typeof BLOCK_HOURS)[number];

  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}
