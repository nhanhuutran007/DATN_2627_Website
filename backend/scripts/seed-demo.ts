/**
 * Dữ liệu cho phần demo trực tiếp (slide 29): đưa bốn bước Khách → Người ủng hộ → Chủ dự án → Quản trị viên về
 * đúng trạng thái ban đầu. Chạy trước mỗi lần tập hoặc trình bày; ngày tháng tính theo lúc chạy.
 *
 *   npm run seed:demo                  tạo lại dữ liệu demo rồi chờ hai cảnh báo hiện ra (tối đa 12 phút)
 *   npm run seed:demo -- --khong-cho   tạo xong thoát ngay
 *   npm run seed:demo -- --kiem-tra    không ghi gì, chỉ xem từng bước đã sẵn sàng chưa
 *   npm run seed:demo -- --xoa         xóa dữ liệu demo
 *
 * Cần DB đã chạy `npm run seed` (dùng các tài khoản admin/owner2/user1 và chủ dự án bước 3 có sẵn, không đổi mật khẩu).
 * Chỉ xóa và tạo lại các dự án mang mã `de290000-…` bên dưới cùng hai kịch bản tổng hợp của `seed:risk-test`.
 * Hai cảnh báo ở bước 4 do chính hệ thống phát hiện từ dữ liệu này; script không tự ghi cảnh báo.
 */
import * as bcrypt from "bcryptjs";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DataSource, EntityManager, In, Like } from "typeorm";

import { createSeedDataSource } from "./seed-data-source";
import { REWARD_TIERS } from "./seed-org-extras";
import { clean as cleanRiskTest, seed as seedRiskTest } from "./seed-risk-test";
import { generateTransferCode } from "../src/integrations/payment/sepay";
import { createStorageGateway } from "../src/integrations/storage/storage.gateway";
import { RiskAlert, RiskAlertStatus } from "../src/modules/admin/entities/risk-alert.entity";
import { CampaignDisbursement } from "../src/modules/campaigns/entities/campaign-disbursement.entity";
import { CampaignPayoutAccount } from "../src/modules/campaigns/entities/campaign-payout-account.entity";
import { Campaign, CampaignStatus } from "../src/modules/campaigns/entities/campaign.entity";
import { CampaignComment, CommentKind, CommentStatus } from "../src/modules/comments/entities/campaign-comment.entity";
import { COUNTED_DONATION_STATUSES, Donation, DonationStatus } from "../src/modules/donations/entities/donation.entity";
import { RewardRecipient } from "../src/modules/donations/entities/reward-recipient.entity";
import { computePledgeStanding } from "../src/modules/donations/pledge-policy";
import { MediaFile, MediaPurpose } from "../src/modules/media/entities/media-file.entity";
import { NetworkAlert, NetworkAlertStatus } from "../src/modules/network-security/entities/network-alert.entity";
import { Notification, NotificationType } from "../src/modules/notifications/entities/notification.entity";
import { MilestoneUpdateAttachment } from "../src/modules/progress/entities/milestone-update-attachment.entity";
import { MilestoneUpdate } from "../src/modules/progress/entities/milestone-update.entity";
import { Milestone } from "../src/modules/progress/entities/milestone.entity";
import { RewardTier } from "../src/modules/rewards/entities/reward-tier.entity";
import { User, UserRole, UserStatus } from "../src/modules/users/entities/user.entity";

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const M = 1_000_000;
/** Hạn thanh toán sau khi được mời, bằng `PAYMENT_WINDOW_DAYS` của donations.service. */
const PAYMENT_WINDOW_DAYS = 7;

/** Mã cố định: địa chỉ trang không đổi giữa các lần chạy nên mở sẵn hoặc lưu dấu trang được. */
const ID_PREFIX = "de290000-0000-4000-8000-";
const ID = {
  vegetable: `${ID_PREFIX}000000000001`,
  greenhouse: `${ID_PREFIX}000000000002`,
  pending: `${ID_PREFIX}000000000004`,
  draftSwim: `${ID_PREFIX}000000000011`,
  draftComputer: `${ID_PREFIX}000000000012`,
  draftCoffee: `${ID_PREFIX}000000000013`,
} as const;
const DRAFT_IDS = [ID.draftSwim, ID.draftComputer, ID.draftCoffee];
/** Ảnh bìa của bản nháp: trình tạo dự án chỉ nhận ảnh đã tải lên hệ thống, không nhận ảnh có sẵn của giao diện. */
const draftImageKey = (id: string) => `campaigns/${id}.webp`;
/**
 * Dự án có khoản chờ thanh toán của user1 (bước 2). Khoản đó có thể được trả bằng tiền thật khi trình bày; dự án
 * đã có tiền thật được giữ nguyên và lần chạy sau dùng mã kế tiếp.
 */
const bookshelfId = (slot: number) => `${ID_PREFIX}${String(slot).padStart(9, "0")}003`;
const payDonationId = (slot: number) => `${ID_PREFIX}${String(slot).padStart(9, "0")}0a1`;

const PASSWORD = "Test@123";
const VEGETABLE_TITLE = "Hỗ trợ nông dân trồng rau sạch hữu cơ";
const KITCHEN_OWNER = "owner-c@risk-test.local";
/** Tên miền `.example`: hệ thống không bao giờ gửi email tới. */
const DONOR_DOMAIN = "demo.gopmam.example";
/** Dải tài liệu RFC 5737, ngoài khoảng mà `demo-attack-local.mjs` và `seed:risk-test` dùng. */
const ATTACKER_IP = "203.0.113.250";
const ATTACK_ATTEMPTS = 16;
/** Giới hạn đăng nhập là 5 lần/phút/IP nên người dò kiên nhẫn cách nhau khoảng 12 giây. */
const ATTACK_GAP_MS = 12_500;
/** Mã giao dịch của khoản "đã trả" do script tạo; khoản đã trả mang mã khác là tiền thật. */
const TX_PREFIX = "TX-DEMO-";
const RECEIPT_PREFIX = "demo/";

const DONOR_NAMES = [
  "Ngô Thu Vy", "Đặng Quốc Bảo", "Lý Thanh Trúc", "Hồ Minh Nhật", "Phan Khánh Chi", "Dương Gia Hân",
  "Trương Hải Đăng", "Vũ Ngọc Diệp", "Bùi Tuấn Kiệt", "Đỗ Phương Thảo", "Nguyễn Hoài Nam", "Lê Bích Ngọc",
  "Trần Đức Thịnh", "Phạm Yến Nhi", "Huỳnh Trọng Nghĩa", "Mai Thùy Dương", "Cao Xuân Trường", "Tạ Minh Anh",
  "Đinh Công Danh", "Lương Hồng Nhung", "Châu Nhật Hạ", "Tô Vĩnh Khang", "Quách Mỹ Linh", "La Chí Thành",
];

const money = (value: number) => `${value.toLocaleString("vi-VN")} ₫`;
const vnDate = (date: Date) => date.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

/** Dự án mở ở bước 3: người đang sở hữu dự án này là chủ dự án của cả bước 3 (bộ seed gốc là owner3). */
const CREATOR_PROJECT = "Cầu dân sinh cho học sinh qua suối";

type Accounts = { admin: User; owner2: User; creator: User; user1: User };

