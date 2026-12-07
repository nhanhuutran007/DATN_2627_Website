import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Tính năng theo Kickstarter:
 * - `campaigns.prelaunch_at`: chủ dự án bật trang "Sắp ra mắt" cho chiến dịch đã duyệt (chưa phát hành);
 *   NULL = không bật. Người xem bấm "Báo tôi khi mở gây quỹ" (dùng bảng `campaign_follows`).
 * - `donations.ref_source`: nguồn đưa người ủng hộ tới (kênh chia sẻ, trong Góp Mầm, trang ngoài, trực tiếp)
 *   để chủ dự án xem biểu đồ "Nguồn ủng hộ".
 */
export class PrelaunchReferrals1790000000041 implements MigrationInterface {
  name = "PrelaunchReferrals1790000000041";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE campaigns ADD COLUMN prelaunch_at DATETIME NULL`);
    await queryRunner.query(`ALTER TABLE donations ADD COLUMN ref_source VARCHAR(20) NULL`);
    await queryRunner.query(`CREATE INDEX idx_donations_campaign_ref ON donations (campaign_id, ref_source)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX idx_donations_campaign_ref ON donations`);
    await queryRunner.query(`ALTER TABLE donations DROP COLUMN ref_source`);
    await queryRunner.query(`ALTER TABLE campaigns DROP COLUMN prelaunch_at`);
  }
}
