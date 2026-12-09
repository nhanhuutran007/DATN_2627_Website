import { api, getStoredUser, updateStoredUser } from "../api";

/** Hồ sơ của chính người dùng (`GET /users/me`, có email/số điện thoại). */
export type MyProfile = {
  id: string;
  name: string;
  email: string;
  role: "user" | "admin";
  emailVerified: boolean;
  /** Họ tên pháp lý khai khi xác minh người tạo dự án. */
  legalName?: string | null;
  avatar?: string | null;
  bio?: string | null;
  phone?: string | null;
  organization?: string | null;
  /** Liên hệ công khai cho nút "Liên hệ" ở trang dự án. */
  contactEmail?: string | null;
  contactPhone?: string | null;
  contactAddress?: string | null;
  createdAt: string;
};

export type ProfileUpdate = {
  name: string;
  avatar: string;
  bio: string;
  phone: string;
  organization: string;
  contactEmail: string;
  contactPhone: string;
  contactAddress: string;
};

export function fetchMyProfile(): Promise<MyProfile> {
  return api.get<MyProfile>("/users/me");
}

/** Lưu hồ sơ; đồng bộ tên hiển thị trong phiên (header dùng tên này). */
export async function updateMyProfile(id: string, update: ProfileUpdate): Promise<MyProfile> {
  const saved = await api.patch<MyProfile>(`/users/${id}`, update);
  const stored = getStoredUser();
  if (stored && stored.id === saved.id && stored.name !== saved.name) {
    updateStoredUser({ ...stored, name: saved.name });
  }
  return saved;
}

export type CreatorRequirement = "email_verified" | "legal_name" | "phone" | "terms";

/** Xác minh người tạo dự án (`GET /users/me/creator-verification`): điều kiện gửi duyệt + hoạt động thật. */
export type CreatorVerification = {
  verified: boolean;
  verifiedAt: string | null;
  legalName: string | null;
  phone: string | null;
  emailVerified: boolean;
  missing: CreatorRequirement[];
  activity: { launchedCampaigns: number; backedCampaigns: number };
};

export const CREATOR_VERIFICATION_REQUIRED = "creator_verification_required";

export function fetchCreatorVerification(): Promise<CreatorVerification> {
  return api.get<CreatorVerification>("/users/me/creator-verification");
}

/** Xác minh một lần; cập nhật phiên để nhãn ở header đổi ngay thành "Người tạo dự án". */
export async function verifyCreator(input: { legalName: string; phone: string; acceptTerms: true }): Promise<CreatorVerification> {
  const status = await api.post<CreatorVerification>("/users/me/creator-verification", input);
  const stored = getStoredUser();
  if (stored && status.verified && !stored.creatorVerified) updateStoredUser({ ...stored, creatorVerified: true });
  return status;
}

/** Tài khoản ngân hàng mặc định của chính mình (Cài đặt › Tài khoản). */
export type MyBankAccount = {
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
  updatedAt: string;
};

export type BankAccountInput = Omit<MyBankAccount, "updatedAt">;

export async function fetchMyBankAccount(): Promise<MyBankAccount | null> {
  return (await api.get<{ account: MyBankAccount | null }>("/users/me/bank-account")).account;
}

/** Lưu/đổi cần mã OTP gửi email (hộp nhập mã tự mở). */
export function saveMyBankAccount(input: BankAccountInput): Promise<MyBankAccount> {
  return api.put<MyBankAccount>("/users/me/bank-account", input);
}

export async function deleteMyBankAccount(): Promise<void> {
  await api.del("/users/me/bank-account");
}

export type DeletionCheck = { canDelete: boolean; blockers: string[] };

/** Những việc cần xong trước khi tự xóa tài khoản. */
export function fetchDeletionCheck(): Promise<DeletionCheck> {
  return api.get<DeletionCheck>("/users/me/deletion-check");
}

/** Tự xóa tài khoản (cần OTP qua email — hộp nhập mã tự mở). */
export async function deleteMyAccount(reason?: string): Promise<void> {
  await api.del("/users/me", { body: JSON.stringify(reason ? { reason } : {}) });
}
