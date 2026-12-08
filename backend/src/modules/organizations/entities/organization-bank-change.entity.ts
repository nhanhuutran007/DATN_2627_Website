import { Column, Entity, JoinColumn, ManyToOne } from "typeorm";

import { BaseEntity } from "../../../common/base.entity";

export enum BankChangeStatus {
  PENDING = "pending",
  APPROVED = "approved",
  REJECTED = "rejected",
  CANCELLED = "cancelled",
}

/**
 * Yêu cầu đổi tài khoản ngân hàng của tổ chức đã xác minh: người đại diện gửi (kèm OTP và văn bản đề nghị),
 * admin duyệt hoặc từ chối. Giữ bản sao tài khoản cũ để admin so sánh và để tra cứu về sau.
 */
@Entity("organization_bank_changes")
export class OrganizationBankChange extends BaseEntity {
  @Column({ name: "organization_id", type: "char", length: 36 })
  organizationId!: string;

  @ManyToOne("Organization", { onDelete: "CASCADE" })
  @JoinColumn({ name: "organization_id" })
  organization?: unknown;

  @Column({ name: "requested_by", type: "char", length: 36 })
  requestedBy!: string;

  @ManyToOne("User")
  @JoinColumn({ name: "requested_by" })
  requester?: unknown;

  @Column({ name: "old_bank_name", type: "varchar", length: 100, nullable: true })
  oldBankName?: string | null;

  @Column({ name: "old_bank_account_number", type: "varchar", length: 30, nullable: true })
  oldBankAccountNumber?: string | null;

  @Column({ name: "old_bank_account_name", type: "varchar", length: 100, nullable: true })
  oldBankAccountName?: string | null;

  @Column({ name: "bank_name", type: "varchar", length: 100 })
  bankName!: string;

  @Column({ name: "bank_account_number", type: "varchar", length: 30 })
  bankAccountNumber!: string;

  @Column({ name: "bank_account_name", type: "varchar", length: 100 })
  bankAccountName!: string;

  /** Văn bản đề nghị đổi tài khoản có dấu của tổ chức (chỉ người đại diện và admin xem). */
  @Column({ name: "document_url", type: "varchar", length: 500 })
  documentUrl!: string;

  @Column({ type: "text" })
  reason!: string;

  @Column({ type: "enum", enum: BankChangeStatus, default: BankChangeStatus.PENDING })
  status!: BankChangeStatus;

  @Column({ name: "reviewed_by", type: "char", length: 36, nullable: true })
  reviewedBy?: string | null;

  @Column({ name: "reviewed_at", type: "datetime", nullable: true })
  reviewedAt?: Date | null;

  @Column({ name: "review_notes", type: "text", nullable: true })
  reviewNotes?: string | null;

  /** Số dự án chưa giải ngân được chuyển sang tài khoản mới khi duyệt. */
  @Column({ name: "synced_campaigns", type: "int", default: 0 })
  syncedCampaigns!: number;
}
