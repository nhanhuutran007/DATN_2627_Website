"use client";

import { useEffect, useState } from "react";

import { Icon, type IconName } from "@/components/ui/Icon";
import { ApiError } from "@/lib/api";
import {
  fetchCampaignScreening,
  rerunCampaignScreening,
  SCREENING_LEVEL_LABEL,
  SCREENING_RECOMMENDATION_LABEL,
  type CampaignScreening,
  type ScreeningCheck,
  type ScreeningSummary,
} from "@/lib/api/automation";
import { useT } from "@/lib/i18n/client";
import { useAutoDismiss } from "@/lib/use-auto-dismiss";

const STATUS_ICON: Record<ScreeningCheck["status"], IconName> = { pass: "check", warn: "flag", fail: "x" };
const STATUS_TEXT: Record<ScreeningCheck["status"], string> = { pass: "Đạt", warn: "Cần lưu ý", fail: "Không đạt" };

/** Nhãn điểm rủi ro gọn cho bảng danh sách chiến dịch. */
export function ScreeningBadge({ screening }: { screening?: ScreeningSummary | null }) {
  const t = useT();
  if (!screening) return <span className="table-muted">{t("Chưa chấm")}</span>;
  return (
    <span className="screening-cell">
      <span className={`screening-badge is-${screening.level}`} title={t(SCREENING_RECOMMENDATION_LABEL[screening.recommendation])}>
        {screening.score}/100 · {t(SCREENING_LEVEL_LABEL[screening.level])}
      </span>
      <small className="table-cell-note">
        {screening.autoApproved ? t("Hệ thống đã tự duyệt") : t(SCREENING_RECOMMENDATION_LABEL[screening.recommendation])}
      </small>
    </span>
  );
}

/**
 * Kết quả duyệt tự động trong hồ sơ duyệt: 4 bước kiểm tra, điểm rủi ro, đề xuất và lý do gợi ý.
 * "Kiểm tra lại" khi đang bật tự duyệt rủi ro thấp có thể duyệt luôn hồ sơ → gọi `onAutoApproved`.
 */
export function CampaignScreeningPanel({ campaignId, onAutoApproved }: { campaignId: string; onAutoApproved?: () => void }) {
  const t = useT();
  const [screening, setScreening] = useState<CampaignScreening | null>(null);
  const [error, setError] = useState("");
  useAutoDismiss(error, () => setError(""));
  const [notice, setNotice] = useState("");
  useAutoDismiss(notice, () => setNotice(""));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    fetchCampaignScreening(campaignId)
      .then((value) => active && setScreening(value))
      .catch((err: unknown) => active && setError(err instanceof ApiError ? err.message : t("Không tải được kết quả duyệt tự động.")));
    return () => {
      active = false;
    };
  }, [campaignId, t]);

  const rerun = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const wasApproved = screening?.autoApproved ?? false;
      const next = await rerunCampaignScreening(campaignId);
      setScreening(next);
      if (next.autoApproved && !wasApproved) {
        setNotice(t("Đã tự duyệt hồ sơ này."));
        onAutoApproved?.();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("Không chạy lại được bước kiểm tra."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="screening-panel" aria-labelledby="screening-title">
      <div className="screening-head">
        <h3 id="screening-title">{t("Duyệt tự động")}</h3>
        <button className="link-inline" type="button" disabled={busy} onClick={() => void rerun()}>
          {busy ? t("Đang kiểm tra…") : t("Kiểm tra lại")}
        </button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {!screening && !error && <p className="hint">{t("Đang kiểm tra hồ sơ…")}</p>}
      {screening && (
        <>
          <div className={`screening-summary is-${screening.level}`}>
            <p className="screening-score">
              <b>{screening.score}</b>/100
            </p>
            <div>
              <p className="screening-level">{t(SCREENING_LEVEL_LABEL[screening.level])}</p>
              <p>
                {screening.autoApproved
                  ? t("Hệ thống đã tự duyệt hồ sơ này (chế độ tự duyệt rủi ro thấp). Chủ dự án tự bấm Phát hành.")
                  : t("Đề xuất: {v1}.", { v1: t(SCREENING_RECOMMENDATION_LABEL[screening.recommendation]) })}
              </p>
            </div>
          </div>
          <ol className="screening-checks">
            {screening.checks.map((check, index) => (
              <li key={check.key} className={`is-${check.status}`}>
                <div className="screening-check-head">
                  <span className="screening-check-icon" aria-hidden="true"><Icon name={STATUS_ICON[check.status]} size={14} /></span>
                  <b>{t("Bước")} {index + 1}. {t(check.label)}</b>
                  <span className="screening-check-status">{t(STATUS_TEXT[check.status])}{check.points > 0 ? t(" · +{points} điểm", { points: check.points }) : ""}</span>
                </div>
                {(check.findings.length > 0 || check.notes.length > 0) && (
                  <ul>
                    {check.findings.map((finding) => <li key={finding.message}>{t(finding.message)}</li>)}
                    {check.notes.map((note) => <li key={note} className="is-note">{note}</li>)}
                  </ul>
                )}
              </li>
            ))}
          </ol>
          {screening.suggestedReason && (
            <p className="review-note"><b>{t("Gợi ý nội dung yêu cầu bổ sung:")}</b> {screening.suggestedReason}</p>
          )}
          <p className="screening-foot">
            {t("Kiểm tra bằng bộ luật phiên bản")} {screening.rulesVersion} {t("lúc")} {new Date(screening.screenedAt).toLocaleString("vi-VN")}{t(". Chỉ để hỗ trợ: quyết định duyệt, yêu cầu bổ sung hay từ chối vẫn do admin.")}
          </p>
        </>
      )}
    </section>
  );
}
