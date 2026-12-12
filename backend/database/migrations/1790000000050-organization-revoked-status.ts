import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Thêm trạng thái `revoked` cho tổ chức: admin thu hồi xác minh vĩnh viễn (giấy phép giả, gian lận).
 * Khác `rejected` (hồ sơ chưa đạt, người đại diện sửa rồi gửi lại được), hồ sơ bị thu hồi không mở lại được.
 */
export class OrganizationRevokedStatus1790000000050 implements MigrationInterface {
  name = "OrganizationRevokedStatus1790000000050";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE organizations MODIFY status ENUM('pending', 'needs_info', 'verified', 'rejected', 'suspended', 'revoked') NOT NULL DEFAULT 'pending'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Không thu hẹp ENUM được khi còn giá trị mới: hồ sơ bị thu hồi quay về "từ chối".
    await queryRunner.query(`UPDATE organizations SET status = 'rejected' WHERE status = 'revoked'`);
    await queryRunner.query(
      `ALTER TABLE organizations MODIFY status ENUM('pending', 'needs_info', 'verified', 'rejected', 'suspended') NOT NULL DEFAULT 'pending'`,
    );
  }
}
