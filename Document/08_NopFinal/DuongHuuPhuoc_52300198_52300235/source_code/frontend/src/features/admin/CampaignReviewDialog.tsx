"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { VideoPlayer } from "@/components/campaign/VideoPlayer";
import { Icon } from "@/components/ui/Icon";
import { CampaignScreeningPanel } from "@/features/admin/CampaignScreeningPanel";
import { CampaignPredictionCard } from "@/features/campaign-stats/CampaignPredictionCard";
import { resolveMediaUrl } from "@/lib/api";
import type { AdminCampaign } from "@/lib/api/admin";
import { fetchCampaign, fetchPayoutAccount, type ApiCampaign, type PayoutAccount } from "@/lib/api/campaigns";
import { fetchManagedRewardTiers, type RewardTier } from "@/lib/api/rewards";
import { looksLikeHtml } from "@/lib/rich-text";
import { useT } from "@/lib/i18n/client";

type Props = {
  campaign: AdminCampaign;
  statusLabel: string;
  /** Nút quyết định (duyệt/bổ sung/từ chối…) — chỉ hiện sau khi đã mở hồ sơ. */
  actions: ReactNode;
  onClose: () => void;
  /** Hồ sơ vừa được hệ thống tự duyệt khi admin bấm "Kiểm tra lại". */
  onAutoApproved?: () => void;
};

const money = (value: number | string | null | undefined) => `${Number(value ?? 0).toLocaleString("vi-VN")}\u00A0₫`;
const date = (value?: string | null) => (value ? new Date(value).toLocaleDateString("vi-VN") : "—");

const FRAME_STYLE = `
  body { margin: 0; font: 15px/1.75 "Inter", "Segoe UI", Arial, sans-serif; color: #4a5268; overflow-wrap: anywhere; }
  body > p:first-child { color: #151d36; font-weight: 500; }
  h2, h3, h4 { color: #151d36; margin: 1.2em 0 .4em; line-height: 1.35; }
  img { max-width: 100%; height: auto; border-radius: 8px; }
  figure { margin: 1em 0; } figcaption { color: #6b7385; font-size: .88em; text-align: center; }
  blockquote { margin: 0 0 1em; padding: .4em 1em; border-left: 4px solid #e0402b; background: #f5f6f9; }
  table { width: 100%; border-collapse: collapse; } th, td { border: 1px solid #e5e7ee; padding: 6px 8px; text-align: left; }
  a { color: #e0402b; }
`;

/**
 * Hiển thị HTML mô tả trong iframe sandbox (không cho chạy script): admin xem cả hồ sơ
 * chưa duyệt, kể cả dữ liệu cũ chưa qua bộ lọc HTML của backend.
 */
function DescriptionFrame({ html }: { html: string }) {
  const t = useT();
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(240);
  const fit = () => {
    const body = ref.current?.contentDocument?.body;
    if (body) setHeight(body.scrollHeight + 8);
  };
  return (
    <iframe
      ref={ref}
      className="review-description-frame"
      title={t("Mô tả dự án")}
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={`<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>${FRAME_STYLE}</style></head><body>${html}</body></html>`}
      style={{ height }}
      onLoad={() => {
        fit();
        // Ảnh tải xong sau sự kiện load của khung thì đo lại chiều cao.
        ref.current?.contentDocument?.querySelectorAll("img").forEach((img) => img.addEventListener("load", fit));
      }}
    />
  );
}

