import * as bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { DataSource } from "typeorm";

import { createSeedDataSource } from "./seed-data-source";
import { CampaignPayoutAccount } from "../src/modules/campaigns/entities/campaign-payout-account.entity";
import { Campaign, CampaignStatus } from "../src/modules/campaigns/entities/campaign.entity";
import { Donation, DonationStatus } from "../src/modules/donations/entities/donation.entity";
import { UserBankAccount } from "../src/modules/users/entities/user-bank-account.entity";
import { User, UserRole, UserStatus } from "../src/modules/users/entities/user.entity";

/**
 * Dữ liệu để test nhanh chức năng cảnh báo rủi ro: mỗi chiến dịch "[RISK TEST] …" kích hoạt đúng một nhóm
 * luật, các chiến dịch khác giữ sạch (chủ dự án và người ủng hộ "cũ" tạo từ lâu, ủng hộ rải nhiều ngày,
 * mỗi người ủng hộ nhiều dự án) để cảnh báo không lẫn lý do.
 *
 *   npm run seed:risk-test            tạo (chạy lại sẽ xóa bản cũ rồi tạo lại)
 *   npm run seed:risk-test -- --clean xóa toàn bộ dữ liệu test
 *   npm run seed:risk-test -- --tong-hop chỉ tạo 2 kịch bản tổng hợp mang tên thường (mức Cao và mức Vừa)
 *
 * Sau khi tạo: Admin → Cảnh báo rủi ro → "Quét lại". Mật khẩu mọi tài khoản test: Test@123.
 */

const PREFIX = "[RISK TEST]";
const EMAIL_DOMAIN = "risk-test.local";
const PASSWORD = "Test@123";
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

const email = (name: string) => `${name}@${EMAIL_DOMAIN}`;

/** Tài khoản chỉ thuộc hai kịch bản tổng hợp (11 và 12); `donor-*` dùng chung với các kịch bản khác. */
const COMPOSITE_USERS = `email REGEXP '^(owner-c|owner-d|kitchen-[0-9]+|roof-relative)@'`;

/** `compositeOnly`: chỉ xóa hai kịch bản tổng hợp, giữ nguyên các kịch bản "[RISK TEST] …". */
export async function clean(ds: DataSource, compositeOnly = false): Promise<void> {
  const inScope = compositeOnly ? `email LIKE ? AND ${COMPOSITE_USERS}` : `email LIKE ?`;
  const users: Array<{ id: string }> = await ds.query(`SELECT id FROM users WHERE ${inScope}`, [`%@${EMAIL_DOMAIN}`]);
  // Kịch bản tổng hợp mang tên thường (không có tiền tố) nên nhận ra theo chủ dự án test.
  const campaigns: Array<{ id: string }> = await ds.query(
    `SELECT id FROM campaigns WHERE ${compositeOnly ? "" : "title LIKE ? OR "}owner_id IN (SELECT id FROM users WHERE ${inScope})`,
    [...(compositeOnly ? [] : [`${PREFIX}%`]), `%@${EMAIL_DOMAIN}`],
  );
  const userIds = users.map((u) => u.id);
  const campaignIds = campaigns.map((c) => c.id);
  const ids = [...userIds, ...campaignIds];
  if (ids.length === 0) {
    console.log("[risk-test] Không có dữ liệu test để xóa.");
    return;
  }
  const run = async (sql: string, params: unknown[]) => {
    try {
      await ds.query(sql, params);
    } catch (error) {
      console.warn(`[risk-test] Bỏ qua: ${(error as Error).message.split("\n")[0]}`);
    }
  };
  const none = ["-"];
  await run(`DELETE FROM risk_alerts WHERE entity_id IN (?)`, [ids]);
  await run(`DELETE FROM donations WHERE campaign_id IN (?) OR user_id IN (?)`, [campaignIds.length ? campaignIds : none, userIds.length ? userIds : none]);
  await run(`DELETE FROM campaign_risk_scans WHERE campaign_id IN (?)`, [campaignIds.length ? campaignIds : none]);
  // Dữ liệu phát sinh khi có người mở xem dự án test: khóa ngoại chặn xóa nếu không dọn trước.
  for (const table of ["behavior_events", "campaign_payout_accounts"]) {
    await run(`DELETE FROM ${table} WHERE campaign_id IN (?)`, [campaignIds.length ? campaignIds : none]);
  }
  for (const table of ["behavior_events", "notifications"]) {
    await run(`DELETE FROM ${table} WHERE user_id IN (?)`, [userIds.length ? userIds : none]);
  }
  await run(`DELETE FROM campaigns WHERE id IN (?)`, [campaignIds.length ? campaignIds : none]);
  await run(`DELETE FROM audit_logs WHERE user_id IN (?) OR entity_id IN (?)`, [userIds.length ? userIds : none, ids]);
  await run(`DELETE FROM user_bank_accounts WHERE user_id IN (?)`, [userIds.length ? userIds : none]);
  await run(`DELETE FROM users WHERE id IN (?)`, [userIds.length ? userIds : none]);
  console.log(`[risk-test] Đã xóa ${campaignIds.length} chiến dịch, ${userIds.length} tài khoản test.`);
}

