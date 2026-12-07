import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Tài khoản ngân hàng đứng tên tổ chức: khai báo khi đăng ký, dự án gây quỹ cho tổ chức chỉ nhận
 * tiền vào tài khoản này. Để NULL cho hồ sơ cũ (người đại diện bổ sung sau khi cập nhật).
 */
export class OrganizationBankAccount1790000000042 implements MigrationInterface {
  name = "OrganizationBankAccount1790000000042";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE organizations ADD COLUMN bank_name VARCHAR(100) NULL`);
    await queryRunner.query(`ALTER TABLE organizations ADD COLUMN bank_account_number VARCHAR(30) NULL`);
    await queryRunner.query(`ALTER TABLE organizations ADD COLUMN bank_account_name VARCHAR(100) NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE organizations DROP COLUMN bank_account_name`);
    await queryRunner.query(`ALTER TABLE organizations DROP COLUMN bank_account_number`);
    await queryRunner.query(`ALTER TABLE organizations DROP COLUMN bank_name`);
  }
}
