import * as bcrypt from "bcryptjs";

import { FIRST_EXPENSE_DAYS, normalizeSamplePledges, PLAN_MESSAGE, UNFUNDED_UPDATE } from "./normalize-sample-pledges";
import { createSeedDataSource, markVerifiedCreators } from "./seed-data-source";
import { seedOrganizationExtras } from "./seed-org-extras";
import { User, UserRole } from "../src/modules/users/entities/user.entity";
import { Campaign, CampaignStatus } from "../src/modules/campaigns/entities/campaign.entity";
import {
  Donation,
  DonationStatus,
} from "../src/modules/donations/entities/donation.entity";
import { CampaignFollow } from "../src/modules/follows/entities/campaign-follow.entity";
import { CampaignComment, CommentKind, CommentStatus } from "../src/modules/comments/entities/campaign-comment.entity";
import { MediaFile, MediaPurpose } from "../src/modules/media/entities/media-file.entity";
import { Report, ReportReason, ReportStatus } from "../src/modules/moderation/entities/report.entity";
import { Milestone } from "../src/modules/progress/entities/milestone.entity";
import { MilestoneUpdate } from "../src/modules/progress/entities/milestone-update.entity";
import { MilestoneUpdateAttachment } from "../src/modules/progress/entities/milestone-update-attachment.entity";
import {
  Organization,
  OrganizationStatus,
  OrganizationType,
} from "../src/modules/organizations/entities/organization.entity";

/** Mật khẩu chung của mọi tài khoản mẫu (chỉ dùng cho demo/kiểm thử). */
export const SEED_PASSWORD = "Test@123";

const dataSource = createSeedDataSource();

const DAY_MS = 86_400_000;

/** PRNG có seed cố định (mulberry32): chạy lại cho đúng cùng một bộ dữ liệu. */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

type CampaignSeed = {
  title: string;
  description: string;
  category: string;
  location: string;
  owner: 0 | 1 | 2;
  goal: number;
  status: CampaignStatus;
  /** Ngày bắt đầu (số ngày trước hôm nay) và độ dài chiến dịch. */
  startedDaysAgo: number;
  durationDays: number;
  /** Tỷ lệ mục tiêu đã gây được từ giao dịch thành công (0 = chưa có giao dịch). */
  fundedRatio: number;
  /** Tỷ lệ chuyển đổi xấp xỉ: lượt ủng hộ / lượt xem. */
  conversion: number;
  rejectionReason?: string;
  /** Chỉ số trong ORGANIZATIONS: chiến dịch gây quỹ cho tổ chức đã xác minh đó. */
  organization?: number;
};

type OrganizationSeed = {
  name: string;
  slug: string;
  type: OrganizationType;
  registrationNumber: string;
  issuedBy: string;
  category: string;
  mission: string;
  province: string;
  address: string;
  /** Chỉ số người dùng thường (user1..user8) làm người đại diện. */
  representative: number;
  status: OrganizationStatus;
  verifiedDaysAgo?: number;
};

// 4 tổ chức (số giấy phép là dữ liệu giả): 3 đã xác minh để có danh bạ/trang tổ chức, 1 chờ xác minh cho hàng đợi admin.
const ORGANIZATIONS: OrganizationSeed[] = [
  { name: "Quỹ Học bổng Mầm Xanh", slug: "quy-hoc-bong-mam-xanh", type: OrganizationType.CHARITY_FUND, registrationNumber: "DEMO-128/QĐ-BNV", issuedBy: "Bộ Nội vụ (dữ liệu mẫu)", category: "Giáo dục", mission: "Trao học bổng và đồng hành cùng học sinh, sinh viên có hoàn cảnh khó khăn ở vùng sâu vùng xa, để không em nào phải bỏ học vì thiếu học phí.", province: "Huế", address: "12 Lê Lợi, TP. Huế", representative: 2, status: OrganizationStatus.VERIFIED, verifiedDaysAgo: 160 },
  { name: "Trung tâm Bảo tồn Rừng ngập mặn Cửu Long", slug: "trung-tam-bao-ton-rung-ngap-man-cuu-long", type: OrganizationType.NGO, registrationNumber: "DEMO-45/GP-UBND", issuedBy: "UBND TP. Cần Thơ (dữ liệu mẫu)", category: "Môi trường", mission: "Phục hồi rừng ngập mặn ven biển đồng bằng sông Cửu Long cùng cộng đồng ngư dân và trường học, theo dõi tỷ lệ cây sống minh bạch.", province: "Cần Thơ", address: "88 Nguyễn Văn Cừ, Ninh Kiều", representative: 3, status: OrganizationStatus.VERIFIED, verifiedDaysAgo: 45 },
  { name: "Hội Thầy thuốc Tình nguyện Nghệ An", slug: "hoi-thay-thuoc-tinh-nguyen-nghe-an", type: OrganizationType.HEALTH, registrationNumber: "DEMO-302/QĐ-SYT", issuedBy: "Sở Y tế Nghệ An (dữ liệu mẫu)", category: "Y tế", mission: "Khám chữa bệnh miễn phí định kỳ cho người cao tuổi neo đơn và người dân vùng khó khăn, cấp thuốc cơ bản và hướng dẫn chăm sóc sức khỏe.", province: "Nghệ An", address: "5 Trường Thi, TP. Vinh", representative: 4, status: OrganizationStatus.VERIFIED, verifiedDaysAgo: 70 },
  { name: "Doanh nghiệp xã hội Gốm Làng", slug: "doanh-nghiep-xa-hoi-gom-lang", type: OrganizationType.SOCIAL_ENTERPRISE, registrationNumber: "DEMO-0316/ĐKKD", issuedBy: "Sở KH&ĐT Quảng Nam (dữ liệu mẫu)", category: "Khởi nghiệp", mission: "Tạo việc làm ổn định cho người khuyết tật qua nghề gốm truyền thống, tái đầu tư lợi nhuận vào đào tạo nghề.", province: "Quảng Nam", address: "Thôn Thanh Hà, Hội An", representative: 5, status: OrganizationStatus.PENDING },
];