async function loadAccounts(ds: DataSource): Promise<Accounts> {
  const emails = { owner2: "owner2@gopmam.com", owner3: "owner3@gopmam.com", user1: "user1@gopmam.com" };
  const users = await ds.getRepository(User).findBy({ email: In(Object.values(emails)) });
  const byEmail = new Map(users.map((user) => [user.email, user]));
  // Admin tìm theo vai trò: email admin có thể đổi sang hộp thư thật để nhận mã OTP.
  const admin = await ds.getRepository(User).findOne({ where: { role: UserRole.ADMIN, status: UserStatus.ACTIVE }, order: { createdAt: "ASC" } });
  if (!admin) throw new Error('Chưa có tài khoản admin đang hoạt động. Chạy "npm run seed" trước.');
  const missing = Object.values(emails).filter((email) => !byEmail.has(email));
  if (missing.length > 0) throw new Error(`Chưa có tài khoản ${missing.join(", ")}. Chạy "npm run seed" trước.`);
  const get = (email: string) => byEmail.get(email) as User;
  const project = await ds.getRepository(Campaign).findOneBy({ title: CREATOR_PROJECT });
  const creator = project && (await ds.getRepository(User).findOneBy({ id: project.ownerId }));
  return { admin, owner2: get(emails.owner2), creator: creator ?? get(emails.owner3), user1: get(emails.user1) };
}

// ---------------------------------------------------------------------------------------------- Xóa dữ liệu cũ

/** Dự án demo có khoản đã trả bằng tiền thật qua SePay (vd. hội đồng yêu cầu trả thử): không bao giờ xóa. */
async function paidCampaigns(manager: EntityManager): Promise<string[]> {
  const paid = await manager.getRepository(Donation).findBy({
    campaignId: Like(`${ID_PREFIX}%`),
    status: In([DonationStatus.COMPLETED, DonationStatus.REFUNDED]),
  });
  const real = paid.filter((donation) => !donation.transactionId?.startsWith(TX_PREFIX));
  for (const donation of real) {
    console.log(`[demo] Giữ nguyên dự án ${donation.campaignId}: khoản ${donation.transferCode} (${money(Number(donation.amount))}) đã trả bằng tiền thật.`);
  }
  return real.map((donation) => donation.campaignId);
}

/** Xóa dự án và mọi dòng trỏ tới nó; bảng không liệt kê ở đây có khóa ngoại tự xóa theo. */
async function deleteCampaigns(manager: EntityManager, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const donations = `SELECT id FROM donations WHERE campaign_id IN (?)`;
  const milestones = `SELECT id FROM milestones WHERE campaign_id IN (?)`;
  await manager.query(`DELETE FROM notifications WHERE related_id IN (?) OR related_id IN (${donations})`, [ids, ids]);
  for (const id of ids) await manager.query(`DELETE FROM notifications WHERE link LIKE ?`, [`%${id}%`]);
  await manager.query(`DELETE FROM risk_alerts WHERE entity_id IN (?)`, [ids]);
  await manager.query(`DELETE FROM refund_requests WHERE donation_id IN (${donations})`, [ids]);
  await manager.query(`DELETE FROM reports WHERE campaign_id IN (?)`, [ids]);
  await manager.query(`DELETE FROM campaign_comments WHERE campaign_id IN (?) AND parent_id IS NOT NULL`, [ids]);
  for (const table of ["campaign_comments", "behavior_events", "donations", "reward_tiers"]) {
    await manager.query(`DELETE FROM ${table} WHERE campaign_id IN (?)`, [ids]);
  }
  await manager.query(`DELETE FROM milestone_updates WHERE milestone_id IN (${milestones})`, [ids]);
  await manager.query(`DELETE FROM milestones WHERE campaign_id IN (?)`, [ids]);
  await manager.query(`DELETE FROM campaigns WHERE id IN (?)`, [ids]);
}

/**
 * Bộ `seed` gốc cũng có một dự án "rau sạch" đang gây quỹ, nhưng ghi khoản chi khi chưa thu đồng nào. Để tìm kiếm
 * không ra hai dự án trùng tên, bản đó được thay bằng bản demo; chỉ thay khi mọi người ủng hộ là tài khoản mẫu.
 */
async function sampleDuplicates(manager: EntityManager, ownerId: string): Promise<string[]> {
  const rows: Array<{ id: string; others: string }> = await manager.query(
    `SELECT c.id, (SELECT COUNT(*) FROM donations d JOIN users u ON u.id = d.user_id
                    WHERE d.campaign_id = c.id
                      AND (d.status IN ('completed', 'refunded')
                           OR NOT (u.email LIKE '%@gopmam.com' OR u.email LIKE '%.gopmam.example'))) AS others
       FROM campaigns c WHERE c.title = ? AND c.owner_id = ? AND c.status = 'active' AND c.id <> ?`,
    [VEGETABLE_TITLE, ownerId, ID.vegetable],
  );
  for (const row of rows.filter((item) => Number(item.others) > 0)) {
    console.warn(`[demo] Giữ nguyên dự án trùng tên ${row.id} vì có người ủng hộ thật; khi demo hãy mở /du-an/${ID.vegetable}.`);
  }
  return rows.filter((row) => Number(row.others) === 0).map((row) => row.id);
}

async function clearAttack(manager: EntityManager): Promise<void> {
  const alerts = await manager.getRepository(NetworkAlert).findBy({ sourceIp: ATTACKER_IP });
  const ids = alerts.map((alert) => alert.id);
  if (ids.length > 0) await manager.query(`DELETE FROM notifications WHERE related_id IN (?)`, [ids]);
  // Lệnh chặn của lần tập trước: bỏ khỏi bảng thì lượt đồng bộ kế tiếp cũng gỡ khỏi tường lửa.
  await manager.query(`DELETE FROM network_blocks WHERE cidr = ?`, [`${ATTACKER_IP}/32`]);
  await manager.query(`DELETE FROM network_alerts WHERE source_ip = ?`, [ATTACKER_IP]);
  await manager.query(`DELETE FROM audit_logs WHERE ip_address = ? AND action = 'auth.login.failed'`, [ATTACKER_IP]);
}

/** Trả về lượt mã còn trống cho dự án có khoản chờ thanh toán. */
async function clearDemo(manager: EntityManager): Promise<number> {
  const paid = new Set(await paidCampaigns(manager));
  if (Object.values(ID).some((id) => paid.has(id))) throw new Error("Dự án demo ở trên đã nhận tiền thật nên không tạo lại được. Chưa xóa gì.");
  const existing = await manager.getRepository(Campaign).find({ select: { id: true }, where: { id: Like(`${ID_PREFIX}%`) } });
  await deleteCampaigns(manager, existing.map((campaign) => campaign.id).filter((id) => !paid.has(id)));
  await manager.query(`DELETE FROM media_files WHERE storage_key LIKE ? OR storage_key IN (?)`, [`${RECEIPT_PREFIX}%`, DRAFT_IDS.map(draftImageKey)]);
  await clearAttack(manager);
  let slot = 0;
  while (paid.has(bookshelfId(slot))) slot += 1;
  return slot;
}

// ------------------------------------------------------------------------------------------------ Tạo dữ liệu

type Step = {
  title: string;
  description: string;
  /** Số ngày sau (dương) hoặc trước (âm) hôm nay. */
  due: number;
  budget: number;
  doneDaysAgo?: number;
  update?: { content: string; daysAgo: number; imageUrl: string; expense?: number; receipts?: string[] };
};

type TierSeed = (typeof REWARD_TIERS)[string][number];

