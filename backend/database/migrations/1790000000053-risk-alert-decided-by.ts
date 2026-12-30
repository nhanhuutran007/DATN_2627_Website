import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Admin nào đã tự tay xác nhận / bỏ qua cảnh báo rủi ro. `resolved_by` không dùng được cho việc này vì lần quét tự
 * đóng cảnh báo cũ cũng ghi id admin khi admin bấm "Quét lại". Lần quét sau đọc cột này để không mở lại cảnh báo mà
 * admin đã quyết định.
 */
export class RiskAlertDecidedBy1790000000053 implements MigrationInterface {
  name = "RiskAlertDecidedBy1790000000053";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE risk_alerts ADD COLUMN decided_by CHAR(36) NULL AFTER resolved_at`);
    // Quyết định cũ: lấy từ nhật ký thao tác, chỉ khi lần quyết định cuối khớp trạng thái đang lưu.
    await queryRunner.query(`
      UPDATE risk_alerts a
        JOIN audit_logs l ON l.entity_id = a.id AND l.action = 'risk_alert.status.update'
         SET a.decided_by = l.user_id, a.updated_at = a.updated_at
       WHERE a.status <> 'open'
         AND JSON_UNQUOTE(JSON_EXTRACT(l.new_values, '$.status')) = a.status
         AND NOT EXISTS (
               SELECT 1 FROM audit_logs newer
                WHERE newer.entity_id = a.id AND newer.action = l.action AND newer.created_at > l.created_at)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE risk_alerts DROP COLUMN decided_by`);
  }
}