const M = 1_000_000;

// 25 chiến dịch: đủ 6 lĩnh vực, nhiều địa phương, đủ trạng thái vòng đời, mục tiêu
// từ 20 triệu tới 1,5 tỷ và tiến độ từ ~5% tới >100% để bộ lọc/thống kê có ý nghĩa.
const CAMPAIGNS: CampaignSeed[] = [
  { title: "Xây dựng thư viện cộng đồng cho trẻ em vùng cao", description: "Thư viện nhỏ với 5.000 cuốn sách và 20 máy tính cho trẻ em xã Bản Hồ, kèm lớp đọc sách cuối tuần do giáo viên tình nguyện phụ trách.", category: "Giáo dục", location: "Lào Cai", owner: 0, goal: 50 * M, status: CampaignStatus.ACTIVE, startedDaysAgo: 40, durationDays: 60, fundedRatio: 0.92, conversion: 0.05, organization: 0 },
  { title: "Hỗ trợ nông dân trồng rau sạch hữu cơ", description: "Giúp 100 hộ nông dân chuyển đổi sang canh tác hữu cơ: tập huấn kỹ thuật, nhà màng và kết nối đầu ra với bếp ăn trường học.", category: "Nông nghiệp", location: "Lâm Đồng", owner: 1, goal: 80 * M, status: CampaignStatus.ACTIVE, startedDaysAgo: 25, durationDays: 60, fundedRatio: 0.34, conversion: 0.03 },
  { title: "Ứng dụng luyện tiếng Anh cho học sinh tiểu học", description: "Ứng dụng học tiếng Anh có trợ lý phát âm, miễn phí cho 30 trường tiểu học vùng khó khăn trong năm đầu.", category: "Công nghệ", location: "Hà Nội", owner: 1, goal: 120 * M, status: CampaignStatus.PENDING, startedDaysAgo: 2, durationDays: 60, fundedRatio: 0, conversion: 0 },
  { title: "Phòng khám lưu động cho người cao tuổi", description: "Xe khám lưu động định kỳ hằng tháng tại 12 xã, khám mắt, đo huyết áp và cấp thuốc cơ bản cho người cao tuổi neo đơn.", category: "Y tế", location: "Nghệ An", owner: 0, goal: 300 * M, status: CampaignStatus.ACTIVE, startedDaysAgo: 55, durationDays: 60, fundedRatio: 0.61, conversion: 0.04, organization: 2 },
  { title: "Trồng 10.000 cây ngập mặn chắn sóng", description: "Phục hồi rừng ngập mặn ven biển cùng học sinh và ngư dân địa phương, theo dõi tỷ lệ cây sống sau 6 và 12 tháng.", category: "Môi trường", location: "Cần Thơ", owner: 2, goal: 150 * M, status: CampaignStatus.ACTIVE, startedDaysAgo: 30, durationDays: 45, fundedRatio: 0.78, conversion: 0.06, organization: 1 },
  { title: "Xưởng tái chế nhựa thành gạch lát", description: "Xưởng nhỏ ép nhựa phế thải thành gạch lát vỉa hè, tạo việc làm cho 15 lao động và giảm rác nhựa ra kênh rạch.", category: "Khởi nghiệp", location: "TP. Hồ Chí Minh", owner: 2, goal: 450 * M, status: CampaignStatus.ACTIVE, startedDaysAgo: 20, durationDays: 60, fundedRatio: 0.18, conversion: 0.02 },
  { title: "Bếp ăn bán trú cho học sinh dân tộc", description: "Cải tạo bếp và duy trì bữa trưa đủ chất cho 180 học sinh bán trú trong một năm học.", category: "Giáo dục", location: "Sơn La", owner: 0, goal: 90 * M, status: CampaignStatus.ACTIVE, startedDaysAgo: 50, durationDays: 60, fundedRatio: 0.87, conversion: 0.07, organization: 0 },
  { title: "Nền tảng kết nối tình nguyện viên y tế", description: "Website giúp phòng khám từ thiện đăng nhu cầu và tình nguyện viên y tế đăng ký ca trực, có xác minh chứng chỉ hành nghề.", category: "Công nghệ", location: "Đà Nẵng", owner: 1, goal: 200 * M, status: CampaignStatus.ACTIVE, startedDaysAgo: 12, durationDays: 60, fundedRatio: 0.09, conversion: 0.015 },
  { title: "Giếng nước sạch cho bản vùng biên", description: "Khoan 4 giếng và lắp hệ thống lọc cho 3 bản thường xuyên thiếu nước sạch vào mùa khô.", category: "Y tế", location: "Sơn La", owner: 0, goal: 60 * M, status: CampaignStatus.ACTIVE, startedDaysAgo: 28, durationDays: 40, fundedRatio: 0.71, conversion: 0.05, organization: 2 },
  { title: "Vườn ươm doanh nghiệp xã hội cho sinh viên", description: "Chương trình 12 tuần hỗ trợ 10 nhóm sinh viên xây dựng mô hình kinh doanh có tác động xã hội, kèm vốn mồi.", category: "Khởi nghiệp", location: "Huế", owner: 2, goal: 1500 * M, status: CampaignStatus.ACTIVE, startedDaysAgo: 15, durationDays: 60, fundedRatio: 0.05, conversion: 0.01 },
  { title: "Hệ thống tưới tiết kiệm cho vườn cà phê", description: "Lắp tưới nhỏ giọt dùng năng lượng mặt trời cho 40 hộ trồng cà phê, giảm 40% lượng nước tưới mùa khô.", category: "Nông nghiệp", location: "Đắk Lắk", owner: 1, goal: 250 * M, status: CampaignStatus.ACTIVE, startedDaysAgo: 45, durationDays: 60, fundedRatio: 0.52, conversion: 0.035 },
  { title: "Lớp học bơi miễn phí phòng đuối nước", description: "Dạy bơi an toàn cho 600 trẻ em vùng sông nước trong mùa hè, có huấn luyện viên và bể bơi di động.", category: "Giáo dục", location: "Quảng Nam", owner: 0, goal: 40 * M, status: CampaignStatus.ACTIVE, startedDaysAgo: 8, durationDays: 45, fundedRatio: 0.26, conversion: 0.04, organization: 0 },
  { title: "Thùng rác phân loại cho trường học", description: "Trang bị thùng rác phân loại và chương trình thi đua tái chế cho 25 trường tiểu học nội thành.", category: "Môi trường", location: "Hà Nội", owner: 2, goal: 30 * M, status: CampaignStatus.APPROVED, startedDaysAgo: -3, durationDays: 40, fundedRatio: 0, conversion: 0 },
  { title: "Máy lọc không khí cho phòng điều trị nhi", description: "Trang bị máy lọc không khí cho 8 phòng điều trị hô hấp nhi khoa của bệnh viện huyện.", category: "Y tế", location: "Hà Nội", owner: 0, goal: 70 * M, status: CampaignStatus.PAUSED, startedDaysAgo: 35, durationDays: 60, fundedRatio: 0.44, conversion: 0.03, rejectionReason: "Tạm dừng để chủ dự án bổ sung báo giá thiết bị từ nhà cung cấp." },
  { title: "Học bổng tiếp sức tân sinh viên nghèo", description: "30 suất học bổng năm nhất cho tân sinh viên hoàn cảnh khó khăn, kèm người hướng dẫn trong năm học đầu.", category: "Giáo dục", location: "Huế", owner: 0, goal: 120 * M, status: CampaignStatus.SUCCESS, startedDaysAgo: 150, durationDays: 60, fundedRatio: 1.18, conversion: 0.06, organization: 0 },
  { title: "Cầu dân sinh cho học sinh qua suối", description: "Xây cầu bê tông dài 24 m thay cầu tre tạm để học sinh đến trường an toàn mùa mưa lũ.", category: "Môi trường", location: "Quảng Nam", owner: 2, goal: 350 * M, status: CampaignStatus.SUCCESS, startedDaysAgo: 170, durationDays: 60, fundedRatio: 1.03, conversion: 0.05 },
  { title: "Sàn thương mại nông sản cho hợp tác xã", description: "Sàn bán hàng trực tuyến cho 6 hợp tác xã, truy xuất nguồn gốc bằng mã QR.", category: "Khởi nghiệp", location: "Cần Thơ", owner: 1, goal: 180 * M, status: CampaignStatus.SUCCESS, startedDaysAgo: 120, durationDays: 50, fundedRatio: 1.31, conversion: 0.045 },
  { title: "Trạm sạc pin năng lượng mặt trời cho chợ nổi", description: "Lắp 5 trạm sạc pin bằng năng lượng mặt trời cho tiểu thương chợ nổi.", category: "Công nghệ", location: "Cần Thơ", owner: 1, goal: 95 * M, status: CampaignStatus.SUCCESS, startedDaysAgo: 100, durationDays: 45, fundedRatio: 1.07, conversion: 0.04 },
  { title: "Nhà văn hóa cộng đồng thôn Nà Lừa", description: "Sửa mái và trang bị bàn ghế cho nhà văn hóa thôn dùng làm lớp học xóa mù chữ buổi tối.", category: "Giáo dục", location: "Lào Cai", owner: 0, goal: 65 * M, status: CampaignStatus.FAILED, startedDaysAgo: 110, durationDays: 45, fundedRatio: 0.38, conversion: 0.02 },
  { title: "Ứng dụng nhắc lịch tiêm chủng cho mẹ bỉm", description: "Ứng dụng nhắc lịch tiêm chủng theo độ tuổi của trẻ, tích hợp bản đồ điểm tiêm.", category: "Công nghệ", location: "TP. Hồ Chí Minh", owner: 1, goal: 140 * M, status: CampaignStatus.FAILED, startedDaysAgo: 95, durationDays: 40, fundedRatio: 0.22, conversion: 0.015 },
  { title: "Dọn rác bãi biển mùa du lịch", description: "Chuỗi 12 buổi dọn rác bãi biển cùng du khách, kèm truyền thông giảm đồ nhựa dùng một lần.", category: "Môi trường", location: "Đà Nẵng", owner: 2, goal: 25 * M, status: CampaignStatus.ENDED, startedDaysAgo: 140, durationDays: 30, fundedRatio: 1.12, conversion: 0.08, organization: 1 },
  { title: "Mô hình nuôi ong lấy mật cho hộ nghèo", description: "Cấp 200 thùng ong giống và tập huấn kỹ thuật cho 40 hộ nghèo, bao tiêu đầu ra mật ong.", category: "Nông nghiệp", location: "Nghệ An", owner: 1, goal: 110 * M, status: CampaignStatus.PENDING, startedDaysAgo: 1, durationDays: 60, fundedRatio: 0, conversion: 0 },
  { title: "Tủ thuốc cộng đồng cho xã đảo", description: "Duy trì tủ thuốc thiết yếu và lớp sơ cứu cho người dân xã đảo trong 12 tháng.", category: "Y tế", location: "Quảng Nam", owner: 0, goal: 45 * M, status: CampaignStatus.NEEDS_INFO, startedDaysAgo: 4, durationDays: 50, fundedRatio: 0, conversion: 0, rejectionReason: "Vui lòng bổ sung xác nhận của trạm y tế xã về danh mục thuốc." },
  { title: "Robot giáo dục STEM cho trường làng", description: "Bộ robot lắp ghép và giáo án STEM cho 10 trường tiểu học, tập huấn giáo viên hai buổi.", category: "Công nghệ", location: "Đắk Lắk", owner: 2, goal: 85 * M, status: CampaignStatus.DRAFT, startedDaysAgo: 0, durationDays: 60, fundedRatio: 0, conversion: 0 },
  { title: "Vườn rau thủy canh trên sân thượng trường học", description: "Vườn thủy canh trên sân thượng làm nơi học sinh thực hành, rau dùng cho bếp ăn bán trú.", category: "Nông nghiệp", location: "TP. Hồ Chí Minh", owner: 2, goal: 20 * M, status: CampaignStatus.ACTIVE, startedDaysAgo: 18, durationDays: 28, fundedRatio: 0.95, conversion: 0.09 },
];

