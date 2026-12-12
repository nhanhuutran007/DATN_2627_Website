import { api } from "../api";

export type OrganizationType = "charity_fund" | "ngo" | "social_enterprise" | "education" | "health" | "other";
export type OrganizationStatus = "pending" | "needs_info" | "verified" | "rejected" | "suspended" | "revoked";

export const ORGANIZATION_TYPE_LABEL: Record<OrganizationType, string> = {
  charity_fund: "Quỹ xã hội, quỹ từ thiện",
  ngo: "Tổ chức phi chính phủ, phi lợi nhuận",
  social_enterprise: "Doanh nghiệp xã hội",
  education: "Trường học, cơ sở giáo dục",
  health: "Bệnh viện, cơ sở y tế",
  other: "Tổ chức khác",
};

export const ORGANIZATION_STATUS_LABEL: Record<OrganizationStatus, { label: string; tone: string }> = {
  pending: { label: "Chờ xác minh", tone: "tag-amber" },
  needs_info: { label: "Cần bổ sung", tone: "tag-amber" },
  verified: { label: "Đã xác minh", tone: "tag-green" },
  rejected: { label: "Không được chấp nhận", tone: "tag-red" },
  suspended: { label: "Tạm ngưng", tone: "tag-red" },
  revoked: { label: "Đã thu hồi xác minh", tone: "tag-red" },
};

export type Organization = {
  id: string;
  slug: string;
  name: string;
  type: OrganizationType;
  registrationNumber: string;
  issuedBy: string;
  category?: string | null;
  mission: string;
  website?: string | null;
  email: string;
  phone: string;
  address: string;
  province: string;
  logoUrl?: string | null;
  representativeTitle: string;
  status: OrganizationStatus;
  verifiedAt?: string | null;
  submittedAt: string;
  createdAt: string;
  /** Chỉ có ở API của người đại diện và admin. */
  documentUrl?: string;
  /** Tài khoản ngân hàng đứng tên tổ chức (chỉ người đại diện và admin); null = hồ sơ cũ chưa khai báo. */
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankAccountName?: string | null;
  reviewNotes?: string | null;
  reviewedAt?: string | null;
  /** Lần đổi email/điện thoại liên hệ gần nhất sau khi xác minh (chỉ người đại diện và admin). */
  contactChangedAt?: string | null;
  /** Kèm theo ở danh bạ công khai và danh sách admin. */
  campaignCount?: number;
  totalRaised?: number;
  representative?: { id: string; name: string; email?: string } | null;
};

export type OrganizationPayload = {
  name: string;
  type: OrganizationType;
  registrationNumber: string;
  issuedBy: string;
  category?: string;
  mission: string;
  website?: string;
  email: string;
  phone: string;
  address: string;
  province: string;
  logoUrl?: string;
  documentUrl: string;
  representativeTitle: string;
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
};

export type OrganizationPage = { items: Organization[]; total: number; limit: number; offset: number };

/** Tổ chức đã chọn trong form tạo chiến dịch (đủ để hiển thị lại và gửi `organizationId`). */
export type PickedOrganization = { id: string; slug: string; name: string; logoUrl: string | null; province?: string };

export function toPicked(organization: Organization): PickedOrganization {
  return {
    id: organization.id,
    slug: organization.slug,
    name: organization.name,
    logoUrl: organization.logoUrl ?? null,
    province: organization.province,
  };
}

/** Tổ chức đã xác minh mình được tạo dự án cho (người đại diện hoặc cộng tác viên), kèm tài khoản nhận tiền. */
export type FundableOrganization = PickedOrganization & {
  province: string;
  role: "representative" | "collaborator";
  bankName: string | null;
  bankAccountNumber: string | null;
  bankAccountName: string | null;
};

export function fetchFundableOrganizations(): Promise<FundableOrganization[]> {
  return api.get<FundableOrganization[]>("/organizations/fundable");
}

export type ReviewDecision = "verified" | "needs_info" | "rejected" | "suspended" | "revoked";

export function fetchOrganizations(query: { q?: string; type?: OrganizationType; limit?: number; offset?: number } = {}): Promise<OrganizationPage> {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.type) params.set("type", query.type);
  if (query.limit) params.set("limit", String(query.limit));
  if (query.offset) params.set("offset", String(query.offset));
  const qs = params.toString();
  return api.get<OrganizationPage>(`/organizations${qs ? `?${qs}` : ""}`);
}