type Pledge = { user: User; amount: number; at: Date; tier?: RewardTier; message?: string; id?: string };

class DemoWriter {
  private receipts = 0;
  private donationSeq = 0;

  constructor(
    private readonly manager: EntityManager,
    private readonly now: number,
  ) {}

  at(daysAgo: number, hour = 10): Date {
    const day = new Date(this.now - daysAgo * DAY_MS);
    // Giờ Việt Nam (UTC+7), không bao giờ ở tương lai với các mốc đã qua.
    day.setUTCHours(hour - 7, (this.donationSeq * 17) % 60, 0, 0);
    return daysAgo >= 0 ? new Date(Math.min(day.getTime(), this.now - 5 * MINUTE_MS)) : day;
  }

  async donors(): Promise<User[]> {
    const repo = this.manager.getRepository(User);
    const email = (index: number) => `nguoiungho${String(index + 1).padStart(2, "0")}@${DONOR_DOMAIN}`;
    const existing = new Map((await repo.findBy({ email: In(DONOR_NAMES.map((_, i) => email(i))) })).map((u) => [u.email, u]));
    // Mật khẩu ngẫu nhiên không lưu lại: các tài khoản này chỉ để hiển thị.
    const passwordHash = await bcrypt.hash(randomBytes(24).toString("hex"), 10);
    const missing = DONOR_NAMES.map((name, i) => ({ name, email: email(i), createdAt: this.at(300 + i * 9) })).filter((u) => !existing.has(u.email));
    const created = await repo.save(missing.map((u) => repo.create({ ...u, passwordHash, role: UserRole.USER, emailVerified: true })));
    for (const user of created) existing.set(user.email, user);
    return DONOR_NAMES.map((_, i) => existing.get(email(i)) as User);
  }

  campaign(data: Partial<Campaign>): Promise<Campaign> {
    const repo = this.manager.getRepository(Campaign);
    return repo.save(repo.create({ currentAmount: 0, backerCount: 0, viewCount: 0, ...data }));
  }

  async rewards(campaign: Campaign, tiers: TierSeed[] = REWARD_TIERS[campaign.title] ?? []): Promise<RewardTier[]> {
    const repo = this.manager.getRepository(RewardTier);
    return repo.save(
      tiers.map((tier, index) =>
        repo.create({
          campaignId: campaign.id,
          title: tier.title,
          description: tier.description,
          minAmount: tier.minAmount,
          quantityLimit: tier.quantityLimit ?? null,
          estimatedDelivery: new Date(campaign.endDate.getTime() + tier.deliveryAfterEndDays * DAY_MS).toISOString().slice(0, 10),
          sortOrder: index,
          imageUrl: tier.imageUrl ?? null,
          items: tier.items,
          requiresShipping: tier.requiresShipping,
          availableUntil: tier.availableForDays ? new Date(this.now + tier.availableForDays * DAY_MS) : null,
          claimedCount: 0,
        }),
      ),
    );
  }

  /** Ghi các khoản rồi tính lại tiến độ từ chính các khoản đó, như backend. */
  async donations(campaign: Campaign, pledges: Pledge[], settle: (pledge: Pledge, index: number) => Partial<Donation>): Promise<void> {
    const repo = this.manager.getRepository(Donation);
    const saved: Donation[] = [];
    for (const [index, pledge] of pledges.entries()) {
      this.donationSeq += 1;
      saved.push(
        await repo.save(
          repo.create({
            ...(pledge.id ? { id: pledge.id } : {}),
            userId: pledge.user.id,
            campaignId: campaign.id,
            rewardTierId: pledge.tier?.id ?? null,
            amount: pledge.amount,
            currency: "VND",
            paymentMethod: "sepay",
            transferCode: generateTransferCode(),
            idempotencyKey: `demo-${campaign.id.slice(-12)}-${index + 1}`,
            message: pledge.message,
            isAnonymous: index % 6 === 5,
            pledgedAt: pledge.at,
            createdAt: pledge.at,
            updatedAt: pledge.at,
            ...settle(pledge, index),
          }),
        ),
      );
      if (pledge.tier) {
        await this.manager.increment(RewardTier, { id: pledge.tier.id }, "claimedCount", 1);
        if (pledge.tier.requiresShipping) {
          await this.manager.getRepository(RewardRecipient).save({
            donationId: saved[index].id,
            recipientName: pledge.user.name,
            phone: "0900 000 000",
            address: "Địa chỉ mẫu, phường Bến Thành, TP. Hồ Chí Minh",
          });
        }
      }
    }
    const counted = saved.filter((donation) => COUNTED_DONATION_STATUSES.includes(donation.status));
    const views = counted.length * 23;
    campaign.currentAmount = counted.reduce((sum, donation) => sum + Number(donation.amount), 0);
    // Đếm lượt ủng hộ như backend và trang Đối soát, không đếm số người.
    campaign.backerCount = counted.length;
    campaign.viewCount = views;
    await this.manager.update(Campaign, campaign.id, { currentAmount: campaign.currentAmount, backerCount: campaign.backerCount, viewCount: views });
    // Lượt xem chia đều cho các ngày gây quỹ (tối đa 30 ngày cuối), để biểu đồ ở "Số liệu" có đường.
    const last = Math.min(this.now, campaign.endDate.getTime());
    const days = Math.max(1, Math.min(30, Math.floor((last - campaign.startDate.getTime()) / DAY_MS)));
    for (let i = 0; i < days; i += 1) {
      const count = Math.floor(views / days) + (i < views % days ? 1 : 0);
      if (count === 0) continue;
      await this.manager.query(`INSERT INTO campaign_view_daily (campaign_id, view_date, views) VALUES (?, ?, ?)`, [
        campaign.id, new Date(last - i * DAY_MS).toISOString().slice(0, 10), count,
      ]);
    }
  }

  async plan(campaign: Campaign, steps: Step[]): Promise<void> {
    const milestoneRepo = this.manager.getRepository(Milestone);
    const updateRepo = this.manager.getRepository(MilestoneUpdate);
    for (const [index, step] of steps.entries()) {
      const done = step.doneDaysAgo !== undefined;
      const milestone = await milestoneRepo.save(
        milestoneRepo.create({
          campaignId: campaign.id,
          title: step.title,
          description: step.description,
          targetDate: this.at(-step.due, 0),
          budget: step.budget,
          sortOrder: index,
          isCompleted: done,
          completedAt: step.doneDaysAgo === undefined ? undefined : this.at(step.doneDaysAgo, 16),
        }),
      );
      if (!step.update) continue;
      const postedAt = this.at(step.update.daysAgo, 15);
      const update = await updateRepo.save(
        updateRepo.create({
          milestoneId: milestone.id,
          content: step.update.content,
          imageUrl: step.update.imageUrl,
          expenseAmount: step.update.expense,
          createdAt: postedAt,
          updatedAt: postedAt,
        }),
      );
      for (const [order, caption] of (step.update.receipts ?? []).entries()) {
        this.receipts += 1;
        const media = await this.manager.getRepository(MediaFile).save({
          ownerId: campaign.ownerId,
          storageKey: `${RECEIPT_PREFIX}chung-tu-${this.receipts}.svg`,
          mimeType: "image/svg+xml",
          sizeBytes: 2048,
          purpose: MediaPurpose.EXPENSE_RECEIPT,
          originalName: `${caption}.svg`,
          createdAt: postedAt,
        });
        await this.manager.getRepository(MilestoneUpdateAttachment).save({
          milestoneUpdateId: update.id,
          mediaFileId: media.id,
          // Ảnh có sẵn của frontend, ghi rõ "dữ liệu mẫu".
          url: `/images/seed/hoa-don-mau-${(order % 2) + 1}.svg`,
          caption,
          sortOrder: order,
          createdAt: postedAt,
        });
      }
    }
  }
}

