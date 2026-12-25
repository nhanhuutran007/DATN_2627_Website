import { ConflictException, ForbiddenException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { AuditService } from "../../common/audit/audit.service";
import { COUNTED_DONATION_STATUSES, DonationStatus } from "../donations/entities/donation.entity";
import { CreatorVerificationDto } from "./dto/user.dto";
import { User } from "./entities/user.entity";

/**
 * Xác minh người tạo dự án (như Kickstarter): không có vai trò "chủ dự án" tự khai — ai cũng soạn nháp được,
 * nhưng muốn gửi duyệt dự án thì phải xác minh một lần: email đã xác minh, họ tên pháp lý, số điện thoại và
 * đồng ý điều khoản người tạo. Tài khoản nhận tiền khai riêng cho từng dự án (kiểm tra lúc gửi duyệt).
 */

export const CREATOR_VERIFICATION_REQUIRED_CODE = "creator_verification_required";

export type CreatorRequirement = "email_verified" | "legal_name" | "phone" | "terms";

/** Chiến dịch tính là "đã phát hành" cho nhãn người tạo (như hồ sơ công khai). */
const LAUNCHED_STATUSES = ["active", "paused", "success", "failed", "ended"];
/** Khoản tính là "đã ủng hộ": đang cam kết/đã thu, kể cả đã hoàn hoặc nhả vì dự án không đạt. */
const BACKED_STATUSES = [...COUNTED_DONATION_STATUSES, DonationStatus.REFUNDED, DonationStatus.RELEASED];

export type CreatorVerificationStatus = {
  verified: boolean;
  verifiedAt: Date | null;
  legalName: string | null;
  phone: string | null;
  emailVerified: boolean;
  /** Mục còn thiếu để xác minh (rỗng khi đã xác minh). */
  missing: CreatorRequirement[];
  /** Hoạt động thật của tài khoản — nguồn của nhãn "Người tạo dự án" / "Người ủng hộ". */
  activity: { launchedCampaigns: number; backedCampaigns: number };
};

export function isVerifiedCreator(user: Pick<User, "creatorVerifiedAt">): boolean {
  return user.creatorVerifiedAt != null;
}

/** Chặn gửi duyệt khi chưa xác minh người tạo; frontend nhận `code` để mở khung xác minh. */
export function assertVerifiedCreator(user: Pick<User, "creatorVerifiedAt" | "emailVerified">): void {
  if (isVerifiedCreator(user)) return;
  throw new ForbiddenException({
    statusCode: HttpStatus.FORBIDDEN,
    message: "Vui lòng xác minh người tạo dự án (email, họ tên pháp lý, số điện thoại) trước khi gửi duyệt.",
    code: CREATOR_VERIFICATION_REQUIRED_CODE,
    missing: missingRequirements(user),
  });
}

function missingRequirements(user: Partial<Pick<User, "creatorVerifiedAt" | "emailVerified" | "legalName" | "phone">>): CreatorRequirement[] {
  if (user.creatorVerifiedAt != null) return [];
  const missing: CreatorRequirement[] = [];
  if (!user.emailVerified) missing.push("email_verified");
  if (!user.legalName?.trim()) missing.push("legal_name");
  if (!user.phone?.trim()) missing.push("phone");
  missing.push("terms");
  return missing;
}

@Injectable()
export class CreatorVerificationService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly auditService: AuditService,
  ) {}

  async status(user: User): Promise<CreatorVerificationStatus> {
    const manager = this.userRepo.manager;
    const [launched, backed] = await Promise.all([
      manager
        .createQueryBuilder()
        .select("COUNT(*)", "count")
        .from("campaigns", "c")
        .where("c.owner_id = :userId", { userId: user.id })
        .andWhere("c.is_simulated = 0")
        .andWhere("c.status IN (:...statuses)", { statuses: LAUNCHED_STATUSES })
        .getRawOne<{ count: string | number }>(),
      manager
        .createQueryBuilder()
        .select("COUNT(DISTINCT d.campaign_id)", "count")
        .from("donations", "d")
        .where("d.user_id = :userId", { userId: user.id })
        .andWhere("d.status IN (:...statuses)", { statuses: BACKED_STATUSES })
        .getRawOne<{ count: string | number }>(),
    ]);
    return {
      verified: isVerifiedCreator(user),
      verifiedAt: user.creatorVerifiedAt ?? null,
      legalName: user.legalName ?? null,
      phone: user.phone ?? null,
      emailVerified: Boolean(user.emailVerified),
      missing: missingRequirements(user),
      activity: {
        launchedCampaigns: Number(launched?.count ?? 0),
        backedCampaigns: Number(backed?.count ?? 0),
      },
    };
  }

  /** Xác minh một lần; sau đó họ tên pháp lý bị khóa (đổi phải qua hỗ trợ), số điện thoại sửa ở Cài đặt. */
  async verify(user: User, dto: CreatorVerificationDto): Promise<CreatorVerificationStatus> {
    if (isVerifiedCreator(user)) {
      throw new ConflictException("Tài khoản đã xác minh người tạo dự án.");
    }
    if (!user.emailVerified) {
      throw new ConflictException("Vui lòng xác minh email trước khi xác minh người tạo dự án.");
    }
    const legalName = dto.legalName.trim().replace(/\s+/g, " ");
    const phone = dto.phone.trim();
    const verifiedAt = new Date();
    await this.userRepo.update({ id: user.id }, { legalName, phone, creatorVerifiedAt: verifiedAt });
    await this.auditService.record({
      userId: user.id,
      action: "user.creator_verify",
      entity: "user",
      entityId: user.id,
      // Không ghi họ tên/số điện thoại vào nhật ký, chỉ ghi đã khai.
      newValues: { creatorVerifiedAt: verifiedAt.toISOString(), legalName: true, phone: true, termsAccepted: true },
    });
    return this.status({ ...user, legalName, phone, creatorVerifiedAt: verifiedAt } as User);
  }
}
