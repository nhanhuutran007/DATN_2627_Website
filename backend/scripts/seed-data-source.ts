import { config } from "dotenv";
import { DataSource } from "typeorm";

import { readDatabaseSsl } from "../src/config/database.config";

config({ path: ".env" });

/** Kết nối dùng chung cho các script seed (cùng cấu hình DB_* với backend). */
export function createSeedDataSource(): DataSource {
  return new DataSource({
    type: "mysql",
    host: process.env.DB_HOST ?? "localhost",
    port: Number(process.env.DB_PORT ?? 3306),
    username: process.env.DB_USERNAME ?? "root",
    password: process.env.DB_PASSWORD ?? "",
    database: process.env.DB_DATABASE ?? "crowdfunding",
    ssl: readDatabaseSsl(),
    // DATETIME lưu theo UTC như backend.
    timezone: "Z",
    entities: ["src/modules/**/*.entity.ts"],
    synchronize: false,
  });
}

/**
 * Không còn vai trò "chủ dự án": ai có dự án đã gửi duyệt hoặc đại diện/cộng tác cho tổ chức được đánh dấu
 * đã xác minh người tạo (như migration 047), để dữ liệu mẫu đi được mọi luồng. Họ tên pháp lý lấy theo tên.
 */
export async function markVerifiedCreators(dataSource: DataSource): Promise<void> {
  await dataSource.query(`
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
}