/** Bước 1 và 2: dự án đang gây quỹ, mới có cam kết nên chưa thu và chưa chi đồng nào. */
async function createVegetable(w: DemoWriter, manager: EntityManager, owner: User, donors: User[]): Promise<void> {
  const campaign = await w.campaign({
    id: ID.vegetable,
    title: VEGETABLE_TITLE,
    description:
      "Giúp 100 hộ nông dân chuyển đổi sang canh tác hữu cơ: tập huấn kỹ thuật, nhà màng và kết nối đầu ra với bếp ăn trường học. " +
      "Nhóm đã làm thử với 20 hộ ở Đơn Dương và công khai toàn bộ khoản chi; lần này mở rộng sang ba xã còn lại.",
    category: "Nông nghiệp",
    location: "Lâm Đồng",
    ownerId: owner.id,
    goalAmount: 80 * M,
    startDate: w.at(20, 8),
    endDate: w.at(-35, 23),
    status: CampaignStatus.ACTIVE,
    submittedAt: w.at(23, 9),
    createdAt: w.at(25, 9),
    isFeatured: true,
    featuredAt: new Date(),
  });
  const [box, month, farmDay] = await w.rewards(campaign);
  const rows: Array<[number, number, RewardTier?, string?]> = [
    [5 * M, 19, farmDay, "Mong bà con sớm có đầu ra ổn định. Hẹn gặp mọi người ở vườn!"],
    [500_000, 18, box],
    [3 * M, 17, undefined, "Đã xem kỹ các khoản chi của đợt trước nên rất yên tâm ủng hộ."],
    [1 * M, 15, month],
    [2 * M, 14, farmDay],
    [1_500_000, 12, month, "Cả nhà mình góp một phần nhỏ, chúc dự án đủ mục tiêu."],
    [800_000, 11, month],
    [3 * M, 9],
    [2 * M, 8, farmDay],
    [1 * M, 6],
    [2_500_000, 5, undefined, "Bếp ăn trường mình cũng đang tìm nguồn rau sạch, rất mong hợp tác."],
    [500_000, 4, box],
    [1_500_000, 3, month],
    [1 * M, 2],
    [2 * M, 1, undefined, "Chúc nhóm giữ được sự minh bạch như đợt đầu."],
  ];
  await w.donations(
    campaign,
    rows.map(([amount, daysAgo, tier, message], i) => ({ user: donors[i], amount, at: w.at(daysAgo, 8 + (i * 5) % 13), tier, message })),
    () => ({ status: DonationStatus.PLEDGED }),
  );
  await w.plan(campaign, [
    {
      title: "Khảo sát và chốt nhà cung cấp", description: "Khảo sát 80 hộ ở ba xã, lấy báo giá khung nhà màng và vật tư.", due: 50, budget: 16 * M,
      update: { content: "Buổi giới thiệu kỹ thuật ở xã Ka Đơn đã có 42 hộ tham gia và đăng ký. Dự án chưa thu tiền nên chưa có khoản chi nào; hóa đơn sẽ được đăng ngay khi thanh toán.", daysAgo: 2, imageUrl: "/images/cover-farm.webp" },
    },
    { title: "Dựng nhà màng và tập huấn", description: "Dựng 40 nhà màng, mỗi xã bốn buổi tập huấn ủ phân và phòng sâu bệnh.", due: 90, budget: 40 * M },
    { title: "Thu hoạch thử và quyết toán", description: "Thu vụ đầu, giao cho bốn bếp ăn trường học và công khai quyết toán.", due: 130, budget: 24 * M },
  ]);
  const comments = manager.getRepository(CampaignComment);
  const say = (data: Partial<CampaignComment>) => comments.save(comments.create({ campaignId: campaign.id, status: CommentStatus.VISIBLE, ...data }));
  for (const [asker, daysAgo, question, answer] of [
    [16, 9, "Rau sau khi thu hoạch sẽ được bán cho đơn vị nào?", "Nhóm đã ký biên bản ghi nhớ với bốn bếp ăn trường học trong huyện, hợp đồng chính thức sẽ đăng ở mục Cập nhật."],
    [17, 5, "Nếu không đạt mục tiêu thì sao ạ?", "Bạn mới chỉ cam kết, chưa bị trừ tiền. Không đạt mục tiêu thì cam kết tự hủy và bạn không phải trả gì."],
  ] as Array<[number, number, string, string]>) {
    const saved = await say({ userId: donors[asker].id, kind: CommentKind.QUESTION, content: question, createdAt: w.at(daysAgo, 9) });
    await say({ userId: owner.id, parentId: saved.id, kind: CommentKind.COMMENT, content: answer, createdAt: w.at(daysAgo, 14) });
  }
}

/** Bước 1 và 3: đợt trước của cùng chủ dự án, đã thu, đã giải ngân và có khoản chi kèm chứng từ. */
async function createGreenhouse(w: DemoWriter, manager: EntityManager, owner: User, admin: User, donors: User[]): Promise<void> {
  const endDate = w.at(70, 23);
  const campaign = await w.campaign({
    id: ID.greenhouse,
    title: "Nhà màng trồng rau sạch cho 20 hộ Đơn Dương",
    description:
      "Đợt thí điểm của chương trình rau sạch: dựng 20 nhà màng nhỏ, tập huấn canh tác hữu cơ và giao vụ rau đầu tiên cho bếp ăn trường tiểu học trong xã.",
    category: "Nông nghiệp",
    location: "Lâm Đồng",
    ownerId: owner.id,
    goalAmount: 60 * M,
    startDate: w.at(100, 8),
    endDate,
    status: CampaignStatus.SUCCESS,
    submittedAt: w.at(103, 9),
    createdAt: w.at(105, 9),
  });
  const amounts = [8, 6, 5, 5, 5, 4, 4, 3.5, 3, 3, 3, 2.5, 2.5, 2, 2, 2, 1.5, 1, 1, 0.5];
  await w.donations(
    campaign,
    amounts.map((amount, i) => ({ user: donors[i], amount: amount * M, at: w.at(99 - i, 8 + (i * 5) % 13) })),
    (_, i) => ({
      status: DonationStatus.COMPLETED,
      paymentRequestedAt: endDate,
      completedAt: new Date(endDate.getTime() + (2 + i * 5) * HOUR_MS),
      transactionId: `${TX_PREFIX}${campaign.id.slice(-12)}-${i + 1}`,
    }),
  );
  const bank = { bankName: "Ngân hàng mẫu", bankAccountNumber: "0000000029", bankAccountName: "TRAN THI BICH" };
  await manager.getRepository(CampaignPayoutAccount).save({ campaignId: campaign.id, ...bank, updatedBy: owner.id });
  await manager.getRepository(CampaignDisbursement).save({
    campaignId: campaign.id, ...bank, amount: campaign.currentAmount, donationCount: amounts.length,
    transferReference: "DEMO-GIAI-NGAN", adminNotes: "Dữ liệu mẫu cho phần demo.", disbursedBy: admin.id, disbursedAt: w.at(62, 10),
  });
  await w.plan(campaign, [
    {
      title: "Khảo sát và đặt vật tư", description: "Chọn 20 hộ, chốt nhà cung cấp khung và màng phủ.", due: -52, budget: 12 * M, doneDaysAgo: 55,
      update: { content: "Đã khảo sát 20 hộ, lấy ba báo giá và chốt nhà cung cấp có giá tốt nhất. Khoản chi gồm tiền đặt cọc vật tư và chi phí đi lại, chứng từ đính kèm.", daysAgo: 55, imageUrl: "/images/cover-farm.webp", expense: 11_500_000, receipts: ["Hóa đơn đặt cọc vật tư", "Biên bản khảo sát"] },
    },
    {
      title: "Dựng nhà màng và tập huấn", description: "Dựng 20 nhà màng, bốn buổi tập huấn.", due: -20, budget: 30 * M, doneDaysAgo: 24,
      update: { content: "20 nhà màng đã dựng xong và nghiệm thu với từng hộ. Nhóm đã thanh toán phần còn lại cho nhà cung cấp theo hóa đơn đính kèm.", daysAgo: 24, imageUrl: "/images/cover-vegetable.webp", expense: 28_900_000, receipts: ["Hóa đơn khung và màng phủ", "Biên bản nghiệm thu"] },
    },
    {
      title: "Thu hoạch thử và quyết toán", description: "Thu vụ đầu và công khai quyết toán.", due: 25, budget: 18 * M,
      update: { content: "Vụ rau đầu tiên đã giao 320 kg cho bếp ăn trường tiểu học trong xã. Khoản chi đợt này là hạt giống, phân ủ và vận chuyển.", daysAgo: 6, imageUrl: "/images/cover-meal.webp", expense: 6_200_000, receipts: ["Hóa đơn hạt giống và vận chuyển", "Biên bản giao rau"] },
    },
  ]);
}

