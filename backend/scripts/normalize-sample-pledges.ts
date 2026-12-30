/**
 * Đưa dữ liệu MẪU về đúng luồng "tất cả hoặc không" (như Kickstarter): cam kết trước, dự án kết thúc và đạt
 * mục tiêu mới thu tiền, mỗi người một khoản cho mỗi dự án. Bộ mẫu ban đầu ra đời khi còn Ví Góp Mầm nên ghi
 * mọi khoản là đã thanh toán ngay lúc ủng hộ, và 8 tài khoản mẫu ủng hộ lặp lại nhiều lần cho cùng một dự án.
 *
 * 1. Dự án đang gây quỹ / tạm dừng: khoản `completed` → `pledged` (chưa thu tiền).
 * 2. Dự án đã đạt mục tiêu: giữ `completed`, ngày thu dời về sau khi dự án kết thúc.
 * 3. Khoản lặp lại của cùng một người → chuyển sang tài khoản ủng hộ mẫu khác (`@mau.gopmam.example`, không gửi email).
 * 4. Khoản chi mẫu (chứng từ trong `/images/seed/`) chỉ có ở dự án đã kết thúc và đã thu tiền: dự án khác thì bỏ
 *    khoản chi, giữ bài tiến độ; ngày chi dời về sau khi kết thúc gây quỹ.
 * Tổng tiền và số lượt của dự án không đổi. Không đụng tới khoản SePay do người dùng tạo trên web
 * (khóa `donation-…`), dữ liệu `seed:risk-test` và dự án mô phỏng cho AI.
 *
 *   npm run seed:pledges   # chạy lặp lại an toàn; các script seed khác tự gọi ở cuối
 */
import * as bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { DataSource, EntityManager } from "typeorm";

import { createSeedDataSource } from "./seed-data-source";
import { generateTransferCode } from "../src/integrations/payment/sepay";
import { User, UserRole } from "../src/modules/users/entities/user.entity";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const POOL_DOMAIN = "mau.gopmam.example";
/** Tài khoản đăng nhập thử giữ ít cam kết mở để còn chỗ cam kết khi demo (giới hạn hệ thống: 5). */
const MAX_OPEN_KEPT = 2;
const MAX_OPEN_POOL = 5;
/** Người ủng hộ có 7 ngày để trả tiền sau khi dự án kết thúc; khoản chi mẫu đầu tiên nằm sau đó. */
export const FIRST_EXPENSE_DAYS = 8;
/** Bài tiến độ mẫu của dự án chưa thu tiền. */
export const UNFUNDED_UPDATE =
  "Đã khảo sát thực địa, lấy ba báo giá và chốt nhà cung cấp có giá tốt nhất. Dự án chưa thu tiền nên chưa có khoản chi nào; hóa đơn sẽ được đăng ngay khi thanh toán.";
/** Lời nhắn mẫu cũ nhắc tới chứng từ chi ở cả dự án chưa thu tiền. */
const OLD_MESSAGE = "Đã đọc kỹ kế hoạch và chứng từ chi, rất yên tâm khi ủng hộ.";
export const PLAN_MESSAGE = "Đã đọc kỹ kế hoạch và ngân sách, rất yên tâm khi ủng hộ.";

const SURNAMES = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Phan", "Vũ", "Đặng", "Bùi", "Đỗ", "Hồ", "Ngô", "Dương", "Lý"];
const MIDDLES = ["Minh", "Thu", "Quốc", "Ngọc", "Hải", "Thanh", "Khánh", "Gia", "Bảo", "Hoài", "Anh"];
const GIVENS = ["An", "Bình", "Châu", "Dung", "Giang", "Hạnh", "Khoa", "Lam", "Long", "My", "Nam", "Oanh", "Phúc", "Quân", "Sơn", "Trang", "Vy"];

type Row = {
  id: string;
  userId: string;
  campaignId: string;
  donationStatus: string;
  campaignStatus: string;
  createdAt: Date;
  endDate: Date;
  campaignUpdatedAt: Date;
  pledgedAt: Date | null;
  transferCode: string | null;
  /** Khoản mẫu được phép sửa (xem chú thích đầu file). */
  sample: number;
};

async function addPoolUser(manager: EntityManager, index: number, passwordHash: string): Promise<string> {
  const repo = manager.getRepository(User);
  const name = `${SURNAMES[index % SURNAMES.length]} ${MIDDLES[index % MIDDLES.length]} ${GIVENS[index % GIVENS.length]}`;
  const saved = await repo.save(
    repo.create({
      name,
      email: `nguoiungho${String(index + 1).padStart(3, "0")}@${POOL_DOMAIN}`,
      passwordHash,
      role: UserRole.USER,
      emailVerified: true,
      createdAt: new Date(Date.now() - (400 + index) * DAY_MS),
    }),
  );
  return saved.id;
}

