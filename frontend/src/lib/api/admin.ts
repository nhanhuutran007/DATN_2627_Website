import { api, apiDownload, apiFetch } from "../api";
import type { ScreeningSummary } from "./automation";
import type { ApiCampaign, ApiCampaignStatus } from "./campaigns";

/** Chỉ hai vai trò; "người tạo dự án" là trạng thái xác minh (`creatorVerifiedAt`). */
export type AdminUserRole = "user" | "admin";
export type AdminCreatorFilter = "verified" | "unverified";
export type AdminUserStatus = "active" | "inactive" | "banned";
export type AdminDonationStatus =
  | "pending"
  | "completed"
  | "failed"
  | "refunded"
  | "expired"
  | "cancelled"
  | "pledged"
  | "charge_failed"
  | "released"
  | "awaiting_payment";

export type AdminOverview = {
  users: {
    total: number;
    active: number;
    banned: number;
    /** Tài khoản đã xác minh người tạo dự án. */
    creators: number;
    newThisMonth: number;
  };
  campaigns: {
    total: number;
    draft: number;
    pending: number;
    needsInfo: number;
    approved: number;
    reviewed: number;
    active: number;
    ended: number;
    success: number;
    failed: number;
    rejected: number;
  };
  donations: {
    total: number;
    completed: number;
    failed: number;
    pending: number;
    refunded: number;
    expired: number;
    cancelled: number;
    completedAmount: number;
    failedAmount: number;
  };
  successRate: number;
  risks: {
    open: number;
    high: number;
    medium: number;
  };
  topCategories: Array<{ category: string; campaigns: number; raised: number }>;
  monthly: Array<{ month: string; raised: number; donations: number }>;
};

export type AdminCampaign = ApiCampaign & {
  owner?: { id: string; name: string; email?: string } | null;
  /** Kết quả duyệt tự động mới nhất (null: chưa chấm, vd. bản nháp). */
  screening?: ScreeningSummary | null;
};

export type AdminCampaignList = {
  items: AdminCampaign[];
  total: number;
  limit: number;
  offset: number;
};

export type AdminDonation = {
  id: string;
  userId: string;
  user?: { id: string; name: string; email: string } | null;
  campaignId: string;
  campaign?: { id: string; title: string } | null;
  amount: number | string;
  currency: string;
  status: AdminDonationStatus;
  paymentMethod?: string | null;
  transactionId?: string | null;
  /** Mã nội dung chuyển khoản (khoản qua SePay). */
  transferCode?: string | null;
  message?: string | null;
  isAnonymous: boolean;
  completedAt?: string | null;
  createdAt: string;
  /** Mức cảnh báo cao nhất đang mở của chiến dịch/người ủng hộ liên quan. */
  riskLevel?: RiskLevel | null;
  /** Cảnh báo đó thuộc chiến dịch, người ủng hộ, hay cả hai. */
  riskSource?: "campaign" | "user" | "both" | null;
};

export type AdminDonationList = {
  items: AdminDonation[];
  total: number;
  limit: number;
  offset: number;
};

export type AdminUser = {
  id: string;
  name: string;
  email: string;
  role: AdminUserRole;
  status: AdminUserStatus;
  emailVerified: boolean;
  /** Thời điểm xác minh người tạo dự án; null = chưa. */
  creatorVerifiedAt?: string | null;
  createdAt: string;
  /** Tài khoản đã xóa (ẩn danh hóa). */
  deletedAt?: string | null;
};

export type AdminUserDetail = {
  user: AdminUser & {
    phone: string | null;
    organization: string | null;
    bio: string | null;
    avatar: string | null;
    legalName: string | null;
  };
  campaigns: {
    total: number;
    byStatus: Partial<Record<ApiCampaignStatus, number>>;
    raisedAmount: number;
    recent: Array<{
      id: string;
      title: string;
      status: ApiCampaignStatus;
      category: string;
      goalAmount: number | string;
      currentAmount: number | string;
      backerCount: number;
      endDate: string;
      createdAt: string;
    }>;
  };
  donations: { count: number; amount: number };
  /** Quyền cam kết trả sau (số lần bỏ cam kết, giới hạn đang áp dụng). */
  /** Lý do chưa cấp quyền quản trị được (rỗng = cấp được). */
  adminGrantBlockers?: string[];
  pledgeStanding?: AdminPledgeStanding;
  pledgeResetAt?: string | null;
  openRisks: Array<{ id: string; entityType: "campaign" | "user"; entityName: string; level: RiskLevel; score: number }>;
};