/** Chỉ các trạng thái đã phát hành mới nhận giao dịch và lượt xem. */
const PUBLISHED = [
  CampaignStatus.ACTIVE,
  CampaignStatus.PAUSED,
  CampaignStatus.SUCCESS,
  CampaignStatus.FAILED,
  CampaignStatus.ENDED,
];

const AMOUNTS = [100_000, 200_000, 200_000, 300_000, 500_000, 500_000, 1_000_000, 1_500_000, 2_000_000, 3_000_000, 5_000_000];

/** Lời động viên công khai gắn vào một phần các khoản ủng hộ thành công. */
const SUPPORT_MESSAGES = [
  "Chúc dự án sớm đạt mục tiêu, mình sẽ chia sẻ cho bạn bè cùng ủng hộ.",
  "Góp một phần nhỏ, mong bà con sớm được hưởng lợi từ dự án.",
  "Cảm ơn nhóm đã làm việc rất minh bạch, mình theo dõi từng bài cập nhật.",
  "Mong nhóm giữ sức khỏe và hoàn thành đúng kế hoạch nhé!",
  "Một việc làm ý nghĩa. Chúc dự án lan tỏa tới nhiều người hơn nữa.",
  "Ủng hộ hết mình! Mong được thấy hình ảnh nghiệm thu trong thời gian tới.",
  "Cả nhà mình cùng góp, chúc các em có điều kiện học tập tốt hơn.",
  PLAN_MESSAGE,
];