/** `kitchenBurstAgoMs`: tám tài khoản mới của "Bếp cơm 0 đồng" bắt đầu cam kết dồn dập cách đây bao lâu. */
export async function seed(ds: DataSource, compositeOnly: boolean, kitchenBurstAgoMs = 25 * HOUR_MS): Promise<void> {
  const userRepo = ds.getRepository(User);
  const campaignRepo = ds.getRepository(Campaign);
  const donationRepo = ds.getRepository(Donation);
  const bankRepo = ds.getRepository(UserBankAccount);
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const now = Date.now();

  const makeUser = async (name: string, key: string, createdAt: Date): Promise<User> => {
    const user = await userRepo.save(
      userRepo.create({
        name,
        email: email(key),
        passwordHash,
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        emailVerified: true,
      }),
    );
    // created_at do DB đặt: ghi đè để có tài khoản "cũ" (không dính luật tài khoản mới).
    await ds.query(`UPDATE users SET created_at = ? WHERE id = ?`, [createdAt, user.id]);
    return { ...user, createdAt } as User;
  };

  const makeCampaign = async (owner: User, title: string, goal: number): Promise<Campaign> =>
    campaignRepo.save(
      campaignRepo.create({
        title: `${PREFIX} ${title}`,
        description: `Chiến dịch tạo bởi scripts/seed-risk-test.ts để test cảnh báo rủi ro: ${title}.`,
        category: "Giáo dục",
        ownerId: owner.id,
        goalAmount: goal,
        currentAmount: 0,
        startDate: new Date(now - 10 * DAY_MS),
        endDate: new Date(now + 20 * DAY_MS),
        status: CampaignStatus.ACTIVE,
        backerCount: 0,
      }),
    );

  const donate = async (campaign: Campaign, user: User, amount: number, status: DonationStatus, at: Date) => {
    const donation = await donationRepo.save(
      donationRepo.create({
        campaignId: campaign.id,
        userId: user.id,
        amount,
        status,
        paymentMethod: "risk-test",
        idempotencyKey: `risk-test-${randomUUID()}`,
        pledgedAt: status === DonationStatus.PLEDGED ? at : null,
        completedAt: status === DonationStatus.COMPLETED ? at : null,
      } as Partial<Donation>),
    );
    await ds.query(`UPDATE donations SET created_at = ?, updated_at = ? WHERE id = ?`, [at, at, donation.id]);
  };

  /** Cập nhật tiến độ chiến dịch theo các khoản được tính (như backend: đếm lượt ủng hộ, không đếm số người). */
  const syncTotals = async (campaign: Campaign) => {
    await ds.query(
      `UPDATE campaigns c SET
         current_amount = (SELECT COALESCE(SUM(amount), 0) FROM donations WHERE campaign_id = c.id AND status IN ('completed','pledged','charge_failed','awaiting_payment')),
         backer_count = (SELECT COUNT(*) FROM donations WHERE campaign_id = c.id AND status IN ('completed','pledged','charge_failed','awaiting_payment'))
       WHERE c.id = ?`,
      [campaign.id],
    );
  };

  const login = async (user: User, ip: string, at: Date) =>
    ds.query(
      `INSERT INTO audit_logs (id, user_id, action, entity, entity_id, ip_address, created_at, updated_at)
       VALUES (?, ?, 'auth.login', 'user', ?, ?, ?, ?)`,
      [randomUUID(), user.id, user.id, ip, at, at],
    );

  const old = new Date(now - 400 * DAY_MS);
  // 10 người ủng hộ "cũ", dùng chung cho các kịch bản cần lịch sử bình thường.
  const pool: User[] = [];
  for (let i = 1; i <= 10; i += 1) {
    // Đã có sẵn khi chỉ tạo lại kịch bản tổng hợp bên cạnh các kịch bản khác.
    const existing = await userRepo.findOneBy({ email: email(`donor-${i}`) });
    pool.push(existing ?? (await makeUser(`Người ủng hộ cũ ${i}`, `donor-${i}`, new Date(now - 200 * DAY_MS))));
  }

  // Kịch bản 1–10 ("[RISK TEST] …", mỗi kịch bản một luật); `--tong-hop` bỏ qua để chỉ tạo kịch bản tổng hợp.
  const ruleScenarios: Campaign[] = [];
  if (!compositeOnly) {
  const ownerA = await makeUser("Chủ dự án Test A", "owner-a", old);
  const ownerB = await makeUser("Chủ dự án Test B", "owner-b", old);

  // 1. Một tài khoản ủng hộ 6 lần trong 1 giờ (đơn chờ thanh toán).
  const rapid = await makeCampaign(ownerA, "Ủng hộ dồn dập từ một tài khoản", 50_000_000);
  for (let i = 0; i < 6; i += 1) await donate(rapid, pool[0], 100_000, DonationStatus.PENDING, new Date(now - (50 - i * 8) * 60_000));

  // 2. 5 tài khoản mới tạo, chỉ cam kết cho dự án này, trong vòng 30 phút.
  const clone = await makeCampaign(ownerA, "Tài khoản clone cam kết", 50_000_000);
  for (let i = 1; i <= 5; i += 1) {
    const pledgeAt = new Date(now - (30 - i * 5) * 60_000);
    const fresh = await makeUser(`Tài khoản mới ${i}`, `clone-${i}`, new Date(pledgeAt.getTime() - HOUR_MS));
    await donate(clone, fresh, 2_000_000, DonationStatus.PLEDGED, pledgeAt);
  }

  // 3. Số tiền bất thường: 8 khoản 50.000 ₫ và 1 khoản 5.000.000 ₫ đã thanh toán, rải nhiều ngày.
  const amount = await makeCampaign(ownerA, "Số tiền bất thường", 50_000_000);
  for (let i = 0; i < 8; i += 1) await donate(amount, pool[i], 50_000, DonationStatus.COMPLETED, new Date(now - (9 - i) * DAY_MS));
  await donate(amount, pool[8], 5_000_000, DonationStatus.COMPLETED, new Date(now - 12 * HOUR_MS));

  // 4. Thanh toán thất bại: 3 thất bại / 5 giao dịch.
  const failed = await makeCampaign(ownerA, "Thanh toán thất bại nhiều", 50_000_000);
  for (let i = 0; i < 5; i += 1) {
    await donate(failed, pool[i], 200_000, i < 3 ? DonationStatus.FAILED : DonationStatus.COMPLETED, new Date(now - (8 - i) * DAY_MS));
  }

  // 5. Trùng tài khoản ngân hàng với chủ dự án A.
  const bank = await makeCampaign(ownerA, "Trùng tài khoản ngân hàng", 50_000_000);
  const bankNumber = "9704000123456789";
  await bankRepo.save(bankRepo.create({ userId: ownerA.id, bankName: "Vietcombank", bankAccountNumber: bankNumber, bankAccountName: "CHU DU AN TEST A" }));
  const bankDonor = await makeUser("Người ủng hộ trùng ngân hàng", "same-bank", new Date(now - 200 * DAY_MS));
  await bankRepo.save(bankRepo.create({ userId: bankDonor.id, bankName: "Vietcombank", bankAccountNumber: bankNumber, bankAccountName: "CHU DU AN TEST A" }));
  await donate(bank, bankDonor, 500_000, DonationStatus.PLEDGED, new Date(now - 3 * DAY_MS));

  // 6. Chủ dự án B đổi họ tên / số điện thoại 3 lần trong 2 ngày; chiến dịch có ủng hộ bình thường.
  const profile = await makeCampaign(ownerB, "Chủ dự án đổi hồ sơ liên tục", 50_000_000);
  for (let i = 0; i < 10; i += 1) await donate(profile, pool[i], 100_000, DonationStatus.COMPLETED, new Date(now - (i + 1) * 20 * HOUR_MS));
  const changes: Array<[Record<string, string>, Record<string, string>]> = [
    [{ name: "Chủ dự án Test B" }, { name: "Nguyễn Văn Bê" }],
    [{ phone: "0901000001" }, { phone: "0902000002" }],
    [{ name: "Nguyễn Văn Bê" }, { name: "Trần Thị Bê" }],
  ];
  for (const [index, [oldValues, newValues]] of changes.entries()) {
    // Bảng audit_logs nằm ngoài src/modules nên kết nối seed không nạp entity: ghi thẳng bằng SQL.
    await ds.query(
      `INSERT INTO audit_logs (id, user_id, action, entity, entity_id, old_values, new_values, created_at, updated_at)
       VALUES (?, ?, 'user.update', 'user', ?, ?, ?, ?, ?)`,
      [randomUUID(), ownerB.id, ownerB.id, JSON.stringify(oldValues), JSON.stringify(newValues), ...Array(2).fill(new Date(now - (40 - index * 12) * HOUR_MS))],
    );
  }
  await ds.query(`UPDATE users SET name = ?, phone = ? WHERE id = ?`, ["Trần Thị Bê", "0902000002", ownerB.id]);
  ruleScenarios.push(rapid, clone, amount, failed, bank, profile);

  // Kịch bản tầng mạng. IP dải tài liệu (TEST-NET) cho luật không cần GeoIP; hai kịch bản cuối cần tra được nhà
  // mạng/quốc gia nên dùng IP thật của DigitalOcean, VNPT và Comcast (không gắn với người dùng nào).
  // Người ủng hộ riêng, tài khoản cũ, đã ủng hộ một dự án khác: không dính các luật tài khoản clone.
  const ownerN = await makeUser("Chủ dự án Test Mạng", "owner-n", old);
  const history = await makeCampaign(await makeUser("Chủ dự án Test Lịch sử", "owner-h", old), "Lịch sử ủng hộ (dự án phụ)", 50_000_000);
  const makeBackers = async (key: string, count: number, campaign: Campaign, ipOf: (i: number) => string): Promise<User[]> => {
    const users: User[] = [];
    for (let i = 0; i < count; i += 1) {
      const user = await makeUser(`Người ủng hộ ${key} ${i + 1}`, `${key}-${i + 1}`, new Date(now - 200 * DAY_MS));
      await donate(history, user, 100_000, DonationStatus.COMPLETED, new Date(now - (30 + i) * DAY_MS));
      await login(user, ipOf(i), new Date(now - (count - i) * DAY_MS - HOUR_MS));
      await donate(campaign, user, 300_000, DonationStatus.PLEDGED, new Date(now - (count - i) * DAY_MS));
      users.push(user);
    }
    return users;
  };

  // 7. Sáu người cam kết đổi IP liên tục nhưng cùng dải /24 (dải thật của VNPT để GeoIP tra được nhà mạng).
  const subnet = await makeCampaign(ownerN, "Đổi IP trong cùng dải mạng", 50_000_000);
  await makeBackers("subnet", 6, subnet, (i) => `14.161.30.${10 + i * 7}`);

  // 8. Wifi ký túc xá: chủ dự án và 4 người cam kết chung IP, nhưng 8 tài khoản lâu năm không liên quan cũng dùng
  //    IP này. Trước đây bị mức Cao; nay không được có cảnh báo.
  const dorm = await makeCampaign(ownerN, "Chung wifi ký túc xá (không được cảnh báo)", 50_000_000);
  const dormIp = "192.0.2.10";
  await login(ownerN, dormIp, new Date(now - 3 * DAY_MS));
  await makeBackers("dorm", 4, dorm, () => dormIp);
  for (let i = 1; i <= 8; i += 1) {
    const resident = await makeUser(`Sinh viên cùng ký túc ${i}`, `resident-${i}`, new Date(now - 200 * DAY_MS));
    await login(resident, dormIp, new Date(now - i * DAY_MS));
  }

  // 9. Sáu người cam kết chỉ truy cập từ máy chủ đám mây (khác dải mạng nhau).
  const hosting = await makeCampaign(ownerN, "Truy cập từ trung tâm dữ liệu", 50_000_000);
  await makeBackers("hosting", 6, hosting, (i) => `165.22.${10 + i * 5}.20`);

  // 10. Chủ dự án xuất hiện ở Việt Nam rồi Mỹ rồi Việt Nam trong 1 giờ, qua nhà mạng thường (không phải VPN).
  const ownerT = await makeUser("Chủ dự án Test Quốc gia", "owner-t", old);
  const travel = await makeCampaign(ownerT, "Đổi quốc gia IP quá nhanh", 50_000_000);
  await makeBackers("travel", 5, travel, (i) => `113.${160 + i}.1.20`);
  for (const [minutes, ip] of [[90, "14.161.2.3"], [60, "73.162.1.1"], [30, "14.161.2.3"]] as const) {
    await login(ownerT, ip, new Date(now - DAY_MS - minutes * 60_000));
  }
  ruleScenarios.push(history, subnet, dorm, hosting, travel);

  // Kịch bản "Minh chứng": xem từng dòng minh chứng trong hộp thoại "Tài khoản nghi vấn", và các trường hợp
  // gần giống nhưng không được cảnh báo. Mỗi kịch bản một chủ dự án để dấu hiệu không lẫn nhau.
  const evidence = async (key: string, title: string): Promise<[User, Campaign]> => {
    const owner = await makeUser(`Chủ dự án ${key.toUpperCase()}`, `owner-${key}`, old);
    const campaign = await makeCampaign(owner, `${key.toUpperCase()}: ${title}`, 50_000_000);
    ruleScenarios.push(campaign);
    return [owner, campaign];
  };
  /** Mỗi lần gọi một dải mạng VNPT khác nhau, không lặp giữa các kịch bản (mọi người đều ủng hộ dự án "Lịch sử"). */
  let homeCount = 0;
  const nextHomeIp = () => `113.170.${(homeCount += 1)}.20`;

  // MC1. Một người cam kết chung IP với chủ dự án, GeoIP tra được nhà mạng. Người đó cam kết thêm khoản lớn
  //      (52% tổng tiền): một người chung IP góp dưới 25% tổng tiền thì không cảnh báo.
  const [mc1Owner, mc1] = await evidence("mc1", "Chung IP với chủ dự án, có tên nhà mạng");
  await login(mc1Owner, "14.161.40.5", new Date(now - 2 * DAY_MS));
  const [mc1Relative] = await makeBackers("mc1", 5, mc1, (i) => (i === 0 ? "14.161.40.5" : nextHomeIp()));
  await donate(mc1, mc1Relative, 1_000_000, DonationStatus.PLEDGED, new Date(now - 2 * HOUR_MS));

  // MC2. Năm tài khoản cũ chung một IP, không liên quan tới chủ dự án.
  const [, mc2] = await evidence("mc2", "Nhóm 5 tài khoản cũ chung một IP");
  await makeBackers("mc2", 5, mc2, () => "14.161.41.9");

  // MC3. Trùng số tài khoản nhưng KHÁC ngân hàng: hệ thống chỉ so số, admin nhìn minh chứng để loại trừ.
  const [mc3Owner, mc3] = await evidence("mc3", "Trùng số tài khoản nhưng khác ngân hàng");
  const payoutRepo = ds.getRepository(CampaignPayoutAccount);
  await payoutRepo.save(
    payoutRepo.create({ campaignId: mc3.id, bankName: "Techcombank", bankAccountNumber: "19031234564321", bankAccountName: "CHU DU AN MC3", updatedBy: mc3Owner.id }),
  );
  const [mc3Backer] = await makeBackers("mc3", 5, mc3, nextHomeIp);
  await bankRepo.save(bankRepo.create({ userId: mc3Backer.id, bankName: "Vietcombank", bankAccountNumber: "19031234564321", bankAccountName: "NGUOI UNG HO MC3" }));

  // MC4. Năm tài khoản mới dùng wifi công cộng cùng chủ dự án (8 người ngoài cũng dùng): dòng chung IP phải ghi "không tính điểm".
  const [mc4Owner, mc4] = await evidence("mc4", "Tài khoản mới trên wifi công cộng chung với chủ dự án");
  const cafeIp = "14.161.42.7";
  await login(mc4Owner, cafeIp, new Date(now - 4 * DAY_MS));
  for (let i = 1; i <= 8; i += 1) {
    await login(await makeUser(`Khách quán cà phê ${i}`, `cafe-${i}`, new Date(now - 200 * DAY_MS)), cafeIp, new Date(now - i * DAY_MS));
  }
  for (let i = 1; i <= 5; i += 1) {
    const pledgeAt = new Date(now - i * DAY_MS);
    const fresh = await makeUser(`Người ủng hộ mc4 ${i}`, `mc4-${i}`, new Date(pledgeAt.getTime() - 2 * HOUR_MS));
    await login(fresh, cafeIp, new Date(pledgeAt.getTime() - HOUR_MS));
    await donate(mc4, fresh, 500_000, DonationStatus.PLEDGED, pledgeAt);
  }

  // MC5. Năm người dùng IPv6 khác tiền tố /64 nhưng cùng dải /48.
  const [, mc5] = await evidence("mc5", "Cùng dải mạng IPv6");
  await makeBackers("mc5", 5, mc5, (i) => `2001:ee0:4f00:${i + 1}::10`);

  // MC6. Chủ dự án đổi quốc gia 6 lần: hộp thoại chỉ nêu 5 lần gần nhất.
  const [mc6Owner, mc6] = await evidence("mc6", "Đổi quốc gia IP 6 lần liên tiếp");
  await makeBackers("mc6", 5, mc6, nextHomeIp);
  for (let i = 0; i < 7; i += 1) {
    await login(mc6Owner, i % 2 === 0 ? "14.161.2.3" : "73.162.1.1", new Date(now - DAY_MS - (7 - i) * 30 * 60_000));
  }

  // MC7. Có dùng VPN nhưng cũng dùng mạng nhà: không được cảnh báo.
  const [, mc7] = await evidence("mc7", "Thỉnh thoảng bật VPN (không được cảnh báo)");
  for (const [i, user] of (await makeBackers("mc7", 6, mc7, (index) => `165.22.${50 + index * 5}.20`)).entries()) {
    await login(user, nextHomeIp(), new Date(now - 20 * DAY_MS));
  }

  // MC8. Chủ dự án đi công tác: hai quốc gia cách nhau 10 giờ, đủ thời gian bay.
  const [mc8Owner, mc8] = await evidence("mc8", "Đi nước ngoài bình thường (không được cảnh báo)");
  await makeBackers("mc8", 5, mc8, nextHomeIp);
  await login(mc8Owner, "14.161.2.3", new Date(now - 3 * DAY_MS));
  await login(mc8Owner, "73.162.1.1", new Date(now - 3 * DAY_MS + 10 * HOUR_MS));
  }

  // 11. Kịch bản tổng hợp để phân tích (tên như chiến dịch thật): chủ dự án mới 12 ngày dựng 8 tài khoản clone.
  //    4 người ủng hộ cũ cam kết rải rác; 8 tài khoản tạo 2–3 giờ trước khi cam kết, chỉ cam kết dự án này,
  //    mỗi khoản 5 triệu dồn trong 50 phút. 3 tài khoản đăng nhập từ IP của chủ dự án, 5 tài khoản còn lại
  //    dùng chung một IP khác. Kỳ vọng mức Cao với nhiều lý do cùng lúc.
  const ownerC = await makeUser("Lâm Thị Thu Hằng", "owner-c", new Date(now - 12 * DAY_MS));
  const kitchen = await campaignRepo.save(
    campaignRepo.create({
      title: "Bếp cơm 0 đồng cho bệnh nhân chạy thận",
      description:
        "Nấu 200 suất cơm trưa miễn phí mỗi ngày trong 3 tháng cho bệnh nhân chạy thận nhân tạo và người nhà. " +
        `(Kịch bản tổng hợp tạo bởi scripts/seed-risk-test.ts để phân tích cảnh báo rủi ro.)`,
      category: "Y tế",
      location: "Cần Thơ",
      ownerId: ownerC.id,
      goalAmount: 80_000_000,
      currentAmount: 0,
      startDate: new Date(now - 6 * DAY_MS),
      endDate: new Date(now + 24 * DAY_MS),
      status: CampaignStatus.ACTIVE,
      backerCount: 0,
    }),
  );
  const ownerIp = "203.0.113.45";
  const farmIp = "198.51.100.77";
  await login(ownerC, ownerIp, new Date(now - 5 * DAY_MS));
  await login(ownerC, ownerIp, new Date(now - 26 * HOUR_MS));
  for (let i = 0; i < 4; i += 1) {
    await donate(kitchen, pool[i], 300_000 + i * 100_000, DonationStatus.PLEDGED, new Date(now - (5 - i) * DAY_MS - 3 * HOUR_MS));
  }
  const burstStart = now - kitchenBurstAgoMs;
  for (let i = 0; i < 8; i += 1) {
    const pledgeAt = new Date(burstStart + i * 7 * 60_000);
    const fresh = await makeUser(
      ["Trần Minh Khoa", "Lê Thị Ngọc", "Phan Văn Tài", "Võ Thị Mỹ", "Huỳnh Gia Bảo", "Đinh Thị Lan", "Mai Quốc Việt", "Tô Thị Hồng"][i],
      `kitchen-${i + 1}`,
      new Date(pledgeAt.getTime() - (2 + (i % 2)) * HOUR_MS),
    );
    await login(fresh, i < 3 ? ownerIp : farmIp, new Date(pledgeAt.getTime() - 10 * 60_000));
    await donate(kitchen, fresh, 5_000_000, DonationStatus.PLEDGED, pledgeAt);
  }

  // 12. Kịch bản tổng hợp mức Vừa: chiến dịch bình thường, chỉ đúng MỘT dấu hiệu yếu. Chủ dự án lâu năm,
  //    8 người ủng hộ cũ cam kết rải rác 8 ngày với số tiền gần nhau; thêm 1 người ủng hộ (tài khoản cũ)
  //    đăng nhập từ cùng IP với chủ dự án (người nhà, chung wifi...) và góp khoản lớn (36% tổng tiền cam kết, từ 25%
  //    mới tính). Luật chung IP = 0,5 → Vừa, không chặn giải ngân. Người nhà góp ít thì chỉ 0,2, không cảnh báo.
  const ownerD = await makeUser("Hà Văn Phúc", "owner-d", new Date(now - 300 * DAY_MS));
  const roof = await campaignRepo.save(
    campaignRepo.create({
      title: "Thay mái lớp học mầm non điểm bản Phiêng Cà",
      description:
        "Thay mái tôn đã thủng cho 2 lớp học mầm non trước mùa mưa, kèm máng thoát nước và trần cách nhiệt. " +
        `(Kịch bản tổng hợp tạo bởi scripts/seed-risk-test.ts để phân tích cảnh báo mức Vừa.)`,
      category: "Giáo dục",
      location: "Điện Biên",
      ownerId: ownerD.id,
      goalAmount: 60_000_000,
      currentAmount: 0,
      startDate: new Date(now - 10 * DAY_MS),
      endDate: new Date(now + 20 * DAY_MS),
      status: CampaignStatus.ACTIVE,
      backerCount: 0,
    }),
  );
  const homeIp = "203.0.113.88";
  await login(ownerD, homeIp, new Date(now - 9 * DAY_MS));
  await login(ownerD, homeIp, new Date(now - 2 * DAY_MS));
  for (let i = 0; i < 8; i += 1) {
    await donate(roof, pool[i], [300_000, 500_000, 400_000, 600_000, 350_000, 450_000, 500_000, 400_000][i], DonationStatus.PLEDGED,
      new Date(now - (8 - i) * DAY_MS - (2 + i) * HOUR_MS));
  }
  const relative = await makeUser("Hà Thị Mai", "roof-relative", new Date(now - 250 * DAY_MS));
  await login(relative, homeIp, new Date(now - 3 * DAY_MS - HOUR_MS));
  await donate(roof, relative, 2_000_000, DonationStatus.PLEDGED, new Date(now - 3 * DAY_MS));

  for (const campaign of [...ruleScenarios, kitchen, roof]) await syncTotals(campaign);

  console.log(
    `[risk-test] Đã tạo ${ruleScenarios.length + 2} chiến dịch (${ruleScenarios.length} "${PREFIX} …" + 2 kịch bản tổng hợp), mật khẩu ${PASSWORD}.`,
  );
  console.log("[risk-test] Kỳ vọng sau khi Quét lại:");
  if (!compositeOnly) {
    console.log("  - Ủng hộ dồn dập ............ Cao  · Tần suất ủng hộ quá cao trong 1 giờ");
    console.log("  - Tài khoản clone ........... Cao  · Nhiều tài khoản mới chỉ cam kết cho riêng dự án này (+ dồn dập)");
    console.log("  - Số tiền bất thường ........ Trung bình · Số tiền biến động bất thường");
    console.log("  - Thanh toán thất bại ....... Cao  · Tỷ lệ thanh toán thất bại cao");
    console.log("  - Trùng tài khoản ngân hàng . Cao  · Người cam kết trùng tài khoản ngân hàng với chủ dự án");
    console.log("  - Đổi hồ sơ liên tục ........ Cao  · Thay đổi hồ sơ đột ngột");
    console.log("  - Đổi IP cùng dải mạng ...... Vừa  · Nhiều người cam kết dùng các IP khác nhau trong cùng một dải mạng");
    console.log("  - Chung wifi ký túc xá ...... không có cảnh báo (IP dùng chung)");
    console.log("  - Trung tâm dữ liệu ......... Vừa  · Nhiều người cam kết truy cập từ trung tâm dữ liệu hoặc VPN (cần GeoIP)");
    console.log("  - Đổi quốc gia IP ........... Vừa  · Thay đổi quốc gia IP bất thường (cần GeoIP)");
    console.log("  - MC1 ....................... Vừa  · chung IP với chủ dự án: 1 người, có tên VNPT");
    console.log("  - MC2 ....................... Vừa  · nhóm chung IP: 5 người, mỗi thẻ nêu 4 người còn lại");
    console.log("  - MC3 ....................... Cao  · trùng số ••••4321: Techcombank (nhận giải ngân) và Vietcombank (hồ sơ cá nhân)");
    console.log("  - MC4 ....................... Vừa  · tài khoản mới (mẫu hành vi tối đa Vừa); dòng chung IP công cộng ghi không tính điểm");
    console.log("  - MC5 ....................... Vừa  · cùng dải IPv6 /48");
    console.log("  - MC6 ....................... Cao  · đổi quốc gia 6 lần, hộp thoại nêu 5 lần gần nhất");
    console.log("  - MC7, MC8 .................. không có cảnh báo từ dấu hiệu mạng");
  }
  console.log("  - Bếp cơm 0 đồng ............ Cao  · chung IP với chủ dự án + nhóm chung IP + mẫu clone + dồn dập + tài khoản mới");
  console.log("  - Thay mái lớp học .......... Vừa  · 1 người cam kết chung IP với chủ dự án, góp 36% tổng tiền (0,5)");
}

if (require.main === module) {
  const ds = createSeedDataSource();
  const cleanOnly = process.argv.includes("--clean");
  ds.initialize()
    .then(async () => {
      await clean(ds);
      if (!cleanOnly) await seed(ds, process.argv.includes("--tong-hop"));
    })
    .then(() => ds.destroy())
    .catch((error: unknown) => {
      console.error("[risk-test] Lỗi:", error);
      process.exit(1);
    });
}