export type AdminPledgeStanding = {
  abandoned: number;
  expiredCount: number;
  paidCount: number;
  tier: "good" | "warned" | "limited" | "blocked";
  maxOpenCampaigns: number;
  openCampaigns: number;
  canPledge: boolean;
  newAccount: boolean;
};

/** Mở lại quyền cam kết trả sau (cần mã OTP). */
export function resetPledgeStanding(id: string, reason?: string): Promise<AdminPledgeStanding> {
  return api.post<AdminPledgeStanding>(`/admin/users/${encodeURIComponent(id)}/pledge-reset`, reason ? { reason } : {});
}

export type PledgeSuspectSignal =
  | "shared_ip_owner"
  | "same_bank_owner"
  | "shared_ip_group"
  | "shared_device"
  | "dormant"
  | "shared_nat_owner"
  | "same_subnet"
  | "hosting_ip"
  | "new_account"
  | "single_campaign"
  | "burst"
  | "unpaid"
  | "large_amount"
  | "high_volume"
  | "failed_payments"
  | "model_flagged";

export type PledgeSuspect = {
  userId: string;
  name: string;
  email: string;
  accountCreatedAt: string;
  firstPledgeAt: string | null;
  amount: number;
  openPledges: number;
  /** `none`: chưa có khoản nào thành công (vd. chỉ có đơn thanh toán thất bại). */
  status: "open" | "expired" | "paid" | "none";
  signals: PledgeSuspectSignal[];
  /** Nhà mạng / quốc gia đã dùng; rỗng khi máy chủ chưa cài dữ liệu GeoIP. */
  networks: SuspectNetwork[];
  /** Minh chứng cho `same_subnet`: dải mạng, số IP khác nhau và những người cùng dải. */
  subnets: SuspectSubnet[];
  /** Minh chứng chung IP (nêu theo dải mạng, không có IP cụ thể). */
  sharedIps: SuspectSharedIp[];
  /** Chỉ có khi mang dấu hiệu `hosting_ip`; nhà cung cấp ở `networks`. */
  hosting: { addresses: number; lastUsedAt: string | null } | null;
  sharedBanks: SuspectSharedBank[];
  /** Chỉ có khi mang dấu hiệu `large_amount`: khoản lớn nhất của người này so với trung vị của dự án. */
  largeAmount?: { amount: number; median: number; ratio: number } | null;
  /** Từng khoản đã thanh toán, hoàn được ngay trong danh sách khi dự án chưa giải ngân. */
  paidDonations: SuspectPaidDonation[];
  /** Số liệu khi lý do của cảnh báo chỉ thẳng vào người này. */
  named?: {
    highVolume?: number;
    failedPayments?: { count: number; lastAt: string | null };
  };
};

export type SuspectPaidDonation = {
  id: string;
  amount: number;
  paymentMethod: string | null;
  transferCode: string | null;
  paidAt: string | null;
};

export type SuspectSharedIp = {
  range: string;
  network: SuspectNetwork | null;
  publicNetwork: boolean;
  withOwner: boolean;
  ownerLastUsedAt: string | null;
  lastUsedAt: string | null;
  peers: Array<{ userId: string; name: string }>;
};

export type BankUse = { bankName: string | null; source: "profile" | "payout" | "refund" };
export type SuspectSharedBank = { last4: string; owner: BankUse[]; backer: BankUse[] };

export type CountryChange = {
  from: { network: SuspectNetwork; at: string };
  to: { network: SuspectNetwork; at: string };
};

export type SuspectSubnet = {
  range: string;
  addresses: number;
  peers: Array<{ userId: string; name: string }>;
};

export type SuspectNetwork = {
  country: string | null;
  asn: number | null;
  org: string | null;
  kind: "hosting" | "mobile" | "access" | null;
};

