"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useEffect, useState } from "react";

import { useDialog } from "@/components/ui/DialogProvider";
import { Icon } from "@/components/ui/Icon";
import { LogoMark } from "@/components/ui/LogoMark";
import { NotificationBell } from "@/features/notifications/NotificationBell";
import { PAGE_SIZE, Pagination } from "@/components/ui/Pagination";
import { CategoryManager, StatsExport } from "@/features/admin/AdminContent";
import { BackupManager } from "@/features/admin/BackupManager";
import { SupportContactManager } from "@/features/admin/SupportContactManager";
import { EmailSettingsManager } from "@/features/admin/EmailSettingsManager";
import { SectionTabBar, useSectionTab, type TabBadge } from "@/features/admin/AdminTabs";
import { NetworkSecurityPanel } from "@/features/admin/NetworkSecurityPanel";
import { OrganizationBankChangeReview } from "@/features/admin/OrganizationBankChangeReview";
import { OrganizationReview } from "@/features/admin/OrganizationReview";
import { AdminFinance } from "@/features/admin/AdminFinance";
import { ReviewAutomationPanel } from "@/features/admin/AutomationSettings";
import { CampaignReviewDialog } from "@/features/admin/CampaignReviewDialog";
import { ScreeningBadge } from "@/features/admin/CampaignScreeningPanel";
import { CopyableCode, DonationDetailDialog } from "@/features/admin/DonationDetailDialog";
import { AuditLogViewer } from "@/features/admin/AuditLogViewer";
import { PledgeSuspectsDialog } from "@/features/admin/PledgeSuspectsDialog";
import { AdminAccountMenu } from "@/features/admin/AdminAccountMenu";
import { riskRuleFormula, riskScoreFormula } from "@/features/admin/riskFormulas";
import { alertButtons, closedText, subjectText } from "@/features/admin/riskActions";
import { RISK_STRENGTH_LABEL, riskFindings, riskReasonText, type RiskFinding } from "@/features/admin/riskReasons";
import { UserDetailDialog } from "@/features/admin/UserDetailDialog";
import { AccountKind } from "@/features/admin/AccountKind";
import {
  CAMPAIGN_STATUS_LABEL,
  CAMPAIGN_STATUS_TONE,
  RISK_LEVEL_LABEL,
  USER_ROLE_LABEL,
  USER_STATUS_LABEL,
} from "@/features/admin/labels";
import { ADMIN_SECTION_GROUPS, ADMIN_SECTIONS, adminHref, findAdminSection } from "@/features/admin/sections";
import { AdminDisbursements } from "@/features/admin/AdminDisbursements";
import { CampaignPredictionCard } from "@/features/campaign-stats/CampaignPredictionCard";
import {
  fetchAdminCampaigns,
  fetchAdminDonations,
  fetchAdminNavCounts,
  fetchAdminOverview,
  fetchAdminRisks,
  fetchAdminUsers,
  OVERVIEW_MONTH_OPTIONS,
  type OverviewMonths,
  generateRiskWarnings,
  MAX_FEATURED,
  moderateCampaign,
  setCampaignFeatured,
  setRiskStatus,
  setUserStatus,
  type AdminCampaign,
  type AdminCreatorFilter,
  type AdminDonation,
  type AdminNavCounts,
  type AdminOverview,
  type AdminRiskAlert,
  type AdminUser,
  type AdminUserStatus,
  type ModerateDecision,
  type RiskStatus,
} from "@/lib/api/admin";
import { logoutRequest, resolveMediaUrl } from "@/lib/api";
import type { ApiCampaignStatus } from "@/lib/api/campaigns";
import { MIN_MODERATION_REASON, MODERATION_CODE_LABEL } from "@/lib/moderation-codes";
import { fetchAdminCategories } from "@/lib/api/categories";
import { syncSepayDonation } from "@/lib/api/donations";
import { useDirectRefund } from "@/features/admin/useDirectRefund";
import {
  fetchAdminComments,
  hideComment,
  unhideComment,
  type AdminComment,
  type CommentKind,
  type CommentStatus,
} from "@/lib/api/comments";
import {
  fetchAdminReports,
  REPORT_REASON_LABEL,
  REPORT_STATUS_LABEL,
  reviewReport,
  type CampaignReport,
  type ReportReason,
  type ReportStatusFilter,
  type ReviewStatus,
} from "@/lib/api/reports";
import { useAuthUser } from "@/lib/auth";
import { formatCurrency } from "@/lib/data/campaigns";
import { paymentMethodLabel } from "@/lib/format";
import { useLocale, useT } from "@/lib/i18n/client";
import type { Translator } from "@/lib/i18n/translate";
import { useAutoDismiss } from "@/lib/use-auto-dismiss";

const DONATION_STATUS_LABEL: Record<AdminDonation["status"], string> = {
  pending: "Chờ xử lý",
  completed: "Thành công",
  failed: "Thất bại",
  refunded: "Hoàn tiền",
  expired: "Hết hạn",
  cancelled: "Đã hủy",
  pledged: "Đã cam kết (chưa trừ tiền)",
  charge_failed: "Trừ tiền thất bại",
  released: "Không trừ tiền (không đạt)",
  awaiting_payment: "Chờ người ủng hộ thanh toán",
};

const DONATION_STATUS_TONE: Record<AdminDonation["status"], string> = {
  pending: "pending",
  completed: "success",
  failed: "failed",
  refunded: "changes",
  expired: "draft",
  cancelled: "draft",
  pledged: "pending",
  charge_failed: "failed",
  released: "draft",
  awaiting_payment: "pending",
};

/** Lọc theo trạng thái, hoặc "flagged" = giao dịch có cảnh báo rủi ro đang mở. */
type DonationFilter = AdminDonation["status"] | "" | "flagged";

const MIN_REPORT_NOTES = 5;

const NAV_REFRESH_MS = 60_000;
/** Quá số ngày này chưa sao lưu thì nhắc trên sidebar (khớp trang Sao lưu). */
const BACKUP_STALE_DAYS = 7;

type NavBadge = { text: string; title: string; tone?: "warn" };

/** Badge cho từng mục sidebar; null = không có việc cần xử lý. */
function navBadge(slug: string, counts: AdminNavCounts | null, t: Translator): NavBadge | null {
  if (!counts) return null;
  const numeric = (value: number, title: string): NavBadge | null =>
    value > 0 ? { text: value > 99 ? "99+" : String(value), title: `${value} ${title}` } : null;
  switch (slug) {
    case "cho-duyet": {
      // Chiến dịch tạm dừng quá 7 ngày: cam kết người ủng hộ đang treo, nhắc admin cho tiếp tục hoặc đình chỉ.
      const stale = counts.stalePausedCampaigns ?? 0;
      if (stale === 0) return numeric(counts.pendingCampaigns, t("chiến dịch chờ duyệt"));
      const total = counts.pendingCampaigns + stale;
      return {
        text: total > 99 ? "99+" : String(total),
        title: t("{pending} chiến dịch chờ duyệt, {stale} chiến dịch tạm dừng quá 7 ngày", { pending: counts.pendingCampaigns, stale }),
        tone: "warn",
      };
    }
    case "to-chuc":
      return numeric(counts.pendingOrganizations, t("hồ sơ tổ chức chờ xác minh"));
    case "rui-ro":
      return numeric(counts.openRisks + counts.openNetworkAlerts, t("cảnh báo rủi ro chưa xử lý"));
    case "bao-cao":
      return numeric(counts.openReports + counts.reportedComments, t("báo cáo vi phạm và bình luận bị báo cáo cần xử lý"));
    case "giao-dich":
      return numeric(counts.stalePendingSepay, t("giao dịch SePay chờ quá 30 phút, nên đối soát"));
    case "hoan-rut-tien":
      return numeric(counts.pendingRefunds, t("yêu cầu hoàn tiền chờ xử lý"));
    case "doi-soat":
      return numeric(counts.ledgerMismatches, t("chiến dịch lệch sổ (lũy kế)"));
    case "cai-dat": {
      // Mục Cài đặt chứa phần Sao lưu: nhắc khi lâu chưa sao lưu.
      const backup = backupBadge(counts, t);
      return backup ? { ...backup, tone: "warn" } : null;
    }
    default:
      return null;
  }
}

/** Số việc chờ của từng tab trong mục gộp. */
function tabBadges(section: string, counts: AdminNavCounts | null, t: Translator): Record<string, TabBadge> {
  if (!counts) return {};
  const numeric = (value: number, title: string): TabBadge =>
    value > 0 ? { text: value > 99 ? "99+" : String(value), title: `${value} ${title}` } : null;
  switch (section) {
    case "rui-ro":
      return {
        "gian-lan": numeric(counts.openRisks, t("cảnh báo rủi ro chưa xử lý")),
        "an-ninh-mang": numeric(counts.openNetworkAlerts, t("cảnh báo an ninh mạng chưa xử lý")),
      };
    case "bao-cao":
      return {
        "vi-pham": numeric(counts.openReports, t("báo cáo vi phạm cần xử lý")),
        "binh-luan": numeric(counts.reportedComments, t("bình luận đang bị báo cáo")),
      };
    case "hoan-rut-tien":
      return { "hoan-tien": numeric(counts.pendingRefunds, t("yêu cầu hoàn tiền chờ xử lý")) };
    case "cai-dat":
      return { "sao-luu": backupBadge(counts, t) };
    default:
      return {};
  }
}

/** Nhắc sao lưu (dùng cho mục "Cài đặt" trên sidebar và tab "Sao lưu" bên trong). */
function backupBadge(counts: AdminNavCounts | null, t: Translator): { text: string; title: string } | null {
  if (!counts) return null;
  if (counts.daysSinceBackup === null) return { text: "!", title: t("Chưa từng sao lưu dữ liệu") };
  return counts.daysSinceBackup >= BACKUP_STALE_DAYS ? { text: "!", title: t("Đã {daysSinceBackup} ngày chưa sao lưu", { daysSinceBackup: counts.daysSinceBackup }) } : null;
}

/** Tiêu đề thẻ: "{số} {danh từ} {trạng thái đang lọc}", thay cho tên trang lặp lại. */
const CAMPAIGN_COUNT_LABEL: Record<string, string> = {
  pending: "chờ duyệt",
  approved: "đã duyệt",
  needs_info: "cần bổ sung",
  rejected: "bị từ chối",
  draft: "bản nháp",
  active: "đang gây quỹ",
  paused: "tạm dừng",
};
const RISK_COUNT_LABEL: Record<string, string> = { open: "chưa xử lý", resolved: "đã xác nhận", dismissed: "đã bỏ qua", auto: "hệ thống tự đóng" };
const REPORT_COUNT_LABEL: Record<string, string> = {
  open: "cần xử lý",
  pending: "chờ xem xét",
  reviewing: "đang xem xét",
  resolved: "đã xử lý vi phạm",
  dismissed: "không vi phạm",
};
const COMMENT_COUNT_LABEL: Record<string, string> = { visible: "đang hiển thị", hidden: "đã ẩn" };
const DONATION_COUNT_LABEL: Record<string, string> = {
  completed: "thành công",
  pending: "chờ xử lý",
  failed: "thất bại",
  refunded: "đã hoàn tiền",
  expired: "hết hạn",
  cancelled: "đã hủy",
  flagged: "có cảnh báo rủi ro",
};

/** `head` = "1 báo cáo" / "{n} báo cáo" đã dịch (tiếng Anh phân biệt số ít "1 report" và số nhiều). */
function countTitle(head: string, status: string, labels: Record<string, string>, t: Translator): string {
  const suffix = labels[status] ? t(labels[status]) : "";
  return `${head}${suffix ? ` ${suffix}` : ""}`;
}

const countN = (total: number) => ({ n: total.toLocaleString("vi-VN") });

function money(value: number | string): string {
  return formatCurrency(Number(value) || 0);
}

const DAY_MS = 86_400_000;

/** "hôm nay" / "N ngày trước": hồ sơ đã nằm trong hàng chờ bao lâu. */
function waitingLabel(value: string, t: Translator): string {
  const days = Math.floor((Date.now() - new Date(value).getTime()) / DAY_MS);
  return days <= 0 ? t("hôm nay") : t("{days} ngày trước", { days });
}

/** Cam kết với chủ dự án: hồ sơ được phản hồi trong 24–48 giờ (khớp `REVIEW_SLA_HOURS` ở backend). */
const REVIEW_SLA_HOURS = 48;

/** Nhãn trạng thái; chiến dịch bị admin đình chỉ ghi rõ "Đã đình chỉ" thay vì "Đã huỷ". */
function campaignStatusLabel(campaign: AdminCampaign): string {
  return campaign.status === "cancelled" && campaign.cancelledBy === "admin" ? "Đã đình chỉ" : CAMPAIGN_STATUS_LABEL[campaign.status];
}

/** Hồ sơ chờ duyệt quá thời hạn cam kết. */
function reviewOverdue(campaign: AdminCampaign): boolean {
  if (campaign.status !== "pending") return false;
  const since = campaign.submittedAt ?? campaign.createdAt;
  return Boolean(since) && Date.now() - new Date(since as string).getTime() > REVIEW_SLA_HOURS * 3_600_000;
}

/** Chiến dịch chưa gây quỹ mà sắp tới (≤ 7 ngày) hoặc đã qua ngày kết thúc: cần duyệt gấp. */
function endDateWarning(campaign: AdminCampaign, t: Translator): string | null {
  // Tạm dừng: nhắc số ngày đã dừng (cam kết vẫn bị giữ); cho tiếp tục sẽ bù đúng khoảng này vào hạn gây quỹ.
  if (campaign.status === "paused" && campaign.pausedAt) {
    const days = Math.floor((Date.now() - new Date(campaign.pausedAt).getTime()) / DAY_MS);
    return days >= 1 ? t("Đã tạm dừng {days} ngày", { days }) : null;
  }
  if (!["pending", "needs_info"].includes(campaign.status)) return null;
  const days = Math.ceil((new Date(campaign.endDate).getTime() - Date.now()) / DAY_MS);
  if (days <= 0) return t("Đã quá ngày kết thúc");
  return days <= 7 ? t("Còn {days} ngày", { days }) : null;
}

/** Ngày kèm giờ:phút, dùng cho giao dịch (đối soát, phát hiện giao dịch dồn dập). */
function formatDateTime(value: string | number | Date): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  return `${formatDate(date)} ${time}`;
}

