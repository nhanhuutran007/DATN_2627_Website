import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Lần quét rủi ro gần nhất của từng chiến dịch. Lần quét định kỳ ưu tiên chiến dịch có cam kết/thanh toán
 * mới kể từ lần chấm trước, rồi xoay vòng chiến dịch lâu chưa chấm nhất, nên chiến dịch ít người ủng hộ
 * cũng lần lượt được quét. Để ở bảng riêng: ghi vào `campaigns` sẽ làm đổi `updated_at` của chiến dịch.
 */
export class CampaignRiskScans1790000000046 implements MigrationInterface {
  name = "CampaignRiskScans1790000000046";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE campaign_risk_scans (
        campaign_id CHAR(36) PRIMARY KEY,
        scanned_at DATETIME(6) NOT NULL,
        KEY idx_campaign_risk_scans_scanned (scanned_at),
        CONSTRAINT fk_campaign_risk_scans_campaign FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
      ) ENGINE=InnoDB
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE campaign_risk_scans`);
  }
}
