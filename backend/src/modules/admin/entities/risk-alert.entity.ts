import { Column, Entity } from "typeorm";

import { BaseEntity } from "../../../common/base.entity";

export enum RiskEntityType {
  CAMPAIGN = "campaign",
  USER = "user",
}

export enum RiskAlertLevel {
  LOW = "low",
  MEDIUM = "medium",
  HIGH = "high",
}

export enum RiskAlertStatus {
  OPEN = "open",
  RESOLVED = "resolved",
  DISMISSED = "dismissed",
}

export enum RiskMethod {
  AI = "ai",
  RULE = "rule",
  /** Do kiểm tra chứng từ tạo, không thuộc lần quét nên lần quét không được đóng hay ghi đè. */
  RECEIPT = "receipt",
}

export type RiskReason = {
  group: string;
  label: string;
  weight: number;
  /** Cặp ảnh để admin đối chiếu; chỉ có ở cảnh báo chứng từ. */
  images?: { current: string; matched: string };
  /**
   * Tài khoản đứng sau nguyên nhân (vd. cam kết bị mô hình chấm rủi ro nhất). `deleted`: tài khoản đã xóa, chỉ còn mã.
   * Tên chỉ là bản lưu lúc quét; danh sách cảnh báo lấy lại tên hiện tại.
   */
  subject?: { userId: string; name: string; deleted?: boolean };
  /** Phần điểm rủi ro cuối do nguyên nhân này đóng góp (0 = không cộng vào điểm). */
  contribution?: number;
};

@Entity("risk_alerts")
export class RiskAlert extends BaseEntity {
  @Column({ name: "entity_type", type: "enum", enum: RiskEntityType })
  entityType!: RiskEntityType;

  @Column({ name: "entity_id" })
  entityId!: string;

  @Column({ name: "entity_name", length: 255 })
  entityName!: string;

  @Column({ name: "risk_level", type: "enum", enum: RiskAlertLevel })
  level!: RiskAlertLevel;

  @Column({ name: "risk_score", type: "float", default: 0 })
  score!: number;

  @Column({ type: "enum", enum: RiskMethod, default: RiskMethod.AI })
  method!: RiskMethod;

  @Column({ type: "json" })
  reasons!: RiskReason[];

  @Column({ type: "json" })
  evidences!: Record<string, number>;

  @Column({ type: "enum", enum: RiskAlertStatus, default: RiskAlertStatus.OPEN })
  status!: RiskAlertStatus;

  @Column({ name: "resolved_by", nullable: true })
  resolvedBy?: string;

  @Column({ name: "resolved_at", type: "datetime", nullable: true })
  resolvedAt?: Date | null;

  /**
   * Admin tự tay xác nhận / bỏ qua cảnh báo; null khi đang mở hoặc do lần quét tự đóng (lần quét cũng ghi
   * `resolvedBy` khi admin bấm "Quét lại"). Lần quét sau dùng cột này để không mở lại cảnh báo đã quyết định.
   */
  @Column({ name: "decided_by", type: "char", length: 36, nullable: true })
  decidedBy?: string | null;
}