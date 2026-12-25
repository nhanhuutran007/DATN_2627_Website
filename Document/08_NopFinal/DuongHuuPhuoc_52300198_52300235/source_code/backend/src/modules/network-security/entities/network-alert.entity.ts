import { Column, Entity } from "typeorm";

import { BaseEntity } from "../../../common/base.entity";

export enum NetworkAlertKind {
  /** Một địa chỉ ngoài Internet thử nhiều cổng của hệ thống. */
  PORT_SCAN = "port_scan",
  /** Máy trong mạng riêng thử nối tới dịch vụ nó không được phép gọi. */
  LATERAL = "lateral",
  PASSWORD_GUESSING = "password_guessing",
  WEB_ATTACK = "web_attack",
  FLOOD = "flood",
}

export enum NetworkAlertLevel {
  LOW = "low",
  MEDIUM = "medium",
  HIGH = "high",
}

export enum NetworkAlertStatus {
  OPEN = "open",
  RESOLVED = "resolved",
  DISMISSED = "dismissed",
}

export type NetworkEvidence = {
  /** Số sự kiện trong cửa sổ phân tích: gói bị từ chối, lần đăng nhập sai hoặc yêu cầu bị tường lửa chặn. */
  events: number;
  /** Cổng đã thử (quét cổng). */
  ports?: number[];
  /** Đích "địa chỉ:cổng" đã thử (kết nối ngang). */
  targets?: string[];
  /** Số tài khoản khác nhau bị thử mật khẩu. */
  accounts?: number;
  /** Luật tường lửa đã khớp. */
  rules?: string[];
  /** Đường dẫn bị nhắm tới (không gồm tham số). */
  paths?: string[];
};

@Entity("network_alerts")
export class NetworkAlert extends BaseEntity {
  @Column({ type: "varchar", length: 20 })
  kind!: NetworkAlertKind;

  @Column({ type: "enum", enum: NetworkAlertLevel })
  level!: NetworkAlertLevel;

  /** IPv4, hoặc tiền tố /64 với IPv6 (`accessPointKey`). */
  @Column({ name: "source_ip", length: 50 })
  sourceIp!: string;

  @Column({ type: "json" })
  evidence!: NetworkEvidence;

  @Column({ type: "enum", enum: NetworkAlertStatus, default: NetworkAlertStatus.OPEN })
  status!: NetworkAlertStatus;

  @Column({ name: "first_seen_at", type: "datetime" })
  firstSeenAt!: Date;

  @Column({ name: "last_seen_at", type: "datetime" })
  lastSeenAt!: Date;

  @Column({ name: "resolved_by", type: "varchar", length: 36, nullable: true })
  resolvedBy!: string | null;

  @Column({ name: "resolved_at", type: "datetime", nullable: true })
  resolvedAt!: Date | null;

  @Column({ name: "resolution_note", type: "varchar", length: 500, nullable: true })
  resolutionNote!: string | null;
}
