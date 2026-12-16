"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { ProgressBar } from "@/components/campaign/ProgressBar";
import { useDialog } from "@/components/ui/DialogProvider";
import { Icon, type IconName } from "@/components/ui/Icon";
import { CampaignStatsPanel } from "@/features/campaign-stats/CampaignStatsPanel";
import { FaqManager } from "@/features/campaign-faqs/FaqManager";
import { PayoutAccountPanel } from "@/features/dashboard/PayoutAccountPanel";
import { PublishCampaignPanel } from "@/features/dashboard/PublishCampaignPanel";
import { PostManager } from "@/features/posts/PostManager";
import { ProgressManager } from "@/features/progress/ProgressManager";
import { RewardManager } from "@/features/rewards/RewardManager";
import { ApiError } from "@/lib/api";
import { cancelCampaign, deleteCampaign, submitCampaign, type ApiCampaign, type ApiCampaignStatus } from "@/lib/api/campaigns";
import { CREATOR_VERIFICATION_REQUIRED } from "@/lib/api/users";
import { formatVnd, formatVndCompact } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import type { Translator } from "@/lib/i18n/translate";
import { moderationCodeLabel } from "@/lib/moderation-codes";

const STATUS: Record<ApiCampaignStatus, { label: string; tone: string }> = {
  draft: { label: "Bản nháp", tone: "" },
  pending: { label: "Chờ duyệt", tone: "tag-amber" },
  needs_info: { label: "Cần bổ sung", tone: "tag-amber" },
  rejected: { label: "Bị từ chối", tone: "tag-red" },
  approved: { label: "Đã duyệt · chờ phát hành", tone: "tag-blue" },
  active: { label: "Đang gây quỹ", tone: "tag-green" },
  paused: { label: "Tạm dừng", tone: "tag-red" },
  success: { label: "Đạt mục tiêu", tone: "tag-green" },
  failed: { label: "Không đạt", tone: "" },
  cancelled: { label: "Đã hủy", tone: "" },
  ended: { label: "Kết thúc", tone: "" },
};

const EDITABLE: ApiCampaignStatus[] = ["draft", "rejected", "needs_info"];
/** Chủ dự án tự hủy được (không xóa); `paused` do admin dừng để xem xét nên không có nút. */
const CANCELLABLE: ApiCampaignStatus[] = ["pending", "approved", "active"];
/** Đã phát hành → có lượt xem/giao dịch để thống kê. */
const PUBLISHED: ApiCampaignStatus[] = ["active", "paused", "success", "failed", "ended"];
/** Chuẩn bị được bài cập nhật và kế hoạch mốc từ khi được duyệt (trước khi phát hành). */
const PREPARABLE: ApiCampaignStatus[] = ["approved", ...PUBLISHED];
const DAY_MS = 86_400_000;

type Task = { key: string; icon: IconName; text: string; href: string };

/** Dự án của tổ chức mà mình không phải người đại diện: chỉ người đại diện tổ chức phát hành được. */
const awaitsRepresentative = (c: ApiCampaign) =>
  Boolean(c.organization?.representativeId && c.ownerId && c.organization.representativeId !== c.ownerId);

/** Câu việc cần làm đã dịch; tên chiến dịch điền qua `{title}` để từ điển khớp được câu gốc. */
function buildTasks(campaigns: ApiCampaign[], t: Translator): Task[] {
  const now = Date.now();
  const tasks: Task[] = [];
  for (const c of campaigns) {
    if (c.status === "draft") {
      tasks.push({ key: `${c.id}-draft`, icon: "document", text: t("“{title}” vẫn là bản nháp, chưa gửi duyệt.", { title: c.title }), href: "#chien-dich" });
    }
    if (c.status === "needs_info") {
      tasks.push({ key: `${c.id}-info`, icon: "message", text: t("Quản trị viên yêu cầu bổ sung cho “{title}”.", { title: c.title }), href: "#chien-dich" });
    }
    if (c.status === "approved" && awaitsRepresentative(c)) {
      tasks.push({ key: `${c.id}-publish`, icon: "clock", text: t("“{title}” đã được duyệt, đang chờ người đại diện tổ chức phát hành.", { title: c.title }), href: "#chien-dich" });
    } else if (c.status === "approved") {
      tasks.push({ key: `${c.id}-publish`, icon: "check", text: t("“{title}” đã được duyệt — bấm Phát hành khi bạn sẵn sàng mở gây quỹ.", { title: c.title }), href: "#chien-dich" });
    }
    if (c.status === "pending") {
      tasks.push({ key: `${c.id}-pending`, icon: "clock", text: t("“{title}” đang chờ duyệt (thường trong 24–48 giờ).", { title: c.title }), href: "#chien-dich" });
    }
    if (c.status === "paused") {
      tasks.push({ key: `${c.id}-paused`, icon: "shield", text: t("“{title}” đang bị tạm dừng, xem lý do để giải trình.", { title: c.title }), href: "#chien-dich" });
    }
    if (c.status === "active" && (c.milestones?.length ?? 0) === 0) {
      tasks.push({ key: `${c.id}-plan`, icon: "chart", text: t("“{title}” chưa có kế hoạch theo mốc để báo cáo chi tiêu.", { title: c.title }), href: `/du-an/${c.id}` });
    }
    if (c.status === "active") {
      const daysLeft = Math.ceil((new Date(c.endDate).getTime() - now) / DAY_MS);
      if (daysLeft >= 0 && daysLeft <= 7) {
        tasks.push({ key: `${c.id}-ending`, icon: "clock", text: daysLeft === 1 ? t("“{title}” còn 1 ngày gây quỹ.", { title: c.title }) : t("“{title}” còn {n} ngày gây quỹ.", { title: c.title, n: daysLeft }), href: `/du-an/${c.id}` });
      }
    }
  }
  return tasks;
}

