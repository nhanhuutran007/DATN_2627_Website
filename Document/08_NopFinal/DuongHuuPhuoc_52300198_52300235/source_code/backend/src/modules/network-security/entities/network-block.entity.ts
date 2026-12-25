import { Column, Entity } from "typeorm";

import { BaseEntity } from "../../../common/base.entity";

/** Một lần admin chặn IP ở tường lửa. Còn hiệu lực khi chưa gỡ và chưa hết hạn. */
@Entity("network_blocks")
export class NetworkBlock extends BaseEntity {
  /** "a.b.c.d/32" hoặc tiền tố IPv6 /64. */
  @Column({ length: 50 })
  cidr!: string;

  @Column({ length: 500 })
  reason!: string;

  @Column({ name: "alert_id", type: "varchar", length: 36, nullable: true })
  alertId!: string | null;

  @Column({ name: "created_by", length: 36 })
  createdBy!: string;

  @Column({ name: "expires_at", type: "datetime" })
  expiresAt!: Date;

  @Column({ name: "lifted_at", type: "datetime", nullable: true })
  liftedAt!: Date | null;

  /** null khi hết hạn tự gỡ. */
  @Column({ name: "lifted_by", type: "varchar", length: 36, nullable: true })
  liftedBy!: string | null;
}
