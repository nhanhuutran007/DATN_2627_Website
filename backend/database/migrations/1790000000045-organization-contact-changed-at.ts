import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Lần đổi email/số điện thoại liên hệ gần nhất của tổ chức đã xác minh. Email liên hệ là nơi nhận cảnh báo
 * khi có người đổi tài khoản ngân hàng, nên vừa đổi liên hệ thì phải chờ một thời gian mới gửi được yêu cầu
 * đổi tài khoản (địa chỉ cũ kịp nhận thông báo và phản hồi).
 */
export class OrganizationContactChangedAt1790000000045 implements MigrationInterface {
  name = "OrganizationContactChangedAt1790000000045";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE organizations ADD COLUMN contact_changed_at DATETIME NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE organizations DROP COLUMN contact_changed_at`);
  }
}