/** Bước 2: dự án vừa đạt mục tiêu; user1 còn một khoản nhỏ chờ thanh toán để mở mã QR SePay. */
async function createBookshelf(w: DemoWriter, manager: EntityManager, owner: User, user1: User, donors: User[], now: number, slot: number): Promise<void> {
  const endDate = new Date(now - 3 * HOUR_MS);
  const campaign = await w.campaign({
    id: bookshelfId(slot),
    title: "Tủ sách lớp học cho điểm trường Lũng Chinh",
    description: "Mỗi lớp một tủ sách nhỏ gồm 60 đầu sách thiếu nhi, cho năm lớp ở điểm trường Lũng Chinh. Giáo viên phụ trách cho mượn và thay sách mỗi học kỳ.",
    category: "Giáo dục",
    location: "Tuyên Quang",
    ownerId: owner.id,
    goalAmount: 15 * M,
    startDate: w.at(25, 8),
    endDate,
    status: CampaignStatus.SUCCESS,
    submittedAt: w.at(28, 9),
    createdAt: w.at(30, 9),
  });
  const amounts = [3, 2.5, 2, 2, 1.5, 1.5, 1, 1, 0.8, 0.5];
  const requestedAt = new Date(endDate.getTime() + 2 * MINUTE_MS);
  const payable = 50_000;
  await w.donations(
    campaign,
    [
      ...amounts.map((amount, i) => ({ user: donors[23 - i], amount: amount * M, at: w.at(24 - 2 * i, 9 + i) })),
      { user: user1, amount: payable, at: w.at(3, 20), id: payDonationId(slot) },
    ],
    (_, i) =>
      i < 6
        ? {
            status: DonationStatus.COMPLETED,
            paymentRequestedAt: requestedAt,
            completedAt: new Date(requestedAt.getTime() + (i + 1) * 20 * MINUTE_MS),
            transactionId: `${TX_PREFIX}${campaign.id.slice(-12)}-${i + 1}`,
          }
        : { status: DonationStatus.AWAITING_PAYMENT, paymentRequestedAt: requestedAt },
  );
  await w.plan(campaign, [
    { title: "Mua sách và đóng tủ", description: "Đặt 300 đầu sách, đóng năm tủ gỗ.", due: 20, budget: 11 * M },
    { title: "Bàn giao và quyết toán", description: "Giao tủ sách cho năm lớp và công khai quyết toán.", due: 45, budget: 4 * M },
  ]);
  // Đúng nội dung hệ thống gửi khi dự án đạt mục tiêu (donations.service).
  const deadline = new Date(requestedAt.getTime() + PAYMENT_WINDOW_DAYS * DAY_MS);
  const notifications = manager.getRepository(Notification);
  await notifications.save(
    notifications.create({
      userId: user1.id,
      type: NotificationType.SYSTEM,
      title: "Dự án đã đạt mục tiêu — mời bạn thanh toán",
      message: `Chiến dịch "${campaign.title}" đã đạt mục tiêu! Vui lòng thanh toán khoản cam kết ${money(payable)} bằng QR SePay trước ${vnDate(deadline)}. Quá hạn, cam kết sẽ tự hủy.`,
      link: `/du-an/${campaign.id}/ung-ho?donation=${payDonationId(slot)}`,
      relatedId: payDonationId(slot),
      createdAt: requestedAt,
      updatedAt: requestedAt,
    }),
  );
}

/**
 * Bước 4: hồ sơ chờ duyệt. Người tạo có tài khoản mới một ngày nên hệ thống đề xuất "admin xem xét", và hồ sơ
 * không bị tự duyệt mất khi chế độ tự duyệt rủi ro thấp đang bật.
 */
async function createPending(w: DemoWriter, manager: EntityManager): Promise<void> {
  const users = manager.getRepository(User);
  const email = `chuduan@${DONOR_DOMAIN}`;
  const owner =
    (await users.findOneBy({ email })) ??
    (await users.save(
      users.create({
        name: "Vàng Thị Mai", email, passwordHash: await bcrypt.hash(randomBytes(24).toString("hex"), 10), role: UserRole.USER,
        emailVerified: true, phone: "0900 000 029", bio: "Tổ trưởng tổ may xã Pả Vi", legalName: "Vàng Thị Mai", createdAt: w.at(1, 8),
      }),
    ));
  await manager.query(`UPDATE users SET created_at = ?, creator_verified_at = ? WHERE id = ?`, [w.at(1, 8), w.at(1, 9), owner.id]);
  const campaign = await w.campaign({
    id: ID.pending,
    title: "Lớp học nghề may cho phụ nữ vùng cao Mèo Vạc",
    description:
      "Mở hai lớp học nghề may miễn phí, mỗi lớp 15 chị em, kéo dài ba tháng tại nhà văn hóa xã Pả Vi. Học viên được học may cơ bản, may trang phục thổ cẩm " +
      "và cách nhận đơn hàng nhỏ. Tiền gây quỹ dùng để mua 10 máy may, vải và chỉ thực hành, trả thù lao cho hai giáo viên và hỗ trợ tiền ăn trưa. " +
      "Sau khóa học, máy may được giao cho tổ may của xã quản lý để chị em tiếp tục nhận việc. Mọi khoản chi đều được chụp hóa đơn và đăng công khai theo từng mốc.",
    category: "Giáo dục",
    location: "Tuyên Quang",
    ownerId: owner.id,
    goalAmount: 45 * M,
    startDate: new Date(),
    endDate: w.at(-40, 23),
    status: CampaignStatus.PENDING,
    submittedAt: w.at(0, 8),
    createdAt: w.at(1, 9),
  });
  await w.plan(campaign, [
    { title: "Mua máy và chuẩn bị lớp", description: "Mua 10 máy may, vải và chỉ thực hành.", due: 55, budget: 24 * M },
    { title: "Tổ chức hai lớp học", description: "Hai lớp, mỗi lớp 15 học viên trong ba tháng.", due: 145, budget: 17 * M },
    { title: "Bàn giao máy và quyết toán", description: "Giao máy cho tổ may và công khai quyết toán.", due: 160, budget: 4 * M },
  ]);
}