const RISK_SOURCE_TITLE: Record<NonNullable<AdminDonation["riskSource"]>, string> = {
  campaign: "Rủi ro của chiến dịch (cảnh báo đang mở), không phải riêng giao dịch này",
  user: "Rủi ro của người ủng hộ (cảnh báo đang mở), không phải riêng giao dịch này",
  both: "Cả chiến dịch và người ủng hộ đang có cảnh báo mở",
};

function formatDate(value: string | number | Date): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${day}/${month}/${date.getFullYear()}`;
}

function formatTimestamp(): string {
  const now = new Date();
  const hours = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const month = String(now.getMonth() + 1).padStart(2, "0");
  return `${hours}:${minutes} · ${day}/${month}/${now.getFullYear()}`;
}

const RISK_METHOD_TEXT: Record<AdminRiskAlert["method"], string> = {
  ai: "Chấm điểm bằng luật + mô hình học máy",
  rule: "Chỉ chấm bằng luật (mô hình AI không khả dụng)",
  receipt: "Kiểm tra ảnh chứng từ, cần người đối chiếu",
};

const NARROW_QUERY = "(max-width: 960px)";

type Paging = { page: number; total: number };

/** Bộ lọc danh sách duyệt chiến dịch; mục tiêu nhập theo triệu đồng. */
type CampaignFilters = { status: ApiCampaignStatus | ""; q: string; category: string; minGoal: string; maxGoal: string };
const DEFAULT_CAMPAIGN_FILTERS: CampaignFilters = { status: "pending", q: "", category: "", minGoal: "", maxGoal: "" };
const MILLION = 1_000_000;

/** Bộ lọc danh sách cảnh báo rủi ro. */
type RiskFilters = {
  /** "auto" = lần quét tự đóng vì hết dấu hiệu, không phải quản trị viên quyết định. */
  status: RiskStatus | "auto" | "";
  q: string;
  level: AdminRiskAlert["level"] | "";
  entityType: AdminRiskAlert["entityType"] | "";
  method: AdminRiskAlert["method"] | "";
};
/** Bộ lọc danh sách báo cáo vi phạm. */
type ReportFilters = { status: ReportStatusFilter | ""; q: string; reason: ReportReason | ""; target: "campaign" | "comment" | "" };
// Mặc định gồm cả báo cáo đang xem xét: nhận xem xét xong không bị "biến mất" khỏi danh sách
const DEFAULT_REPORT_FILTERS: ReportFilters = { status: "open", q: "", reason: "", target: "" };

const DEFAULT_RISK_FILTERS: RiskFilters = { status: "open", q: "", level: "", entityType: "", method: "" };

/** Số tiền nhập trong ô lọc (đồng); trống hoặc không hợp lệ thì bỏ qua. */
function amountParam(value: string): number | undefined {
  const amount = Number(value);
  return value.trim() === "" || !Number.isFinite(amount) || amount < 0 ? undefined : amount;
}

type DonationFilters = { status: DonationFilter; q: string; minAmount: string; maxAmount: string };
const DEFAULT_DONATION_FILTERS: DonationFilters = { status: "completed", q: "", minAmount: "", maxAmount: "" };

type CommentFilters = { status: CommentStatus | ""; q: string; kind: CommentKind | ""; level: "root" | "reply" | ""; reported: boolean };
const DEFAULT_COMMENT_FILTERS: CommentFilters = { status: "visible", q: "", kind: "", level: "", reported: false };

type UserFilters = { q: string; role: AdminUser["role"] | ""; status: AdminUserStatus | ""; creator: AdminCreatorFilter | "" };
const DEFAULT_USER_FILTERS: UserFilters = { q: "", role: "", status: "", creator: "" };

function goalParam(value: string): number | undefined {
  const amount = Number(value.replace(",", "."));
  return value.trim() === "" || !Number.isFinite(amount) || amount < 0 ? undefined : Math.round(amount * MILLION);
}
const FIRST_PAGE: Paging = { page: 0, total: 0 };

/** Tải một trang; nếu trang đó đã trống (vd. vừa duyệt mục cuối) thì lùi về trang cuối còn dữ liệu. */
async function loadPage<T>(
  fetcher: (offset: number) => Promise<{ items: T[]; total: number }>,
  page: number,
  setItems: (items: T[]) => void,
  setPaging: (paging: Paging) => void,
): Promise<void> {
  let result = await fetcher(page * PAGE_SIZE);
  if (result.items.length === 0 && page > 0) {
    page = Math.max(0, Math.ceil(result.total / PAGE_SIZE) - 1);
    result = await fetcher(page * PAGE_SIZE);
  }
  setItems(result.items);
  setPaging({ page, total: result.total });
}

export function AdminDashboard() {
  const t = useT();
  const locale = useLocale();
  const user = useAuthUser();
  const isAdmin = user?.role === "admin";
  const dialog = useDialog();
  const [manualRefundDialog, refundDirectly] = useDirectRefund();
  // Mục đang xem lấy từ URL: /admin là tổng quan, /admin/<slug> là từng mục riêng.
  const pathname = usePathname();
  const slug = pathname.replace(/^\/admin\/?/, "").split("/")[0] ?? "";
  const section = findAdminSection(slug) ?? ADMIN_SECTIONS[0];
  const view = section.slug;
  // Phần đang mở trong mục gộp (Báo cáo & bình luận, Hoàn & rút tiền, Cài đặt); mục thường là "".
  const [tab, selectTab] = useSectionTab(view);
  const showing = (sectionSlug: string, tabSlug: string) => view === sectionSlug && tab === tabSlug;

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [chartMonths, setChartMonths] = useState<OverviewMonths>(6);
  const [chartLoading, setChartLoading] = useState(false);
  const [campaigns, setCampaigns] = useState<AdminCampaign[]>([]);
  const [donations, setDonations] = useState<AdminDonation[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [risks, setRisks] = useState<AdminRiskAlert[]>([]);
  const [reports, setReports] = useState<CampaignReport[]>([]);
  const [reportFilter, setReportFilter] = useState<ReportFilters>(DEFAULT_REPORT_FILTERS);
  const [reportDraft, setReportDraft] = useState<ReportFilters>(DEFAULT_REPORT_FILTERS);
  // Badge trên sidebar: đếm riêng, độc lập với bộ lọc đang chọn ở từng trang
  const [navCounts, setNavCounts] = useState<AdminNavCounts | null>(null);
  const [comments, setComments] = useState<AdminComment[]>([]);
  const [commentFilter, setCommentFilter] = useState<CommentFilters>(DEFAULT_COMMENT_FILTERS);
  const [commentDraft, setCommentDraft] = useState<CommentFilters>(DEFAULT_COMMENT_FILTERS);
  const [campaignPaging, setCampaignPaging] = useState<Paging>(FIRST_PAGE);
  const [donationPaging, setDonationPaging] = useState<Paging>(FIRST_PAGE);
  const [userPaging, setUserPaging] = useState<Paging>(FIRST_PAGE);
  const [riskPaging, setRiskPaging] = useState<Paging>(FIRST_PAGE);
  const [reportPaging, setReportPaging] = useState<Paging>(FIRST_PAGE);
  const [commentPaging, setCommentPaging] = useState<Paging>(FIRST_PAGE);

  const [campaignFilter, setCampaignFilter] = useState<CampaignFilters>(DEFAULT_CAMPAIGN_FILTERS);
  const [campaignDraft, setCampaignDraft] = useState<CampaignFilters>(DEFAULT_CAMPAIGN_FILTERS);
  const [campaignCategories, setCampaignCategories] = useState<string[]>([]);
  // Hồ sơ đang mở: các nút quyết định chỉ nằm trong hồ sơ, buộc admin xem đủ trước khi duyệt.
  const [reviewing, setReviewing] = useState<AdminCampaign | null>(null);
  const [viewingUserId, setViewingUserId] = useState<string | null>(null);
  const [suspectCampaign, setSuspectCampaign] = useState<{ id: string; title: string } | null>(null);
  const [viewingDonation, setViewingDonation] = useState<AdminDonation | null>(null);
  // Desktop: dải icon, rê chuột (hoặc focus bàn phím) thì mở rộng đè lên nội dung; màn hẹp: nút trình đơn mở rộng.
  const [sidebarHovered, setSidebarHovered] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(NARROW_QUERY).matches);

  useEffect(() => {
    const media = window.matchMedia(NARROW_QUERY);
    const onChange = () => {
      setNarrow(media.matches);
      setSidebarOpen(false);
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const sidebarRail = narrow ? !sidebarOpen : !sidebarHovered;

  const router = useRouter();
  const logout = async () => {
    await logoutRequest();
    router.push("/");
  };
  const [predictionOpen, setPredictionOpen] = useState<string | null>(null);
  const [donationFilter, setDonationFilter] = useState<DonationFilters>(DEFAULT_DONATION_FILTERS);
  const [donationDraft, setDonationDraft] = useState<DonationFilters>(DEFAULT_DONATION_FILTERS);
  const [userFilter, setUserFilter] = useState<UserFilters>(DEFAULT_USER_FILTERS);
  const [userDraft, setUserDraft] = useState<UserFilters>(DEFAULT_USER_FILTERS);
  const [riskFilter, setRiskFilter] = useState<RiskFilters>(DEFAULT_RISK_FILTERS);
  const [riskDraft, setRiskDraft] = useState<RiskFilters>(DEFAULT_RISK_FILTERS);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  // Kết quả thao tác: thành công hay thất bại hiển thị khác nhau; `error` chỉ dành cho lỗi tải dữ liệu
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const showNotice = (text: string) => setNotice({ tone: "ok", text });
  const showActionError = (err: unknown, fallback: string) =>
    setNotice({ tone: "error", text: err instanceof Error ? err.message : fallback });

  // Thông báo kết quả thao tác tự tắt sau 5 giây và không mang sang mục khác
  useAutoDismiss(notice, () => setNotice(null));

  const [noticeView, setNoticeView] = useState(view);
  if (noticeView !== view) {
    setNoticeView(view);
    setNotice(null);
  }

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    (async () => {
      try {
        const [ov, camps, dons, usrs, riskList, reportList, commentList] = await Promise.all([
          fetchAdminOverview(),
          fetchAdminCampaigns({ status: "pending", sort: "submitted", limit: PAGE_SIZE }),
          fetchAdminDonations({ status: "completed", limit: PAGE_SIZE }),
          fetchAdminUsers({ limit: PAGE_SIZE }),
          fetchAdminRisks({ status: "open", limit: PAGE_SIZE }),
          fetchAdminReports({ status: "open", limit: PAGE_SIZE }),
          fetchAdminComments({ status: "visible", limit: PAGE_SIZE }),
        ]);
        if (cancelled) return;
        setOverview(ov);
        setCampaigns(camps.items);
        setDonations(dons.items);
        setUsers(usrs.items);
        setRisks(riskList.items);
        setReports(reportList.items);
        setComments(commentList.items);
        setCampaignPaging({ page: 0, total: camps.total });
        setDonationPaging({ page: 0, total: dons.total });
        setUserPaging({ page: 0, total: usrs.total });
        setRiskPaging({ page: 0, total: riskList.total });
        setReportPaging({ page: 0, total: reportList.total });
        setCommentPaging({ page: 0, total: commentList.total });
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : t("Không kết nối được hệ thống"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdmin, t]);

  // Cả hạng mục đã ngừng nhận dự án mới vẫn có chiến dịch cũ cần lọc được.
  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    fetchAdminCategories()
      .then((items) => {
        if (!cancelled) setCampaignCategories(items.map((item) => item.name));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  async function reloadOverview() {
    void refreshNavCounts();
    try {
      setOverview(await fetchAdminOverview(chartMonths));
    } catch {
      // dữ liệu tổng quan có thể cũ hơn một nhịp; không làm gián đoạn thao tác
    }
  }

  async function changeChartMonths(months: OverviewMonths) {
    setChartMonths(months);
    setChartLoading(true);
    try {
      setOverview(await fetchAdminOverview(months));
    } catch (err) {
      showActionError(err, t("Không tải được biểu đồ dòng tiền"));
    } finally {
      setChartLoading(false);
    }
  }

  function refreshNavCounts() {
    return fetchAdminNavCounts()
      .then(setNavCounts)
      .catch(() => undefined); // badge cũ hơn một nhịp không ảnh hưởng thao tác
  }

  // Làm mới badge khi đổi trang và định kỳ mỗi phút (việc mới có thể do người khác tạo).
  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    const load = () =>
      fetchAdminNavCounts()
        .then((counts) => {
          if (!cancelled) setNavCounts(counts);
        })
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, NAV_REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isAdmin, view]);

  async function loadCampaigns(filters: CampaignFilters, page: number) {
    const minGoal = goalParam(filters.minGoal);
    const maxGoal = goalParam(filters.maxGoal);
    if (minGoal !== undefined && maxGoal !== undefined && minGoal > maxGoal) {
      setError(t("Mục tiêu \"từ\" không được lớn hơn mục tiêu \"đến\""));
      return;
    }
    try {
      await loadPage(
        (offset) => fetchAdminCampaigns({
          status: filters.status || undefined,
          q: filters.q.trim() || undefined,
          category: filters.category || undefined,
          minGoal,
          maxGoal,
          // Hàng chờ duyệt: ai gửi trước được xét trước
          sort: filters.status === "pending" ? "submitted" : undefined,
          limit: PAGE_SIZE,
          offset,
        }),
        page, setCampaigns, setCampaignPaging,
      );
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Không tải được danh sách chiến dịch"));
    }
  }

  async function applyCampaignFilters(filters: CampaignFilters) {
    setCampaignDraft(filters);
    setCampaignFilter(filters);
    await loadCampaigns(filters, 0);
  }

  async function loadDonations(filters: DonationFilters, page: number) {
    const minAmount = amountParam(filters.minAmount);
    const maxAmount = amountParam(filters.maxAmount);
    if (minAmount !== undefined && maxAmount !== undefined && minAmount > maxAmount) {
      setError(t("Số tiền \"từ\" không được lớn hơn số tiền \"đến\""));
      return;
    }
    const search = { q: filters.q.trim() || undefined, minAmount, maxAmount };
    try {
      await loadPage(
        (offset) => fetchAdminDonations(
          filters.status === "flagged"
            ? { flagged: true, ...search, limit: PAGE_SIZE, offset }
            : { status: filters.status || undefined, ...search, limit: PAGE_SIZE, offset },
        ),
        page, setDonations, setDonationPaging,
      );
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Không tải được danh sách giao dịch"));
    }
  }

  async function applyDonationFilters(filters: DonationFilters) {
    setDonationDraft(filters);
    setDonationFilter(filters);
    await loadDonations(filters, 0);
  }

  async function loadUsers(filters: UserFilters, page: number) {
    try {
      await loadPage(
        (offset) => fetchAdminUsers({
          q: filters.q.trim() || undefined,
          role: filters.role || undefined,
          status: filters.status || undefined,
          creator: filters.creator || undefined,
          limit: PAGE_SIZE,
          offset,
        }),
        page, setUsers, setUserPaging,
      );
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Không tải được danh sách người dùng"));
    }
  }

  async function applyUserFilters(filters: UserFilters) {
    setUserDraft(filters);
    setUserFilter(filters);
    await loadUsers(filters, 0);
  }

  async function handleFeatured(campaign: AdminCampaign) {
    const next = !campaign.isFeatured;
    if (next) {
      const confirmed = await dialog.confirm({
        title: t("Đặt dự án nổi bật"),
        message: (
          <>
            {t("Đưa")} <b>{t(campaign.title)}</b> {t("lên mục Dự án nổi bật ở trang chủ. Trang chủ chỉ hiện 3 dự án được chọn gần nhất, nên một dự án nổi bật khác có thể bị đẩy khỏi trang chủ.")}
          </>
        ),
        confirmLabel: t("Đặt nổi bật"),
      });
      if (!confirmed) return;
    }
    setBusy(campaign.id);
    setNotice(null);
    try {
      await setCampaignFeatured(campaign.id, next);
      await loadCampaigns(campaignFilter, campaignPaging.page);
      showNotice(next
        ? t("Đã đưa \"{title}\" vào mục Dự án nổi bật ở trang chủ.", { title: campaign.title })
        : t("Đã bỏ \"{title}\" khỏi mục Dự án nổi bật.", { title: campaign.title }));
    } catch (err) {
      showActionError(err, t("Không cập nhật được mục nổi bật"));
    } finally {
      setBusy(null);
    }
  }

  async function handleModerate(campaign: Pick<AdminCampaign, "id" | "title" | "status">, status: ModerateDecision) {
    const needsReason = status === "needs_info" || status === "rejected";
    const revoking = campaign.status === "approved";
    // Quy tắc bị vi phạm: bắt buộc khi từ chối/đình chỉ, tùy chọn khi yêu cầu bổ sung/tạm dừng.
    const ruleSelect = (required: boolean) => ({
      label: required ? t("Quy tắc bị vi phạm") : t("Quy tắc liên quan (không bắt buộc)"),
      options: Object.entries(MODERATION_CODE_LABEL).map(([value, label]) => ({ value, label })),
      required,
    });
    let reason: string | undefined;
    let code: string | undefined;
    if (status === "cancelled") {
      const result = await dialog.prompt({
        title: t("Đình chỉ chiến dịch"),
        message: (
          <>
            {t("Chiến dịch")} <b>{t(campaign.title)}</b>{" "}
            {t("sẽ dừng hẳn vì vi phạm. Mọi khoản cam kết bị hủy (không trừ tiền, kể cả khi đã đạt mục tiêu), khoản đã thanh toán được mở hồ sơ hoàn. Không hoàn tác được.")}
          </>
        ),
        select: ruleSelect(true),
        label: t("Lý do đình chỉ (công khai trên trang dự án)"),
        placeholder: t("VD: Chứng từ chi tiêu bị làm giả, đã đối chiếu với đơn vị cung cấp…"),
        minLength: MIN_MODERATION_REASON,
        maxLength: 500,
        confirmLabel: t("Đình chỉ"),
        tone: "danger",
      });
      if (!result) return;
      reason = result.value;
      code = result.choice;
    } else if (status === "paused") {
      const result = await dialog.prompt({
        title: t("Tạm dừng chiến dịch"),
        message: (
          <>
            {t("Chiến dịch")} <b>{t(campaign.title)}</b> {t("sẽ ngừng nhận ủng hộ cho tới khi được cho tiếp tục. Chủ dự án và người ủng hộ nhận thông báo kèm lý do.")}
          </>
        ),
        select: ruleSelect(false),
        label: t("Lý do tạm dừng (công khai cho chủ dự án và người ủng hộ)"),
        placeholder: t("VD: Đang xác minh chứng từ chi tiêu theo báo cáo của cộng đồng…"),
        minLength: MIN_MODERATION_REASON,
        maxLength: 1000,
        confirmLabel: t("Tạm dừng"),
        tone: "danger",
      });
      if (!result) return;
      reason = result.value;
      code = result.choice || undefined;
    } else if (status === "ended") {
      const confirmed = await dialog.confirm({
        title: t("Kết thúc chiến dịch"),
        message: (
          <>
            {t("Chiến dịch")} <b>{t(campaign.title)}</b> {t("sẽ đóng hẳn và không nhận thêm ủng hộ. Thao tác không hoàn tác được.")}{" "}
            {t("Nếu đã đạt mục tiêu, người ủng hộ vẫn bị trừ tiền và dự án được giải ngân. Nếu dự án vi phạm, hãy dùng")} <b>{t("Đình chỉ")}</b>.
          </>
        ),
        confirmLabel: t("Kết thúc chiến dịch"),
        tone: "danger",
      });
      if (!confirmed) return;
    } else if (needsReason) {
      const asking = status === "needs_info";
      const result = await dialog.prompt({
        title: revoking
          ? (asking ? t("Thu hồi duyệt: yêu cầu bổ sung") : t("Thu hồi duyệt: từ chối"))
          : (asking ? t("Yêu cầu bổ sung hồ sơ") : t("Từ chối chiến dịch")),
        message: (
          <>
            {t("Chiến dịch")} <b>{t(campaign.title)}</b>.{" "}
            {revoking && t("Chiến dịch đã được duyệt nhưng chưa phát hành; sau thao tác này chủ dự án không phát hành được nữa.")}{" "}
            {asking
              ? t("Chủ dự án sẽ nhận thông báo kèm ghi chú này và có thể chỉnh sửa rồi gửi duyệt lại.")
              : t("Chủ dự án sẽ nhận thông báo kèm lý do từ chối.")}
          </>
        ),
        select: ruleSelect(!asking),
        label: asking ? t("Ghi chú bổ sung (gửi cho chủ dự án)") : t("Lý do từ chối (gửi cho chủ dự án)"),
        placeholder: asking ? t("VD: Bổ sung báo giá thiết bị và xác nhận của địa phương…") : t("VD: Hồ sơ chưa chứng minh được nguồn lực thực hiện…"),
        minLength: MIN_MODERATION_REASON,
        maxLength: 1000,
        confirmLabel: asking ? t("Gửi yêu cầu bổ sung") : t("Từ chối chiến dịch"),
        tone: asking ? "default" : "danger",
      });
      if (!result) return;
      reason = result.value;
      code = result.choice || undefined;
    } else {
      // Duyệt = cho phép chủ dự án phát hành; cho tiếp tục = nhận tiền trở lại: hỏi lại trước khi áp dụng.
      const confirmed = await dialog.confirm(
        status === "approved"
          ? {
            title: campaign.status === "needs_info" ? t("Duyệt lại chiến dịch") : t("Duyệt chiến dịch"),
            message: <>{t("Chủ dự án sẽ được báo và tự bấm")} <b>{t("Phát hành")}</b> {t("để đưa")} <b>{t(campaign.title)}</b> {t("lên trang khám phá. Thời gian gây quỹ tính từ lúc phát hành.")}</>,
            confirmLabel: t("Duyệt"),
          }
          : {
            title: t("Cho chiến dịch tiếp tục"),
            message: <>{t("Chiến dịch")} <b>{t(campaign.title)}</b> {t("sẽ nhận ủng hộ trở lại ngay sau khi xác nhận. Hạn gây quỹ được cộng thêm đúng số ngày đã tạm dừng.")}</>,
            confirmLabel: t("Cho tiếp tục"),
          },
      );
      if (!confirmed) return;
    }
    setBusy(campaign.id);
    setNotice(null);
    try {
      await moderateCampaign(campaign.id, status, reason, code);
      setReviewing(null);
      await Promise.all([
        // Tạm dừng được ngay từ thẻ cảnh báo: tải lại danh sách đang mở.
        showing("rui-ro", "gian-lan") ? loadRisks(riskFilter, riskPaging.page) : loadCampaigns(campaignFilter, campaignPaging.page),
        reloadOverview(),
      ]);
      showNotice(t("Đã cập nhật trạng thái chiến dịch \"{title}\".", { title: campaign.title }));
    } catch (err) {
      // Thông báo lỗi nằm ở trang, bị modal hồ sơ che mất: đóng hồ sơ để admin thấy lỗi.
      setReviewing(null);
      showActionError(err, t("Không cập nhật được chiến dịch"));
    } finally {
      setBusy(null);
    }
  }

  async function handleToggleUserStatus(adminUser: Pick<AdminUser, "id" | "name" | "email" | "status">) {
    if (user && adminUser.id === user.id) return;
    const next: AdminUserStatus = adminUser.status === "active" ? "banned" : "active";
    let reason: string | undefined;
    if (next === "banned") {
      const result = await dialog.prompt({
        title: t("Khóa tài khoản"),
        message: (
          <>
            {t("Tài khoản")} <b>{adminUser.name}</b> ({adminUser.email}{t(") sẽ bị đăng xuất ngay trên mọi thiết bị và không đăng nhập được cho tới khi mở khóa.")}
          </>
        ),
        label: t("Lý do khóa (lưu nhật ký thao tác)"),
        placeholder: t("VD: Đăng nhiều bình luận spam, mạo danh tổ chức từ thiện…"),
        minLength: 5,
        maxLength: 500,
        confirmLabel: t("Khóa tài khoản"),
        tone: "danger",
      });
      if (!result) return;
      reason = result.value;
    } else {
      const confirmed = await dialog.confirm({
        title: t("Mở khóa tài khoản"),
        message: <>{t("Tài khoản")} <b>{adminUser.name}</b> {t("sẽ hoạt động trở lại bình thường.")}</>,
        confirmLabel: t("Mở khóa"),
      });
      if (!confirmed) return;
    }
    setBusy(adminUser.id);
    setNotice(null);
    try {
      await setUserStatus(adminUser.id, next, reason);
      await Promise.all([
        loadUsers(userFilter, userPaging.page),
        // Khóa được ngay từ thẻ cảnh báo: tải lại danh sách đang mở.
        ...(showing("rui-ro", "gian-lan") ? [loadRisks(riskFilter, riskPaging.page)] : []),
        reloadOverview(),
      ]);
      showNotice(
        next === "banned"
          ? t("Đã khóa tài khoản {name}.", { name: adminUser.name })
          : t("Đã mở khóa tài khoản {name}.", { name: adminUser.name }),
      );
    } catch (err) {
      showActionError(err, t("Không cập nhật được tài khoản"));
    } finally {
      setBusy(null);
    }
  }

  async function loadRisks(filters: RiskFilters, page: number) {
    try {
      await loadPage(
        (offset) => fetchAdminRisks({
          status: filters.status === "auto" ? "resolved" : filters.status || undefined,
          closedBy: filters.status === "auto" ? "system" : filters.status === "resolved" ? "admin" : undefined,
          level: filters.level || undefined,
          entityType: filters.entityType || undefined,
          method: filters.method || undefined,
          q: filters.q.trim() || undefined,
          limit: PAGE_SIZE,
          offset,
        }),
        page, setRisks, setRiskPaging,
      );
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Không tải được cảnh báo rủi ro"));
    }
  }

  async function applyRiskFilters(filters: RiskFilters) {
    setRiskDraft(filters);
    setRiskFilter(filters);
    await loadRisks(filters, 0);
  }

  async function handleGenerateRisks() {
    setBusy("risks");
    setNotice(null);
    try {
      const result = await generateRiskWarnings();
      await Promise.all([loadRisks(riskFilter, riskPaging.page), reloadOverview()]);
      showNotice(
        result.aiAvailable
          ? t("Đã quét {scanned} chiến dịch, phát hiện {flagged} cảnh báo (AI service khả dụng).", { scanned: result.scanned, flagged: result.flagged })
          : t("Đã quét {scanned} chiến dịch bằng luật dự phòng (AI service không khả dụng), phát hiện {flagged} cảnh báo.", { scanned: result.scanned, flagged: result.flagged }),
      );
    } catch (err) {
      showActionError(err, t("Không quét được cảnh báo"));
    } finally {
      setBusy(null);
    }
  }

  async function handleRiskDecision(alert: AdminRiskAlert, status: RiskStatus) {
    const resolving = status === "resolved";
    const result = await dialog.prompt({
      title: resolving ? t("Xác nhận đã xử lý cảnh báo") : t("Bỏ qua cảnh báo"),
      message: (
        <>
          {t("Cảnh báo về")} {riskEntityLabel(alert)} <b>{alert.entityName}</b>.{" "}
          {resolving
            ? t("Ghi rõ đã kiểm tra gì và xử lý ra sao (vd. tạm dừng chiến dịch, yêu cầu bổ sung giấy tờ).")
            : t("Ghi rõ vì sao cảnh báo này không đáng lo (vd. đã xác minh danh tính, số liệu bất thường có lý do).")}
        </>
      ),
      label: t("Lý do (lưu nhật ký thao tác)"),
      placeholder: resolving ? t("VD: Đã gọi xác minh chủ dự án, yêu cầu bổ sung hóa đơn…") : t("VD: Lượt ủng hộ tăng đột biến do được báo chí đưa tin…"),
      minLength: 5,
      maxLength: 1000,
      confirmLabel: resolving ? t("Xác nhận đã xử lý") : t("Bỏ qua cảnh báo"),
    });
    if (!result) return;
    setBusy(alert.id);
    setNotice(null);
    try {
      await setRiskStatus(alert.id, status, result.value);
      await Promise.all([loadRisks(riskFilter, riskPaging.page), reloadOverview()]);
      showNotice(
        status === "resolved"
          ? t("Đã xác nhận cảnh báo \"{entityName}\".", { entityName: alert.entityName })
          : t("Đã bỏ qua cảnh báo \"{entityName}\".", { entityName: alert.entityName }),
      );
    } catch (err) {
      showActionError(err, t("Không cập nhật được cảnh báo"));
      // Thường do người khác vừa xử lý: tải lại để không bấm tiếp trên thẻ cũ.
      await Promise.all([loadRisks(riskFilter, riskPaging.page), refreshNavCounts()]);
    } finally {
      setBusy(null);
    }
  }

  async function loadReports(filters: ReportFilters, page: number) {
    try {
      await loadPage(
        (offset) => fetchAdminReports({
          status: filters.status || undefined,
          reason: filters.reason || undefined,
          target: filters.target || undefined,
          q: filters.q.trim() || undefined,
          limit: PAGE_SIZE,
          offset,
        }),
        page, setReports, setReportPaging,
      );
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Không tải được báo cáo vi phạm"));
    }
  }

  async function applyReportFilters(filters: ReportFilters) {
    setReportDraft(filters);
    setReportFilter(filters);
    await loadReports(filters, 0);
  }

  async function handleReportDecision(report: CampaignReport, status: ReviewStatus) {
    const title = report.campaign?.title ?? t("chiến dịch");
    let adminNotes: string | undefined;
    let pauseCampaign = false;
    let hideReportedComment = false;

    if (status !== "reviewing") {
      const resolving = status === "resolved";
      const canHideComment = resolving && Boolean(report.commentId) && report.comment?.status === "visible";
      const canPause = resolving && !canHideComment && report.campaign?.status === "active";
      const result = await dialog.prompt({
        title: resolving ? t("Xác nhận vi phạm") : t("Bỏ qua báo cáo"),
        message: (
          <>
            {t("Báo cáo về")} <b>{title}</b>{t(". Ghi chú được lưu vào nhật ký thao tác")}
            {resolving ? t(" và dùng làm căn cứ xử lý.") : "."}
          </>
        ),
        label: resolving ? t("Kết luận vi phạm") : t("Lý do bỏ qua"),
        minLength: MIN_REPORT_NOTES,
        maxLength: 1000,
        confirmLabel: resolving ? t("Xác nhận vi phạm") : t("Bỏ qua báo cáo"),
        tone: resolving ? "danger" : "default",
        checkbox: canHideComment
          ? { label: t("Ẩn bình luận bị báo cáo khỏi trang dự án"), hint: t("Tác giả nhận thông báo kèm kết luận này."), defaultChecked: true }
          : canPause
            ? { label: t("Tạm dừng chiến dịch để chủ dự án giải trình"), hint: t("Có thể cho chiến dịch tiếp tục sau khi đã giải trình.") }
            : undefined,
      });
      if (!result) return;
      adminNotes = result.value;
      hideReportedComment = canHideComment && result.checked;
      pauseCampaign = canPause && result.checked;
    }

    setBusy(report.id);
    setNotice(null);
    try {
      await reviewReport(report.id, { status, adminNotes, pauseCampaign, hideComment: hideReportedComment });
      const reloads: Array<Promise<unknown>> = [
        loadReports(reportFilter, reportPaging.page),
        refreshNavCounts(),
      ];
      if (hideReportedComment) reloads.push(loadComments(commentFilter, commentPaging.page));
      if (pauseCampaign) reloads.push(loadCampaigns(campaignFilter, campaignPaging.page), reloadOverview());
      await Promise.all(reloads);
      showNotice(
        status === "reviewing"
          ? t("Đã chuyển báo cáo về \"{title}\" sang đang xem xét.", { title })
          : status === "resolved"
            ? t("Đã xác nhận vi phạm \"{title}\"{extra}.", { title, extra: `${pauseCampaign ? t(" và tạm dừng chiến dịch") : ""}${hideReportedComment ? t(" và ẩn bình luận") : ""}` })
            : t("Đã bỏ qua báo cáo về \"{title}\".", { title }),
      );
    } catch (err) {
      showActionError(err, t("Không cập nhật được báo cáo"));
    } finally {
      setBusy(null);
    }
  }

  async function handleSepaySync(donation: AdminDonation) {
    setBusy(donation.id);
    setNotice(null);
    try {
      const result = await syncSepayDonation(donation.id);
      if (result.applied) {
        await Promise.all([loadDonations(donationFilter, donationPaging.page), reloadOverview()]);
        showNotice(t("SePay xác nhận đã thu {v1} — đã ghi nhận khoản ủng hộ.", { v1: money(donation.amount) }));
      } else {
        showNotice(
          result.sepayStatus
            ? t("SePay báo trạng thái {sepayStatus}: chưa thu tiền hoặc số tiền không khớp, không thay đổi gì.", { sepayStatus: result.sepayStatus })
            : t("SePay không có đơn này hoặc giao dịch không cần đối soát."),
        );
      }
    } catch (err) {
      showActionError(err, t("Không đối soát được với SePay"));
    } finally {
      setBusy(null);
    }
  }

  async function handleDirectRefund(donation: AdminDonation) {
    setNotice(null);
    try {
      const done = await refundDirectly(
        { ...donation, campaignTitle: donation.campaign?.title },
        () => setBusy(donation.id),
      );
      if (!done) return;
      await Promise.all([loadDonations(donationFilter, donationPaging.page), reloadOverview()]);
      showNotice(done);
    } catch (err) {
      showActionError(err, t("Không hoàn được giao dịch"));
    } finally {
      setBusy(null);
    }
  }

  async function loadComments(filters: CommentFilters, page: number) {
    try {
      await loadPage(
        (offset) => fetchAdminComments({
          status: filters.status || undefined,
          kind: filters.kind || undefined,
          level: filters.level || undefined,
          reported: filters.reported || undefined,
          q: filters.q.trim() || undefined,
          limit: PAGE_SIZE,
          offset,
        }),
        page, setComments, setCommentPaging,
      );
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Không tải được bình luận"));
    }
  }

  async function applyCommentFilters(filters: CommentFilters) {
    setCommentDraft(filters);
    setCommentFilter(filters);
    await loadComments(filters, 0);
  }

  async function handleCommentVisibility(comment: AdminComment) {
    const hiding = comment.status === "visible";
    let reason = "";
    if (hiding) {
      const result = await dialog.prompt({
        title: t("Ẩn bình luận"),
        message: <>{t("Bình luận của")} <b>{comment.user?.name ?? t("người dùng")}</b> {t("sẽ không còn hiển thị trên trang dự án.")}</>,
        label: t("Lý do ẩn (gửi cho tác giả và lưu vào nhật ký)"),
        minLength: 5,
        maxLength: 500,
        confirmLabel: t("Ẩn bình luận"),
        tone: "danger",
      });
      if (!result) return;
      reason = result.value;
    }
    setBusy(comment.id);
    setNotice(null);
    try {
      if (hiding) await hideComment(comment.id, reason);
      else await unhideComment(comment.id);
      await Promise.all([loadComments(commentFilter, commentPaging.page), refreshNavCounts()]);
      showNotice(hiding ? t("Đã ẩn bình luận và thông báo cho tác giả.") : t("Đã hiện lại bình luận."));
    } catch (err) {
      showActionError(err, t("Không cập nhật được bình luận"));
    } finally {
      setBusy(null);
    }
  }

  const reportActions = (report: CampaignReport) => {
    if (report.status === "resolved" || report.status === "dismissed") {
      return (
        <span>
          {t(REPORT_STATUS_LABEL[report.status])}
          {report.campaignPaused ? t(" · đã tạm dừng chiến dịch") : ""}
          {report.commentHidden ? t(" · đã ẩn bình luận") : ""}
          {report.resolvedAt ? ` · ${formatDate(report.resolvedAt)}` : ""}
        </span>
      );
    }
    const disabled = busy === report.id;
    return (
      <div className="risk-actions">
        {report.status === "pending" && (
          <button type="button" disabled={disabled} onClick={() => handleReportDecision(report, "reviewing")}>
            {t("Nhận xem xét")}
          </button>
        )}
        <button className="resolve" type="button" disabled={disabled} onClick={() => handleReportDecision(report, "resolved")}>
          {t("Xác nhận vi phạm")}
        </button>
        <button type="button" disabled={disabled} onClick={() => handleReportDecision(report, "dismissed")}>
          {t("Không vi phạm")}
        </button>
      </div>
    );
  };

  /** Khung công thức hiện khi di chuột hoặc tab tới nhãn (`.risk-tip`). */
  const renderFormulaPopover = (title: string, formula: string, where: string[], lines: string[], footer?: string) => (
    <span className="risk-tip-pop" role="tooltip">
      <strong>{title}</strong>
      <code>{formula}</code>
      {where.map((line) => (
        <span key={line}>{line}</span>
      ))}
      {lines.length > 0 && (
        <span className="risk-tip-calc">
          {lines.map((line) => (
            <code key={line}>{line}</code>
          ))}
        </span>
      )}
      {footer && <em>{footer}</em>}
    </span>
  );

  /** Tên nguyên nhân; di chuột vào thì hiện công thức của luật với số liệu thật. */
  const renderRuleTitle = (finding: RiskFinding, alert: AdminRiskAlert) => {
    const formula = riskRuleFormula(finding, alert.evidences, t, locale);
    if (!formula) return <b>{finding.title}</b>;
    return (
      <span className="risk-tip" tabIndex={0}>
        <b>{finding.title}</b>
        {renderFormulaPopover(
          t("Cách tính điểm luật"),
          formula.formula,
          [...formula.where, formula.condition],
          formula.calc ? [formula.calc] : [],
        )}
      </span>
    );
  };

  /** Nhãn mức rủi ro; di chuột vào thì hiện công thức điểm cuối với số liệu thật. */
  const renderRiskLevel = (alert: AdminRiskAlert) => {
    const topRule = alert.reasons
      .filter((reason) => !reason.group.startsWith("ML_") && reason.weight > 0)
      .sort((a, b) => b.weight - a.weight)[0];
    const L = alert.evidences.score_rule;
    const topTitle = topRule && (typeof L !== "number" || Math.abs(topRule.weight - L) < 1e-4) ? riskReasonText(topRule, t, locale) : null;
    const formula = riskScoreFormula(alert, topTitle, t, locale);
    return (
      <span className="risk-tip risk-tip-level" tabIndex={0}>
        <span className={`risk-level ${alert.level}`}>{t(RISK_LEVEL_LABEL[alert.level])}</span>
        {renderFormulaPopover(t("Cách tính điểm rủi ro"), formula.formula, formula.where, formula.calc, formula.thresholds)}
      </span>
    );
  };

  /** Tài khoản đứng sau một nguyên nhân: bấm tên để mở hồ sơ, tài khoản đã xóa chỉ còn mã. */
  const renderSubject = (group: string, subject: NonNullable<RiskFinding["subject"]>) => {
    const { prefix, name } = subjectText(group, subject, t);
    return (
      <span className="risk-finding-detail">
        {prefix}
        {name && (
          <>
            {" "}
            <button className="link-inline" type="button" title={t("Xem thông tin tài khoản")} onClick={() => setViewingUserId(subject.userId)}>
              {name}
            </button>
          </>
        )}
      </span>
    );
  };

  // Cảnh báo cũ còn lưu cả luật điểm 0: chỉ hiện luật thực sự kích hoạt, nặng nhất trước
  /** Từng nguyên nhân kèm số liệu chứng minh, xếp theo mức ảnh hưởng tới điểm. */
  const renderRiskFindings = (alert: AdminRiskAlert) => {
    const { findings, context } = riskFindings(alert, t, locale);
    return (
      <>
        {findings.length === 0 ? (
          <small>{t("Không có dấu hiệu nào vượt ngưỡng.")}</small>
        ) : (
          <ul className="risk-findings">
            {findings.map((finding) => (
              <li key={finding.title}>
                <span
                  className={`risk-strength is-${finding.strength}`}
                  title={finding.strength === "secondary" ? t("Có tín hiệu nhưng không cộng vào điểm: điểm luật chỉ lấy luật nặng nhất.") : undefined}
                >
                  {t(RISK_STRENGTH_LABEL[finding.strength])}
                  {finding.strength !== "secondary" && (
                    <small>{t("góp {v1}", { v1: finding.contribution.toLocaleString(locale === "en" ? "en-US" : "vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) })}</small>
                  )}
                </span>
                {renderRuleTitle(finding, alert)}
                {finding.detail && <span className="risk-finding-detail">{finding.detail}</span>}
                {finding.subject && renderSubject(finding.group, finding.subject)}
              </li>
            ))}
          </ul>
        )}
        {context.length > 0 && <small className="risk-context">{context.join(" · ")}</small>}
      </>
    );
  };

  const riskEntityLabel = (alert: AdminRiskAlert) =>
    alert.entityType === "campaign" ? t("chiến dịch") : t("tài khoản");

  const riskActions = (alert: AdminRiskAlert) => {
    if (alert.status !== "open") {
      return (
        <span title={alert.resolvedBy ? undefined : t("Lần quét sau không còn thấy dấu hiệu, hoặc dự án không còn phải kiểm tra")}>
          {closedText(alert, t)}
          {alert.resolvedAt ? ` · ${formatDate(alert.resolvedAt)}` : ""}
        </span>
      );
    }
    const disabled = busy === alert.id;
    const { people, ownerId, pause, lock } = alertButtons(alert, user?.id);
    return (
      <div className={ownerId ? "risk-actions has-owner" : "risk-actions"}>
        {people && (
          <button type="button" onClick={() => setSuspectCampaign({ id: alert.entityId, title: alert.entityName })}>
            {t("Tài khoản nghi vấn")}
          </button>
        )}
        {ownerId && (
          <button type="button" onClick={() => setViewingUserId(ownerId)}>
            {t("Xem chủ dự án")}
          </button>
        )}
        {pause && alert.campaign && (
          <button
            className="is-danger"
            type="button"
            disabled={busy === alert.entityId}
            onClick={() => handleModerate({ id: alert.entityId, title: alert.entityName, status: alert.campaign!.status }, "paused")}
          >
            {t("Tạm dừng dự án")}
          </button>
        )}
        {lock && alert.account && (
          <button
            className="is-danger"
            type="button"
            disabled={busy === alert.entityId}
            onClick={() => handleToggleUserStatus({ id: alert.entityId, name: alert.entityName, email: alert.account!.email, status: alert.account!.status })}
          >
            {t("Khóa tài khoản")}
          </button>
        )}
        <button className="resolve" type="button" disabled={disabled} onClick={() => handleRiskDecision(alert, "resolved")}>
          {t("Xác nhận đã xử lý")}
        </button>
        <button type="button" disabled={disabled} onClick={() => handleRiskDecision(alert, "dismissed")}>
          {t("Bỏ qua")}
        </button>
      </div>
    );
  };

  // Backend chặn admin tự duyệt chiến dịch của mình; ẩn nút thay vì để bấm rồi báo lỗi
  const isOwnCampaign = (campaign: AdminCampaign) => (campaign.owner?.id ?? campaign.ownerId) === user?.id;

  // Thao tác tài chính chỉ trong hộp thoại chi tiết; đóng hộp thoại trước khi mở bước xác nhận
  const donationActions = (donation: AdminDonation) => {
    const run = (action: (target: AdminDonation) => Promise<void>) => () => {
      setViewingDonation(null);
      void action(donation);
    };
    const refundable = donation.status === "completed";
    const syncable = donation.paymentMethod === "sepay" && ["pending", "expired", "cancelled"].includes(donation.status);
    if (!refundable && !syncable) return <span className="table-muted">{t("Không cần thao tác")}</span>;
    return (
      <div className="admin-actions">
        {syncable && <button type="button" disabled={busy === donation.id} onClick={run(handleSepaySync)}>{t("Đối soát SePay")}</button>}
        {refundable && <button type="button" disabled={busy === donation.id} onClick={run(handleDirectRefund)}>{t("Hoàn tiền")}</button>}
      </div>
    );
  };

  const tableActions = (campaign: AdminCampaign) => {
    const disabled = busy === campaign.id;
    if (isOwnCampaign(campaign)) {
      return ["pending", "approved", "needs_info", "paused"].includes(campaign.status)
        ? <span className="table-muted">{t("Chiến dịch của bạn: cần quản trị viên khác duyệt")}</span>
        : null;
    }
    if (campaign.status === "pending") {
      return (
        <div className="admin-actions">
          <button className="approve" type="button" disabled={disabled} onClick={() => handleModerate(campaign, "approved")}>
            {t("Duyệt")}
          </button>
          <button type="button" disabled={disabled} onClick={() => handleModerate(campaign, "needs_info")}>
            {t("Bổ sung")}
          </button>
          <button type="button" disabled={disabled} onClick={() => handleModerate(campaign, "rejected")}>
            {t("Từ chối")}
          </button>
        </div>
      );
    }
    // Phát hành là quyền của chủ dự án (POST /campaigns/:id/publish); admin chỉ duyệt.
    // Đã duyệt nhưng chưa phát hành: admin vẫn thu hồi được quyết định duyệt nếu phát hiện vấn đề.
    if (campaign.status === "approved") {
      return (
        <div className="admin-actions">
          <span className="table-muted">{t("Chờ chủ dự án phát hành")}</span>
          <button type="button" disabled={disabled} onClick={() => handleModerate(campaign, "needs_info")}>
            {t("Bổ sung")}
          </button>
          <button type="button" disabled={disabled} onClick={() => handleModerate(campaign, "rejected")}>
            {t("Thu hồi duyệt")}
          </button>
        </div>
      );
    }
    // Server chỉ cho needs_info quay lại pending khi chủ dự án sửa và gửi duyệt lại
    // (MODERATE_TRANSITIONS), nên admin không có thao tác ở trạng thái này.
    if (campaign.status === "needs_info") {
      return <span className="table-muted">{t("Chờ chủ dự án bổ sung và gửi duyệt lại")}</span>;
    }
    if (campaign.status === "paused") {
      return (
        <div className="admin-actions">
          <button className="approve" type="button" disabled={disabled} onClick={() => handleModerate(campaign, "active")}>
            {t("Cho tiếp tục")}
          </button>
          <button type="button" disabled={disabled} onClick={() => handleModerate(campaign, "cancelled")}>
            {t("Đình chỉ")}
          </button>
        </div>
      );
    }
    // Khớp MODERATE_TRANSITIONS ở server: active → paused | ended | cancelled (đình chỉ); success/failed → ended.
    if (campaign.status === "active") {
      return (
        <div className="admin-actions">
          <button type="button" disabled={disabled} onClick={() => handleModerate(campaign, "paused")}>
            {t("Tạm dừng")}
          </button>
          <button type="button" disabled={disabled} onClick={() => handleModerate(campaign, "ended")}>
            {t("Kết thúc")}
          </button>
          <button type="button" disabled={disabled} onClick={() => handleModerate(campaign, "cancelled")}>
            {t("Đình chỉ")}
          </button>
        </div>
      );
    }
    if (campaign.status === "success" || campaign.status === "failed") {
      return (
        <div className="admin-actions">
          <button type="button" disabled={disabled} onClick={() => handleModerate(campaign, "ended")}>
            {t("Đóng chiến dịch")}
          </button>
          {/* Đã thành công nhưng phát hiện vi phạm khi đang thu tiền: đình chỉ được nếu chưa giải ngân (backend kiểm tra). */}
          {campaign.status === "success" && (
            <button type="button" disabled={disabled} onClick={() => handleModerate(campaign, "cancelled")}>
              {t("Đình chỉ")}
            </button>
          )}
        </div>
      );
    }
    return null;
  };

  if (!user) {
    return (
      <main className="container gate">
        <span className="gate-icon"><Icon name="shield" size={28} /></span>
        <h1>{t("Đăng nhập để vào trang quản trị")}</h1>
        <p>{t("Chỉ tài khoản quản trị viên được truy cập trang này.")}</p>
        <div className="gate-actions">
          <Link className="button button-primary" href="/dang-nhap?next=/admin">{t("Đăng nhập")}</Link>
          <Link className="button button-outline" href="/du-an">{t("Xem dự án")}</Link>
        </div>
      </main>
    );
  }

  if (!isAdmin) {
    return (
      <main className="container gate">
        <span className="gate-icon"><Icon name="shield" size={28} /></span>
        <h1>{t("Không có quyền truy cập")}</h1>
        <p>{t("Tài khoản này không phải quản trị viên.")}</p>
        <div className="gate-actions">
          <Link className="button button-outline" href="/">{t("Về trang chủ")}</Link>
        </div>
      </main>
    );
  }

  if (loading) {
    return (
      <main className="container gate" aria-live="polite">
        <p className="hint">{t("Đang tải dữ liệu quản trị…")}</p>
      </main>
    );
  }

  const campaignsStats = overview?.campaigns;
  const pendingCount = campaignsStats?.pending ?? 0;
  const reviewRanks = [
    { label: "Chờ duyệt", value: overview?.campaigns.pending ?? 0, primary: true },
    { label: "Cần bổ sung", value: overview?.campaigns.needsInfo ?? 0, primary: false },
    { label: "Đang gây quỹ", value: overview?.campaigns.active ?? 0, primary: false },
  ];
  const reviewRankMax = Math.max(1, ...reviewRanks.map((row) => row.value));
  // Hàng chờ duyệt thì cột "Đã huy động" luôn 0 đ: thay bằng ngày gửi duyệt
  const awaitingReview = campaignFilter.status === "pending";
  const maxMonthly = Math.max(1, ...(overview?.monthly ?? []).map((entry) => entry.raised));
  // Tổng của biểu đồ chỉ cộng số tháng đang hiển thị, không lấy tổng toàn thời gian
  const monthlyTotal = (overview?.monthly ?? []).reduce((sum, entry) => sum + entry.raised, 0);

  return (
    <main className="admin-page">
      {manualRefundDialog}
      <div className={`admin-shell${sidebarRail ? " is-rail" : ""}`}>
        {narrow && sidebarOpen && (
          <div className="admin-sidebar-backdrop" aria-hidden="true" onClick={() => setSidebarOpen(false)} />
        )}
        <aside
          className={`admin-sidebar${narrow && sidebarOpen ? " is-open" : ""}`}
          id="admin-sidebar"
          onMouseEnter={() => setSidebarHovered(true)}
          onMouseLeave={() => setSidebarHovered(false)}
          // Chỉ mở rộng khi focus đến từ bàn phím: quay lại tab hay chụp màn hình xong, trình duyệt
          // trả focus về liên kết vừa bấm chuột trong sidebar và không được tự bung sidebar ra.
          onFocus={(event) => {
            if ((event.target as HTMLElement).matches(":focus-visible")) setSidebarHovered(true);
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setSidebarHovered(false);
          }}
          onClick={(event) => {
            if ((event.target as HTMLElement).closest("a")) setSidebarOpen(false);
          }}
        >
          <div className="admin-brand">
            <Link className="logo" href="/" aria-label={t("Góp Mầm – Trang chủ")}>
              <LogoMark className="logo-mark" />
              <span className="logo-text">{t("GÓP")} <b>{t("MẦM")}</b></span>
            </Link>
          </div>
          {/* Chỉ màn hẹp (không rê chuột được) mới cần nút trình đơn trong dải icon */}
          {narrow && (
            <button
              className="admin-menu-toggle"
              type="button"
              aria-controls="admin-sidebar"
              aria-expanded={sidebarOpen}
              aria-label={sidebarOpen ? t("Thu gọn thanh điều hướng") : t("Mở rộng thanh điều hướng")}
              onClick={() => setSidebarOpen((value) => !value)}
            >
              <Icon name={sidebarOpen ? "x" : "menu"} size={22} />
            </button>
          )}
          <nav aria-label={t("Điều hướng quản trị")}>
            {ADMIN_SECTION_GROUPS.map((group) => (
              <div className="admin-nav-group" key={group.label ?? "chung"}>
                {group.label && <p className="admin-nav-label">{t(group.label)}</p>}
                {group.sections.map((item) => {
                  const badge = navBadge(item.slug, navCounts, t);
                  return (
                    <Link
                      className={item.slug === view ? "active" : undefined}
                      aria-current={item.slug === view ? "page" : undefined}
                      href={adminHref(item.slug)}
                      key={item.slug}
                      title={t(item.label)}
                    >
                      <Icon name={item.icon} size={19} /> <span>{t(item.label)}</span>
                      {badge && <i className={badge.tone === "warn" ? "is-warn" : undefined} title={badge.title}>{t(badge.text)}</i>}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
        </aside>

        <div className="admin-content" id="tong-quan">
          <header className="admin-content-header">
            <div className="admin-content-title">
              <p className="eyebrow">{t("Bảng điều khiển")}</p>
              <h1>{t(section.title)}</h1>
              <span>{t("Dữ liệu cập nhật lúc")} {formatTimestamp()}</span>
            </div>
            {/* Khu quản trị không dùng header của site: thông báo và menu tài khoản (kèm lối ra trang công khai, đăng xuất) nằm ở đây */}
            <div className="admin-topbar-actions">
              <NotificationBell />
              <AdminAccountMenu user={user} onLogout={logout} />
            </div>
          </header>

          {error && (
            <div className="admin-notice error" role="alert">
              <Icon name="bell" size={16} /> <span>{error} {t("— dữ liệu hiển thị có thể chưa đầy đủ.")}</span>
              <button className="admin-notice-close" type="button" aria-label={t("Đóng thông báo")} onClick={() => setError(null)}>
                <Icon name="x" size={16} />
              </button>
            </div>
          )}
          {notice && (
            <div
              className={notice.tone === "error" ? "admin-notice error" : "admin-notice"}
              role={notice.tone === "error" ? "alert" : "status"}
            >
              <Icon name={notice.tone === "error" ? "bell" : "check"} size={16} /> <span>{t(notice.text)}</span>
              <button className="admin-notice-close" type="button" aria-label={t("Đóng thông báo")} onClick={() => setNotice(null)}>
                <Icon name="x" size={16} />
              </button>
            </div>
          )}

          <SectionTabBar section={view} value={tab} onSelect={selectTab} badges={tabBadges(view, navCounts, t)} />

          {view === "" && (
            <>
          <section className="admin-stat-grid">
            <article>
              <div><small>{t("Tài khoản")}</small><strong>{overview?.users.total.toLocaleString("vi-VN") ?? "—"}</strong><em>+{overview?.users.newThisMonth ?? 0} {t("tháng này ·")} {overview?.users.creators ?? 0} {t("người tạo dự án")}</em></div>
            </article>
            <article>
              <div><small>{t("Chiến dịch")}</small><strong>{overview?.campaigns.total.toLocaleString("vi-VN") ?? "—"}</strong><em>{pendingCount} {t("đang chờ duyệt")}</em></div>
            </article>
            <article>
              <div><small>{t("Tài trợ đã xác minh")}</small><strong>{overview ? money(overview.donations.completedAmount) : "—"}</strong><em>{overview?.donations.completed ?? 0} {t("giao dịch thành công")}</em></div>
            </article>
            <article className={(overview?.risks.high ?? 0) > 0 ? "is-alert" : undefined}>
              <div><small>{t("Cảnh báo AI")}</small><strong>{overview?.risks.open.toLocaleString("vi-VN") ?? "—"}</strong><em>{overview?.risks.high ?? 0} {t("mức ưu tiên cao · chờ xử lý")}</em></div>
            </article>
            <article>
              <div><small>{t("Tỷ lệ thành công")}</small><strong>{Math.round((overview?.successRate ?? 0) * 100)}%</strong><em>{overview?.campaigns.success ?? 0} {t("đạt mục tiêu /")} {overview?.campaigns.failed ?? 0} {t("thất bại")}</em></div>
            </article>
          </section>

          <div className="admin-primary-grid">
            <section className="admin-card admin-chart-card">
              <div className="card-heading">
                <div><p className="eyebrow">{t("Dòng tiền đã xác minh")}</p><h2>{t("Tài trợ theo tháng (")}{chartMonths} {t("tháng)")}</h2></div>
                <select
                  className="filter-button"
                  aria-label={t("Chọn số tháng hiển thị trên biểu đồ")}
                  value={chartMonths}
                  disabled={chartLoading}
                  onChange={(event) => void changeChartMonths(Number(event.target.value) as OverviewMonths)}
                >
                  {OVERVIEW_MONTH_OPTIONS.map((months) => (
                    <option key={months} value={months}>{months} {t("tháng gần nhất")}</option>
                  ))}
                </select>
              </div>
              <div className="admin-chart-summary">
                <strong>{overview ? money(monthlyTotal) : "—"}</strong>
                <span><i /> {t("Tài trợ thành công")}</span>
              </div>
              <div className="admin-month-bars" aria-label={t("Biểu đồ tài trợ theo tháng")} aria-busy={chartLoading} style={chartLoading ? { opacity: 0.5 } : undefined}>
                {(overview?.monthly ?? []).map((entry, index, all) => (
                  <div className="bar-row" key={entry.month}>
                    <span>{entry.month.slice(5, 7)}/{entry.month.slice(2, 4)}</span>
                    <div className="bar-track"><div className={`bar-fill${index === all.length - 1 ? " is-current" : ""}`} style={{ width: `${Math.max(2, (entry.raised / maxMonthly) * 100)}%` }} /></div>
                    <b>{formatCurrency(entry.raised)}</b>
                  </div>
                ))}
                {(overview?.monthly ?? []).length === 0 && <p className="table-muted">{t("Chưa có giao dịch hoàn tất để thống kê.")}</p>}
              </div>
            </section>

            <section className="admin-card review-overview-card">
              <div className="card-heading"><div><p className="eyebrow">{t("Hàng chờ xét duyệt")}</p><h2>{pendingCount} {t("hồ sơ chờ duyệt")}</h2></div><Link href={adminHref("cho-duyet")}>{t("Xem tất cả")}</Link></div>
              <ul className="review-rank">
                {reviewRanks.map((row) => (
                  <li key={row.label}>
                    <div><span>{t(row.label)}</span><b>{row.value}</b></div>
                    <div className="review-rank-track"><div className={`review-rank-fill${row.primary ? " is-primary" : ""}`} style={{ width: `${(row.value / reviewRankMax) * 100}%` }} /></div>
                  </li>
                ))}
              </ul>
              <div className="review-sla"><Icon name="clock" size={18} /><span><b>{t("Đã duyệt")} {overview?.campaigns.reviewed ?? 0} {t("chiến dịch")}</b><small>{t("Kể từ khi hệ thống vận hành")}</small></span></div>
            </section>
          </div>
          {/* Xuất CSV nằm cùng số liệu tổng quan thay vì một mục riêng trên sidebar */}
          <StatsExport />
            </>
          )}

          {view === "cho-duyet" && (
            <ReviewAutomationPanel onAutoApproved={() => void Promise.all([loadCampaigns(campaignFilter, campaignPaging.page), reloadOverview()])} />
          )}
          {view === "cho-duyet" && (
          <section className="admin-card admin-table-card" id="cho-duyet">
            <div className="card-heading">
              <div><p className="eyebrow">{t("Duyệt hồ sơ")}</p><h2>{countTitle(campaignPaging.total === 1 ? t("1 chiến dịch") : t("{n} chiến dịch", countN(campaignPaging.total)), campaignFilter.status, CAMPAIGN_COUNT_LABEL, t)}</h2></div>
            </div>
            <form
              className="admin-filter-bar"
              onSubmit={(event) => {
                event.preventDefault();
                void applyCampaignFilters(campaignDraft);
              }}
            >
              <input
                className="filter-button admin-filter-search"
                type="search"
                placeholder={t("Tìm theo tên, mô tả, địa điểm…")}
                aria-label={t("Tìm chiến dịch")}
                value={campaignDraft.q}
                onChange={(event) => setCampaignDraft({ ...campaignDraft, q: event.target.value })}
              />
              <select className="filter-button" aria-label={t("Lọc theo trạng thái chiến dịch")} value={campaignDraft.status} onChange={(event) => applyCampaignFilters({ ...campaignDraft, status: event.target.value as ApiCampaignStatus | "" })}>
                <option value="pending">{t("Chờ duyệt")}</option>
                <option value="approved">{t("Đã duyệt")}</option>
                <option value="needs_info">{t("Cần bổ sung")}</option>
                <option value="rejected">{t("Bị từ chối")}</option>
                <option value="draft">{t("Bản nháp")}</option>
                <option value="active">{t("Đang gây quỹ")}</option>
                <option value="paused">{t("Tạm dừng")}</option>
                <option value="success">{t("Đạt mục tiêu")}</option>
                <option value="failed">{t("Không đạt mục tiêu")}</option>
                <option value="ended">{t("Đã kết thúc")}</option>
                <option value="">{t("Tất cả trạng thái")}</option>
              </select>
              <select
                className="filter-button"
                aria-label={t("Lọc theo lĩnh vực")}
                value={campaignDraft.category}
                onChange={(event) => applyCampaignFilters({ ...campaignDraft, category: event.target.value })}
              >
                <option value="">{t("Tất cả lĩnh vực")}</option>
                {campaignCategories.map((name) => <option key={name} value={name}>{t(name)}</option>)}
              </select>
              <label className="admin-filter-range">
                <span>{t("Mục tiêu (triệu đ)")}</span>
                <input
                  className="filter-button"
                  type="number"
                  min={0}
                  step="any"
                  inputMode="decimal"
                  placeholder={t("Từ")}
                  aria-label={t("Mục tiêu từ (triệu đồng)")}
                  value={campaignDraft.minGoal}
                  onChange={(event) => setCampaignDraft({ ...campaignDraft, minGoal: event.target.value })}
                />
                <span aria-hidden="true">–</span>
                <input
                  className="filter-button"
                  type="number"
                  min={0}
                  step="any"
                  inputMode="decimal"
                  placeholder={t("Đến")}
                  aria-label={t("Mục tiêu đến (triệu đồng)")}
                  value={campaignDraft.maxGoal}
                  onChange={(event) => setCampaignDraft({ ...campaignDraft, maxGoal: event.target.value })}
                />
              </label>
              <button className="button button-primary admin-filter-submit" type="submit">{t("Lọc")}</button>
              {(campaignFilter.q || campaignFilter.category || campaignFilter.minGoal || campaignFilter.maxGoal) && (
                <button
                  className="link-inline"
                  type="button"
                  onClick={() => applyCampaignFilters({ ...DEFAULT_CAMPAIGN_FILTERS, status: campaignDraft.status })}
                >
                  {t("Xóa bộ lọc")}
                </button>
              )}
            </form>
            <div className="table-scroll">
              <table>
                <thead><tr><th>{t("Chiến dịch")}</th><th>{t("Chủ dự án")}</th><th>{t("Hạng mục")}</th><th>{t("Mục tiêu")}</th><th>{awaitingReview ? t("Gửi duyệt") : t("Đã huy động")}</th><th>{t("Kết thúc")}</th><th title={t("Điểm rủi ro 0–100 của bước duyệt tự động")}>{t("Duyệt tự động")}</th><th>{t("Trạng thái")}</th><th /></tr></thead>
                <tbody>
                  {campaigns.map((campaign) => (
                    <Fragment key={campaign.id}>
                    <tr>
                      <td>
                        <b>{t(campaign.title)}</b>
                        {campaign.isFeatured && <span className="tag tag-amber featured-tag">{t("Nổi bật")}</span>}
                        {(campaign.isFeatured || ["active", "success"].includes(campaign.status)) && (
                          <button
                            className="link-inline table-sub-action"
                            type="button"
                            disabled={busy === campaign.id}
                            title={t("Trang chủ hiển thị 3 dự án nổi bật mới chọn nhất; tối đa {MAX_FEATURED} dự án", { MAX_FEATURED })}
                            onClick={() => handleFeatured(campaign)}
                          >
                            {campaign.isFeatured ? t("Bỏ nổi bật") : t("Đặt nổi bật")}
                          </button>
                        )}
                        <button
                          className="link-inline table-sub-action"
                          type="button"
                          aria-expanded={predictionOpen === campaign.id}
                          onClick={() => setPredictionOpen((id) => (id === campaign.id ? null : campaign.id))}
                        >
                          {predictionOpen === campaign.id ? t("Ẩn ước lượng") : t("Ước lượng AI")}
                        </button>
                      </td>
                      <td>
                        {campaign.owner ? (
                          <button
                            className="link-inline owner-link"
                            type="button"
                            title={t("Xem thông tin chủ dự án")}
                            onClick={() => setViewingUserId(campaign.owner!.id)}
                          >
                            {campaign.owner.name}
                          </button>
                        ) : (
                          t("Chưa có")
                        )}
                      </td>
                      <td>{t(campaign.category)}</td>
                      <td>{money(campaign.goalAmount)}</td>
                      <td>
                        {awaitingReview ? (
                          <>
                            {formatDate(campaign.submittedAt ?? campaign.createdAt ?? campaign.startDate)}
                            <small className={`table-cell-note${reviewOverdue(campaign) ? " is-urgent" : ""}`}>
                              {reviewOverdue(campaign) ? t("Quá {REVIEW_SLA_HOURS} giờ", { REVIEW_SLA_HOURS }) : waitingLabel(campaign.submittedAt ?? campaign.createdAt ?? campaign.startDate, t)}
                            </small>
                          </>
                        ) : (
                          money(campaign.currentAmount)
                        )}
                      </td>
                      <td>
                        {formatDate(campaign.endDate)}
                        {endDateWarning(campaign, t) && <small className="table-cell-note is-urgent">{endDateWarning(campaign, t)}</small>}
                      </td>
                      <td><ScreeningBadge screening={campaign.screening} /></td>
                      <td><span className={`table-status ${CAMPAIGN_STATUS_TONE[campaign.status]}`}>{t(campaignStatusLabel(campaign))}</span></td>
                      <td>
                        <button
                          className={`review-open ${tableActions(campaign) && !isOwnCampaign(campaign) ? "is-primary" : ""}`}
                          type="button"
                          onClick={() => setReviewing(campaign)}
                        >
                          {campaign.status === "pending" && !isOwnCampaign(campaign) ? t("Xem hồ sơ & duyệt") : t("Xem hồ sơ")}
                        </button>
                      </td>
                    </tr>
                    {predictionOpen === campaign.id && (
                      <tr className="table-detail-row">
                        <td colSpan={9}><CampaignPredictionCard campaignId={campaign.id} variant="admin" /></td>
                      </tr>
                    )}
                    </Fragment>
                  ))}
                  {campaigns.length === 0 && (
                    <tr><td colSpan={9}><span className="table-muted">{t("Không có chiến dịch nào khớp bộ lọc.")}</span></td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <Pagination page={campaignPaging.page} total={campaignPaging.total} onChange={(page) => void loadCampaigns(campaignFilter, page)} />
          </section>
          )}

          {suspectCampaign && (
            <PledgeSuspectsDialog
              campaignId={suspectCampaign.id}
              campaignTitle={suspectCampaign.title}
              onClose={() => setSuspectCampaign(null)}
              onViewUser={(id) => setViewingUserId(id)}
              onChanged={() => void Promise.all([loadRisks(riskFilter, riskPaging.page), reloadOverview()])}
            />
          )}
          {viewingUserId && (
            <UserDetailDialog
              userId={viewingUserId}
              currentUserId={user?.id}
              onClose={() => setViewingUserId(null)}
              onChanged={(change) => {
                void Promise.all([loadUsers(userFilter, userPaging.page), reloadOverview()]);
                if (change === "deleted") showNotice(t("Đã xóa tài khoản."));
              }}
            />
          )}

          {reviewing && (
            <CampaignReviewDialog
              campaign={reviewing}
              statusLabel={t(campaignStatusLabel(reviewing))}
              actions={tableActions(reviewing) ?? <span className="table-muted">{t("Không cần thao tác")}</span>}
              onClose={() => setReviewing(null)}
              onAutoApproved={() => {
                setReviewing((current) => (current ? { ...current, status: "approved" } : current));
                void Promise.all([loadCampaigns(campaignFilter, campaignPaging.page), reloadOverview()]);
              }}
            />
          )}

          {showing("rui-ro", "an-ninh-mang") && <NetworkSecurityPanel onChanged={refreshNavCounts} />}

          {showing("rui-ro", "gian-lan") && (
          <section className="admin-card risk-card" id="rui-ro">
            <div className="card-heading">
              <div><p className="eyebrow">Human-in-the-loop · AI</p><h2>{countTitle(riskPaging.total === 1 ? t("1 cảnh báo") : t("{n} cảnh báo", countN(riskPaging.total)), riskFilter.status, RISK_COUNT_LABEL, t)}</h2></div>
              <div className="risk-heading-actions">
                <button className="model-version" type="button" disabled={busy === "risks"} onClick={handleGenerateRisks}>
                  <Icon name="sparkles" size={15} /> {t("Quét lại")}
                </button>
              </div>
            </div>
            <div className="admin-policy">
              <Icon name="shield" size={22} />
              <p>
                <b>{t("AI không tự động xử phạt")}</b>
                <span>{t("Cảnh báo AI chỉ giúp ưu tiên kiểm tra: không tự khóa tài khoản, tạm dừng chiến dịch hay công khai cáo buộc. Quản trị viên xem xét, ghi lý do và quyết định được lưu vào nhật ký thao tác.")}</span>
              </p>
            </div>
            <form
              className="admin-filter-bar"
              onSubmit={(event) => {
                event.preventDefault();
                void applyRiskFilters(riskDraft);
              }}
            >
              <input
                className="filter-button admin-filter-search"
                type="search"
                placeholder={t("Tìm theo tên hoặc mã đối tượng…")}
                aria-label={t("Tìm cảnh báo rủi ro")}
                value={riskDraft.q}
                onChange={(event) => setRiskDraft({ ...riskDraft, q: event.target.value })}
              />
              <select className="filter-button" aria-label={t("Lọc theo trạng thái cảnh báo")} value={riskDraft.status} onChange={(event) => applyRiskFilters({ ...riskDraft, status: event.target.value as RiskFilters["status"] })}>
                <option value="open">{t("Chưa xử lý")}</option>
                <option value="resolved">{t("Đã xác nhận")}</option>
                <option value="dismissed">{t("Đã bỏ qua")}</option>
                <option value="auto">{t("Hệ thống tự đóng")}</option>
                <option value="">{t("Tất cả trạng thái")}</option>
              </select>
              <select
                className="filter-button"
                aria-label={t("Lọc theo mức rủi ro")}
                value={riskDraft.level}
                onChange={(event) => applyRiskFilters({ ...riskDraft, level: event.target.value as RiskFilters["level"] })}
              >
                <option value="">{t("Mọi mức rủi ro")}</option>
                <option value="high">{t("Rủi ro")} {t(RISK_LEVEL_LABEL.high).toLowerCase()}</option>
                <option value="medium">{t("Rủi ro")} {t(RISK_LEVEL_LABEL.medium).toLowerCase()}</option>
                <option value="low">{t("Rủi ro")} {t(RISK_LEVEL_LABEL.low).toLowerCase()}</option>
              </select>
              <select
                className="filter-button"
                aria-label={t("Lọc theo đối tượng")}
                value={riskDraft.entityType}
                onChange={(event) => applyRiskFilters({ ...riskDraft, entityType: event.target.value as RiskFilters["entityType"] })}
              >
                <option value="">{t("Mọi đối tượng")}</option>
                <option value="campaign">{t("Chiến dịch")}</option>
                <option value="user">{t("Người dùng")}</option>
              </select>
              <select
                className="filter-button"
                aria-label={t("Lọc theo phương pháp")}
                value={riskDraft.method}
                onChange={(event) => applyRiskFilters({ ...riskDraft, method: event.target.value as RiskFilters["method"] })}
              >
                <option value="">{t("Mọi phương pháp")}</option>
                <option value="ai">{t("Luật + mô hình học máy")}</option>
                <option value="rule">{t("Chỉ luật (dự phòng)")}</option>
                <option value="receipt">{t("Kiểm tra chứng từ")}</option>
              </select>
              <button className="button button-primary admin-filter-submit" type="submit">{t("Lọc")}</button>
              {(riskFilter.q || riskFilter.level || riskFilter.entityType || riskFilter.method) && (
                <button
                  className="link-inline"
                  type="button"
                  onClick={() => applyRiskFilters({ ...DEFAULT_RISK_FILTERS, status: riskDraft.status })}
                >
                  {t("Xóa bộ lọc")}
                </button>
              )}
            </form>
            <div className="risk-list">
              {risks.length === 0 ? (
                <article>
                  <p className="table-muted">{t("Không có cảnh báo nào khớp bộ lọc. Nhấn Quét lại để chạy AI chấm điểm rủi ro cho các chiến dịch đang hoạt động.")}</p>
                </article>
              ) : (
                risks.map((alert) => (
                  <article key={alert.id}>
                    {renderRiskLevel(alert)}
                    <div>
                      <h3>
                        {alert.entityType === "campaign" ? (
                          <a href={`/du-an/${alert.entityId}`} target="_blank" rel="noreferrer" title={t("Mở trang chiến dịch")}>{alert.entityName}</a>
                        ) : alert.account ? (
                          <button className="link-inline" type="button" title={t("Xem thông tin tài khoản")} onClick={() => setViewingUserId(alert.entityId)}>{alert.entityName}</button>
                        ) : (
                          alert.entityName
                        )}
                      </h3>
                      <p>
                        <span title={alert.entityId}>
                          {alert.entityType === "campaign" ? t("Mã chiến dịch") : t("Mã tài khoản")} {alert.entityId.slice(0, 8).toUpperCase()}
                        </span>{" "}
                        {t("· Điểm rủi ro")} <b>{alert.score.toLocaleString(locale === "en" ? "en-US" : "vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b> · {t(alert.entityType === "user" ? "Chấm bằng luật" : RISK_METHOD_TEXT[alert.method])}</p>
                      {renderRiskFindings(alert)}
                      {alert.reasons.map((reason) => reason.images && (
                        <div className="risk-receipts" key={reason.images.current}>
                          <a href={resolveMediaUrl(reason.images.current)} target="_blank" rel="noreferrer">
                            <Image src={resolveMediaUrl(reason.images.current)} alt={t("Ảnh chứng từ mới")} width={96} height={128} unoptimized />
                            {t("Ảnh mới")}
                          </a>
                          <a href={resolveMediaUrl(reason.images.matched)} target="_blank" rel="noreferrer">
                            <Image src={resolveMediaUrl(reason.images.matched)} alt={t("Ảnh chứng từ đã dùng")} width={96} height={128} unoptimized />
                            {t("Ảnh đã dùng")}
                          </a>
                        </div>
                      ))}
                    </div>
                    <div>{riskActions(alert)}</div>
                  </article>
                ))
              )}
            </div>
            <Pagination page={riskPaging.page} total={riskPaging.total} onChange={(page) => void loadRisks(riskFilter, page)} />
          </section>
          )}

          {showing("bao-cao", "vi-pham") && (
          <section className="admin-card risk-card" id="bao-cao-vi-pham">
            <div className="card-heading">
              <div><p className="eyebrow">{t("Kiểm duyệt nội dung")}</p><h2>{countTitle(reportPaging.total === 1 ? t("1 báo cáo") : t("{n} báo cáo", countN(reportPaging.total)), reportFilter.status, REPORT_COUNT_LABEL, t)}</h2></div>
            </div>
            <form
              className="admin-filter-bar"
              onSubmit={(event) => {
                event.preventDefault();
                void applyReportFilters(reportDraft);
              }}
            >
              <input
                className="filter-button admin-filter-search"
                type="search"
                placeholder={t("Tìm theo nội dung, chiến dịch, người báo cáo…")}
                aria-label={t("Tìm báo cáo vi phạm")}
                value={reportDraft.q}
                onChange={(event) => setReportDraft({ ...reportDraft, q: event.target.value })}
              />
              <select className="filter-button" aria-label={t("Lọc theo trạng thái báo cáo")} value={reportDraft.status} onChange={(event) => applyReportFilters({ ...reportDraft, status: event.target.value as ReportStatusFilter | "" })}>
                <option value="open">{t("Cần xử lý")}</option>
                <option value="pending">{t("Chờ xem xét")}</option>
                <option value="reviewing">{t("Đang xem xét")}</option>
                <option value="resolved">{t("Đã xử lý vi phạm")}</option>
                <option value="dismissed">{t("Không vi phạm")}</option>
                <option value="">{t("Tất cả trạng thái")}</option>
              </select>
              <select
                className="filter-button"
                aria-label={t("Lọc theo lý do báo cáo")}
                value={reportDraft.reason}
                onChange={(event) => applyReportFilters({ ...reportDraft, reason: event.target.value as ReportFilters["reason"] })}
              >
                <option value="">{t("Mọi lý do")}</option>
                {(Object.keys(REPORT_REASON_LABEL) as ReportReason[]).map((reason) => (
                  <option key={reason} value={reason}>{t(REPORT_REASON_LABEL[reason])}</option>
                ))}
              </select>
              <select
                className="filter-button"
                aria-label={t("Lọc theo đối tượng bị báo cáo")}
                value={reportDraft.target}
                onChange={(event) => applyReportFilters({ ...reportDraft, target: event.target.value as ReportFilters["target"] })}
              >
                <option value="">{t("Mọi đối tượng")}</option>
                <option value="campaign">{t("Chiến dịch")}</option>
                <option value="comment">{t("Bình luận")}</option>
              </select>
              <button className="button button-primary admin-filter-submit" type="submit">{t("Lọc")}</button>
              {(reportFilter.q || reportFilter.reason || reportFilter.target) && (
                <button
                  className="link-inline"
                  type="button"
                  onClick={() => applyReportFilters({ ...DEFAULT_REPORT_FILTERS, status: reportDraft.status })}
                >
                  {t("Xóa bộ lọc")}
                </button>
              )}
            </form>
            <div className="risk-list">
              {reports.length === 0 ? (
                <article>
                  <p className="table-muted">{t("Không có báo cáo nào khớp bộ lọc.")}</p>
                </article>
              ) : (
                reports.map((report) => (
                  <article key={report.id}>
                    <span className={`report-status ${report.status}`}>{t(REPORT_STATUS_LABEL[report.status])}</span>
                    <div>
                      <h3>
                        {report.campaign ? (
                          <a href={`/du-an/${report.campaign.id}`} target="_blank" rel="noreferrer" title={t("Mở trang chiến dịch")}>{t(report.campaign.title)}</a>
                        ) : (
                          t("Chiến dịch đã bị xoá")
                        )}
                      </h3>
                      <p>
                        {t(REPORT_REASON_LABEL[report.reason])} · {formatDate(report.createdAt)} {t("· bởi")}{" "}
                        {report.reporter ? (
                          <button className="link-inline" type="button" title={t("Xem thông tin người báo cáo")} onClick={() => setViewingUserId(report.reporter!.id)}>
                            {report.reporter.name}{report.reporter.email ? ` (${report.reporter.email})` : ""}
                          </button>
                        ) : (
                          t("người dùng")
                        )}
                      </p>
                      {report.comment && (
                        <p className="report-quote report-comment"><b>{t("Bình luận bị báo cáo")}{report.comment.status === "hidden" ? t(" (đã ẩn)") : ""}:</b> {report.comment.content}</p>
                      )}
                      <p className="report-quote">{t(report.description)}</p>
                      {report.adminNotes && <small><b>{t("Ghi chú quản trị:")}</b> {report.adminNotes}</small>}
                    </div>
                    <div>{reportActions(report)}</div>
                  </article>
                ))
              )}
            </div>
            <Pagination page={reportPaging.page} total={reportPaging.total} onChange={(page) => void loadReports(reportFilter, page)} />          </section>
          )}

          {showing("bao-cao", "binh-luan") && (
          <section className="admin-card risk-card" id="binh-luan">
            <div className="card-heading">
              <div><p className="eyebrow">{t("Kiểm duyệt nội dung")}</p><h2>{countTitle(commentPaging.total === 1 ? t("1 bình luận & câu hỏi") : t("{n} bình luận & câu hỏi", countN(commentPaging.total)), commentFilter.status, COMMENT_COUNT_LABEL, t)}</h2></div>
            </div>
            <form
              className="admin-filter-bar"
              onSubmit={(event) => {
                event.preventDefault();
                void applyCommentFilters(commentDraft);
              }}
            >
              <input
                className="filter-button admin-filter-search"
                type="search"
                placeholder={t("Tìm theo nội dung, người viết, chiến dịch…")}
                aria-label={t("Tìm bình luận")}
                value={commentDraft.q}
                onChange={(event) => setCommentDraft({ ...commentDraft, q: event.target.value })}
              />
              <select className="filter-button" aria-label={t("Lọc bình luận theo trạng thái")} value={commentDraft.status} onChange={(event) => applyCommentFilters({ ...commentDraft, status: event.target.value as CommentStatus | "" })}>
                <option value="visible">{t("Đang hiển thị")}</option>
                <option value="hidden">{t("Đã ẩn")}</option>
                <option value="">{t("Tất cả trạng thái")}</option>
              </select>
              <select
                className="filter-button"
                aria-label={t("Lọc theo loại bình luận")}
                value={commentDraft.kind}
                onChange={(event) => applyCommentFilters({ ...commentDraft, kind: event.target.value as CommentFilters["kind"] })}
              >
                <option value="">{t("Bình luận & câu hỏi")}</option>
                <option value="comment">{t("Chỉ bình luận")}</option>
                <option value="question">{t("Chỉ câu hỏi")}</option>
              </select>
              <select
                className="filter-button"
                aria-label={t("Lọc bình luận gốc hay câu trả lời")}
                value={commentDraft.level}
                onChange={(event) => applyCommentFilters({ ...commentDraft, level: event.target.value as CommentFilters["level"] })}
              >
                <option value="">{t("Gốc & trả lời")}</option>
                <option value="root">{t("Chỉ bình luận gốc")}</option>
                <option value="reply">{t("Chỉ câu trả lời")}</option>
              </select>
              <select
                className="filter-button"
                aria-label={t("Lọc bình luận bị báo cáo")}
                value={commentDraft.reported ? "reported" : ""}
                onChange={(event) => applyCommentFilters({ ...commentDraft, reported: event.target.value === "reported" })}
              >
                <option value="">{t("Mọi bình luận")}</option>
                <option value="reported">{t("Đang bị báo cáo")}</option>
              </select>
              <button className="button button-primary admin-filter-submit" type="submit">{t("Lọc")}</button>
              {(commentFilter.q || commentFilter.kind || commentFilter.level || commentFilter.reported) && (
                <button
                  className="link-inline"
                  type="button"
                  onClick={() => applyCommentFilters({ ...DEFAULT_COMMENT_FILTERS, status: commentDraft.status })}
                >
                  {t("Xóa bộ lọc")}
                </button>
              )}
            </form>
            <div className="risk-list">
              {comments.length === 0 ? (
                <article>
                  <p className="table-muted">{t("Không có bình luận nào khớp bộ lọc.")}</p>
                </article>
              ) : (
                comments.map((comment) => (
                  <article key={comment.id}>
                    {/* Nhãn loại dùng màu trung tính; chỉ bình luận đã ẩn mới đổi màu */}
                    <span className={`report-status ${comment.status === "hidden" ? "dismissed" : "neutral"}`}>
                      {comment.kind === "question" ? t("Câu hỏi") : comment.parentId ? t("Trả lời") : t("Bình luận")}
                    </span>
                    <div>
                      <h3>
                        {comment.campaign ? (
                          <a href={`/du-an/${comment.campaign.id}`} target="_blank" rel="noreferrer" title={t("Mở trang chiến dịch")}>{t(comment.campaign.title)}</a>
                        ) : (
                          t("Chiến dịch")
                        )}
                        {comment.post && <span className="comment-flag">{t("Cập nhật #")}{comment.post.number}</span>}
                        {comment.openReportCount > 0 && (
                          <Link className="comment-flag is-reported" href={adminHref("bao-cao")} onClick={(event) => { event.preventDefault(); selectTab("vi-pham"); }} title={t("Xem báo cáo vi phạm")}>
                            {t("Bị báo cáo")}{comment.openReportCount > 1 ? ` (${comment.openReportCount})` : ""}
                          </Link>
                        )}
                        {comment.ownerReplied !== null && comment.status === "visible" && (
                          <span className={`comment-flag ${comment.ownerReplied ? "is-answered" : "is-unanswered"}`}>
                            {comment.ownerReplied ? t("Chủ dự án đã trả lời") : t("Chưa trả lời")}
                          </span>
                        )}
                      </h3>
                      <p>
                        {formatDate(comment.createdAt)} {t("· bởi")}{" "}
                        {comment.user ? (
                          <button className="link-inline" type="button" title={t("Xem thông tin người viết")} onClick={() => setViewingUserId(comment.user!.id)}>
                            {comment.user.name}{comment.user.email ? ` (${comment.user.email})` : ""}
                          </button>
                        ) : (
                          t("người dùng")
                        )}
                      </p>
                      {comment.parent && (
                        <p className="comment-parent">{t("↳ Trả lời")} {comment.parent.authorName ?? t("người dùng")}: “{comment.parent.content}”</p>
                      )}
                      <p className="report-quote">{comment.content}</p>
                      {comment.status === "hidden" && comment.hiddenReason && <small><b>{t("Lý do ẩn:")}</b> {comment.hiddenReason}</small>}
                    </div>
                    <div className="risk-actions">
                      <button className={comment.status === "visible" ? "is-danger" : undefined} type="button" disabled={busy === comment.id} onClick={() => handleCommentVisibility(comment)}>
                        {comment.status === "visible" ? t("Ẩn bình luận") : t("Hiện lại")}
                      </button>
                    </div>
                  </article>
                ))
              )}
            </div>
            <Pagination page={commentPaging.page} total={commentPaging.total} onChange={(page) => void loadComments(commentFilter, page)} />          </section>
          )}

          {view === "giao-dich" && (
          <section className="admin-card admin-table-card" id="giao-dich">
            <div className="card-heading">
              <div><p className="eyebrow">{t("Minh bạch quỹ")}</p><h2>{countTitle(donationPaging.total === 1 ? t("1 giao dịch") : t("{n} giao dịch", countN(donationPaging.total)), donationFilter.status, DONATION_COUNT_LABEL, t)}</h2></div>
            </div>
            <form
              className="admin-filter-bar"
              onSubmit={(event) => {
                event.preventDefault();
                void applyDonationFilters(donationDraft);
              }}
            >
              <input
                className="filter-button admin-filter-search"
                type="search"
                placeholder={t("Tìm theo chiến dịch, người ủng hộ, mã giao dịch…")}
                aria-label={t("Tìm giao dịch")}
                value={donationDraft.q}
                onChange={(event) => setDonationDraft({ ...donationDraft, q: event.target.value })}
              />
              <select className="filter-button" aria-label={t("Lọc theo trạng thái giao dịch")} value={donationDraft.status} onChange={(event) => applyDonationFilters({ ...donationDraft, status: event.target.value as DonationFilter })}>
                <option value="completed">{t("Thành công")}</option>
                <option value="pending">{t("Chờ xử lý")}</option>
                <option value="failed">{t("Thất bại")}</option>
                <option value="refunded">{t("Đã hoàn tiền")}</option>
                <option value="expired">{t("Hết hạn")}</option>
                <option value="cancelled">{t("Đã hủy")}</option>
                <option value="pledged">{t("Đã cam kết")}</option>
                <option value="awaiting_payment">{t("Chờ thanh toán")}</option>
                <option value="charge_failed">{t("Trừ tiền thất bại")}</option>
                <option value="released">{t("Không trừ tiền")}</option>
                <option value="flagged">{t("Có cảnh báo rủi ro")}</option>
                <option value="">{t("Tất cả trạng thái")}</option>
              </select>
              <label className="admin-filter-range">
                <span>{t("Số tiền (đ)")}</span>
                <input
                  className="filter-button"
                  type="number"
                  min={0}
                  step={1000}
                  inputMode="numeric"
                  placeholder={t("Từ")}
                  aria-label={t("Số tiền từ (đồng)")}
                  value={donationDraft.minAmount}
                  onChange={(event) => setDonationDraft({ ...donationDraft, minAmount: event.target.value })}
                />
                <span aria-hidden="true">–</span>
                <input
                  className="filter-button"
                  type="number"
                  min={0}
                  step={1000}
                  inputMode="numeric"
                  placeholder={t("Đến")}
                  aria-label={t("Số tiền đến (đồng)")}
                  value={donationDraft.maxAmount}
                  onChange={(event) => setDonationDraft({ ...donationDraft, maxAmount: event.target.value })}
                />
              </label>
              <button className="button button-primary admin-filter-submit" type="submit">{t("Lọc")}</button>
              {(donationFilter.q || donationFilter.minAmount || donationFilter.maxAmount) && (
                <button
                  className="link-inline"
                  type="button"
                  onClick={() => applyDonationFilters({ ...DEFAULT_DONATION_FILTERS, status: donationDraft.status })}
                >
                  {t("Xóa bộ lọc")}
                </button>
              )}
            </form>
            <div className="table-scroll">
              <table>
                <thead><tr><th>{t("Người ủng hộ")}</th><th>{t("Chiến dịch")}</th><th>{t("Số tiền")}</th><th>{t("Phương thức")}</th><th>{t("Mã giao dịch")}</th><th>{t("Thời gian")}</th><th>{t("Trạng thái")}</th><th>{t("Rủi ro")}</th><th><span className="sr-only">{t("Thao tác")}</span></th></tr></thead>
                <tbody>
                  {donations.map((donation) => (
                    <tr key={donation.id}>
                      <td>
                        {donation.isAnonymous || !donation.user ? (
                          <b>{donation.isAnonymous ? t("Ẩn danh") : t("Người ủng hộ")}</b>
                        ) : (
                          <button className="link-inline owner-link" type="button" title={t("Xem thông tin người ủng hộ")} onClick={() => setViewingUserId(donation.user!.id)}>
                            {donation.user.name}
                          </button>
                        )}
                      </td>
                      <td>
                        {donation.campaign ? (
                          <a className="table-link" href={`/du-an/${donation.campaign.id}`} target="_blank" rel="noreferrer" title={t("Mở trang chiến dịch")}>{t(donation.campaign.title)}</a>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>{money(donation.amount)}</td>
                      <td>{t(paymentMethodLabel(donation.paymentMethod))}</td>
                      <td>{donation.transactionId ? <CopyableCode value={donation.transactionId} /> : "—"}</td>
                      <td className="nowrap">{formatDateTime(donation.completedAt ?? donation.createdAt)}</td>
                      <td><span className={`table-status ${DONATION_STATUS_TONE[donation.status]}`}>{t(DONATION_STATUS_LABEL[donation.status])}</span></td>
                      <td>
                        {donation.riskLevel ? (
                          <Link className={`risk-level ${donation.riskLevel}`} href={adminHref("rui-ro")} title={t(RISK_SOURCE_TITLE[donation.riskSource ?? "campaign"])}>
                            {t(RISK_LEVEL_LABEL[donation.riskLevel])}
                          </Link>
                        ) : (
                          <span className="table-muted">—</span>
                        )}
                      </td>
                      <td>
                        <button type="button" onClick={() => setViewingDonation(donation)}>{t("Chi tiết")}</button>
                      </td>
                    </tr>
                  ))}
                  {donations.length === 0 && (
                    <tr><td colSpan={9}><span className="table-muted">{donationFilter.status === "flagged" && !donationFilter.q && !donationFilter.minAmount && !donationFilter.maxAmount ? t("Không có giao dịch nào liên quan tới cảnh báo rủi ro đang mở.") : t("Không có giao dịch nào khớp bộ lọc.")}</span></td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <Pagination page={donationPaging.page} total={donationPaging.total} onChange={(page) => void loadDonations(donationFilter, page)} />
          </section>
          )}

          {viewingDonation && (
            <DonationDetailDialog
              donation={viewingDonation}
              statusLabel={t(DONATION_STATUS_LABEL[viewingDonation.status])}
              actions={donationActions(viewingDonation)}
              onClose={() => setViewingDonation(null)}
            />
          )}

          {showing("hoan-rut-tien", "hoan-tien") && <AdminFinance view="refunds" onChanged={() => { void loadDonations(donationFilter, donationPaging.page); void reloadOverview(); }} />}
          {showing("hoan-rut-tien", "giai-ngan") && <AdminDisbursements />}
          {view === "doi-soat" && (
            <AdminFinance
              view="reconciliation"
              onChanged={() => {
                void refreshNavCounts();
                void loadDonations(donationFilter, donationPaging.page);
                void reloadOverview();
              }}
            />
          )}

          {view === "nguoi-dung" && (
          <section className="admin-card admin-table-card" id="nguoi-dung">
            <div className="card-heading">
              <div><p className="eyebrow">{t("Quản lý tài khoản")}</p><h2>{userPaging.total} {t("người dùng")}</h2></div>
            </div>
            {overview && (
              <div className="user-summary" role="group" aria-label={t("Lọc nhanh người dùng")}>
                {([
                  [t("Tổng"), overview.users.total, DEFAULT_USER_FILTERS],
                  [t("Hoạt động"), overview.users.active, { ...DEFAULT_USER_FILTERS, status: "active" }],
                  [t("Bị khóa"), overview.users.banned, { ...DEFAULT_USER_FILTERS, status: "banned" }],
                  [t("Đã xác minh người tạo"), overview.users.creators, { ...DEFAULT_USER_FILTERS, creator: "verified" }],
                ] as [string, number, UserFilters][]).map(([label, count, filters]) => {
                  const active =
                    filters.role === userFilter.role && filters.status === userFilter.status && filters.creator === userFilter.creator && !userFilter.q;
                  return (
                    <button
                      key={label}
                      type="button"
                      className={active ? "is-active" : undefined}
                      aria-pressed={active}
                      onClick={() => void applyUserFilters(filters)}
                    >
                      <b>{count}</b> {label}
                    </button>
                  );
                })}
                <span className="table-muted">+{overview.users.newThisMonth} {t("mới trong tháng")}</span>
              </div>
            )}
            <form
              className="admin-filter-bar"
              onSubmit={(event) => {
                event.preventDefault();
                void applyUserFilters(userDraft);
              }}
            >
              <input
                className="filter-button admin-filter-search"
                type="search"
                placeholder={t("Tìm theo tên hoặc email…")}
                aria-label={t("Tìm người dùng")}
                value={userDraft.q}
                onChange={(event) => setUserDraft({ ...userDraft, q: event.target.value })}
              />
              <select
                className="filter-button"
                aria-label={t("Lọc theo vai trò")}
                value={userDraft.role}
                onChange={(event) => applyUserFilters({ ...userDraft, role: event.target.value as UserFilters["role"] })}
              >
                <option value="">{t("Mọi vai trò")}</option>
                {(Object.keys(USER_ROLE_LABEL) as AdminUser["role"][]).map((role) => (
                  <option key={role} value={role}>{t(USER_ROLE_LABEL[role])}</option>
                ))}
              </select>
              <select
                className="filter-button"
                aria-label={t("Lọc theo xác minh người tạo")}
                value={userDraft.creator}
                onChange={(event) => applyUserFilters({ ...userDraft, creator: event.target.value as UserFilters["creator"] })}
              >
                <option value="">{t("Mọi người dùng")}</option>
                <option value="verified">{t("Đã xác minh người tạo")}</option>
                <option value="unverified">{t("Chưa xác minh người tạo")}</option>
              </select>
              <select
                className="filter-button"
                aria-label={t("Lọc theo trạng thái tài khoản")}
                value={userDraft.status}
                onChange={(event) => applyUserFilters({ ...userDraft, status: event.target.value as UserFilters["status"] })}
              >
                <option value="">{t("Mọi trạng thái")}</option>
                {(Object.keys(USER_STATUS_LABEL) as AdminUserStatus[]).map((status) => (
                  <option key={status} value={status}>{t(USER_STATUS_LABEL[status])}</option>
                ))}
              </select>
              <button className="button button-primary admin-filter-submit" type="submit">{t("Lọc")}</button>
              {(userFilter.q || userFilter.role || userFilter.status || userFilter.creator) && (
                <button className="link-inline" type="button" onClick={() => applyUserFilters(DEFAULT_USER_FILTERS)}>
                  {t("Xóa bộ lọc")}
                </button>
              )}
            </form>
            <div className="table-scroll">
              <table>
                <thead><tr><th>{t("Tên")}</th><th>Email</th><th>{t("Vai trò")}</th><th>{t("Ngày tham gia")}</th><th>{t("Trạng thái")}</th><th /></tr></thead>
                <tbody>
                  {users.map((adminUser) => {
                    const isSelf = user.id === adminUser.id;
                    return (
                      <tr key={adminUser.id}>
                        <td>
                          <b>
                            <button className="link-inline" type="button" title={t("Xem thông tin tài khoản")} onClick={() => setViewingUserId(adminUser.id)}>
                              {adminUser.name}
                            </button>
                            {isSelf && t(" (bạn)")}
                          </b>
                        </td>
                        <td className="cell-email">
                          {adminUser.email}
                          {!adminUser.emailVerified && <span className="user-unverified" title={t("Người dùng chưa bấm link xác thực email")}>{t("Chưa xác thực")}</span>}
                        </td>
                        <td><AccountKind user={adminUser} /></td>
                        <td>{formatDate(adminUser.createdAt)}</td>
                        <td><span className={`table-status ${adminUser.status === "active" ? "success" : adminUser.status === "banned" ? "failed" : "changes"}`}>{t(USER_STATUS_LABEL[adminUser.status])}</span></td>
                        <td>
                          {isSelf ? (
                            <span className="table-muted">{t("Tài khoản của bạn")}</span>
                          ) : adminUser.role === "admin" && adminUser.status === "active" ? (
                            <span className="table-muted" title={t("Không thể khóa tài khoản quản trị viên")}>{t("Quản trị viên")}</span>
                          ) : (
                            <button
                              className={adminUser.status === "active" ? "table-danger-action" : undefined}
                              type="button"
                              disabled={busy === adminUser.id}
                              onClick={() => handleToggleUserStatus(adminUser)}
                            >
                              {adminUser.status === "active" ? t("Khóa tài khoản") : t("Mở khóa")}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {users.length === 0 && (
                    <tr><td colSpan={6}><span className="table-muted">{t("Không có người dùng nào khớp bộ lọc.")}</span></td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <Pagination page={userPaging.page} total={userPaging.total} onChange={(page) => void loadUsers(userFilter, page)} />
          </section>
          )}

          {showing("cai-dat", "linh-vuc") && (
            <CategoryManager
              onShowCampaigns={(category) => {
                void applyCampaignFilters({ ...DEFAULT_CAMPAIGN_FILTERS, status: "", category });
                router.push(adminHref("cho-duyet"));
              }}
            />
          )}
          {showing("cai-dat", "email") && <EmailSettingsManager />}
          {showing("cai-dat", "lien-he") && <SupportContactManager />}
          {showing("cai-dat", "sao-luu") && <BackupManager />}
          {view === "to-chuc" && <OrganizationReview />}
          {view === "to-chuc" && <OrganizationBankChangeReview />}

          {view === "nhat-ky-thao-tac" && (
          <AuditLogViewer onShowUser={setViewingUserId} />
          )}
        </div>
      </div>
    </main>
  );
}