/** Bước 4 ở đầu file. Chạy sau khi các khoản thu đã được chuẩn hóa. */
export async function normalizeSampleExpenses(manager: EntityManager): Promise<{ removed: number; moved: number }> {
  const rows: Array<{ id: string; milestoneId: string; postedAt: Date; targetDate: Date | null; endDate: Date; funded: number }> =
    await manager.query(`
      SELECT u.id, m.id AS milestoneId, u.created_at AS postedAt, m.target_date AS targetDate, c.end_date AS endDate,
             (c.status IN ('success', 'ended')
               AND EXISTS (SELECT 1 FROM donations d WHERE d.campaign_id = c.id AND d.status = 'completed')) AS funded
      FROM milestone_updates u JOIN milestones m ON m.id = u.milestone_id JOIN campaigns c ON c.id = m.campaign_id
      WHERE c.is_simulated = 0 AND u.expense_amount > 0
        AND EXISTS (SELECT 1 FROM milestone_update_attachments a WHERE a.milestone_update_id = u.id AND a.url LIKE '/images/seed/%')`);
  const stats = { removed: 0, moved: 0 };
  for (const row of rows) {
    if (!Number(row.funded)) {
      const receipts: Array<{ id: string }> = await manager.query(
        "SELECT media_file_id AS id FROM milestone_update_attachments WHERE milestone_update_id = ?",
        [row.id],
      );
      await manager.query("DELETE FROM milestone_update_attachments WHERE milestone_update_id = ?", [row.id]);
      await manager.query("DELETE FROM media_files WHERE id IN (?) AND storage_key LIKE 'seed/%'", [receipts.map((receipt) => receipt.id)]);
      await manager.query(
        "UPDATE milestone_updates SET expense_amount = NULL, content = ?, updated_at = updated_at WHERE id = ?",
        [UNFUNDED_UPDATE, row.id],
      );
      stats.removed += 1;
    } else if (new Date(row.postedAt) < new Date(row.endDate)) {
      const earliest = new Date(row.endDate).getTime() + FIRST_EXPENSE_DAYS * DAY_MS;
      const planned = row.targetDate ? new Date(row.targetDate).getTime() - 2 * DAY_MS : earliest;
      const spentAt = new Date(Math.min(Date.now(), Math.max(earliest, planned)));
      await manager.query("UPDATE milestone_updates SET created_at = ?, updated_at = ? WHERE id = ?", [spentAt, spentAt, row.id]);
      await manager.query(
        `UPDATE milestone_update_attachments a JOIN media_files f ON f.id = a.media_file_id
            SET a.created_at = ?, a.updated_at = ?, f.created_at = ? WHERE a.milestone_update_id = ?`,
        [spentAt, spentAt, spentAt, row.id],
      );
      await manager.query(
        "UPDATE milestones SET completed_at = ?, updated_at = updated_at WHERE id = ? AND is_completed = 1",
        [spentAt, row.milestoneId],
      );
      stats.moved += 1;
    }
  }
  await manager.query("UPDATE donations SET message = ?, updated_at = updated_at WHERE message = ?", [PLAN_MESSAGE, OLD_MESSAGE]);
  return stats;
}