type DraftSeed = {
  id: string;
  title: string;
  category: string;
  location: string;
  goal: number;
  /** Tên tệp trong `demo-images/`. */
  image: string;
  summary: string;
  story: string[];
  budget: string[];
  risks: string;
  steps: Step[];
  tiers: TierSeed[];
};

const DRAFTS: DraftSeed[] = [
  {
    id: ID.draftSwim,
    title: "Bể bơi lắp ghép dạy bơi cho trẻ em Tam Nông",
    category: "Trẻ em",
    location: "Đồng Tháp",
    goal: 60 * M,
    image: "be-boi-lap-ghep.webp",
    summary: "Lắp một bể bơi lắp ghép tại trường tiểu học và mở lớp dạy bơi miễn phí cho 200 em vùng sông nước.",
    story: [
      "Ở Tam Nông, nhiều em phải đi học bằng xuồng vào mùa nước nổi nhưng chưa biết bơi. Trường không có bể bơi, còn hồ bơi gần nhất cách hơn 20 km.",
      "Bể lắp ghép đặt ngay trong sân trường, dùng được nhiều năm và tháo ra cất khi cần. Hai giáo viên thể dục của trường đã có chứng chỉ dạy bơi sẽ đứng lớp vào cuối tuần.",
    ],
    budget: ["Bể lắp ghép, máy lọc và mái che: 42 triệu đồng.", "Phao, áo phao và dụng cụ cứu hộ: 8 triệu đồng.", "Hóa chất xử lý nước và hỗ trợ giáo viên trong ba tháng: 10 triệu đồng."],
    risks: "Giá bể có thể tăng trước khi mua; nhóm đã xin báo giá của hai nhà cung cấp. Mỗi buổi học có ít nhất hai người lớn trực cạnh bể, buổi nào mưa lớn thì dời sang tuần sau.",
    steps: [
      { title: "Mua và lắp bể", description: "Bể lắp xong tại sân trường, có biên bản nghiệm thu và hóa đơn.", due: 60, budget: 42 * M },
      { title: "Mua dụng cụ an toàn", description: "Đủ phao, áo phao và sào cứu hộ cho một lớp 20 em.", due: 70, budget: 8 * M },
      { title: "Dạy bơi và báo cáo kết quả", description: "200 em hoàn thành khóa học, công khai danh sách lớp và khoản chi.", due: 160, budget: 10 * M },
    ],
    tiers: [
      { title: "Thư cảm ơn", description: "Thư cảm ơn kèm tranh vẽ của các em trong lớp bơi.", minAmount: 100_000, requiresShipping: false, items: [{ name: "Thư cảm ơn điện tử", quantity: 1 }], deliveryAfterEndDays: 60 },
      { title: "Bộ kính và mũ bơi cho một em", description: "Tặng một em kính và mũ bơi, bạn nhận ảnh lớp học.", minAmount: 300_000, quantityLimit: 200, requiresShipping: false, items: [{ name: "Ảnh lớp học", quantity: 1 }], deliveryAfterEndDays: 90 },
    ],
  },
  {
    id: ID.draftComputer,
    title: "Phòng máy tính cho trường trung học cơ sở Ba Tơ",
    category: "Giáo dục",
    location: "Quảng Ngãi",
    goal: 90 * M,
    image: "phong-may-tinh.webp",
    summary: "Trang bị 15 máy tính và mạng nội bộ để học sinh được thực hành môn Tin học ngay tại trường.",
    story: [
      "Trường có hơn 300 học sinh nhưng chỉ còn bốn máy tính chạy được. Giờ Tin học, các em chủ yếu xem thầy cô làm mẫu trên màn hình rồi chép vào vở.",
      "Dự án mua máy đã qua sử dụng còn bảo hành để được nhiều máy hơn với cùng số tiền. Nhà trường dành sẵn một phòng, giáo viên Tin học quản lý và mở phòng thêm hai buổi chiều mỗi tuần.",
    ],
    budget: ["15 bộ máy tính còn bảo hành: 67 triệu đồng.", "Bàn, ổ điện và dây mạng: 15 triệu đồng.", "Phần mềm học tập, bảo trì trong một năm: 8 triệu đồng."],
    risks: "Máy đã qua sử dụng có thể hỏng; nhóm chỉ mua máy bảo hành từ 12 tháng và giữ hai máy dự phòng. Điện yếu vào giờ cao điểm thì chia lớp thành hai ca.",
    steps: [
      { title: "Sửa phòng và kéo điện, mạng", description: "Phòng đủ 15 chỗ ngồi, có biên bản kiểm tra an toàn điện.", due: 58, budget: 15 * M },
      { title: "Mua và lắp máy", description: "15 máy chạy ổn định, công khai hóa đơn và phiếu bảo hành.", due: 75, budget: 67 * M },
      { title: "Bàn giao và tập huấn", description: "Giáo viên được hướng dẫn quản lý phòng máy, trường ký nhận bàn giao.", due: 90, budget: 8 * M },
    ],
    tiers: [
      { title: "Thư cảm ơn của lớp", description: "Thư cảm ơn do học sinh đánh máy trong giờ thực hành.", minAmount: 100_000, requiresShipping: false, items: [{ name: "Thư cảm ơn điện tử", quantity: 1 }], deliveryAfterEndDays: 75 },
      { title: "Ghi tên tại phòng máy", description: "Tên của bạn được ghi trên bảng tri ân đặt trong phòng máy.", minAmount: 1_000_000, quantityLimit: 50, requiresShipping: false, items: [{ name: "Dòng tên trên bảng tri ân", quantity: 1 }], deliveryAfterEndDays: 90 },
    ],
  },
  {
    id: ID.draftCoffee,
    title: "Nhà phơi cà phê dùng chung cho 25 hộ Cư M'gar",
    category: "Nông nghiệp",
    location: "Đắk Lắk",
    goal: 75 * M,
    image: "vuon-ca-phe.webp",
    summary: "Dựng nhà phơi có mái che để 25 hộ trồng cà phê không bị mốc hạt vào những đợt mưa trái mùa.",
    story: [
      "Mỗi vụ, bà con phơi cà phê trên sân đất hoặc ven đường. Gặp mưa trái mùa, hạt bị mốc và chỉ bán được với giá thấp hơn hẳn.",
      "Nhà phơi có mái trong suốt, giàn phơi nhiều tầng và quạt thông gió. Các hộ chia lịch dùng chung, tổ hợp tác cử người trông coi và ghi sổ.",
    ],
    budget: ["Khung nhà, mái và nền: 48 triệu đồng.", "Giàn phơi, quạt và máy đo độ ẩm: 21 triệu đồng.", "Tập huấn cho các hộ và dự phòng: 6 triệu đồng."],
    risks: "Mưa kéo dài có thể làm chậm thi công; nhóm dựng khung trước khi vào vụ. Nếu nhiều hộ cùng cần phơi, tổ hợp tác ưu tiên theo lịch đã đăng ký.",
    steps: [
      { title: "Dựng khung và lợp mái", description: "Nhà phơi 120 m² hoàn thành, có ảnh và biên bản nghiệm thu.", due: 65, budget: 48 * M },
      { title: "Lắp giàn phơi và quạt", description: "Giàn phơi ba tầng và quạt chạy thử đạt yêu cầu.", due: 80, budget: 21 * M },
      { title: "Tập huấn và bàn giao", description: "25 hộ nắm lịch dùng chung, tổ hợp tác nhận bàn giao.", due: 95, budget: 6 * M },
    ],
    tiers: [
      { title: "Gói cà phê rang xay 250 g", description: "Cà phê của các hộ trong tổ, rang sau vụ đầu dùng nhà phơi.", minAmount: 200_000, quantityLimit: 150, requiresShipping: true, items: [{ name: "Gói cà phê 250 g", quantity: 1 }], deliveryAfterEndDays: 120 },
      { title: "Hộp quà hai gói cà phê", description: "Hai gói cà phê và thư cảm ơn viết tay của tổ hợp tác.", minAmount: 400_000, quantityLimit: 80, requiresShipping: true, items: [{ name: "Gói cà phê 250 g", quantity: 2 }, { name: "Thư cảm ơn viết tay", quantity: 1 }], deliveryAfterEndDays: 120 },
    ],
  },
];