export type PledgeIntegrity = {
  features: Record<string, number>;
  reasons: RiskReason[];
  score: number;
  suspects: PledgeSuspect[];
  /** Các lần chủ dự án đổi quốc gia IP quá nhanh, mới nhất trước. */
  countryChanges: CountryChange[];
  /** Đã giải ngân cho chủ dự án: không hoàn tiền qua hệ thống được nữa. */
  disbursed: boolean;
  /**
   * `direct`: lý do chỉ ra được từng người; `ring` / `combined`: liệt kê người có ít nhất một dấu hiệu;
   * `everyone`: không ai có dấu hiệu riêng nên nêu những người đã cam kết.
   */
  basis: "direct" | "ring" | "combined" | "everyone";
};

/** Tài khoản nghi là clone cam kết thổi phồng một chiến dịch (tính lại lúc xem). */
export function fetchPledgeSuspects(campaignId: string): Promise<PledgeIntegrity> {
  return api.get<PledgeIntegrity>(`/admin/campaigns/${encodeURIComponent(campaignId)}/pledge-suspects`);
}

/** Hủy cam kết chưa trả của các tài khoản đã chọn (tùy chọn khóa luôn); cần OTP. */
export function voidSuspectPledges(
  campaignId: string,
  input: { userIds: string[]; lockAccounts: boolean; reason: string },
): Promise<{ cancelled: number; amount: number; locked: number }> {
  return api.post(`/admin/campaigns/${encodeURIComponent(campaignId)}/pledge-suspects/void`, input);
}

export async function fetchAdminUserDetail(id: string): Promise<AdminUserDetail> {
  return api.get<AdminUserDetail>(`/admin/users/${encodeURIComponent(id)}`);
}

export type AdminUserList = {
  items: AdminUser[];
  total: number;
  limit: number;
  offset: number;
};

export type AuditLogEntry = {
  id: string;
  userId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: string;
  /** Tên/email người thực hiện (null nếu hệ thống hoặc tài khoản đã xóa). */
  actor?: { name: string; email: string } | null;
  /** Tên đối tượng (chiến dịch, người dùng, lĩnh vực, mốc) nếu còn tồn tại. */
  entityLabel?: string | null;
};

export type AuditLogList = {
  items: AuditLogEntry[];
  total: number;
  limit: number;
  offset: number;
};

export type AuditLogQuery = {
  action?: string;
  entity?: string;
  entityId?: string;
  userId?: string;
  group?: "auth" | "account" | "finance" | "content" | "system";
  hideSessions?: "true";
  /** yyyy-mm-dd theo giờ Việt Nam */
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
};

export type ModerateDecision = Extract<
  ApiCampaignStatus,
  "approved" | "active" | "rejected" | "needs_info" | "paused" | "ended" | "cancelled"
>;

export type RiskLevel = "high" | "medium" | "low";
export type RiskStatus = "open" | "resolved" | "dismissed";
export type RiskMethod = "ai" | "rule" | "receipt";

export type RiskReason = {
  group: string;
  label: string;
  weight: number;
  /** Cặp ảnh để đối chiếu; chỉ có ở cảnh báo chứng từ. */
  images?: { current: string; matched: string };
  /** Tài khoản đứng sau nguyên nhân (vd. cam kết bị mô hình chấm rủi ro nhất); `deleted`: đã xóa, chỉ còn mã. */
  subject?: { userId: string; name: string; deleted?: boolean };
  /** Phần điểm rủi ro cuối do nguyên nhân này đóng góp (0 = không cộng vào điểm). */
  contribution?: number;
};

