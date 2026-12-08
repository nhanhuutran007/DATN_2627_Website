import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Yêu cầu đổi tài khoản ngân hàng của tổ chức đã xác minh. Tài khoản bị khóa sau khi xác minh (đổi nơi
 * nhận tiền là cách chiếm tiền phổ biến), nên người đại diện gửi yêu cầu kèm OTP và văn bản đề nghị,
 * admin đối chiếu rồi duyệt. Lưu bản sao tài khoản cũ để đối chiếu và tra cứu về sau.
 * Mỗi tổ chức chỉ một yêu cầu đang chờ (kiểm tra ở service); trong lúc chờ, các dự án của tổ chức tạm
 * khóa giải ngân.
 */
export class OrganizationBankChanges1790000000044 implements MigrationInterface {
  name = "OrganizationBankChanges1790000000044";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE organization_bank_changes (
        id CHAR(36) PRIMARY KEY,
        organization_id CHAR(36) NOT NULL,
        requested_by CHAR(36) NOT NULL,
        old_bank_name VARCHAR(100) NULL,
        old_bank_account_number VARCHAR(30) NULL,
        old_bank_account_name VARCHAR(100) NULL,
        bank_name VARCHAR(100) NOT NULL,
        bank_account_number VARCHAR(30) NOT NULL,
        bank_account_name VARCHAR(100) NOT NULL,
        document_url VARCHAR(500) NOT NULL,
        reason TEXT NOT NULL,
        status ENUM('pending', 'approved', 'rejected', 'cancelled') NOT NULL DEFAULT 'pending',
        reviewed_by CHAR(36) NULL,
        reviewed_at DATETIME NULL,
        review_notes TEXT NULL,
        synced_campaigns INT NOT NULL DEFAULT 0,
        created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        KEY idx_organization_bank_changes_org (organization_id, status),
        KEY idx_organization_bank_changes_status (status, created_at),
        CONSTRAINT fk_organization_bank_changes_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
        CONSTRAINT fk_organization_bank_changes_requester FOREIGN KEY (requested_by) REFERENCES users(id),
        CONSTRAINT fk_organization_bank_changes_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id)
      ) ENGINE=InnoDB
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE organization_bank_changes`);
  }
}