/**
 * Bước 3 làm nhanh: ba bản nháp của chủ dự án đã điền đủ tám bước, mở bằng nút "Sửa" ở Trang quản lý rồi gửi duyệt.
 * Tài khoản nhận tiền đã lưu sẵn nên không phải chờ mã gửi qua email.
 */
async function createDrafts(w: DemoWriter, manager: EntityManager, owner: User): Promise<void> {
  const storage = createStorageGateway();
  const bankAccountName = (owner.legalName ?? owner.name).normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toUpperCase();
  for (const draft of DRAFTS) {
    const image = await readFile(join(__dirname, "demo-images", draft.image));
    const key = draftImageKey(draft.id);
    if ((await storage.size(key)) === null) await storage.put(key, image, "image/webp");
    await manager.getRepository(MediaFile).save({
      ownerId: owner.id, storageKey: key, mimeType: "image/webp", sizeBytes: image.length, purpose: MediaPurpose.CAMPAIGN_IMAGE, originalName: draft.image,
    });
    // Cùng cách ghép với trình tạo dự án, để mở lại thì từng phần về đúng ô.
    const list = (items: string[]) => `<ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul>`;
    const campaign = await w.campaign({
      id: draft.id,
      title: draft.title,
      description: [
        `<p>${draft.summary}</p>`,
        draft.story.map((paragraph) => `<p>${paragraph}</p>`).join(""),
        `<h3>Kế hoạch sử dụng vốn</h3>${list(draft.budget)}`,
        `<h3>Rủi ro và phương án ứng phó</h3><p>${draft.risks}</p>`,
      ].join("\n"),
      category: draft.category,
      location: draft.location,
      imageUrl: `/api/v1/media/${key}`,
      ownerId: owner.id,
      goalAmount: draft.goal,
      startDate: new Date(),
      // Trong khoảng thời hạn mà thẻ "Gợi ý thời hạn từ AI" đề xuất.
      endDate: w.at(-40, 23),
      status: CampaignStatus.DRAFT,
      createdAt: w.at(1, 14),
    });
    await w.plan(campaign, draft.steps);
    await w.rewards(campaign, draft.tiers);
    await manager.getRepository(CampaignPayoutAccount).save({
      campaignId: campaign.id, bankName: "Ngân hàng mẫu", bankAccountNumber: "0000000031", bankAccountName, updatedBy: owner.id,
    });
  }
}

/** Bước 4: nhật ký đăng nhập sai của một IP; job phát hiện (2 phút/lần) tự tạo cảnh báo "Dò mật khẩu" từ đây. */
async function createAttack(manager: EntityManager, now: number): Promise<void> {
  for (let i = 0; i < ATTACK_ATTEMPTS; i += 1) {
    const at = new Date(now - (ATTACK_ATTEMPTS - i) * ATTACK_GAP_MS);
    await manager.query(
      `INSERT INTO audit_logs (id, action, entity, new_values, ip_address, created_at, updated_at) VALUES (?, 'auth.login.failed', 'user', ?, ?, ?, ?)`,
      [randomUUID(), JSON.stringify({ reason: "unknown-email" }), ATTACKER_IP, at, at],
    );
  }
}

async function create(ds: DataSource): Promise<void> {
  const { admin, owner2, creator, user1 } = await loadAccounts(ds);
  const now = Date.now();
  // Một giao dịch: lỗi giữa chừng thì dữ liệu demo cũ còn nguyên.
  await ds.transaction(async (manager) => {
    const slot = await clearDemo(manager);
    await deleteCampaigns(manager, await sampleDuplicates(manager, owner2.id));
    const w = new DemoWriter(manager, now);
    const donors = await w.donors();
    await createVegetable(w, manager, owner2, donors);
    await createGreenhouse(w, manager, owner2, admin, donors);
    await createBookshelf(w, manager, creator, user1, donors, now, slot);
    await createPending(w, manager);
    await createDrafts(w, manager, creator);
  });
  // Cam kết dồn vào giờ vừa qua: hệ thống quét nhanh (10 phút/lần) các dự án nhận cam kết dồn dập.
  await cleanRiskTest(ds, true);
  await seedRiskTest(ds, true, 55 * MINUTE_MS);
  // Ghi sau cùng, sát giờ nhất: job chỉ xét 15 phút gần đây.
  await createAttack(ds.manager, Date.now());
}

// -------------------------------------------------------------------------------------------------- Kiểm tra

type Check = { step: string; ok: boolean; text: string };

const kitchenAlert = (ds: DataSource) =>
  ds.getRepository(RiskAlert)
    .createQueryBuilder("a")
    .innerJoin(Campaign, "c", "c.id = a.entityId")
    .innerJoin(User, "u", "u.id = c.ownerId")
    .where("u.email = :email AND a.status = :status", { email: KITCHEN_OWNER, status: RiskAlertStatus.OPEN })
    .getOne();

const attackAlert = (ds: DataSource) => ds.getRepository(NetworkAlert).findOneBy({ sourceIp: ATTACKER_IP, status: NetworkAlertStatus.OPEN });

