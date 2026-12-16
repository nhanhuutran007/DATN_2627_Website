"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

import { LogoMark } from "@/components/ui/LogoMark";
import { Icon } from "@/components/ui/Icon";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { PROVINCES } from "@/lib/provinces";
import { escapeHtml, htmlToText } from "@/lib/rich-text";
import { isUploadedVideo, videoSource } from "@/lib/video";
import { ImageUploader } from "@/features/media/ImageUploader";
import { BankFields, bankDraftError, bankPayload, EMPTY_BANK, maskAccount, type BankDraft } from "@/features/finance/BankFields";
import { DurationEstimatePanel } from "@/features/campaign-create/DurationEstimatePanel";
import { CreatorVerificationCard, useCreatorVerification } from "@/features/creator/CreatorVerification";
import { VideoInput } from "@/features/campaign-create/VideoInput";
import { OrganizationPicker } from "@/features/organizations/OrganizationPicker";
import {
  emptyTier,
  RewardTiersEditor,
  tierToDraft,
  tiersToPayloads,
  validateTiers,
  type DraftTier,
} from "@/features/rewards/RewardTiersEditor";
import { ApiError } from "@/lib/api";
import {
  createCampaign,
  fetchCampaign,
  fetchMyPayoutAccounts,
  fetchPayoutAccount,
  savePayoutAccount,
  submitCampaign,
  updateCampaign,
  type ApiCampaign,
  type ApiCampaignStatus,
  type CreateCampaignPayload,
} from "@/lib/api/campaigns";
import { useCategories } from "@/lib/api/categories";
import { fetchFundableOrganizations, type FundableOrganization, type PickedOrganization } from "@/lib/api/organizations";
import {
  createMilestone,
  deleteMilestone,
  type CreateMilestonePayload,
} from "@/lib/api/progress";
import { createRewardTier, deleteRewardTier, fetchManagedRewardTiers, type RewardTier } from "@/lib/api/rewards";
import { useAuthUser, useRedirectAdmin } from "@/lib/auth";
import { useT } from "@/lib/i18n/client";
import type { Translator } from "@/lib/i18n/translate";

/**
 * Thứ tự bước: dự án là gì → kể chuyện → chốt mục tiêu và thời hạn → chia mục tiêu thành dự toán và mốc
 * (ngân sách các mốc so với mục tiêu, hạn mốc biết trước hạn gây quỹ) → quà → nhận tiền → gửi duyệt.
 */
const STEPS = [
  { title: "Hãy bắt đầu hành trình gây quỹ của bạn", intro: "Góp Mầm đồng hành cùng bạn qua từng bước." },
  { title: "Giới thiệu dự án", intro: "Tên, mô tả ngắn và hình ảnh là những gì người ủng hộ thấy đầu tiên ở danh sách dự án." },
  { title: "Kể câu chuyện của dự án", intro: "Vấn đề là gì, ai được hưởng lợi, bạn giải quyết bằng cách nào và đã lường trước những khó khăn gì." },
  { title: "Đặt mục tiêu gây quỹ", intro: "Chọn số tiền cần huy động và thời hạn. Ở bước sau, bạn sẽ lập kế hoạch sử dụng số tiền này." },
  { title: "Lập kế hoạch sử dụng vốn", intro: "Chia số tiền mục tiêu thành dự toán và những mốc kiểm chứng được. Sau khi được duyệt, bạn báo cáo chi tiêu theo từng mốc." },
  { title: "Quà tri ân người ủng hộ", intro: "Không bắt buộc. Bạn có thể tặng quà theo mức ủng hộ để cảm ơn cộng đồng." },
  {
    title: "Tài khoản nhận tiền",
    intro: "Khi dự án thành công, Góp Mầm gom tiền người ủng hộ đã thanh toán và chuyển vào tài khoản này một lần.",
  },
  { title: "Kiểm tra và gửi duyệt", intro: "Rà soát lần cuối. Quản trị viên duyệt trong 24–48 giờ; sau đó bạn tự bấm Phát hành để công khai dự án." },
];

const STEP_BASICS = 0;
const STEP_IDENTITY = 1;
const STEP_STORY = 2;
const STEP_GOAL = 3;
const STEP_PLAN = 4;
const STEP_REWARDS = 5;
const STEP_PAYOUT = 6;
const LAST_STEP = STEPS.length - 1;

type SavedBank = { bankName: string; bankAccountNumber: string; bankAccountName: string };

const bankKey = (bank: SavedBank) => `${bank.bankName}|${bank.bankAccountNumber}|${bank.bankAccountName}`.toLowerCase();


type DraftMilestone = { title: string; deadline: string; budget: string; output: string };

type Draft = {
  title: string;
  category: string;
  location: string;
  target: string;
  deadline: string;
  imageUrl: string;
  /** Link YouTube hoặc video đã tải lên; rỗng = không có video. */
  videoUrl: string;
  summary: string;
  story: string;
  budget: string;
  risks: string;
};

const emptyMilestone: DraftMilestone = { title: "", deadline: "", budget: "", output: "" };

const initialDraft: Draft = {
  title: "",
  category: "",
  location: "",
  target: "",
  deadline: "",
  imageUrl: "",
  videoUrl: "",
  summary: "",
  story: "",
  budget: "",
  risks: "",
};

const MIN_STORY = 80;
const MIN_TARGET = 1_000_000;
/** Khớp `MAX_GOAL_AMOUNT` ở máy chủ. */
const MAX_TARGET = 10_000_000_000;

// Xem trước dùng bộ lọc HTML (nặng): chỉ tải khi mở.
const CampaignPreview = dynamic(() => import("@/features/campaign-create/CampaignPreview").then((m) => m.CampaignPreview), {
  ssr: false,
});

// CKEditor dùng `window`, chỉ tải ở trình duyệt.
const RichTextEditor = dynamic(() => import("@/components/ui/RichTextEditor"), {
  ssr: false,
  loading: () => <EditorLoading />,
});

function EditorLoading() {
  const t = useT();
  return <div className="rich-editor-loading">{t("Đang tải trình soạn thảo…")}</div>;
}

