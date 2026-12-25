import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Siết luồng xét duyệt chiến dịch của admin:
 * - `moderation_code`: quy tắc admin dẫn chiếu khi từ chối / yêu cầu bổ sung / tạm dừng / đình chỉ.
 * - `paused_at`: lúc tạm dừng, để bù thời gian gây quỹ khi cho tiếp tục.
 * - `cancelled_by`: phân biệt chủ dự án tự hủy với admin đình chỉ do vi phạm (dữ liệu cũ đều là chủ dự án tự hủy).
 */
export class CampaignModerationHardening1790000000049 implements MigrationInterface {
  name = "CampaignModerationHardening1790000000049";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE campaigns ADD COLUMN moderation_code VARCHAR(40) NULL`);
    await queryRunner.query(`ALTER TABLE campaigns ADD COLUMN paused_at DATETIME NULL`);
    await queryRunner.query(`ALTER TABLE campaigns ADD COLUMN cancelled_by VARCHAR(10) NULL`);
    await queryRunner.query(`UPDATE campaigns SET cancelled_by = 'owner' WHERE status = 'cancelled'`);
    // Chiến dịch đang tạm dừng từ trước: lấy lúc cập nhật gần nhất làm mốc tạm dừng (gần đúng).
    await queryRunner.query(`UPDATE campaigns SET paused_at = updated_at WHERE status = 'paused'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE campaigns DROP COLUMN cancelled_by`);
    await queryRunner.query(`ALTER TABLE campaigns DROP COLUMN paused_at`);
    await queryRunner.query(`ALTER TABLE campaigns DROP COLUMN moderation_code`);
  }
}