async function check(ds: DataSource): Promise<Check[]> {
  const accounts = await loadAccounts(ds);
  const now = new Date();
  const campaigns = new Map((await ds.getRepository(Campaign).findBy({ id: In(Object.values(ID)) })).map((c) => [c.id, c]));
  const results: Check[] = [];
  const add = (step: string, ok: boolean, good: string, bad: string) => results.push({ step, ok, text: ok ? good : bad });

  for (const [name, user] of [["user1", accounts.user1], ["owner2", accounts.owner2], ["admin", accounts.admin]] as const) {
    const full = await ds.getRepository(User).createQueryBuilder("u").addSelect("u.passwordHash").where("u.id = :id", { id: user.id }).getOneOrFail();
    const passwordOk = await bcrypt.compare(PASSWORD, full.passwordHash ?? "");
    add("Đăng nhập", passwordOk && full.status === UserStatus.ACTIVE, `${full.email} / ${PASSWORD}`,
      full.status === UserStatus.ACTIVE ? `${full.email} đã đổi mật khẩu, không còn là ${PASSWORD}: dùng mật khẩu mới` : `${name} đang bị khóa: mở khóa ở trang Người dùng`);
  }

  // Chủ dự án bước 3 có thể là tài khoản thật với mật khẩu riêng: chỉ kiểm tra có tạo được dự án hay không.
  const { creator } = accounts;
  add("Đăng nhập", creator.status === UserStatus.ACTIVE && creator.role === UserRole.USER && Boolean(creator.creatorVerifiedAt), `${creator.email} là chủ dự án bước 3 (owner3 dùng ${PASSWORD}; tài khoản khác dùng mật khẩu riêng)`,
    `${creator.email} chưa tạo được dự án: cần đang hoạt động, vai trò người dùng và đã xác minh người tạo`);

  const vegetable = campaigns.get(ID.vegetable);
  const daysLeft = vegetable ? Math.floor((vegetable.endDate.getTime() - now.getTime()) / DAY_MS) : 0;
  add("Bước 1", vegetable?.status === CampaignStatus.ACTIVE && daysLeft >= 1,
    `"${VEGETABLE_TITLE}" đang gây quỹ, ${money(Number(vegetable?.currentAmount ?? 0))}, còn ${daysLeft} ngày`, "Dự án rau sạch không còn gây quỹ");

  const spent = Number((await ds.query(
    `SELECT COALESCE(SUM(u.expense_amount), 0) AS total FROM milestone_updates u JOIN milestones m ON m.id = u.milestone_id WHERE m.campaign_id = ?`, [ID.greenhouse],
  ))[0].total);
  const collected = Number((await ds.getRepository(Donation).sum("amount", { campaignId: ID.greenhouse, status: DonationStatus.COMPLETED })) ?? 0);
  add("Bước 1, 3", spent > 0 && spent <= collected, `"Nhà màng trồng rau sạch…" đã thu ${money(collected)}, đã chi ${money(spent)} kèm chứng từ`, "Chưa có dự án đã chi kèm chứng từ");

  const donations = ds.getRepository(Donation);
  const standing = await computePledgeStanding(donations, accounts.user1, now);
  const pledged = await donations.countBy({ campaignId: ID.vegetable, userId: accounts.user1.id, status: DonationStatus.PLEDGED });
  add("Bước 2", standing.canPledge && pledged === 0, `user1 cam kết được (đang mở ${standing.openCampaigns}/${standing.maxOpenCampaigns} dự án)`,
    pledged > 0 ? "user1 đã cam kết cho dự án rau sạch ở lần tập trước" : `user1 đang mở ${standing.openCampaigns}/${standing.maxOpenCampaigns} dự án: rút bớt cam kết khác ở Trang của tôi`);

  const payable = await donations.findOneBy({ id: Like(`${ID_PREFIX}%0a1`), status: DonationStatus.AWAITING_PAYMENT });
  const deadline = new Date((payable?.paymentRequestedAt?.getTime() ?? 0) + PAYMENT_WINDOW_DAYS * DAY_MS);
  add("Bước 2", payable !== null && deadline > now, `user1 có khoản ${money(Number(payable?.amount ?? 0))} chờ thanh toán tới ${vnDate(deadline)}`, "Không còn khoản chờ thanh toán của user1");

  const drafts = DRAFT_IDS.map((id) => campaigns.get(id)).filter((c) => c?.status === CampaignStatus.DRAFT && c.endDate.getTime() > now.getTime() + 8 * DAY_MS);
  add("Bước 3", drafts.length === DRAFT_IDS.length, `${creator.email} có ${drafts.length} bản nháp điền đủ, mở Trang quản lý → Sửa: ${drafts.map((c) => `"${c?.title}"`).join(", ")}`,
    `${creator.email} chỉ còn ${drafts.length}/${DRAFT_IDS.length} bản nháp (đã gửi duyệt ở lần tập trước hoặc sắp quá hạn)`);

  add("Bước 4", campaigns.get(ID.pending)?.status === CampaignStatus.PENDING, `Hồ sơ "${campaigns.get(ID.pending)?.title}" đang chờ duyệt`, "Hồ sơ demo đã được xử lý");
  const risk = await kitchenAlert(ds);
  add("Bước 4", risk !== null, `Cảnh báo "Bếp cơm 0 đồng" đang mở, mức ${risk?.level === "high" ? "Cao" : "Vừa"}, điểm ${risk?.score}`,
    'Chưa có cảnh báo "Bếp cơm 0 đồng": bấm "Quét lại" ở trang Cảnh báo rủi ro, hoặc chờ tối đa 10 phút sau khi tạo');
  const network = await attackAlert(ds);
  add("Bước 4", network !== null, `Cảnh báo dò mật khẩu từ ${ATTACKER_IP} đang mở (${network?.evidence.events} lần thử)`, "Chưa có cảnh báo dò mật khẩu: hệ thống phải đang chạy, tối đa 2 phút sau khi tạo");
  return results;
}

function print(results: Check[]): boolean {
  console.log("");
  for (const { step, ok, text } of results) console.log(`${ok ? " ĐẠT " : " CHƯA"}  ${step.padEnd(10)} ${text}`);
  const ready = results.every((result) => result.ok);
  console.log(ready ? "\nSẵn sàng demo." : "\nCòn mục CHƯA đạt ở trên.");
  return ready;
}

async function waitForAlerts(ds: DataSource): Promise<void> {
  console.log("[demo] Đã tạo dữ liệu. Đang chờ hệ thống tự phát hiện hai cảnh báo (dò mật khẩu ~2 phút, gian lận tối đa 10 phút).");
  console.log('[demo] Muốn có ngay: đăng nhập admin, vào Cảnh báo rủi ro, bấm "Quét lại". Có thể đóng cửa sổ này, dữ liệu vẫn giữ.');
  const until = Date.now() + 12 * MINUTE_MS;
  while (Date.now() < until) {
    const [risk, network] = await Promise.all([kitchenAlert(ds), attackAlert(ds)]);
    if (risk && network) return;
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
}

async function main(): Promise<void> {
  const has = (flag: string) => process.argv.includes(flag);
  const ds = await createSeedDataSource().initialize();
  try {
    if (has("--xoa")) {
      await ds.transaction((manager) => clearDemo(manager));
      await cleanRiskTest(ds, true);
      await ds.query(`DELETE FROM users WHERE email LIKE ? AND id NOT IN (SELECT user_id FROM donations)`, [`%@${DONOR_DOMAIN}`]);
      console.log("[demo] Đã xóa dữ liệu demo.");
      return;
    }
    if (!has("--kiem-tra")) {
      await create(ds);
      if (has("--khong-cho")) {
        console.log("[demo] Đã tạo dữ liệu. Hai cảnh báo của bước 4 tự hiện sau tối đa 10 phút; kiểm tra bằng: npm run seed:demo -- --kiem-tra");
        return;
      }
      await waitForAlerts(ds);
    }
    if (!print(await check(ds))) process.exitCode = 1;
  } finally {
    await ds.destroy();
  }
}

main().catch((error: unknown) => {
  console.error(`[demo] Lỗi: ${(error as Error).message}`);
  process.exit(1);
});