export async function normalizeSamplePledges(dataSource: DataSource): Promise<void> {
  // Mật khẩu ngẫu nhiên không lưu lại: các tài khoản này chỉ để hiển thị, không đăng nhập được.
  const passwordHash = await bcrypt.hash(randomBytes(24).toString("hex"), 10);
  const stats = { pledged: 0, dated: 0, reassigned: 0, newUsers: 0 };
  let expenses = { removed: 0, moved: 0 };

  await dataSource.transaction(async (manager) => {
    const rows: Row[] = await manager.query(`
      SELECT d.id, d.user_id AS userId, d.campaign_id AS campaignId, d.status AS donationStatus, c.status AS campaignStatus,
             d.created_at AS createdAt, c.end_date AS endDate, c.updated_at AS campaignUpdatedAt,
             d.pledged_at AS pledgedAt, d.transfer_code AS transferCode,
             (d.status = 'completed'
               AND (d.payment_method = 'wallet' OR (d.payment_method = 'sepay' AND d.idempotency_key NOT LIKE 'donation-%'))) AS sample
      FROM donations d JOIN campaigns c ON c.id = d.campaign_id
      WHERE c.is_simulated = 0
        AND c.status IN ('active', 'paused', 'success', 'ended')
        AND d.status IN ('completed', 'pledged', 'awaiting_payment', 'charge_failed')
      ORDER BY d.created_at, d.id`);

    // Khoản là bằng chứng của cảnh báo rủi ro đang mở thì giữ nguyên người ủng hộ, kẻo cảnh báo chỉ sai người.
    const alerts: Array<{ evidences: unknown }> = await manager.query("SELECT evidences FROM risk_alerts WHERE status = 'open'");
    const evidence = alerts.map((alert) => JSON.stringify(alert.evidences)).join("\n");

    const pool: string[] = (
      (await manager.query("SELECT id FROM users WHERE email LIKE ? ORDER BY email", [`%@${POOL_DOMAIN}`])) as Array<{ id: string }>
    ).map((user) => user.id);
    const poolSet = new Set(pool);
    const taken = new Set<string>();
    const openCount = new Map<string, number>();
    const isOpen = (row: Row) => row.campaignStatus === "active" || row.campaignStatus === "paused" || row.donationStatus !== "completed";
    const claim = (userId: string, row: Row) => {
      taken.add(`${row.campaignId}:${userId}`);
      if (isOpen(row)) openCount.set(userId, (openCount.get(userId) ?? 0) + 1);
    };
    const fixed = (row: Row) => !Number(row.sample) || evidence.includes(row.id);
    for (const row of rows) if (fixed(row)) claim(row.userId, row);

    for (const row of rows) {
      if (!Number(row.sample)) continue;
      if (!fixed(row)) {
        const limit = poolSet.has(row.userId) ? MAX_OPEN_POOL : MAX_OPEN_KEPT;
        const duplicate = taken.has(`${row.campaignId}:${row.userId}`);
        const full = isOpen(row) && (openCount.get(row.userId) ?? 0) >= limit;
        let userId = row.userId;
        if (duplicate || full) {
          const free = pool.filter(
            (id) => !taken.has(`${row.campaignId}:${id}`) && (!isOpen(row) || (openCount.get(id) ?? 0) < MAX_OPEN_POOL),
          );
          userId = free.sort((a, b) => (openCount.get(a) ?? 0) - (openCount.get(b) ?? 0))[0] ?? "";
          if (!userId) {
            userId = await addPoolUser(manager, pool.length, passwordHash);
            pool.push(userId);
            poolSet.add(userId);
            stats.newUsers += 1;
          }
          await manager.query("UPDATE donations SET user_id = ?, updated_at = updated_at WHERE id = ?", [userId, row.id]);
          await manager.query(
            "UPDATE reward_recipients r JOIN users u ON u.id = ? SET r.recipient_name = u.name WHERE r.donation_id = ?",
            [userId, row.id],
          );
          stats.reassigned += 1;
        }
        claim(userId, row);
      }

      const code = row.transferCode ?? generateTransferCode();
      if (row.campaignStatus === "active" || row.campaignStatus === "paused") {
        // Chưa thu tiền thì chưa có gì để hoàn.
        await manager.query("DELETE FROM refund_requests WHERE donation_id = ?", [row.id]);
        await manager.query(
          `UPDATE donations SET status = 'pledged', payment_method = 'sepay', transfer_code = ?, transaction_id = NULL,
                  completed_at = NULL, payment_requested_at = NULL, pledged_at = created_at, updated_at = updated_at WHERE id = ?`,
          [code, row.id],
        );
        stats.pledged += 1;
      } else if (!row.pledgedAt) {
        // Kết thúc sớm thì lấy lúc dự án đổi trạng thái; trả tiền trong 1–60 giờ sau khi được yêu cầu.
        const closedAt = Math.max(
          new Date(row.createdAt).getTime(),
          Math.min(new Date(row.endDate).getTime(), new Date(row.campaignUpdatedAt).getTime()),
        );
        const paidAt = Math.min(Date.now(), closedAt + (1 + (stats.dated * 7) % 60) * HOUR_MS);
        await manager.query(
          `UPDATE donations SET payment_method = 'sepay', transfer_code = ?, pledged_at = created_at, payment_requested_at = ?,
                  completed_at = ?, updated_at = updated_at WHERE id = ?`,
          [code, new Date(closedAt), new Date(paidAt), row.id],
        );
        stats.dated += 1;
      }
    }
    expenses = await normalizeSampleExpenses(manager);
  });

  console.log(
    `[pledges] ${stats.pledged} khoản của dự án đang gây quỹ → cam kết, ${stats.dated} khoản dời ngày thu về sau khi kết thúc, ` +
      `${stats.reassigned} khoản lặp → người ủng hộ khác (${stats.newUsers} tài khoản mẫu mới).`,
  );
  console.log(
    `[pledges] Bỏ ${expenses.removed} khoản chi ở dự án chưa thu tiền, dời ${expenses.moved} khoản chi về sau khi kết thúc gây quỹ.`,
  );
}

if (require.main === module) {
  const dataSource = createSeedDataSource();
  dataSource
    .initialize()
    .then(() => normalizeSamplePledges(dataSource))
    .then(() => dataSource.destroy())
    .catch((err: unknown) => {
      console.error("Normalize pledges failed:", err);
      process.exit(1);
    });
}
