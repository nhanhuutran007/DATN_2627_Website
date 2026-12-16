import { MigrationInterface, QueryRunner } from "typeorm";

/** Cảnh báo tấn công mạng (đọc từ nhật ký mạng, tường lửa, đăng nhập) và danh sách IP admin đã chặn có thời hạn. */
export class NetworkSecurity1790000000052 implements MigrationInterface {
  name = "NetworkSecurity1790000000052";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE network_alerts (
        id VARCHAR(36) NOT NULL PRIMARY KEY,
        kind VARCHAR(20) NOT NULL,
        level ENUM('low', 'medium', 'high') NOT NULL,
        source_ip VARCHAR(50) NOT NULL,
        evidence JSON NOT NULL,
        status ENUM('open', 'resolved', 'dismissed') NOT NULL DEFAULT 'open',
        first_seen_at DATETIME NOT NULL,
        last_seen_at DATETIME NOT NULL,
        resolved_by VARCHAR(36) NULL,
        resolved_at DATETIME NULL,
        resolution_note VARCHAR(500) NULL,
        created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        INDEX idx_network_alerts_source (kind, source_ip, status),
        INDEX idx_network_alerts_status (status, last_seen_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await queryRunner.query(`
      CREATE TABLE network_blocks (
        id VARCHAR(36) NOT NULL PRIMARY KEY,
        cidr VARCHAR(50) NOT NULL,
        reason VARCHAR(500) NOT NULL,
        alert_id VARCHAR(36) NULL,
        created_by VARCHAR(36) NOT NULL,
        expires_at DATETIME NOT NULL,
        lifted_at DATETIME NULL,
        lifted_by VARCHAR(36) NULL,
        created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        INDEX idx_network_blocks_active (lifted_at, expires_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE network_blocks`);
    await queryRunner.query(`DROP TABLE network_alerts`);
  }
}
