import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsIn, IsOptional, IsString, MaxLength, MinLength, ValidateNested } from "class-validator";

export class ChatTurnDto {
  @IsIn(["user", "assistant"])
  role!: "user" | "assistant";

  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  content!: string;
}

/** Hội thoại của hộp hỗ trợ: tin nhắn cuối phải là của người dùng. */
export class SupportChatDto {
  @ValidateNested({ each: true })
  @Type(() => ChatTurnDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  messages!: ChatTurnDto[];

  /** Trang người dùng đang xem (vd. /du-an/<id>) để ưu tiên dự án đó khi trả lời. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  pagePath?: string;
}