type OwnerCampaignsProps = {
  campaigns: ApiCampaign[];
  /** Tải lại danh sách sau khi gửi duyệt/xóa. */
  reload: () => Promise<void>;
};

type PanelKind = "stats" | "posts" | "progress" | "rewards" | "faq" | "payout" | "publish";
type OpenPanel = { id: string; kind: PanelKind };

/** Khu vực chủ dự án: số liệu tổng, danh sách chiến dịch và việc cần làm. */
export function OwnerCampaigns({ campaigns, reload }: OwnerCampaignsProps) {
  const t = useT();
  const dialog = useDialog();
  const [busyId, setBusyId] = useState<string | null>(null);
  // Mỗi lúc chỉ mở một bảng (Số liệu/Tiến độ/Mức quà) của một chiến dịch: mở bảng khác thì bảng cũ đóng lại.
  const [panel, setPanel] = useState<OpenPanel | null>(null);
  const isOpen = (id: string, kind: PanelKind) => panel?.id === id && panel.kind === kind;
  const toggle = (id: string, kind: PanelKind) => setPanel((current) => (current?.id === id && current.kind === kind ? null : { id, kind }));
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string; verifyLink?: boolean } | null>(null);

  const totals = useMemo(() => campaigns.reduce(
    (acc, c) => {
      acc.raised += Number(c.currentAmount) || 0;
      acc.backers += Number(c.backerCount) || 0;
      if (c.status === "active") acc.active += 1;
      if (c.status === "pending") acc.pending += 1;
      return acc;
    },
    { raised: 0, backers: 0, active: 0, pending: 0 },
  ), [campaigns]);
  const tasks = useMemo(() => buildTasks(campaigns, t), [campaigns, t]);

  const cancel = async (campaign: ApiCampaign) => {
    const backers = Number(campaign.backerCount) || 0;
    const result = await dialog.prompt({
      title: t("Hủy dự án?"),
      message: (
        <>
          <b>{t(campaign.title)}</b> {t("sẽ chuyển sang")} <b>{t("Đã hủy")}</b> {t("và ngừng nhận ủng hộ. Trang dự án vẫn hiển thị công khai kèm lý do bạn nêu dưới đây.")}
          {backers > 0
            ? t(" {v1} khoản cam kết sẽ tự hủy trong vài phút; người ủng hộ được thông báo và không bị trừ tiền.", { v1: backers.toLocaleString("vi-VN") })
            : ""}{" "}
          {t("Thao tác này không hoàn tác được.")}
        </>
      ),
      label: t("Lý do hủy (công khai)"),
      placeholder: t("Ví dụ: nhóm thay đổi kế hoạch, không thể triển khai như đã cam kết…"),
      minLength: 10,
      maxLength: 500,
      confirmLabel: "Hủy dự án",
      cancelLabel: "Giữ dự án",
      tone: "danger",
    });
    if (!result) return;
    setBusyId(campaign.id);
    setMessage(null);
    try {
      await cancelCampaign(campaign.id, result.value.trim());
      await reload();
      setMessage({ tone: "ok", text: t("Đã hủy “{title}”.", { title: campaign.title }) });
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof ApiError ? err.message : t("Không hủy được dự án, vui lòng thử lại.") });
    } finally {
      setBusyId(null);
    }
  };

  const act = async (campaign: ApiCampaign, action: "submit" | "delete") => {
    if (action === "delete") {
      const ok = await dialog.confirm({
        title: t("Xóa bản nháp?"),
        message: <>{t("Bản nháp")} <b>{t(campaign.title)}</b> {t("sẽ bị xóa vĩnh viễn. Thao tác này không hoàn tác được.")}</>,
        confirmLabel: "Xóa bản nháp",
        tone: "danger",
      });
      if (!ok) return;
    }
    setBusyId(campaign.id);
    setMessage(null);
    try {
      if (action === "submit") await submitCampaign(campaign.id);
      else await deleteCampaign(campaign.id);
      await reload();
      setMessage({ tone: "ok", text: action === "submit" ? t("Đã gửi “{title}” để xét duyệt. Quản trị viên sẽ phản hồi trong 24–48 giờ.", { title: campaign.title }) : t("Đã xóa “{title}”.", { title: campaign.title }) });
    } catch (err) {
      const needsCreator = err instanceof ApiError && err.code === CREATOR_VERIFICATION_REQUIRED;
      setMessage({
        tone: "error",
        text: needsCreator
          ? t("Bạn cần xác minh người tạo dự án (Cài đặt › Tài khoản › Người tạo dự án) trước khi gửi duyệt.")
          : err instanceof ApiError ? err.message : t("Không thực hiện được, vui lòng thử lại."),
        verifyLink: needsCreator,
      });
    } finally {
      setBusyId(null);
    }
  };

  if (campaigns.length === 0) {
    return (
      <div className="activity-empty">
        <p>{t("Bạn chưa có chiến dịch nào. Soạn hồ sơ đầu tiên để bắt đầu gây quỹ.")}</p>
        <Link className="button button-outline" href="/tao-chien-dich">{t("Tạo chiến dịch")}</Link>
      </div>
    );
  }

  return (
    <div className="owner-area">
      {message && (
        <p className={message.tone === "ok" ? "form-notice" : "form-error"} role="status">
          {t(message.text)}
          {message.verifyLink && <> <Link href="/ho-so#nguoi-tao">{t("Xác minh ngay")}</Link></>}
        </p>
      )}

      <div className="owner-stats">
        <div><small>{t("Đã cam kết")}</small><strong className="num">{formatVnd(totals.raised)}</strong></div>
        <div><small>{t("Lượt ủng hộ")}</small><strong className="num">{totals.backers.toLocaleString("vi-VN")}</strong></div>
        <div><small>{t("Đang gây quỹ")}</small><strong className="num">{totals.active}</strong></div>
        <div><small>{t("Chờ duyệt")}</small><strong className="num">{totals.pending}</strong></div>
      </div>

      {tasks.length > 0 && (
        <section className="owner-tasks" aria-labelledby="viec-can-lam">
          <h3 id="viec-can-lam">{t("Việc cần làm")}</h3>
          <ul className="tasks">
            {tasks.map((task) => (
              <li key={task.key}>
                <span className="task-ico"><Icon name={task.icon} size={16} /></span>
                <a href={task.href}>{task.text}</a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ul className="own-list" id="chien-dich">
        {campaigns.map((c) => {
          const raised = Number(c.currentAmount) || 0;
          const goal = Number(c.goalAmount) || 0;
          // Có thể vượt 100%: chiến dịch vẫn nhận ủng hộ tới hết hạn sau khi đạt mục tiêu.
          const percent = goal > 0 ? Math.floor((raised / goal) * 100) : 0;
          const status = STATUS[c.status];
          const editable = EDITABLE.includes(c.status);
          return (
            <li className="own-item" key={c.id}>
              <div className="own-top">
                <span className={`tag ${status.tone}`}>{t(status.label)}</span>
                <span className="own-end">{t("Kết thúc")} {new Date(c.endDate).toLocaleDateString("vi-VN")}</span>
              </div>
              <h3><Link href={`/du-an/${c.id}`}>{t(c.title)}</Link></h3>
              {c.rejectionReason && ["rejected", "needs_info", "paused"].includes(c.status) && (
                <p className="own-reason">
                  <b>{t("Lý do từ quản trị viên:")}</b>{" "}
                  {moderationCodeLabel(c.moderationCode) && <>{t(moderationCodeLabel(c.moderationCode) as string)}. </>}
                  {c.rejectionReason}
                </p>
              )}
              {c.status === "cancelled" && c.cancelReason && (
                <p className="own-reason">
                  <b>{c.cancelledBy === "admin" ? t("Góp Mầm đình chỉ:") : t("Lý do hủy:")}</b>{" "}
                  {c.cancelledBy === "admin" && moderationCodeLabel(c.moderationCode) && <>{t(moderationCodeLabel(c.moderationCode) as string)}. </>}
                  {c.cancelReason}
                </p>
              )}
              <ProgressBar value={percent} label={t("Đạt {percent}% mục tiêu", { percent })} />
              <div className="own-figures">
                <span><b className="num" title={formatVnd(raised)}>{formatVndCompact(raised)}</b> / <span className="num" title={formatVnd(goal)}>{formatVndCompact(goal)}</span></span>
                <span className="num">{percent}%</span>
              </div>
              <div className="own-actions">
                <Link className="button button-outline button-sm" href={`/du-an/${c.id}`}>{t("Xem")}</Link>
                {editable && (
                  <Link className="button button-outline button-sm" href={`/tao-chien-dich?sua=${c.id}`}>
                    {t("Sửa")}
                  </Link>
                )}
                {editable && (
                  <button className="button button-primary button-sm" type="button" disabled={busyId === c.id} onClick={() => act(c, "submit")}>
                    {t("Gửi duyệt")}
                  </button>
                )}
                {editable && (
                  <button className="button button-ghost button-sm" type="button" disabled={busyId === c.id} onClick={() => act(c, "delete")}>
                    {t("Xóa")}
                  </button>
                )}
                {c.status === "approved" && awaitsRepresentative(c) && (
                  <span className="tag tag-blue">{t("Chờ người đại diện tổ chức phát hành")}</span>
                )}
                {c.status === "approved" && !awaitsRepresentative(c) && (
                  <button
                    className="button button-primary button-sm"
                    type="button"
                    aria-expanded={isOpen(c.id, "publish")}
                    onClick={() => toggle(c.id, "publish")}
                  >
                    {t("Phát hành")}
                  </button>
                )}
                {PUBLISHED.includes(c.status) && (
                  <button
                    className="button button-ghost button-sm"
                    type="button"
                    aria-expanded={isOpen(c.id, "stats")}
                    onClick={() => toggle(c.id, "stats")}
                  >
                    {t("Số liệu")}
                  </button>
                )}
                {PREPARABLE.includes(c.status) && (
                  <button
                    className="button button-ghost button-sm"
                    type="button"
                    aria-expanded={isOpen(c.id, "posts")}
                    onClick={() => toggle(c.id, "posts")}
                  >
                    {t("Bài cập nhật")}
                  </button>
                )}
                {PREPARABLE.includes(c.status) && (
                  <button
                    className="button button-ghost button-sm"
                    type="button"
                    aria-expanded={isOpen(c.id, "progress")}
                    onClick={() => toggle(c.id, "progress")}
                  >
                    {t("Tiến độ")}
                  </button>
                )}
                <button
                  className="button button-ghost button-sm"
                  type="button"
                  aria-expanded={isOpen(c.id, "rewards")}
                  onClick={() => toggle(c.id, "rewards")}
                >
                  {t("Mức quà")}
                </button>
                <button
                  className="button button-ghost button-sm"
                  type="button"
                  aria-expanded={isOpen(c.id, "faq")}
                  onClick={() => toggle(c.id, "faq")}
                >
                  FAQ
                </button>
                <button
                  className="button button-ghost button-sm"
                  type="button"
                  aria-expanded={isOpen(c.id, "payout")}
                  onClick={() => toggle(c.id, "payout")}
                >
                  {t("Tài khoản nhận tiền")}
                </button>
                {CANCELLABLE.includes(c.status) && (
                  <button className="button button-ghost button-sm own-cancel" type="button" disabled={busyId === c.id} onClick={() => cancel(c)}>
                    {t("Hủy dự án")}
                  </button>
                )}
              </div>
              {isOpen(c.id, "publish") && (
                <PublishCampaignPanel
                  campaign={c}
                  onCancel={() => setPanel(null)}
                  onPublished={async () => {
                    setPanel(null);
                    await reload();
                    setMessage({ tone: "ok", text: t("Đã phát hành “{title}”. Dự án đã hiện công khai và bắt đầu nhận ủng hộ.", { title: c.title }) });
                  }}
                />
              )}
              {isOpen(c.id, "stats") && <CampaignStatsPanel campaignId={c.id} />}
              {isOpen(c.id, "posts") && <PostManager campaignId={c.id} />}
              {isOpen(c.id, "progress") && <ProgressManager campaignId={c.id} readOnly={c.status === "failed"} />}
              {isOpen(c.id, "rewards") && (
                <RewardManager campaignId={c.id} endDate={c.endDate} closed={["success", "failed", "cancelled", "ended"].includes(c.status)} />
              )}
              {isOpen(c.id, "faq") && (
                <FaqManager campaignId={c.id} closed={["success", "failed", "cancelled", "ended"].includes(c.status)} />
              )}
              {isOpen(c.id, "payout") && (
                <PayoutAccountPanel campaignId={c.id} locked={["success", "failed", "cancelled", "ended"].includes(c.status)} />
              )}
            </li>
          );
        })}
      </ul>

      <p className="owner-note">
        <Icon name="shield" size={15} /> {t("Số tiền và lượt ủng hộ tính cả cam kết chưa thu; tiền chỉ được thu khi dự án đạt mục tiêu. Duyệt, tạm dừng và chỉnh sửa đều được ghi nhật ký.")}
      </p>
    </div>
  );
}