export function fetchOrganization(slug: string): Promise<Organization> {
  return api.get<Organization>(`/organizations/${encodeURIComponent(slug)}`);
}

export function fetchMyOrganizations(): Promise<Organization[]> {
  return api.get<Organization[]>("/organizations/mine");
}

export function createOrganization(payload: OrganizationPayload): Promise<Organization> {
  return api.post<Organization>("/organizations", payload);
}

export function updateOrganization(id: string, payload: Partial<OrganizationPayload>): Promise<Organization> {
  return api.patch<Organization>(`/organizations/${encodeURIComponent(id)}`, payload);
}

export function fetchAdminOrganizations(query: { status?: OrganizationStatus | "open" | ""; q?: string; limit?: number; offset?: number }): Promise<OrganizationPage> {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.q) params.set("q", query.q);
  params.set("limit", String(query.limit ?? 20));
  if (query.offset) params.set("offset", String(query.offset));
  return api.get<OrganizationPage>(`/admin/organizations?${params.toString()}`);
}

/** Kết quả quyết định: kèm số dự án của tổ chức bị tạm dừng (tạm ngưng) hoặc đình chỉ/từ chối (thu hồi). */
export type OrganizationReviewResult = Organization & {
  campaignsPaused?: number;
  campaignsSuspended?: number;
  campaignsRejected?: number;
};

export function reviewOrganization(id: string, status: ReviewDecision, notes?: string): Promise<OrganizationReviewResult> {
  return api.patch<OrganizationReviewResult>(`/admin/organizations/${encodeURIComponent(id)}/review`, { status, notes });
}

/** Admin chuyển người đại diện sau khi đối chiếu giấy ủy quyền. */
export function transferOrganizationRepresentative(
  id: string,
  payload: { email: string; representativeTitle: string; reason: string },
): Promise<Organization> {
  return api.patch<Organization>(`/admin/organizations/${encodeURIComponent(id)}/representative`, payload);
}

export type BankChangeStatus = "pending" | "approved" | "rejected" | "cancelled";

export const BANK_CHANGE_STATUS_LABEL: Record<BankChangeStatus, { label: string; tone: string }> = {
  pending: { label: "Chờ quản trị viên duyệt", tone: "tag-amber" },
  approved: { label: "Đã duyệt", tone: "tag-green" },
  rejected: { label: "Không được duyệt", tone: "tag-red" },
  cancelled: { label: "Đã hủy", tone: "" },
};

export type BankAccount = { bankName: string; bankAccountNumber: string; bankAccountName: string };

/** Yêu cầu đổi tài khoản ngân hàng của tổ chức đã xác minh (người đại diện gửi, admin duyệt). */
export type BankChangeRequest = {
  id: string;
  status: BankChangeStatus;
  organization: {
    id: string;
    slug: string;
    name: string;
    email: string;
    phone: string;
    status: OrganizationStatus;
    contactChangedAt: string | null;
  };
  requester: { id: string; name: string; email: string } | null;
  oldAccount: BankAccount | null;
  newAccount: BankAccount;
  documentUrl: string;
  reason: string;
  reviewNotes: string | null;
  reviewedAt: string | null;
  syncedCampaigns: number;
  createdAt: string;
};

export function fetchLatestBankChange(organizationId: string): Promise<BankChangeRequest | null> {
  return api.get<BankChangeRequest | null>(`/organizations/${encodeURIComponent(organizationId)}/bank-change`);
}

/** Cần mã OTP; hộp nhập mã tự mở rồi gửi lại. */
export function requestBankChange(
  organizationId: string,
  payload: BankAccount & { documentUrl: string; reason: string },
): Promise<BankChangeRequest> {
  return api.post<BankChangeRequest>(`/organizations/${encodeURIComponent(organizationId)}/bank-change`, payload);
}

export function cancelBankChange(organizationId: string): Promise<void> {
  return api.del<void>(`/organizations/${encodeURIComponent(organizationId)}/bank-change`);
}

export function fetchAdminBankChanges(status: BankChangeStatus = "pending"): Promise<BankChangeRequest[]> {
  return api.get<BankChangeRequest[]>(`/admin/organizations/bank-changes?status=${status}`);
}

/** Duyệt cần mã OTP; từ chối cần lý do (≥ 10 ký tự). */
export function reviewBankChange(id: string, decision: "approved" | "rejected", notes?: string): Promise<BankChangeRequest> {
  return api.patch<BankChangeRequest>(`/admin/organizations/bank-changes/${encodeURIComponent(id)}`, { decision, notes });
}
