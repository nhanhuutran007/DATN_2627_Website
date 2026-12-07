"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { ApiError } from "@/lib/api";
import { trackBehaviorEvent } from "@/lib/api/ai";
import { fetchFollowStatus, followCampaign, unfollowCampaign, type FollowStatus } from "@/lib/api/follows";
import { useIsAdmin, useIsAuthenticated } from "@/lib/auth";
import { useT } from "@/lib/i18n/client";

type FollowCampaignButtonProps = {
  campaignId: string;
  /** Nút chữ nhỏ (cạnh "Báo cáo vi phạm") thay cho nút viền toàn chiều rộng. */
  compact?: boolean;
  /**
   * Trang "Sắp ra mắt": nút thành "Báo tôi khi mở gây quỹ"; như Kickstarter, số người chờ chỉ hiện
   * khi từ 10 người trở lên.
   */
  prelaunch?: boolean;
};

/** Ngưỡng hiện số người đang chờ ở trang sắp ra mắt (Kickstarter: 10). */
const PRELAUNCH_COUNT_MIN = 10;

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
    if (error.status === 429) return "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.";
    return error.message;
  }
  return "Không kết nối được máy chủ. Vui lòng thử lại.";
}

/** Theo dõi để nhận thông báo khi chiến dịch có cập nhật, đạt mốc hoặc đổi trạng thái. */
export function FollowCampaignButton({ campaignId, compact = false, prelaunch = false }: FollowCampaignButtonProps) {
  const t = useT();
  const loggedIn = useIsAuthenticated();
  const isAdmin = useIsAdmin();
  const [status, setStatus] = useState<FollowStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Tải lại khi đăng nhập/đăng xuất để biết người này đã theo dõi chưa.
  useEffect(() => {
    let active = true;
    fetchFollowStatus(campaignId)
      .then((next) => {
        if (active) setStatus(next);
      })
      .catch(() => {
        if (active) setStatus(null);
      });
    return () => {
      active = false;
    };
  }, [campaignId, loggedIn]);

  const toggle = async () => {
    if (!status) return;
    setBusy(true);
    setError("");
    try {
      const next = status.following ? await unfollowCampaign(campaignId) : await followCampaign(campaignId);
      setStatus(next);
      if (next.following) void trackBehaviorEvent(campaignId, "follow");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const count = status ? status.followerCount.toLocaleString("vi-VN") : "…";
  const base = compact ? "follow-compact" : "button button-outline button-block";

  if (isAdmin) return null;

  if (prelaunch) {
    const waiting = status && status.followerCount >= PRELAUNCH_COUNT_MIN ? status.followerCount : null;
    return (
      <div className="follow-box prelaunch-follow">
        {loggedIn ? (
          <button
            className={`button button-primary button-block button-lg${status?.following ? " is-following" : ""}`}
            type="button"
            aria-pressed={status?.following ?? false}
            disabled={busy || !status}
            onClick={toggle}
          >
            <Icon name={status?.following ? "check" : "bell"} size={18} />
            {status?.following ? t("Đã bật thông báo khi mở") : t("Báo tôi khi mở gây quỹ")}
          </button>
        ) : (
          <Link className="button button-primary button-block button-lg" href={`/dang-nhap?next=/du-an/${campaignId}`}>
            <Icon name="bell" size={18} /> {t("Đăng nhập để nhận thông báo khi mở")}
          </Link>
        )}
        {waiting !== null && (
          <p className="prelaunch-waiting">{t("{n} người đang chờ dự án mở", { n: waiting.toLocaleString("vi-VN") })}</p>
        )}
        {status?.following && <p className="prelaunch-note">{t("Bạn sẽ nhận thông báo và email ngay khi dự án mở gây quỹ.")}</p>}
        {error && <p className="form-error" role="alert">{t(error)}</p>}
      </div>
    );
  }

  return (
    <div className={compact ? "follow-box follow-box-compact" : "follow-box"}>
      {loggedIn ? (
        <button
          className={`${base}${status?.following ? " is-following" : ""}`}
          type="button"
          aria-pressed={status?.following ?? false}
          disabled={busy || !status}
          onClick={toggle}
        >
          <Icon name={status?.following ? "check" : "bell"} size={16} />
          {status?.following ? t("Đang theo dõi") : t("Theo dõi")}
          <span className="follow-count" aria-label={t("{n} người theo dõi", { n: count })}>{count}</span>
        </button>
      ) : (
        <Link className={base} href={`/dang-nhap?next=/du-an/${campaignId}`}>
          <Icon name="bell" size={16} /> {t("Đăng nhập để theo dõi")}
          <span className="follow-count" aria-label={t("{n} người theo dõi", { n: count })}>{count}</span>
        </Link>
      )}
      {error && <p className="form-error" role="alert">{t(error)}</p>}
    </div>
  );
}