export type AdminRiskAlert = {
  id: string;
  entityType: "campaign" | "user";
  entityId: string;
  entityName: string;
  level: RiskLevel;
  score: number;
  method: RiskMethod;
  reasons: RiskReason[];
  evidences: Record<string, number>;
  status: RiskStatus;
  /** Chỉ có ở cảnh báo chiến dịch còn tồn tại. */
  campaign?: { ownerId: string; status: ApiCampaignStatus };
  /** Chỉ có ở cảnh báo về tài khoản. */
  account?: Pick<AdminUser, "email" | "role" | "status">;
  /** Quản trị viên đã quyết định; null khi đang mở hoặc lần quét tự đóng vì hết dấu hiệu. */
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AdminRiskList = {
  items: AdminRiskAlert[];
  total: number;
  limit: number;
  offset: number;
};

export type RiskQuery = {
  status?: RiskStatus;
  level?: RiskLevel;
  entityType?: AdminRiskAlert["entityType"];
  method?: RiskMethod;
  /** Chỉ cảnh báo đã đóng: do quản trị viên quyết định hay do lần quét tự đóng. */
  closedBy?: "admin" | "system";
  q?: string;
  limit?: number;
  offset?: number;
};

export async function fetchAdminRisks(query: RiskQuery = {}): Promise<AdminRiskList> {
  const params = toParams(query);
  return api.get<AdminRiskList>(`/admin/risks${params ? `?${params}` : ""}`);
}

export async function generateRiskWarnings(): Promise<{
  aiAvailable: boolean;
  scanned: number;
  flagged: number;
}> {
  return api.post("/admin/risks/generate");
}

export async function setRiskStatus(id: string, status: RiskStatus, notes?: string): Promise<AdminRiskAlert> {
  return api.patch<AdminRiskAlert>(`/admin/risks/${encodeURIComponent(id)}/status`, { status, notes });
}

/** Số việc cần xử lý cho badge trên sidebar quản trị. */
export type AdminNavCounts = {
  pendingCampaigns: number;
  openRisks: number;
  openNetworkAlerts: number;
  openReports: number;
  reportedComments: number;
  stalePendingSepay: number;
  pendingRefunds: number;
  pendingOrganizations: number;
  /** Chiến dịch tạm dừng quá 7 ngày, cần cho tiếp tục hoặc đình chỉ. */
  stalePausedCampaigns: number;
  ledgerMismatches: number;
  daysSinceBackup: number | null;
};

export function fetchAdminNavCounts(): Promise<AdminNavCounts> {
  return api.get<AdminNavCounts>("/admin/nav-counts");
}

/** Số tháng chọn được cho biểu đồ dòng tiền (khớp backend `OVERVIEW_MONTH_OPTIONS`). */
export const OVERVIEW_MONTH_OPTIONS = [3, 6, 12, 24] as const;
export type OverviewMonths = (typeof OVERVIEW_MONTH_OPTIONS)[number];

export async function fetchAdminOverview(months: OverviewMonths = 6): Promise<AdminOverview> {
  return api.get<AdminOverview>(`/admin/overview?${toParams({ months })}`);
}

export async function fetchAdminCampaigns(query: {
  status?: ApiCampaignStatus;
  q?: string;
  category?: string;
  minGoal?: number;
  maxGoal?: number;
  sort?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<AdminCampaignList> {
  const params = toParams(query);
  return api.get<AdminCampaignList>(`/admin/campaigns${params ? `?${params}` : ""}`);
}

export async function fetchAdminDonations(query: {
  status?: AdminDonationStatus;
  /** Chỉ giao dịch của chiến dịch/người ủng hộ đang có cảnh báo rủi ro. */
  flagged?: boolean;
  /** Tìm theo chiến dịch, người ủng hộ (tên/email) hoặc mã giao dịch. */
  q?: string;
  minAmount?: number;
  maxAmount?: number;
  limit?: number;
  offset?: number;
} = {}): Promise<AdminDonationList> {
  const { flagged, ...rest } = query;
  const params = toParams({ ...rest, flagged: flagged ? "true" : undefined });
  return api.get<AdminDonationList>(`/admin/donations${params ? `?${params}` : ""}`);
}

export async function fetchAdminUsers(query: {
  q?: string;
  role?: AdminUserRole;
  status?: AdminUserStatus;
  creator?: AdminCreatorFilter;
  limit?: number;
  offset?: number;
} = {}): Promise<AdminUserList> {
  const params = toParams(query);
  return api.get<AdminUserList>(`/admin/users${params ? `?${params}` : ""}`);
}

export async function setUserStatus(
  id: string,
  status: AdminUserStatus,
  reason?: string,
): Promise<AdminUser> {
  return api.patch<AdminUser>(`/admin/users/${encodeURIComponent(id)}/status`, { status, reason });
}

/** Đổi vai trò tài khoản (cần OTP — `apiFetch` tự mở hộp nhập mã). */
export function setUserRole(id: string, role: AdminUser["role"]): Promise<AdminUser> {
  return api.patch<AdminUser>(`/users/${encodeURIComponent(id)}/role`, { role });
}

/** Xóa hẳn tài khoản chưa có hoạt động (cần OTP); server trả 409 nếu đã có lịch sử. */
export function deleteUser(id: string): Promise<void> {
  return api.del<void>(`/users/${encodeURIComponent(id)}`);
}

export async function fetchAuditLogs(query: AuditLogQuery = {}): Promise<AuditLogList> {
  const params = toParams(query);
  return api.get<AuditLogList>(`/admin/audit-logs${params ? `?${params}` : ""}`);
}

export async function moderateCampaign(
  id: string,
  status: ModerateDecision,
  reason?: string,
  /** Quy tắc bị vi phạm (bắt buộc khi từ chối hoặc đình chỉ). */
  code?: string,
): Promise<ApiCampaign> {
  const body: Record<string, string> = { status };
  if (reason && reason.trim()) {
    body.reason = reason.trim();
  }
  if (code) body.code = code;
  return api.patch<ApiCampaign>(`/campaigns/${encodeURIComponent(id)}/moderate`, body);
}

function toParams(
  query: Record<string, string | number | undefined>,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === "") continue;
    params.set(key, String(value));
  }
  return params.toString();
}

/** Tối đa dự án nổi bật cùng lúc (khớp backend `MAX_FEATURED`). */
export const MAX_FEATURED = 6;

/** Chọn/bỏ dự án nổi bật ở trang chủ. */
export function setCampaignFeatured(id: string, featured: boolean): Promise<ApiCampaign> {
  return api.patch<ApiCampaign>(`/admin/campaigns/${encodeURIComponent(id)}/featured`, { featured });
}

async function saveDownload(path: string, fallbackName: string): Promise<void> {
  const { blob, filename } = await apiDownload(path);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename ?? fallbackName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Tải bản sao lưu toàn bộ dữ liệu (.json.gz). */
export function downloadBackup(): Promise<void> {
  return saveDownload("/admin/backup/export", "gopmam-sao-luu.json.gz");
}

export type RestoreBackupResult = { tables: number; rows: number; createdAt: string };

export type BackupStatus = {
  /** Phiên bản cấu trúc CSDL hiện tại; file sao lưu phải trùng mới khôi phục được. */
  schemaVersion: string | null;
  maxBytes: number;
  lastBackup: { createdAt: string; by: string | null; rows: number | null; bytes: number | null } | null;
};

export function fetchBackupStatus(): Promise<BackupStatus> {
  return api.get<BackupStatus>("/admin/backup/status");
}

/** Ghi đè toàn bộ dữ liệu bằng file sao lưu; `confirm` phải là chuỗi xác nhận. */
export function restoreBackup(file: File, confirm: string): Promise<RestoreBackupResult> {
  const form = new FormData();
  form.append("file", file);
  form.append("confirm", confirm);
  return apiFetch<RestoreBackupResult>("/admin/backup/restore", { method: "POST", body: form });
}

/** CSV thống kê theo chiến dịch (không dữ liệu cá nhân, chủ dự án giả danh). */
export function downloadCampaignStatsCsv(): Promise<void> {
  return saveDownload("/admin/exports/campaigns", "thong-ke-chien-dich.csv");
}

/** CSV ủng hộ theo ngày × lĩnh vực trong khoảng ngày (mặc định 30 ngày). */
export function downloadDailyDonationsCsv(range: { from?: string; to?: string }): Promise<void> {
  const params = new URLSearchParams();
  if (range.from) params.set("from", range.from);
  if (range.to) params.set("to", range.to);
  const qs = params.toString();
  return saveDownload(`/admin/exports/donations-daily${qs ? `?${qs}` : ""}`, "ung-ho-theo-ngay.csv");
}
