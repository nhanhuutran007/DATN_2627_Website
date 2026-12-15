import { MigrationInterface, QueryRunner } from "typeorm";

/** Phân tích rủi ro tìm mọi tài khoản từng dùng một IP (nhận biết CGNAT/wifi dùng chung): cần chỉ mục theo IP. */
export class AuditIpIndex1790000000051 implements MigrationInterface {
  name = "AuditIpIndex1790000000051";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE INDEX idx_audit_logs_ip_created ON audit_logs (ip_address, created_at)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX idx_audit_logs_ip_created ON audit_logs`);
  }
}