/** Ngày theo giờ địa phương, định dạng yyyy-mm-dd như ô `<input type="date">`. */
function toDateInput(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Thời gian gây quỹ 7–60 ngày (như Kickstarter), tính từ lúc chủ dự án bấm "Phát hành" sau khi được
 * duyệt. Ngày kết thúc chọn trong 7–60 ngày kể từ hôm nay (không tự cộng ngày chờ duyệt, chủ dự án tự
 * dự trù); khớp `MIN/MAX_CAMPAIGN_DURATION_DAYS` ở backend `campaign-duration.ts`.
 */
const MIN_DURATION_DAYS = 7;
const MAX_DURATION_DAYS = 60;

function dateAfter(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return toDateInput(d);
}

/** Ngày kết thúc sớm nhất: 7 ngày kể từ hôm nay. */
function minDeadline() {
  return dateAfter(MIN_DURATION_DAYS);
}

/** Ngày kết thúc muộn nhất: 60 ngày kể từ hôm nay. */
function maxDeadline() {
  return dateAfter(MAX_DURATION_DAYS);
}

function formatDay(value: string) {
  const [y, m, d] = value.split("-");
  return `${d}/${m}/${y}`;
}

/** Ngày kết thúc sau `days` ngày kể từ hôm nay, trong khoảng cho phép. */
function deadlineAfter(days: number) {
  const value = dateAfter(days);
  if (value < minDeadline()) return minDeadline();
  return value > maxDeadline() ? maxDeadline() : value;
}

/** Ngày liền sau `value` (yyyy-mm-dd). */
function nextDay(value: string) {
  const d = new Date(`${value}T00:00:00`);
  d.setDate(d.getDate() + 1);
  return toDateInput(d);
}

/** Hạn sớm nhất cho mốc thứ `index`: sau hôm nay, sau ngày kết thúc gây quỹ và sau hạn của mốc trước. */
function minMilestoneDate(milestones: DraftMilestone[], index: number, fundingEnd: string) {
  const previous = milestones.slice(0, index).map((m) => m.deadline).filter(Boolean).pop() ?? "";
  // Chuỗi yyyy-mm-dd so sánh được theo thứ tự chữ.
  return nextDay([toDateInput(new Date()), fundingEnd, previous].sort().pop() as string);
}

/** Gợi ý tên cho các mốc mặc định (chỉ là chữ mờ, không tính là đã nhập). */
const MILESTONE_PLACEHOLDERS = ["Ví dụ: Chuẩn bị và khảo sát", "Ví dụ: Triển khai hoạt động chính", "Ví dụ: Tổng kết và công bố báo cáo"];

const milestoneHasContent = (m: DraftMilestone) => Boolean(m.title.trim() || m.deadline || m.budget || m.output.trim());

/** Mốc đã đặt tên: chỉ những mốc này được lưu và tính vào "Số mốc". */
const namedMilestones = (milestones: DraftMilestone[]) => milestones.filter((m) => m.title.trim());

function validateMilestones(milestones: DraftMilestone[], fundingEnd: string, t: Translator): string {
  const today = toDateInput(new Date());
  let previous: { label: string; deadline: string } | null = null;
  for (const [index, m] of milestones.entries()) {
    const label = t("Mốc {n}", { n: index + 1 });
    if (!m.title.trim() && milestoneHasContent(m)) return t("{label}: vui lòng nhập tên mốc (hoặc xóa mốc này).", { label });
    if (!m.deadline) continue;
    if (m.deadline <= today) return t("Hạn hoàn thành của {label} phải sau ngày hôm nay.", { label });
    if (fundingEnd && m.deadline <= fundingEnd) {
      return t("Hạn của {label} phải sau ngày kết thúc gây quỹ ({date}), vì tới lúc đó dự án mới nhận được tiền.", { label, date: formatDay(fundingEnd) });
    }
    if (previous && m.deadline <= previous.deadline) {
      return t("Hạn của {label} phải sau ngày hạn của {previous}.", { label, previous: previous.label });
    }
    previous = { label, deadline: m.deadline };
  }
  return "";
}

function messageFor(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại rồi thử tiếp.";
    if (error.status === 400) return `Dữ liệu chưa hợp lệ: ${error.message}`;
    return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return "Không kết nối được máy chủ. Vui lòng thử lại.";
}

/** Ảnh đã tải lên hệ thống (đường dẫn `/api/v1/media/...`) hoặc link http(s). */
function isImageValue(value: string): boolean {
  return value.startsWith("/api/v1/media/") || isHttpUrl(value);
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

const BUDGET_HEADING = "<h3>Kế hoạch sử dụng vốn</h3>";
const RISKS_HEADING = "<h3>Rủi ro và phương án ứng phó</h3>";

/** Chủ dự án chỉ sửa được hồ sơ chưa gửi, cần bổ sung hoặc bị từ chối (khớp `OWNER_EDITABLE_STATUSES` ở backend). */
const EDITABLE_STATUSES: ApiCampaignStatus[] = ["draft", "needs_info", "rejected"];

/** Tách mô tả đã lưu (xem `toPayload`) lại thành các ô của form: mô tả ngắn, câu chuyện, dự toán, rủi ro. */
function splitDescription(html: string): Pick<Draft, "summary" | "story" | "budget" | "risks"> {
  let rest = html.trim();
  const take = (heading: string) => {
    const index = rest.lastIndexOf(heading);
    if (index < 0) return "";
    const part = rest.slice(index + heading.length).trim();
    rest = rest.slice(0, index).trim();
    return part;
  };
  const risks = take(RISKS_HEADING);
  const budget = take(BUDGET_HEADING);
  let summary = "";
  const first = /^<p>([^<]*)<\/p>/.exec(rest);
  if (first) {
    summary = htmlToText(first[1]);
    rest = rest.slice(first[0].length).trim();
  }
  return { summary, story: rest, budget, risks };
}

function toDraftMilestones(campaign: ApiCampaign): DraftMilestone[] {
  return [...(campaign.milestones ?? [])]
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    .map((m) => ({
      title: m.title,
      deadline: m.targetDate ? toDateInput(new Date(m.targetDate)) : "",
      budget: m.budget ? String(Number(m.budget)) : "",
      output: m.description ?? "",
    }));
}

function toDraftTiers(tiers: RewardTier[]): DraftTier[] {
  return [...tiers].sort((a, b) => a.sortOrder - b.sortOrder).map(tierToDraft);
}

type CampaignWizardProps = {
  /** Lĩnh vực chọn sẵn (từ trang "Bắt đầu gây quỹ"), server đã kiểm tra là lĩnh vực đang nhận dự án. */
  initialCategory?: string;
  /** Tổ chức chọn sẵn (từ trang tổ chức, `?to-chuc=`), server đã kiểm tra là tổ chức đã xác minh. */
  initialOrganization?: PickedOrganization;
  /** `?sua=<id>`: mở lại hồ sơ đã lưu (bản nháp, cần bổ sung, bị từ chối) để sửa rồi gửi duyệt lại. */
  editId?: string;
};

type Beneficiary = "self" | "organization";

type EditState = "none" | "loading" | "ready" | "error";

export function CampaignWizard({ initialCategory, initialOrganization, editId }: CampaignWizardProps) {
  const t = useT();
  const router = useRouter();
  const user = useAuthUser();
  const redirecting = useRedirectAdmin();
  const [step, setStep] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const firstRender = useRef(true);

  // Đổi bước: về đầu trang và đưa focus vào form (để trình đọc màn hình đọc câu hỏi mới).
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    window.scrollTo({ top: 0, behavior: "instant" });
    formRef.current?.focus({ preventScroll: true });
  }, [step]);
  const [draft, setDraft] = useState<Draft>({ ...initialDraft, category: initialCategory ?? "" });
  const categories = useCategories();
  const [milestones, setMilestones] = useState<DraftMilestone[]>([{ ...emptyMilestone }, { ...emptyMilestone }, { ...emptyMilestone }]);
  const [error, setError] = useState("");
  // Lỗi của từng ô (hiện ngay dưới ô và tô đỏ khung).
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<"budget" | "risks", string>>>({});
  const [previewOpen, setPreviewOpen] = useState(false);
  const errorRef = useRef<HTMLParagraphElement>(null);
  /** Báo lỗi ở đầu form và cuộn tới đó để người dùng thấy ngay (vd. chưa tích cam kết ở cuối trang). */
  const showError = (message: string) => {
    setError(message);
    if (message) window.requestAnimationFrame(() => errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }));
  };
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [declared, setDeclared] = useState(false);
  // Như Kickstarter: không có vai trò "chủ dự án" — người gửi duyệt phải xác minh người tạo (tải ở bước cuối).
  const creator = useCreatorVerification(Boolean(user) && step === LAST_STEP);
  const [creatorHighlight, setCreatorHighlight] = useState(false);
  // Sau lần lưu đầu, các lần lưu sau cập nhật đúng bản nháp đó thay vì tạo bản mới
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [savedMilestoneIds, setSavedMilestoneIds] = useState<string[]>([]);
  const [tiers, setTiers] = useState<DraftTier[]>([{ ...emptyTier }]);
  // Tài khoản nhận tiền: lưu riêng cho từng chiến dịch (cần mã OTP), gợi ý dùng lại tài khoản đã khai báo trước đó.
  const [bank, setBank] = useState<BankDraft>(EMPTY_BANK);
  const [savedBankKey, setSavedBankKey] = useState("");
  const [knownBanks, setKnownBanks] = useState<SavedBank[]>([]);
  const [savedTierIds, setSavedTierIds] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [beneficiary, setBeneficiary] = useState<Beneficiary>(initialOrganization ? "organization" : "self");
  const [organization, setOrganization] = useState<PickedOrganization | null>(initialOrganization ?? null);
  // Chỉ gắn tổ chức khi đang chọn "Một tổ chức đã xác minh".
  const pickedOrganization = beneficiary === "organization" ? organization : null;
  const [editState, setEditState] = useState<EditState>(editId ? "loading" : "none");
  // Người đại diện tổ chức sửa giúp dự án cộng tác viên tạo: giữ nguyên đơn vị thụ hưởng là tổ chức.
  const [editingForOrganization, setEditingForOrganization] = useState(false);
  const [reviewNote, setReviewNote] = useState("");
  const userId = user?.id;
  // Tổ chức đã xác minh mình được tạo dự án cho (người đại diện hoặc cộng tác viên đang hoạt động).
  const [fundable, setFundable] = useState<FundableOrganization[] | null>(null);
  const [fundableFailed, setFundableFailed] = useState(false);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    fetchFundableOrganizations()
      .then((list) => {
        if (active) setFundable(list);
      })
      .catch(() => {
        if (active) setFundableFailed(true);
      });
    return () => {
      active = false;
    };
  }, [userId]);
  // Tài khoản đã khai báo ở chiến dịch trước: đổ sẵn tài khoản gần nhất cho chiến dịch mới.
  useEffect(() => {
    if (!userId) return;
    let active = true;
    fetchMyPayoutAccounts()
      .then((list) => {
        if (!active) return;
        setKnownBanks(list);
        if (!editId && list[0]) {
          setBank((current) =>
            current.bankName || current.accountNumber || current.accountName
              ? current
              : { bankName: list[0].bankName, accountNumber: list[0].bankAccountNumber, accountName: list[0].bankAccountName },
          );
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [userId, editId]);
  const pickedFundable = pickedOrganization ? fundable?.find((item) => item.id === pickedOrganization.id) ?? null : null;
  // Người ngoài (vd. mở từ `?to-chuc=` của tổ chức khác) không được lấy danh nghĩa tổ chức để quyên góp.
  const organizationProblem = !pickedOrganization || fundable === null
    ? ""
    : !pickedFundable
      ? "Chỉ người đại diện và cộng tác viên của tổ chức mới được tạo dự án gây quỹ cho tổ chức này."
      : !pickedFundable.bankAccountNumber
        ? "Tổ chức chưa khai báo tài khoản ngân hàng. Người đại diện cần cập nhật hồ sơ tổ chức trước khi tạo dự án."
        : "";
  // Tài khoản nhận tiền của dự án tổ chức = tài khoản của tổ chức (máy chủ tự gắn khi lưu, không cần OTP).
  const organizationBank = pickedFundable?.bankAccountNumber
    ? { bankName: pickedFundable.bankName ?? "", bankAccountNumber: pickedFundable.bankAccountNumber, bankAccountName: pickedFundable.bankAccountName ?? "" }
    : null;
  const organizationBankKey = organizationBank ? bankKey(organizationBank) : "";
  // Đổi tổ chức (hoặc tải xong danh sách): điền tài khoản của tổ chức; bỏ chọn tổ chức thì nhập tài khoản riêng
  // (lưu lại sẽ cần OTP). Cập nhật ngay khi render thay vì trong effect.
  const [appliedOrganizationBankKey, setAppliedOrganizationBankKey] = useState("");
  if (organizationBankKey !== appliedOrganizationBankKey) {
    setAppliedOrganizationBankKey(organizationBankKey);
    if (organizationBank) {
      setBank({ bankName: organizationBank.bankName, accountNumber: organizationBank.bankAccountNumber, accountName: organizationBank.bankAccountName });
      setSavedBankKey(organizationBankKey);
    } else {
      setBank(EMPTY_BANK);
      setSavedBankKey("");
    }
  }
  const loginPath = editId ? `/dang-nhap?next=${encodeURIComponent(`/tao-chien-dich?sua=${editId}`)}` : "/dang-nhap?next=/tao-chien-dich";

  // Sửa hồ sơ đã lưu: nạp lại toàn bộ form, mốc và mức quà; các lần lưu sau thay thế đúng bản ghi cũ.
  useEffect(() => {
    if (!editId || !userId) return;
    let cancelled = false;
    Promise.all([fetchCampaign(editId), fetchManagedRewardTiers(editId), fetchPayoutAccount(editId).catch(() => null)])
      .then(([campaign, rewardTiers, payout]) => {
        if (cancelled) return;
        const asRepresentative = campaign.ownerId !== userId && campaign.organization?.representativeId === userId;
        if ((campaign.ownerId !== userId && !asRepresentative) || !EDITABLE_STATUSES.includes(campaign.status)) {
          setError(t("Hồ sơ này không sửa được: chỉ sửa bản nháp, hồ sơ cần bổ sung hoặc bị từ chối của chính bạn hoặc của cộng tác viên tổ chức bạn đại diện."));
          setEditState("error");
          return;
        }
        setEditingForOrganization(asRepresentative);
        setDraft({
          title: campaign.title,
          category: campaign.category,
          // Tỉnh cũ không còn trong danh sách 34 tỉnh/thành: để trống để người dùng chọn lại (không tự nhảy sang tỉnh khác).
          location: campaign.location && (PROVINCES as readonly string[]).includes(campaign.location) ? campaign.location : "",
          target: String(Number(campaign.goalAmount)),
          deadline: campaign.endDate ? toDateInput(new Date(campaign.endDate)) : "",
          imageUrl: campaign.imageUrl ?? "",
          videoUrl: campaign.videoUrl ?? "",
          ...splitDescription(campaign.description),
        });
        const loadedMilestones = toDraftMilestones(campaign);
        if (loadedMilestones.length > 0) setMilestones(loadedMilestones);
        setSavedMilestoneIds((campaign.milestones ?? []).map((m) => m.id));
        const loadedTiers = toDraftTiers(rewardTiers);
        setTiers(loadedTiers.length > 0 ? loadedTiers : [{ ...emptyTier }]);
        setSavedTierIds(rewardTiers.map((entry) => entry.id));
        if (campaign.organization) {
          setBeneficiary("organization");
          setOrganization({
            id: campaign.organization.id,
            slug: campaign.organization.slug,
            name: campaign.organization.name,
            logoUrl: campaign.organization.logoUrl ?? null,
          });
        } else {
          setBeneficiary("self");
        }
        if (payout) {
          setBank({ bankName: payout.bankName, accountNumber: payout.bankAccountNumber, accountName: payout.bankAccountName });
          setSavedBankKey(bankKey(payout));
        }
        setCampaignId(campaign.id);
        setReviewNote(campaign.status === "draft" ? "" : campaign.rejectionReason ?? "");
        setEditState("ready");
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(messageFor(err));
        setEditState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [editId, userId, t]);

  const plannedBudget = milestones.reduce((sum, m) => sum + (Number(m.budget) || 0), 0);
  const target = Number(draft.target) || 0;
  const storyLength = htmlToText(draft.story).length;
  // Lĩnh vực đã chọn nhưng admin vừa tắt: vẫn hiện để người dùng thấy và đổi.
  const categoryChoices = draft.category && !categories.includes(draft.category) ? [...categories, draft.category] : categories;

  const checks = useMemo(
    () => [
      { ok: draft.title.trim().length >= 10, label: t("Tên dự án rõ ràng (từ 10 ký tự)") },
      { ok: draft.summary.trim().length > 0, label: t("Có mô tả ngắn hiển thị ở danh sách") },
      { ok: storyLength >= MIN_STORY, label: t("Câu chuyện đủ chi tiết (từ {MIN_STORY} ký tự)", { MIN_STORY }) },
      { ok: htmlToText(draft.budget).length > 0, label: t("Có dự toán sử dụng vốn") },
      { ok: htmlToText(draft.risks).length > 0, label: t("Có nêu rủi ro và phương án ứng phó") },
      { ok: namedMilestones(milestones).length >= 2, label: t("Kế hoạch có ít nhất 2 mốc") },
      {
        ok: target > 0 && plannedBudget > 0 && Math.abs(plannedBudget - target) / target <= 0.1,
        label: t("Tổng ngân sách các mốc khớp mục tiêu (lệch không quá 10%)"),
      },
      { ok: isImageValue(draft.imageUrl), label: t("Có ảnh đại diện cho dự án") },
      { ok: !bankDraftError(bank), label: t("Đã khai báo tài khoản nhận tiền") },
    ],
    [draft, milestones, plannedBudget, storyLength, target, bank, t],
  );
  const passed = checks.filter((check) => check.ok).length;

  const update = (key: keyof Draft, value: string) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setNotice("");
    if ((key === "budget" || key === "risks") && fieldErrors[key] && htmlToText(value)) {
      setFieldErrors((current) => ({ ...current, [key]: undefined }));
    }
  };

  /** Lỗi của riêng ô dự toán / rủi ro (bắt buộc). */
  const budgetFieldErrors = () => ({
    ...(htmlToText(draft.budget) ? {} : { budget: t("Vui lòng nhập dự toán sử dụng vốn.") }),
    ...(htmlToText(draft.risks) ? {} : { risks: t("Vui lòng nêu rủi ro và phương án ứng phó.") }),
  });

  const updateMilestone = (index: number, key: keyof DraftMilestone, value: string) => {
    setMilestones((current) => current.map((m, i) => (i === index ? { ...m, [key]: value } : m)));
    setNotice("");
  };

  /** Lỗi của một bước; `forDraft` chỉ đòi các trường bắt buộc để lưu nháp (bước câu chuyện chỉ cần tên). */
  const validateStep = (index: number, forDraft = false): string => {
    if (index === STEP_BASICS) {
      if (beneficiary === "organization" && !organization) return t("Vui lòng chọn tổ chức bạn gây quỹ cho.");
      if (organizationProblem) return t(organizationProblem);
      if (!draft.location.trim()) return t("Vui lòng chọn tỉnh/thành nơi thực hiện dự án.");
      if (!draft.category) return t("Vui lòng chọn lĩnh vực của dự án.");
    }
    if (index === STEP_GOAL) {
      if (target < MIN_TARGET) return t("Mục tiêu tối thiểu là 1.000.000 ₫.");
      if (target > MAX_TARGET) return t("Mục tiêu tối đa là 10.000.000.000 ₫.");
      if (!draft.deadline) return t("Vui lòng chọn ngày kết thúc gây quỹ.");
      if (draft.deadline < minDeadline()) {
        return t("Ngày kết thúc phải từ {date} trở đi (tối thiểu {n} ngày gây quỹ).", { date: formatDay(minDeadline()), n: MIN_DURATION_DAYS });
      }
      if (draft.deadline > maxDeadline()) {
        return t("Ngày kết thúc muộn nhất là {date} (tối đa {n} ngày gây quỹ).", { date: formatDay(maxDeadline()), n: MAX_DURATION_DAYS });
      }
    }
    if (index === STEP_IDENTITY) {
      if (!draft.title.trim()) return t("Vui lòng đặt tên cho dự án.");
      if (draft.imageUrl.trim() && !isImageValue(draft.imageUrl.trim())) return t("Link ảnh phải bắt đầu bằng http:// hoặc https://");
      if (draft.videoUrl.trim() && !videoSource(draft.videoUrl.trim())) return t("Video phải là link YouTube hoặc file đã tải lên.");
    }
    if (index === STEP_STORY && !forDraft) {
      if (storyLength < MIN_STORY) return t("Câu chuyện cần ít nhất {n} ký tự.", { n: MIN_STORY });
      const { risks } = budgetFieldErrors();
      if (risks) return risks;
    }
    if (index === STEP_PLAN) {
      const { budget } = budgetFieldErrors();
      if (budget && !forDraft) return budget;
      return validateMilestones(milestones, draft.deadline, t);
    }
    if (index === STEP_REWARDS) return validateTiers(tiers, { deadline: draft.deadline, requireDelivery: true }, t);
    if (index === STEP_PAYOUT) {
      const blank = !bank.bankName.trim() && !bank.accountNumber.trim() && !bank.accountName.trim();
      // Lưu nháp được khi chưa nhập; gửi duyệt thì bắt buộc (như Kickstarter).
      if (forDraft && blank) return "";
      return bankDraftError(bank, t);
    }
    return "";
  };

  /** Bước đầu tiên còn lỗi (để nhảy tới đó), hoặc null nếu tất cả hợp lệ. */
  const firstInvalid = (forDraft: boolean): { index: number; message: string } | null => {
    for (let index = 0; index < LAST_STEP; index += 1) {
      const message = validateStep(index, forDraft);
      if (message) return { index, message };
    }
    return null;
  };

  const goTo = (index: number) => {
    setError("");
    setStep(Math.max(0, Math.min(LAST_STEP, index)));
  };

  /** Lỗi ở bước dự toán hiện ngay dưới từng ô (tô đỏ khung) thay vì một dòng chung. */
  const flagStep = (index: number) => {
    const missing = budgetFieldErrors();
    if (index === STEP_STORY) setFieldErrors({ risks: missing.risks });
    if (index === STEP_PLAN) setFieldErrors({ budget: missing.budget });
  };

  /** Lỗi của ô dự toán / rủi ro đã hiện ngay dưới ô, không lặp lại ở dòng báo lỗi chung. */
  const isFieldMessage = (message: string) => {
    const missing = budgetFieldErrors();
    return message === missing.budget || message === missing.risks;
  };

  /** Chuyển tới bước còn lỗi và báo lỗi. */
  const failAt = (invalid: { index: number; message: string }) => {
    setStep(invalid.index);
    flagStep(invalid.index);
    showError(isFieldMessage(invalid.message) ? "" : invalid.message);
  };

  const goNext = async () => {
    const message = validateStep(step);
    flagStep(step);
    if (message) {
      showError(isFieldMessage(message) ? "" : message);
      return;
    }
    setError("");
    // Rời bước tài khoản nhận tiền: lưu ngay để gửi mã xác nhận qua email (cần đăng nhập).
    if (step === STEP_PAYOUT && user && !bankDraftError(bank) && bankKey(bankPayload(bank)) !== savedBankKey) {
      const invalid = firstInvalid(true);
      if (invalid) {
        failAt(invalid);
        return;
      }
      setBusy(true);
      try {
        await persist();
        setNotice(t("Đã xác nhận và lưu tài khoản nhận tiền."));
      } catch (err) {
        showError(messageFor(err));
        return;
      } finally {
        setBusy(false);
      }
    }
    setStep((current) => Math.min(LAST_STEP, current + 1));
  };

  const toPayload = (): CreateCampaignPayload => {
    const deadline = new Date(`${draft.deadline}T23:59:59`);
    if (Number.isNaN(deadline.getTime())) throw new Error("Vui lòng chọn ngày kết thúc trước khi lưu.");
    // Mô tả lưu dạng HTML: mô tả ngắn (đoạn đầu, dùng làm tóm tắt) + các phần từ trình soạn thảo.
    const parts = [draft.summary.trim() ? `<p>${escapeHtml(draft.summary.trim())}</p>` : "", draft.story.trim()];
    if (htmlToText(draft.budget)) parts.push(`<h3>Kế hoạch sử dụng vốn</h3>${draft.budget.trim()}`);
    if (htmlToText(draft.risks)) parts.push(`<h3>Rủi ro và phương án ứng phó</h3>${draft.risks.trim()}`);
    return {
      title: draft.title.trim(),
      category: draft.category,
      goalAmount: target,
      endDate: deadline.toISOString(),
      location: draft.location.trim(),
      description: parts.filter(Boolean).join("\n"),
      ...(isImageValue(draft.imageUrl.trim()) ? { imageUrl: draft.imageUrl.trim() } : {}),
      // Bản nháp đã lưu: gửi null để bỏ video khi người dùng gỡ.
      ...(videoSource(draft.videoUrl.trim()) ? { videoUrl: draft.videoUrl.trim() } : campaignId ? { videoUrl: null } : {}),
      // Bản nháp đã lưu: gửi null để bỏ gắn khi người dùng đổi sang gây quỹ cho dự án của mình.
      ...(pickedOrganization ? { organizationId: pickedOrganization.id } : campaignId ? { organizationId: null } : {}),
    };
  };

  /** Tạo mới hoặc cập nhật bản nháp; mốc được thay thế toàn bộ để khớp với form. */
  const persist = async (): Promise<string> => {
    const payload = toPayload();
    const id = campaignId ?? (await createCampaign(payload)).id;
    if (campaignId) await updateCampaign(campaignId, payload);
    setCampaignId(id);

    await Promise.all(savedMilestoneIds.map((milestoneId) => deleteMilestone(milestoneId)));
    const payloads = milestones
      .map((m, index): CreateMilestonePayload | null => {
        if (!m.title.trim()) return null;
        return {
          title: m.title.trim(),
          sortOrder: index,
          ...(m.deadline ? { targetDate: new Date(`${m.deadline}T23:59:59`).toISOString() } : {}),
          ...(m.budget ? { budget: Number(m.budget) } : {}),
          ...(m.output.trim() ? { description: m.output.trim() } : {}),
        };
      })
      .filter((payloadItem): payloadItem is CreateMilestonePayload => payloadItem !== null);
    // Tạo lần lượt để backend kiểm tra thứ tự hạn các mốc trên dữ liệu đầy đủ.
    const createdIds: string[] = [];
    for (const payloadItem of payloads) {
      createdIds.push((await createMilestone(id, payloadItem)).id);
    }
    setSavedMilestoneIds(createdIds);

    // Bản nháp chưa ai ủng hộ nên thay thế toàn bộ mức quà giống mốc.
    await Promise.all(savedTierIds.map((tierId) => deleteRewardTier(tierId)));
    const createdTiers = await Promise.all(tiersToPayloads(tiers).map((payloadItem) => createRewardTier(id, payloadItem)));
    setSavedTierIds(createdTiers.map((tier) => tier.id));

    // Tài khoản nhận tiền: chỉ lưu khi đã nhập đủ và có thay đổi (máy chủ hỏi mã OTP gửi email).
    if (!bankDraftError(bank)) {
      const payload = bankPayload(bank);
      if (bankKey(payload) !== savedBankKey) {
        await savePayoutAccount(id, payload);
        setSavedBankKey(bankKey(payload));
      }
    }
    return id;
  };

  const requireLogin = () => {
    if (user) return false;
    router.push(loginPath);
    return true;
  };

  const saveDraft = async () => {
    if (requireLogin()) return;
    const invalid = firstInvalid(true);
    if (invalid) {
      failAt(invalid);
      return;
    }
    setError("");
    setBusy(true);
    try {
      await persist();
      setNotice(t("Đã lưu bản nháp. Bạn có thể tiếp tục chỉnh sửa và gửi duyệt ở bước cuối."));
    } catch (err) {
      showError(messageFor(err));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice("");
    if (busy) return;
    if (step < LAST_STEP) {
      await goNext();
      return;
    }
    if (requireLogin()) return;
    const invalid = firstInvalid(false);
    if (invalid) {
      failAt(invalid);
      return;
    }
    if (creator.status && !creator.status.verified) {
      setCreatorHighlight(true);
      showError(t("Vui lòng xác minh người tạo dự án ở khung bên dưới trước khi gửi duyệt."));
      return;
    }
    if (!declared) {
      showError(t("Vui lòng tích ô xác nhận cam kết ở cuối trang trước khi gửi duyệt."));
      return;
    }
    setError("");
    setBusy(true);
    try {
      const id = await persist();
      await submitCampaign(id);
      setSubmitted(true);
    } catch (err) {
      showError(messageFor(err));
    } finally {
      setBusy(false);
    }
  };

  const done = submitted && campaignId;
  const side = done
    ? { title: t("Cảm ơn bạn đã gửi hồ sơ"), intro: t("Chúng tôi sẽ thông báo cho bạn ngay khi có kết quả xét duyệt.") }
    : STEPS[step];

  if (redirecting) return null;

  return (
    <div className="create-shell">
      <aside className="create-side">
        <Link className="logo create-logo" href="/" aria-label={t("Góp Mầm – Trang chủ")}>
          <LogoMark className="logo-mark" />
          <span className="logo-text">{t("GÓP")} <b>{t("MẦM")}</b></span>
        </Link>
        <div className="create-side-copy">
          {!done && <p className="create-step-count">{t("Bước")} {step + 1}/{STEPS.length}</p>}
          <h1>{t(side.title)}</h1>
          <p>{t(side.intro)}</p>
        </div>
        {!done && (
          <p className="create-side-meta">
            {t("Hồ sơ đạt")} <b>{passed}/{checks.length}</b> {t("tiêu chí")}
            {campaignId && <> {t("· Đã lưu nháp")}</>}
          </p>
        )}
      </aside>

      <section className="create-main">
        <div className="create-top">
          {user ? (
            <Link href="/dashboard">{t("Trang quản lý")}</Link>
          ) : (
            <Link href={loginPath}>{t("Đăng nhập")}</Link>
          )}
        </div>

        {done ? (
          <div className="create-body create-done" aria-live="polite">
            <span className="done-icon"><Icon name="check" size={30} /></span>
            <h2>{t("Đã gửi hồ sơ, đang chờ kiểm duyệt")}</h2>
            <p>
              {t("Quản trị viên sẽ phản hồi trong 24–48 giờ: duyệt, yêu cầu bổ sung hoặc từ chối kèm lý do. Khi được duyệt, bạn tự bấm")} <b>{t("Phát hành")}</b> {t("trong trang quản lý để dự án hiện công khai — thời gian gây quỹ bắt đầu tính từ lúc đó.")}
            </p>
            <div className="wizard-done-actions">
              <Link className="button button-primary" href="/dashboard">{t("Về trang quản lý")}</Link>
              <Link className="button button-outline" href={`/du-an/${campaignId}`}>{t("Xem hồ sơ")}</Link>
            </div>
          </div>
        ) : editId && editState !== "ready" ? (
          <div className="create-body" aria-live="polite">
            {!user ? (
              <p className="create-login-hint">
                {t("Vui lòng")} <Link href={loginPath}>{t("đăng nhập")}</Link> {t("để sửa hồ sơ dự án của bạn.")}
              </p>
            ) : editState === "error" ? (
              <>
                <p className="form-error" role="alert">{error}</p>
                <Link className="button button-outline" href="/dashboard">{t("Về trang quản lý")}</Link>
              </>
            ) : (
              <p>{t("Đang tải hồ sơ…")}</p>
            )}
          </div>
        ) : (
          <form ref={formRef} className="create-form" tabIndex={-1} onSubmit={submit} noValidate aria-label={t(STEPS[step].title)}>
            <div className={`create-body${step === STEP_STORY || step === STEP_PLAN ? " create-body-wide" : ""}`}>
              {/* Thông báo ở đầu form để thấy ngay mà không cần cuộn xuống. */}
              {error && <p ref={errorRef} className="form-error create-alert" role="alert">{error}</p>}
              {notice && <p className="form-notice" role="status">{notice}</p>}
              {reviewNote && step === STEP_BASICS && (
                <p className="form-notice" role="status">
                  <b>{t("Quản trị viên yêu cầu:")}</b> {reviewNote} {t("Sửa các mục liên quan rồi gửi duyệt lại ở bước cuối.")}
                </p>
              )}
              {!user && step === STEP_BASICS && (
                <p className="create-login-hint">
                  {t("Bạn có thể soạn trước; cần")} <Link href={loginPath}>{t("đăng nhập")}</Link> {t("để lưu nháp hoặc gửi duyệt.")}
                </p>
              )}

              {step === STEP_BASICS && (
                <>
                  <fieldset className="create-q">
                    <legend>{t("Bạn gây quỹ cho ai?")}</legend>
                    {editingForOrganization && (
                      <p className="hint">{t("Bạn đang sửa giúp dự án do cộng tác viên tạo cho tổ chức; đơn vị thụ hưởng giữ nguyên.")}</p>
                    )}
                    <div className="create-beneficiary">
                      <button
                        type="button"
                        disabled={editingForOrganization}
                        aria-pressed={beneficiary === "self"}
                        onClick={() => {
                          setBeneficiary("self");
                          setNotice("");
                        }}
                      >
                        <Icon name="user" size={22} />
                        <b>{t("Dự án của tôi")}</b>
                        <small>{t("Bạn hoặc nhóm của bạn trực tiếp thực hiện dự án.")}</small>
                      </button>
                      <button
                        type="button"
                        aria-pressed={beneficiary === "organization"}
                        onClick={() => {
                          setBeneficiary("organization");
                          setNotice("");
                        }}
                      >
                        <Icon name="shield" size={22} />
                        <b>{t("Tổ chức của tôi")}</b>
                        <small>{t("Tổ chức đã xác minh bạn đại diện hoặc cộng tác. Tiền về tài khoản của tổ chức.")}</small>
                      </button>
                    </div>
                    {beneficiary === "organization" && (
                      <OrganizationPicker
                        value={organization}
                        options={fundable}
                        failed={fundableFailed}
                        disabled={busy}
                        loginHref={userId ? undefined : loginPath}
                        onChange={(next) => {
                          setOrganization(next);
                          setNotice("");
                        }}
                      />
                    )}
                    {organizationProblem && <p className="form-error" role="alert">{t(organizationProblem)}</p>}
                  </fieldset>
                  <div className="create-q">
                    <label htmlFor="create-location">{t("Dự án được thực hiện ở đâu?")}</label>
                    <p>{t("Chọn tỉnh/thành nơi dự án diễn ra.")}</p>
                    <select id="create-location" value={draft.location} onChange={(e) => update("location", e.target.value)}>
                      <option value="" disabled>{t("Chọn tỉnh/thành")}</option>
                      {PROVINCES.map((province) => <option key={province}>{province}</option>)}
                    </select>
                  </div>
                  <fieldset className="create-q">
                    <legend>{t("Lĩnh vực nào mô tả đúng nhất dự án của bạn?")}</legend>
                    <div className="create-chips">
                      {categoryChoices.map((category) => (
                        <button
                          aria-pressed={draft.category === category}
                          className="create-chip"
                          key={category}
                          type="button"
                          onClick={() => update("category", category)}
                        >
                          {t(category)}
                          {!categories.includes(category) && t(" (đã ngừng nhận dự án mới)")}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                </>
              )}

              {step === STEP_IDENTITY && (
                <>
                  <div className="create-q">
                    <label htmlFor="create-title">{t("Đặt tên cho dự án")}</label>
                    <input id="create-title" value={draft.title} maxLength={200} placeholder={t("Ví dụ: Thư viện nhỏ cho điểm trường vùng cao")} onChange={(e) => update("title", e.target.value)} />
                    <small>{draft.title.length}/200</small>
                  </div>
                  <div className="create-q">
                    <label htmlFor="create-summary">{t("Mô tả ngắn")}</label>
                    <p>{t("Tác động chính của dự án trong 1–2 câu, hiển thị ở danh sách dự án.")}</p>
                    <textarea id="create-summary" rows={3} maxLength={220} value={draft.summary} onChange={(e) => update("summary", e.target.value)} />
                    <small>{draft.summary.length}/220</small>
                  </div>
                  <div className="create-q">
                    <ImageUploader
                      label={t("Ảnh đại diện dự án")}
                      value={draft.imageUrl}
                      onChange={(url) => update("imageUrl", url)}
                      disabled={busy}
                      hint={t("Bỏ trống sẽ dùng ảnh minh họa theo lĩnh vực.")}
                      hintInside
                    />
                    <VideoInput value={draft.videoUrl} onChange={(url) => update("videoUrl", url)} disabled={busy} />
                  </div>
                </>
              )}

              {step === STEP_STORY && (
                <>
                  <div className="create-q">
                    <span className="create-q-label">{t("Câu chuyện dự án")}</span>
                    <RichTextEditor value={draft.story} placeholder={t("Vấn đề là gì, ai được hưởng lợi, dự án giải quyết bằng cách nào…")} disabled={busy} onChange={(html) => update("story", html)} />
                    <small>{storyLength}/{MIN_STORY} {t("ký tự tối thiểu")}</small>
                  </div>
                  <div className="create-q">
                    <span className="create-q-label" id="create-risks-label">
                      {t("Rủi ro và phương án ứng phó")} <span className="required-mark" aria-hidden="true">*</span>
                    </span>
                    <p>{t("Rủi ro về tiến độ, chi phí, vận hành và cách bạn xử lý.")}</p>
                    <div className={`rich-field${fieldErrors.risks ? " is-invalid" : ""}`}>
                      <RichTextEditor value={draft.risks} placeholder={t("Ví dụ: Giá sách tăng – ưu tiên đầu sách thiết yếu, kêu gọi tặng sách cũ")} disabled={busy} onChange={(html) => update("risks", html)} />
                    </div>
                    {fieldErrors.risks && <p className="field-error" role="alert">{fieldErrors.risks}</p>}
                  </div>
                  <p className="hint"><span className="required-mark" aria-hidden="true">*</span> {t("Bắt buộc trước khi gửi duyệt.")}</p>
                </>
              )}

              {step === STEP_PLAN && (
                <>
                  <div className="create-q">
                    <span className="create-q-label" id="create-budget-label">
                      {t("Dự toán sử dụng vốn")} <span className="required-mark" aria-hidden="true">*</span>
                    </span>
                    <p>{t("Hạng mục, số tiền và căn cứ ước tính.")}</p>
                    <div className={`rich-field${fieldErrors.budget ? " is-invalid" : ""}`}>
                      <RichTextEditor value={draft.budget} placeholder={t("Ví dụ: Mua 500 đầu sách – 25.000.000 ₫ (theo báo giá nhà sách)")} disabled={busy} onChange={(html) => update("budget", html)} />
                    </div>
                    {fieldErrors.budget && <p className="field-error" role="alert">{fieldErrors.budget}</p>}
                  </div>
                  <div className="create-q">
                    <span className="create-q-label">{t("Các mốc thực hiện")}</span>
                    <p>
                      {t("Mỗi mốc là một đầu ra kiểm chứng được, kèm hạn và ngân sách.")}{" "}
                      {draft.deadline
                        ? t("Hạn phải sau ngày kết thúc gây quỹ ({date}), mốc sau muộn hơn mốc trước.", { date: formatDay(draft.deadline) })
                        : t("Hạn phải sau ngày kết thúc gây quỹ, mốc sau muộn hơn mốc trước.")}
                    </p>
                  </div>
                  <div className="form">
                    {milestones.map((milestone, index) => (
                      <fieldset className="milestone" key={index}>
                        <legend>{t("Mốc")} {index + 1}</legend>
                        <div className="field-row">
                          <label className="field field-span-4">
                            <span>{t("Tên mốc")}</span>
                            <input
                              value={milestone.title}
                              placeholder={t(MILESTONE_PLACEHOLDERS[index] ?? "Ví dụ: Mua sách và kệ")}
                              onChange={(e) => updateMilestone(index, "title", e.target.value)}
                            />
                          </label>
                          <label className="field field-span-2">
                            <span>{t("Hạn hoàn thành")}</span>
                            <input type="date" min={minMilestoneDate(milestones, index, draft.deadline)} value={milestone.deadline} onChange={(e) => updateMilestone(index, "deadline", e.target.value)} />
                          </label>
                          <label className="field field-span-2">
                            <span>{t("Ngân sách (VNĐ)")}</span>
                            <MoneyInput value={milestone.budget} placeholder={t("0đ")} onChange={(digits) => updateMilestone(index, "budget", digits)} />
                          </label>
                          <label className="field field-span-4">
                            <span>{t("Kết quả đầu ra")}</span>
                            <textarea rows={3} value={milestone.output} placeholder={t("Sản phẩm hoặc chỉ số có thể kiểm chứng (mỗi ý một dòng)")} onChange={(e) => updateMilestone(index, "output", e.target.value)} />
                          </label>
                        </div>
                        {milestones.length > 1 && (
                          <button className="link-danger" type="button" onClick={() => setMilestones((c) => c.filter((_, i) => i !== index))}>
                            {t("Xóa mốc này")}
                          </button>
                        )}
                      </fieldset>
                    ))}
                    <div className="milestone-foot">
                      <button className="button button-outline" type="button" onClick={() => setMilestones((c) => [...c, { ...emptyMilestone }])}>
                        {t("+ Thêm mốc")}
                      </button>
                      <span>{t("Tổng ngân sách các mốc:")} <b>{plannedBudget.toLocaleString("vi-VN")}&nbsp;₫</b>{target > 0 && t(" / mục tiêu {v1} ₫", { v1: target.toLocaleString("vi-VN") })}</span>
                    </div>
                  </div>
                  <p className="hint"><span className="required-mark" aria-hidden="true">*</span> {t("Bắt buộc trước khi gửi duyệt.")}</p>
                </>
              )}

              {step === STEP_GOAL && (
                <>
                  <div className="create-q">
                    <label htmlFor="create-target">{t("Bạn cần huy động bao nhiêu?")}</label>
                    <p>{t("Tối thiểu 1.000.000 ₫. Tổng ngân sách các mốc ở bước sau cần khớp với số tiền này.")}</p>
                    <MoneyInput id="create-target" value={draft.target} placeholder={t("50.000.000đ")} onChange={(digits) => update("target", digits)} />
                    {plannedBudget >= MIN_TARGET && plannedBudget !== target && (
                      <button className="create-use-plan" type="button" onClick={() => update("target", String(plannedBudget))}>
                        <Icon name="check" size={15} />
                        {t("Dùng tổng ngân sách các mốc:")} {plannedBudget.toLocaleString("vi-VN")}&nbsp;₫
                      </button>
                    )}
                  </div>
                  <div className="create-q">
                    <label htmlFor="create-deadline">{t("Khi nào kết thúc gây quỹ?")}</label>
                    <p>
                      {t("Thời gian gây quỹ tối thiểu là")} {MIN_DURATION_DAYS} {t("ngày và tối đa")} {MAX_DURATION_DAYS} {t("ngày kể từ lúc bạn bấm")}{" "}
                      <b>{t("Phát hành")}</b> {t("sau khi hồ sơ được duyệt. Chọn ngày từ")} {formatDay(minDeadline())} {t("đến")} {formatDay(maxDeadline())}.
                    </p>
                    <input
                      id="create-deadline"
                      type="date"
                      min={minDeadline()}
                      max={maxDeadline()}
                      value={draft.deadline}
                      aria-describedby="create-deadline-note"
                      onChange={(e) => update("deadline", e.target.value)}
                    />
                    <p className="create-deadline-note" id="create-deadline-note">
                      <Icon name="clock" size={15} />
                      <span>
                        {t("Quản trị viên duyệt hồ sơ trong 24–48 giờ, vì vậy hãy")} <b>{t("dự trù thêm 2–3 ngày")}</b> {t("chờ duyệt khi chọn ngày kết thúc.")}
                      </span>
                    </p>
                  </div>
                  {user && (
                    <DurationEstimatePanel
                      category={draft.category}
                      goalAmount={target}
                      minGoal={MIN_TARGET}
                      deadline={draft.deadline}
                      title={draft.title}
                      onUseDuration={(days) => update("deadline", deadlineAfter(days))}
                      maxDays={MAX_DURATION_DAYS}
                    />
                  )}
                </>
              )}

              {step === STEP_REWARDS && (
                <RewardTiersEditor
                  tiers={tiers}
                  dateRules={{ deadline: draft.deadline, requireDelivery: true }}
                  onChange={(next) => { setTiers(next); setNotice(""); }}
                />
              )}

              {step === STEP_PAYOUT && pickedOrganization && (
                <div className="form">
                  <fieldset className="refund-bank">
                    <legend>{t("Tài khoản nhận tiền gây quỹ")}</legend>
                    {organizationBank ? (
                      <>
                        <p className="form-notice" role="status">
                          <Icon name="shield" size={15} /> {organizationBank.bankName} · {maskAccount(organizationBank.bankAccountNumber)} · {organizationBank.bankAccountName}
                        </p>
                        <p className="hint">
                          {t("Dự án gây quỹ cho {name} chỉ nhận tiền vào tài khoản ngân hàng của tổ chức đã khai báo khi đăng ký; không đổi được ở đây.", { name: pickedOrganization.name })}
                        </p>
                      </>
                    ) : (
                      <p className="form-error" role="alert">{t(organizationProblem || "Tổ chức chưa khai báo tài khoản ngân hàng.")}</p>
                    )}
                  </fieldset>
                  <p className="hint">
                    {t("Người ủng hộ chỉ thanh toán khi dự án đạt mục tiêu; hết hạn thanh toán (7 ngày), Góp Mầm chuyển toàn bộ tiền đã thu vào tài khoản này một lần.")}
                  </p>
                </div>
              )}

              {step === STEP_PAYOUT && !pickedOrganization && (
                <div className="form">
                  {knownBanks.length > 0 && (
                    <div className="payout-reuse">
                      <p className="hint">{t("Dùng lại tài khoản đã khai báo ở dự án trước:")}</p>
                      <div className="payout-reuse-list">
                        {knownBanks.map((known) => {
                          const selected = bankKey(known) === bankKey(bankPayload(bank));
                          return (
                            <button
                              key={bankKey(known)}
                              className={`button button-sm ${selected ? "button-dark" : "button-outline"}`}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => {
                                setBank({ bankName: known.bankName, accountNumber: known.bankAccountNumber, accountName: known.bankAccountName });
                                setNotice("");
                              }}
                            >
                              {known.bankName} {maskAccount(known.bankAccountNumber)} · {known.bankAccountName}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <BankFields
                    legend={t("Tài khoản nhận tiền gây quỹ")}
                    value={bank}
                    onChange={(next) => {
                      setBank(next);
                      setNotice("");
                    }}
                    hint={t("Tài khoản nên đứng tên bạn. Chỉ bạn và quản trị viên xem được.")}
                  />
                  {user && !bankDraftError(bank) && bankKey(bankPayload(bank)) === savedBankKey ? (
                    <p className="form-notice" role="status">
                      <Icon name="check" size={15} /> {t("Tài khoản này đã được xác nhận và lưu cho dự án.")}
                    </p>
                  ) : (
                    <p className="hint">
                      {t("Khi bấm")} <b>{t("Tiếp tục")}</b>{t(", Góp Mầm gửi mã xác nhận gồm 6 chữ số tới email của bạn để lưu tài khoản (hiệu lực")}{" "}
                      {t("10 phút).")}
                    </p>
                  )}
                  <p className="hint">
                    {t("Người ủng hộ chỉ thanh toán khi dự án đạt mục tiêu; hết hạn thanh toán (7 ngày), Góp Mầm chuyển toàn bộ tiền đã thu vào tài khoản này một lần.")}
                  </p>
                </div>
              )}

              {step === LAST_STEP && (
                <div className="form">
                  <dl className="review-grid">
                    <div className="review-grid-wide"><dt>{t("Tên dự án")}</dt><dd>{draft.title || "—"}</dd></div>
                    <div><dt>{t("Gây quỹ cho")}</dt><dd>{pickedOrganization ? pickedOrganization.name : t("Dự án của tôi")}</dd></div>
                    <div><dt>{t("Lĩnh vực")}</dt><dd>{draft.category ? t(draft.category) : "—"}</dd></div>
                    <div><dt>Video</dt><dd>{videoSource(draft.videoUrl) ? (isUploadedVideo(draft.videoUrl) ? t("Video tải lên") : "Video YouTube") : t("Không có")}</dd></div>
                    <div><dt>{t("Địa điểm")}</dt><dd>{draft.location || "—"}</dd></div>
                    <div><dt>{t("Mục tiêu")}</dt><dd>{target ? `${target.toLocaleString("vi-VN")}\u00A0₫` : "—"}</dd></div>
                    <div><dt>{t("Ngày kết thúc")}</dt><dd>{draft.deadline ? new Date(draft.deadline).toLocaleDateString("vi-VN") : "—"}</dd></div>
                    <div><dt>{t("Số mốc")}</dt><dd>{namedMilestones(milestones).length || t("Chưa có")}</dd></div>
                    <div><dt>{t("Mức quà")}</dt><dd>{tiersToPayloads(tiers).length || t("Không có")}</dd></div>
                    <div>
                      <dt>{t("Tài khoản nhận tiền")}</dt>
                      <dd>{bankDraftError(bank) ? t("Chưa khai báo") : `${bank.bankName.trim()} ${maskAccount(bankPayload(bank).bankAccountNumber)}`}</dd>
                    </div>
                  </dl>
                  <div className="checklist-box">
                    <h3>{t("Tiêu chí hồ sơ (")}{passed}/{checks.length})</h3>
                    <ul>
                      {checks.map((check) => (
                        <li className={check.ok ? "is-ok" : "is-missing"} key={check.label}>
                          <Icon name={check.ok ? "check" : "alert"} size={15} />
                          <span>{t(check.label)}</span>
                          <span className="sr-only">{check.ok ? t(" (đạt)") : t(" (chưa đạt)")}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="hint">{t("Đây là danh sách tự kiểm tra, không phải điểm chấm. Quản trị viên là người quyết định duyệt hồ sơ.")}</p>
                  </div>
                  {user && (
                    <CreatorVerificationCard
                      status={creator.status}
                      error={creator.error}
                      highlight={creatorHighlight}
                      onVerified={(next) => {
                        creator.setStatus(next);
                        setCreatorHighlight(false);
                        setError("");
                      }}
                    />
                  )}
                  <label className={`check-row${error && !declared ? " is-invalid" : ""}`}>
                    <input
                      type="checkbox"
                      checked={declared}
                      onChange={(e) => {
                        setDeclared(e.target.checked);
                        if (e.target.checked) setError("");
                      }}
                    />
                    <span>{t("Tôi xác nhận thông tin là trung thực và cam kết báo cáo tiến độ, chi tiêu theo kế hoạch đã nêu.")}</span>
                  </label>
                </div>
              )}
            </div>

            <div className="create-bar">
              <div
                className="create-progress"
                role="progressbar"
                aria-label={t("Tiến độ soạn hồ sơ")}
                aria-valuemin={1}
                aria-valuemax={STEPS.length}
                aria-valuenow={step + 1}
              >
                <span style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
              </div>
              <div className="create-bar-inner">
                {step > 0 ? (
                  <button className="create-back" type="button" disabled={busy} aria-label={t("Quay lại bước trước")} onClick={() => goTo(step - 1)}>
                    <Icon name="arrow-right" size={20} className="icon-flip" />
                  </button>
                ) : (
                  <span />
                )}
                <div className="create-bar-actions">
                  <button className="button button-ghost" type="button" onClick={() => setPreviewOpen(true)}>
                    <Icon name="eye" size={18} /> {t("Xem trước")}
                  </button>
                  <button className="button button-ghost" type="button" disabled={busy} onClick={() => void saveDraft()}>{t("Lưu nháp")}</button>
                  <button className="button button-primary create-next" type="submit" disabled={busy}>
                    {busy ? t("Đang lưu…") : step === LAST_STEP ? t("Gửi duyệt") : t("Tiếp tục")}
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}
      </section>
      {previewOpen && (
        <CampaignPreview
          onClose={() => setPreviewOpen(false)}
          title={draft.title}
          summary={draft.summary}
          category={draft.category}
          location={draft.location}
          organizationName={pickedOrganization?.name ?? null}
          ownerName={user?.name ?? ""}
          imageUrl={isImageValue(draft.imageUrl.trim()) ? draft.imageUrl.trim() : ""}
          videoUrl={videoSource(draft.videoUrl.trim()) ? draft.videoUrl.trim() : ""}
          goalAmount={target}
          deadline={draft.deadline}
          story={draft.story}
          budget={draft.budget}
          risks={draft.risks}
          milestones={namedMilestones(milestones)}
          tiers={tiersToPayloads(tiers)}
        />
      )}
    </div>
  );
}