/** Hồ sơ đầy đủ của chiến dịch để admin xem trước khi quyết định duyệt. */
export function CampaignReviewDialog({ campaign, statusLabel, actions, onClose, onAutoApproved }: Props) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const [detail, setDetail] = useState<ApiCampaign | null>(null);
  const [tiers, setTiers] = useState<RewardTier[]>([]);
  const [error, setError] = useState("");
  // undefined = đang tải; null = chưa khai báo (hoặc không tải được).
  const [payout, setPayout] = useState<PayoutAccount | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    fetchPayoutAccount(campaign.id)
      .then((loaded) => !cancelled && setPayout(loaded))
      .catch(() => !cancelled && setPayout(null));
    return () => {
      cancelled = true;
    };
  }, [campaign.id]);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    let cancelled = false;
    // Endpoint công khai trả 404 khi chiến dịch chưa phát hành (đang chờ duyệt),
    // nên admin đọc qua /manage và chỉ hiện các mức đang bật như người ủng hộ sẽ thấy.
    Promise.all([fetchCampaign(campaign.id), fetchManagedRewardTiers(campaign.id).catch(() => [])])
      .then(([loaded, loadedTiers]) => {
        if (cancelled) return;
        setDetail(loaded);
        setTiers(loadedTiers.filter((tier) => tier.isActive));
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : t("Không tải được hồ sơ chiến dịch.")));
    return () => {
      cancelled = true;
    };
  }, [campaign.id, t]);

  const milestones = (detail?.milestones ?? []).slice().sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const plannedBudget = milestones.reduce((sum, m) => sum + Number(m.budget ?? 0), 0);
  const goal = Number(campaign.goalAmount);
  const owner = detail?.owner ?? campaign.owner;
  const description = detail?.description ?? "";

  return (
    <dialog
      ref={ref}
      className="app-dialog review-dialog"
      aria-labelledby="review-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="review-head">
        <div>
          <p className="eyebrow review-eyebrow">{t("Hồ sơ chiến dịch")} <span className="review-status-tag">{statusLabel}</span></p>
          <h2 id="review-title">{t(campaign.title)}</h2>
        </div>
        <button className="review-close" type="button" aria-label={t("Đóng")} onClick={onClose}>
          <Icon name="x" size={20} />
        </button>
      </header>

      <div className="review-body">
        {error && <p className="form-error" role="alert">{error}</p>}
        {!detail && !error && <p className="hint">{t("Đang tải hồ sơ…")}</p>}

        {detail && (
          <>
            {detail.status !== "draft" && <CampaignScreeningPanel campaignId={campaign.id} onAutoApproved={onAutoApproved} />}

            <dl className="review-facts">
              <div><dt>{t("Chủ dự án")}</dt><dd>{owner?.name ?? "—"}{campaign.owner?.email && <small>{campaign.owner.email}</small>}</dd></div>
              <div><dt>{t("Lĩnh vực")}</dt><dd>{t(detail.category)}</dd></div>
              <div><dt>{t("Địa điểm")}</dt><dd>{detail.location ?? "—"}</dd></div>
              <div><dt>{t("Mục tiêu")}</dt><dd>{money(detail.goalAmount)}</dd></div>
              <div><dt>{t("Bắt đầu – kết thúc")}</dt><dd>{date(detail.startDate)} – {date(detail.endDate)}</dd></div>
              <div><dt>{t("Gửi lúc")}</dt><dd>{date(detail.submittedAt ?? detail.updatedAt ?? detail.createdAt)}</dd></div>
            </dl>

            {detail.rejectionReason && (
              <p className="review-note"><b>{t("Ghi chú lần xét trước:")}</b> {detail.rejectionReason}</p>
            )}

            {detail.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- ảnh do người dùng tải lên, kích thước bất kỳ
              <img className="review-cover" src={resolveMediaUrl(detail.imageUrl)} alt={t("Ảnh đại diện: {title}", { title: detail.title })} />
            )}

            {detail.videoUrl && (
              <section className="review-video">
                <h3>{t("Video giới thiệu")}</h3>
                <VideoPlayer url={detail.videoUrl} title={t("Video giới thiệu: {title}", { title: detail.title })} />
                <p className="hint">{t("Nên dài 1–3 phút; video quá dài, lạc đề hoặc không phù hợp thì yêu cầu bổ sung.")}</p>
              </section>
            )}

            <section>
              <h3>{t("Câu chuyện, dự toán và rủi ro")}</h3>
              {looksLikeHtml(description) ? (
                <DescriptionFrame html={description} />
              ) : (
                <div className="review-plain">
                  {description.split(/\n+/).filter((line) => line.trim()).map((line, index) => <p key={index}>{line}</p>)}
                </div>
              )}
            </section>

            <section>
              <h3>{t("Kế hoạch theo mốc")}</h3>
              {milestones.length === 0 ? (
                <p className="table-muted">{t("Chưa có mốc nào.")}</p>
              ) : (
                <div className="table-wrap">
                  <table className="data-table review-milestones">
                    <thead>
                      <tr>
                        <th scope="col">#</th>
                        <th scope="col">{t("Mốc")}</th>
                        <th scope="col">{t("Hạn")}</th>
                        <th scope="col" className="num">{t("Ngân sách")}</th>
                        <th scope="col">{t("Kết quả đầu ra")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {milestones.map((m, index) => (
                        <tr key={m.id}>
                          <td>{index + 1}</td>
                          <td>{t(m.title)}</td>
                          <td className="nowrap">{date(m.targetDate)}</td>
                          <td className="num">{m.budget ? money(m.budget) : "—"}</td>
                          <td className="pre-line">{m.description || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {milestones.length > 0 && (
                <p className={`review-budget ${goal > 0 && Math.abs(plannedBudget - goal) / goal > 0.1 ? "is-off" : ""}`}>
                  {t("Tổng ngân sách các mốc")} <b>{money(plannedBudget)}</b> {t("/ mục tiêu")} <b>{money(goal)}</b>
                  {goal > 0 && Math.abs(plannedBudget - goal) / goal > 0.1 && t(" — lệch hơn 10%")}
                </p>
              )}
            </section>

            <section>
              <h3>{t("Mức quà tặng")}</h3>
              {tiers.length === 0 ? (
                <p className="table-muted">{t("Không có mức quà tặng.")}</p>
              ) : (
                <ul className="review-tiers">
                  {tiers.map((tier) => (
                    <li key={tier.id}>
                      <b>{t(tier.title)}</b> {t("· từ")} {money(tier.minAmount)}
                      {tier.quantityLimit !== null && t(" · giới hạn {quantityLimit}", { quantityLimit: tier.quantityLimit })}
                      {tier.description && <small className="pre-line">{t(tier.description)}</small>}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3>{t("Tài khoản nhận tiền")}</h3>
              {payout === undefined ? (
                <p className="table-muted">{t("Đang tải…")}</p>
              ) : payout === null ? (
                <p className="table-muted">{t("Chủ dự án chưa khai báo tài khoản nhận tiền.")}</p>
              ) : (
                <dl className="manual-refund-bank">
                  <div><dt>{t("Ngân hàng")}</dt><dd>{payout.bankName}</dd></div>
                  <div><dt>{t("Số tài khoản")}</dt><dd className="mono">{payout.bankAccountNumber}</dd></div>
                  <div><dt>{t("Chủ tài khoản")}</dt><dd>{payout.bankAccountName}</dd></div>
                  <div><dt>{t("Cập nhật")}</dt><dd>{new Date(payout.updatedAt).toLocaleString("vi-VN")}</dd></div>
                </dl>
              )}
            </section>

            <section>
              <h3>{t("Ước lượng AI")}</h3>
              <CampaignPredictionCard campaignId={campaign.id} variant="admin" />
            </section>
          </>
        )}
      </div>

      <footer className="review-foot">
        <a className="button button-outline button-sm" href={`/du-an/${campaign.id}`} target="_blank" rel="noreferrer">
          {t("Xem như người ủng hộ")}<span className="sr-only"> {t("(mở tab mới)")}</span>
        </a>
        {detail ? actions : <span />}
      </footer>
    </dialog>
  );
}
