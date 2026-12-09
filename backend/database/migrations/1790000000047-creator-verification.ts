import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Bỏ vai trò tự khai "chủ dự án" (như Kickstarter: một loại tài khoản, ai cũng vừa ủng hộ vừa tạo dự án được).
 * Thay bằng xác minh người tạo: họ tên pháp lý + số điện thoại + đồng ý điều khoản người tạo, bắt buộc trước
 * khi gửi duyệt dự án đầu tiên. `role` chỉ còn `user` | `admin`.
 *
 * Dữ liệu cũ: người đã có dự án được gửi duyệt (khác bản nháp) hoặc đang đại diện/cộng tác cho tổ chức được coi
 * là đã xác minh (họ tên pháp lý lấy tạm theo tên hiển thị), để các luồng đang chạy không bị chặn.
 */
export class CreatorVerification1790000000047 implements MigrationInterface {
  name = "CreatorVerification1790000000047";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE users ADD COLUMN legal_name VARCHAR(100) NULL`);
    await queryRunner.query(`ALTER TABLE users ADD COLUMN creator_verified_at DATETIME NULL`);

    await queryRunner.query(`
      UPDATE users u
      SET u.legal_name = COALESCE(u.legal_name, u.name),
          u.creator_verified_at = COALESCE(u.creator_verified_at, u.created_at)
      WHERE u.role <> 'admin'
        AND (
          EXISTS (SELECT 1 FROM campaigns c WHERE c.owner_id = u.id AND c.status <> 'draft')
          OR EXISTS (SELECT 1 FROM organizations o WHERE o.representative_id = u.id)
          OR EXISTS (SELECT 1 FROM organization_members m WHERE m.user_id = u.id AND m.status = 'active')
        )
    `);

    await queryRunner.query(`UPDATE users SET role = 'user' WHERE role = 'campaign_owner'`);
    await queryRunner.query(
      `ALTER TABLE users MODIFY role ENUM('user', 'admin') NOT NULL DEFAULT 'user'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE users MODIFY role ENUM('user', 'campaign_owner', 'admin') NOT NULL DEFAULT 'user'`,
    );
    // Gần đúng: người đã xác minh người tạo trở lại vai trò "chủ dự án".
    await queryRunner.query(
      `UPDATE users SET role = 'campaign_owner' WHERE role = 'user' AND creator_verified_at IS NOT NULL`,
    );
    await queryRunner.query(`ALTER TABLE users DROP COLUMN creator_verified_at`);
    await queryRunner.query(`ALTER TABLE users DROP COLUMN legal_name`);
  }
}