// Chiến dịch có kế hoạch theo mốc. Mốc đã hoàn thành đều có bài cập nhật; chỉ dự án đã đạt mục tiêu
// và thu tiền mới có khoản chi kèm chứng từ (sổ chi, điểm minh bạch), dự án đang gây quỹ thì chưa.
const MILESTONE_CAMPAIGNS = [0, 1, 3, 4, 6, 14, 15];

/** Ảnh hiện trường cho bài cập nhật (ảnh minh họa có sẵn của frontend). */
const UPDATE_PHOTOS: Record<number, string> = {
  0: "/images/cover-library.webp",
  1: "/images/cover-vegetable.webp",
  3: "/images/cover-clinic.webp",
  4: "/images/cover-mangrove.webp",
  6: "/images/cover-meal.webp",
  14: "/images/cover-graduate.webp",
  15: "/images/cover-bridge.webp",
};

/** Ảnh chứng từ mẫu (ghi rõ "dữ liệu mẫu") đặt sẵn trong `frontend/public/images/seed/`. */
const RECEIPT_SAMPLES = [
  { url: "/images/seed/hoa-don-mau-1.svg", caption: "Hóa đơn nhà cung cấp" },
  { url: "/images/seed/hoa-don-mau-2.svg", caption: "Biên bản giao nhận" },
];

const UPDATE_CONTENTS = [
  "Đã khảo sát thực địa, lấy ba báo giá và chốt nhà cung cấp có giá tốt nhất. Khoản chi dưới đây gồm tiền đặt cọc và chi phí đi lại, chứng từ đính kèm.",
  "Giai đoạn 1 đã triển khai xong, khối lượng nghiệm thu đạt đúng kế hoạch. Nhóm đã thanh toán đợt chính cho nhà cung cấp theo hóa đơn đính kèm.",
  "Dự án đã hoàn thiện và bàn giao cho địa phương. Đây là khoản thanh toán cuối cùng cùng biên bản quyết toán; cảm ơn mọi người đã đồng hành.",
];

