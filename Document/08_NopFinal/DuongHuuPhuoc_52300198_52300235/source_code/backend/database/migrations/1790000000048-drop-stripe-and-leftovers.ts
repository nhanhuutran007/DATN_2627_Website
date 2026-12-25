import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Dọn phần không còn dùng:
 * - Gỡ kênh thẻ Stripe (đã ngừng nhận khoản mới từ khi chuyển sang cam kết + QR SePay): bỏ 4 cột
 *   `donations.payment_customer_ref`, `payment_method_ref`, `setup_session_ref`, `charge_attempts`.
 * - Bỏ bảng `campaign_totals_backup_1780000000000` (bản sao lưu của migration đối chiếu số liệu cũ,
 *   không còn được đọc).
 * - Khoản ủng hộ cũ của ví Góp Mầm đã gỡ (`payment_method = 'balance'`) chuyển về ví demo (`wallet`),
 *   kênh mà job tất toán còn xử lý.
 *
 * `down()` tạo lại cột và bảng (rỗng); không khôi phục được dữ liệu Stripe hay nhãn `balance`.
 */
export class DropStripeAndLeftovers1790000000048 implements MigrationInterface {
  name = "DropStripeAndLeftovers1790000000048";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`UPDATE donations SET payment_method = 'wallet' WHERE payment_method = 'balance'`);
    await queryRunner.query(`DROP INDEX idx_donations_setup_session ON donations`);
    await queryRunner.query(`
      ALTER TABLE donations
        DROP COLUMN payment_customer_ref,
        DROP COLUMN payment_method_ref,
        DROP COLUMN setup_session_ref,
        DROP COLUMN charge_attempts
    `);
    await queryRunner.query(`DROP TABLE IF EXISTS campaign_totals_backup_1780000000000`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS campaign_totals_backup_1780000000000 (
        campaign_id CHAR(36) PRIMARY KEY,
        current_amount DECIMAL(15,2) NOT NULL,
        backer_count INT NOT NULL
      ) ENGINE=InnoDB
    `);
    await queryRunner.query(`
      ALTER TABLE donations
        ADD COLUMN payment_customer_ref VARCHAR(255) NULL,
        ADD COLUMN payment_method_ref VARCHAR(255) NULL,
        ADD COLUMN setup_session_ref VARCHAR(255) NULL,
        ADD COLUMN charge_attempts INT NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`CREATE INDEX idx_donations_setup_session ON donations(setup_session_ref)`);
  }
}
