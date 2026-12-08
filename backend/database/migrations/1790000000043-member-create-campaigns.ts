import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Quyền "Tạo dự án cho tổ chức" của cộng tác viên. Trước đây mọi cộng tác viên đang hoạt động đều tạo
 * được dự án mang danh tổ chức; nay người đại diện giao quyền này riêng như các quyền khác.
 * Thành viên đã có giữ nguyên quyền cũ (bật sẵn), lời mời mới mặc định tắt.
 */
export class MemberCreateCampaigns1790000000043 implements MigrationInterface {
  name = "MemberCreateCampaigns1790000000043";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE organization_members ADD COLUMN can_create_campaigns TINYINT(1) NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(`UPDATE organization_members SET can_create_campaigns = 1`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE organization_members DROP COLUMN can_create_campaigns`);
  }
}