async function seed() {
  await dataSource.initialize();
  console.log("Database connected. Seeding...");

  const userRepo = dataSource.getRepository(User);
  const existing = await userRepo.count();
  if (existing > 0) {
    console.log("Data already exists. Skipping seed.");
    await dataSource.destroy();
    return;
  }

  const random = createRandom(20261005);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
  const now = Date.now();
  const at = (daysAgo: number, hour = 9) => new Date(now - daysAgo * DAY_MS + hour * 3_600_000);

  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10);
  const makeUser = (data: Partial<User>) => userRepo.create({ passwordHash, emailVerified: true, ...data });

  // Tài khoản mẫu tạo trước mọi dự án và khoản ủng hộ mẫu (dự án mô phỏng của seed:ai-history lùi tới ~710
  // ngày). Để mặc định "hôm nay" thì mọi cam kết cũ đều trước ngày tạo tài khoản, và luật/mô hình gian lận
  // coi người ủng hộ lâu năm là tài khoản vừa tạo.
  const admin = makeUser({ name: "Administrator", email: "admin@gopmam.com", role: UserRole.ADMIN, createdAt: at(800) });
  const owners = [
    makeUser({ name: "Nguyễn Văn An", email: "owner1@gopmam.com", role: UserRole.USER, phone: "0901 000 001", bio: "Điều phối dự án cộng đồng vùng cao", organization: "Trung tâm Phát triển Cộng đồng", createdAt: at(790) }),
    makeUser({ name: "Trần Thị Bích", email: "owner2@gopmam.com", role: UserRole.USER, phone: "0901 000 002", bio: "Nhà sáng lập khởi nghiệp nông nghiệp – công nghệ", organization: "GreenTech Startup", createdAt: at(780) }),
    makeUser({ name: "Phạm Minh Đức", email: "owner3@gopmam.com", role: UserRole.USER, phone: "0901 000 003", bio: "Kỹ sư môi trường, tình nguyện viên lâu năm", organization: "Nhóm Xanh Miền Trung", createdAt: at(770) }),
  ];
  const donorNames = ["Lê Văn Cường", "Hoàng Thu Hà", "Vũ Quốc Huy", "Đặng Mai Giang", "Bùi Anh Hào", "Đỗ Khánh Linh", "Ngô Lan Khuê", "Trịnh Bảo Long"];
  const donors = donorNames.map((name, index) =>
    makeUser({ name, email: `user${index + 1}@gopmam.com`, role: UserRole.USER, createdAt: at(760 - index * 5) }),
  );
  await userRepo.save([admin, ...owners, ...donors]);

  const organizationRepo = dataSource.getRepository(Organization);
  const organizations = await organizationRepo.save(
    ORGANIZATIONS.map((row) =>
      organizationRepo.create({
        name: row.name,
        slug: row.slug,
        type: row.type,
        registrationNumber: row.registrationNumber,
        issuedBy: row.issuedBy,
        category: row.category,
        mission: row.mission,
        email: `lienhe@${row.slug.slice(0, 20)}.example`,
        phone: "0900 000 000",
        address: row.address,
        province: row.province,
        // Ảnh minh họa có sẵn thay cho ảnh giấy phép (dữ liệu mẫu).
        documentUrl: "/images/cover-library.webp",
        representativeId: donors[row.representative].id,
        representativeTitle: "Giám đốc",
        status: row.status,
        ...(row.verifiedDaysAgo !== undefined
          ? { verifiedAt: at(row.verifiedDaysAgo), reviewedAt: at(row.verifiedDaysAgo), reviewedBy: admin.id }
          : {}),
        submittedAt: at((row.verifiedDaysAgo ?? 0) + 3),
      }),
    ),
  );

  const campaignRepo = dataSource.getRepository(Campaign);
  const campaigns = campaignRepo.create(
    CAMPAIGNS.map((seedRow) => ({
      title: seedRow.title,
      description: seedRow.description,
      category: seedRow.category,
      location: seedRow.location,
      ownerId: owners[seedRow.owner].id,
      organizationId: seedRow.organization !== undefined ? organizations[seedRow.organization].id : null,
      goalAmount: seedRow.goal,
      currentAmount: 0,
      backerCount: 0,
      viewCount: 0,
      startDate: at(seedRow.startedDaysAgo, 0),
      endDate: at(seedRow.startedDaysAgo - seedRow.durationDays, 23),
      status: seedRow.status,
      rejectionReason: seedRow.rejectionReason,
      // Mọi chiến dịch ngoài bản nháp đều đã qua bước gửi duyệt
      submittedAt: seedRow.status === CampaignStatus.DRAFT ? null : at(seedRow.startedDaysAgo + 2, 9),
      createdAt: at(seedRow.startedDaysAgo + 3, 8),
    })),
  );
  await campaignRepo.save(campaigns);

  // Giao dịch: rải trong khoảng chiến dịch đã chạy, tới khi đạt tỷ lệ gây quỹ mục tiêu.
  const donationRows: Array<Partial<Donation>> = [];
  let txSeq = 0;
  const addDonation = (campaign: Campaign, amount: number, status: DonationStatus, createdAt: Date) => {
    txSeq += 1;
    const donor = pick(donors);
    donationRows.push({
      userId: donor.id,
      campaignId: campaign.id,
      amount,
      currency: "VND",
      status,
      paymentMethod: "wallet",
      transactionId: `TX-SEED-${String(txSeq).padStart(6, "0")}`,
      idempotencyKey: `seed-${txSeq}-${campaign.id.slice(0, 8)}`,
      isAnonymous: random() < 0.25,
      // Khoảng 1/5 khoản thành công để lại lời động viên công khai.
      message: status === DonationStatus.COMPLETED && random() < 0.2 ? pick(SUPPORT_MESSAGES) : undefined,
      completedAt: status === DonationStatus.COMPLETED ? createdAt : undefined,
      createdAt,
      updatedAt: createdAt,
    });
  };

  CAMPAIGNS.forEach((seedRow, index) => {
    const campaign = campaigns[index];
    if (!PUBLISHED.includes(seedRow.status) || seedRow.fundedRatio <= 0) return;
    const activeDays = Math.max(1, Math.min(seedRow.durationDays, seedRow.startedDaysAgo));
    const target = seedRow.goal * seedRow.fundedRatio;
    // Khoản lớn hơn cho mục tiêu lớn để số giao dịch hợp lý (≈ 10–60 lượt).
    const scale = Math.max(1, Math.round(seedRow.goal / (60 * M)));
    let raised = 0;
    while (raised < target) {
      const amount = Math.min(pick(AMOUNTS) * scale, Math.max(100_000, Math.round((target - raised) / 100_000) * 100_000));
      const daysAgo = seedRow.startedDaysAgo - Math.floor(random() * activeDays);
      addDonation(campaign, amount, DonationStatus.COMPLETED, at(Math.max(0, daysAgo), 7 + Math.floor(random() * 14)));
      raised += amount;
      // Thỉnh thoảng có giao dịch không thành: thất bại / hết hạn / bị hủy.
      if (random() < 0.12) {
        const status = pick([DonationStatus.FAILED, DonationStatus.EXPIRED, DonationStatus.CANCELLED]);
        addDonation(campaign, pick(AMOUNTS), status, at(Math.max(0, daysAgo), 6 + Math.floor(random() * 15)));
      }
    }
  });
  await dataSource.getRepository(Donation).save(donationRows, { chunk: 200 });

  // Số liệu quỹ sinh từ giao dịch đã xác nhận (cùng quy tắc với donations.service:
  // mỗi giao dịch completed cộng amount vào currentAmount và +1 backerCount), không gõ cứng.
  for (const campaign of campaigns) {
    const completed = donationRows.filter(
      (row) => row.campaignId === campaign.id && row.status === DonationStatus.COMPLETED,
    );
    campaign.currentAmount = completed.reduce((sum, row) => sum + Number(row.amount), 0);
    campaign.backerCount = completed.length;
  }

  // Lượt xem theo ngày (60 ngày gần nhất trong thời gian chạy) sao cho
  // lượt ủng hộ / lượt xem ≈ tỷ lệ chuyển đổi khai báo; view_count = tổng.
  const viewRows: Array<[string, string, number]> = [];
  CAMPAIGNS.forEach((seedRow, index) => {
    const campaign = campaigns[index];
    if (!PUBLISHED.includes(seedRow.status) || seedRow.conversion <= 0) return;
    const totalViews = Math.round(Math.max(campaign.backerCount, 1) / seedRow.conversion);
    const lastDay = Math.max(0, seedRow.startedDaysAgo - seedRow.durationDays);
    const firstDay = Math.min(seedRow.startedDaysAgo, 59);
    if (firstDay < lastDay) {
      campaign.viewCount = totalViews;
      return;
    }
    const days = Array.from({ length: firstDay - lastDay + 1 }, (_, i) => firstDay - i);
    const weights = days.map(() => 0.5 + random());
    const weightSum = weights.reduce((sum, w) => sum + w, 0);
    let assigned = 0;
    days.forEach((daysAgo, i) => {
      const views = i === days.length - 1 ? totalViews - assigned : Math.round((weights[i] / weightSum) * totalViews);
      assigned += views;
      if (views > 0) viewRows.push([campaign.id, at(daysAgo, 12).toISOString().slice(0, 10), views]);
    });
    campaign.viewCount = totalViews;
  });
  await campaignRepo.save(campaigns);
  for (let i = 0; i < viewRows.length; i += 200) {
    const chunk = viewRows.slice(i, i + 200);
    await dataSource.query(
      `INSERT INTO campaign_view_daily (campaign_id, view_date, views) VALUES ${chunk.map(() => "(?, ?, ?)").join(", ")}`,
      chunk.flat(),
    );
  }

  // Kế hoạch theo mốc cho vài chiến dịch đang/đã chạy (minh bạch tiến độ).
  const milestoneRepo = dataSource.getRepository(Milestone);
  const milestoneRows: Array<Partial<Milestone>> = [];
  MILESTONE_CAMPAIGNS.forEach((index) => {
    const seedRow = CAMPAIGNS[index];
    const campaign = campaigns[index];
    const finished = seedRow.status === CampaignStatus.SUCCESS;
    const steps = ["Khảo sát và chốt nhà cung cấp", "Triển khai giai đoạn 1", "Hoàn thiện và báo cáo quyết toán"];
    steps.forEach((title, step) => {
      const done = finished || step === 0;
      // Kịch bản demo "chậm tiến độ": mốc 2 của phòng khám lưu động quá hạn 12 ngày, chưa giải trình.
      const overdueDemo = index === 3 && step === 1;
      milestoneRows.push({
        campaignId: campaign.id,
        title,
        description: `${title} cho dự án "${seedRow.title}".`,
        targetDate: overdueDemo ? at(12, 0) : at(seedRow.startedDaysAgo - seedRow.durationDays - 10 - step * 20, 0),
        budget: Math.round((seedRow.goal * [0.2, 0.5, 0.3][step]) / 100_000) * 100_000,
        sortOrder: step,
        isCompleted: done,
        // Dự án đã xong: làm từng mốc sau khi kết thúc gây quỹ và thu tiền, trước hạn mốc 2 ngày.
        completedAt: done
          ? at(Math.max(0, finished
              ? seedRow.startedDaysAgo - seedRow.durationDays - FIRST_EXPENSE_DAYS - step * 20
              : seedRow.startedDaysAgo - 10))
          : undefined,
      });
    });
  });
  const milestones = await milestoneRepo.save(milestoneRows.map((row) => milestoneRepo.create(row)));

  // Nhật ký tiến độ: mỗi mốc đã hoàn thành có một bài cập nhật; dự án đã thu tiền thì kèm khoản chi và chứng từ.
  // Tổng chi mỗi chiến dịch = 60% ngân sách các mốc đã xong, luôn nhỏ hơn số đã huy động.
  const mediaRepo = dataSource.getRepository(MediaFile);
  const updateRepo = dataSource.getRepository(MilestoneUpdate);
  const attachmentRepo = dataSource.getRepository(MilestoneUpdateAttachment);
  let updateCount = 0;
  let receiptSeq = 0;
  for (const milestone of milestones) {
    if (!milestone.isCompleted) continue;
    const campaignIndex = campaigns.findIndex((campaign) => campaign.id === milestone.campaignId);
    const postedAt = milestone.completedAt ?? at(1);
    const funded = campaigns[campaignIndex].status === CampaignStatus.SUCCESS;
    const update = await updateRepo.save(
      updateRepo.create({
        milestoneId: milestone.id,
        content: funded ? (UPDATE_CONTENTS[milestone.sortOrder] ?? UPDATE_CONTENTS[0]) : UNFUNDED_UPDATE,
        imageUrl: UPDATE_PHOTOS[campaignIndex],
        expenseAmount: funded ? Math.round((Number(milestone.budget ?? 0) * 0.6) / 100_000) * 100_000 : undefined,
        createdAt: postedAt,
        updatedAt: postedAt,
      }),
    );
    updateCount += 1;
    if (!funded) continue;
    for (const [order, sample] of RECEIPT_SAMPLES.entries()) {
      receiptSeq += 1;
      const media = await mediaRepo.save(
        mediaRepo.create({
          ownerId: campaigns[campaignIndex].ownerId,
          storageKey: `seed/receipt-${String(receiptSeq).padStart(4, "0")}.svg`,
          mimeType: "image/svg+xml",
          sizeBytes: 2048,
          purpose: MediaPurpose.EXPENSE_RECEIPT,
          originalName: `${sample.caption}.svg`,
          createdAt: postedAt,
        }),
      );
      await attachmentRepo.save(
        attachmentRepo.create({
          milestoneUpdateId: update.id,
          mediaFileId: media.id,
          url: sample.url,
          caption: sample.caption,
          sortOrder: order,
          createdAt: postedAt,
        }),
      );
    }
  }
  // Chiến dịch trình diễn (rau sạch hữu cơ): thêm một bài báo tin gần đây cho mốc đang làm.
  const showcase = campaigns[1];
  const showcaseNext = milestones.find((row) => row.campaignId === showcase.id && !row.isCompleted);
  if (showcaseNext) {
    await updateRepo.save(
      updateRepo.create({
        milestoneId: showcaseNext.id,
        content: "Buổi giới thiệu kỹ thuật canh tác hữu cơ đầu tiên đã có 42 hộ tham gia và đăng ký. Dự án chưa thu tiền nên chưa có khoản chi nào; hóa đơn sẽ được đăng ngay khi thanh toán.",
        imageUrl: "/images/cover-farm.webp",
        createdAt: at(2, 16),
        updatedAt: at(2, 16),
      }),
    );
    updateCount += 1;
  }

  // Theo dõi: người ủng hộ theo dõi một vài chiến dịch đang gây quỹ.
  const followRows: Array<Partial<CampaignFollow>> = [];
  const followable = campaigns.filter((campaign) => campaign.status === CampaignStatus.ACTIVE);
  for (const donor of donors) {
    const chosen = new Set<string>();
    while (chosen.size < 3) chosen.add(pick(followable).id);
    for (const campaignId of chosen) followRows.push({ userId: donor.id, campaignId });
  }
  await dataSource.getRepository(CampaignFollow).save(followRows);

  // Kiểm duyệt nội dung: vài bình luận (có một bình luận rác) và báo cáo vi phạm đủ trạng thái.
  const activeCampaigns = campaigns.filter((campaign) => campaign.status === CampaignStatus.ACTIVE);
  const commentRepo = dataSource.getRepository(CampaignComment);
  const [spamComment] = await commentRepo.save([
    commentRepo.create({
      campaignId: activeCampaigns[0].id,
      userId: donors[5].id,
      content: "Kiếm tiền online 500k/ngày tại nhà, không cần vốn. Liên hệ Zalo 0987 xxx xxx để được hướng dẫn!",
      status: CommentStatus.VISIBLE,
      createdAt: at(2, 20),
    }),
    commentRepo.create({
      campaignId: activeCampaigns[0].id,
      userId: donors[0].id,
      content: "Mong dự án sớm đạt mục tiêu, mình sẽ chia sẻ cho bạn bè cùng ủng hộ.",
      status: CommentStatus.VISIBLE,
      createdAt: at(4, 10),
    }),
  ]);
  // Hỏi đáp trên chiến dịch trình diễn: câu hỏi của người ủng hộ và trả lời của chủ dự án.
  const qaSeeds = [
    { asker: 1, daysAgo: 9, question: "Rau sau khi thu hoạch sẽ được bán cho đơn vị nào, đã có cam kết bao tiêu chưa?", answer: "Nhóm đã ký biên bản ghi nhớ với 4 bếp ăn trường học trong huyện. Hợp đồng chính thức sẽ được đăng trong nhật ký tiến độ khi ký xong." },
    { asker: 4, daysAgo: 5, question: "Nếu không đạt đủ mục tiêu thì số tiền đã góp được xử lý thế nào?", answer: "Theo quy định của Góp Mầm, chiến dịch không đạt mục tiêu thì người ủng hộ được yêu cầu hoàn tiền. Nhóm cũng cam kết báo cáo chi tiết mọi khoản đã chi." },
  ];
  for (const row of qaSeeds) {
    const question = await commentRepo.save(
      commentRepo.create({ campaignId: showcase.id, userId: donors[row.asker].id, kind: CommentKind.QUESTION, content: row.question, status: CommentStatus.VISIBLE, createdAt: at(row.daysAgo, 10) }),
    );
    await commentRepo.save(
      commentRepo.create({ campaignId: showcase.id, userId: showcase.ownerId, parentId: question.id, kind: CommentKind.COMMENT, content: row.answer, status: CommentStatus.VISIBLE, createdAt: at(row.daysAgo, 15) }),
    );
  }
  await commentRepo.save(
    commentRepo.create({ campaignId: showcase.id, userId: donors[6].id, kind: CommentKind.COMMENT, content: "Mình ở Đà Lạt, sẵn sàng hỗ trợ nhóm một buổi tập huấn về ủ phân hữu cơ nếu cần.", status: CommentStatus.VISIBLE, createdAt: at(3, 19) }),
  );

  const reportRepo = dataSource.getRepository(Report);
  const reportRows = [
    { campaignId: activeCampaigns[1].id, reporterId: donors[1].id, reason: ReportReason.FRAUD, status: ReportStatus.PENDING, createdAt: at(1, 15),
      description: "Ảnh minh họa của chiến dịch trùng với ảnh trong một bài báo năm 2023, nghi lấy ảnh trên mạng chứ không phải ảnh thật của dự án." },
    { campaignId: activeCampaigns[0].id, commentId: spamComment.id, reporterId: donors[2].id, reason: ReportReason.SPAM, status: ReportStatus.PENDING, createdAt: at(1, 21),
      description: "Bình luận quảng cáo kiếm tiền online, kèm số điện thoại lạ, không liên quan tới dự án." },
    { campaignId: activeCampaigns[2].id, reporterId: donors[3].id, reason: ReportReason.MISINFORMATION, status: ReportStatus.REVIEWING, createdAt: at(3, 9),
      description: "Số học sinh hưởng lợi nêu trong mô tả không khớp với số liệu trường đã công bố trên trang thông tin của xã." },
    { campaignId: activeCampaigns[3].id, reporterId: donors[4].id, reason: ReportReason.INAPPROPRIATE, status: ReportStatus.DISMISSED, createdAt: at(9, 14),
      description: "Ảnh đại diện của chiến dịch có hình trẻ em, tôi cho rằng không phù hợp để đăng công khai.",
      adminNotes: "Đã đối chiếu: hình ảnh do chủ dự án tự chụp tại địa phương, không có nội dung phản cảm. Không vi phạm.",
      resolvedBy: admin.id, resolvedAt: at(8, 10) },
    { campaignId: activeCampaigns[1].id, reporterId: donors[6].id, reason: ReportReason.OTHER, status: ReportStatus.RESOLVED, createdAt: at(15, 11),
      description: "Chiến dịch đã báo hoàn thành mốc 1 nhưng chưa thấy ảnh hay tài liệu khảo sát nào được đăng.",
      adminNotes: "Chủ dự án chưa đăng ảnh cho mốc 1. Đã yêu cầu bổ sung; chủ dự án đã đăng ảnh khảo sát sau 2 ngày.",
      resolvedBy: admin.id, resolvedAt: at(13, 16) },
  ];
  await reportRepo.save(reportRows.map((row) => reportRepo.create(row)));

  const completedCount = donationRows.filter((row) => row.status === DonationStatus.COMPLETED).length;
  console.log(
    `Seeded: ${1 + owners.length + donors.length} users, ${organizations.length} organizations, ${campaigns.length} campaigns, ` +
      `${donationRows.length} donations (${completedCount} completed), ${viewRows.length} daily view rows, ` +
      `${milestoneRows.length} milestones, ${updateCount} progress updates, ${followRows.length} follows, ${reportRows.length} reports. Password: ${SEED_PASSWORD}`,
  );
  // Cộng tác viên tổ chức, dự án do tổ chức thực hiện và mức quà tặng.
  await seedOrganizationExtras(dataSource);
  await markVerifiedCreators(dataSource);
  // Dự án đang gây quỹ chỉ có cam kết; tiền thu sau khi dự án kết thúc và đạt mục tiêu.
  await normalizeSamplePledges(dataSource);
  await dataSource.destroy();
  console.log("Done!");
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
