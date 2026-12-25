"use client";

import { useEffect, useRef, useState } from "react";

import { Icon } from "@/components/ui/Icon";
import {
  CAMPAIGN_STATUS_LABEL,
  CAMPAIGN_STATUS_TONE,
  RISK_LEVEL_LABEL,
  USER_ROLE_LABEL,
  USER_STATUS_LABEL,
} from "@/features/admin/labels";
import { AccountKind } from "@/features/admin/AccountKind";
import { useDialog } from "@/components/ui/DialogProvider";
import { resolveMediaUrl } from "@/lib/api";
import {
  deleteUser,
  fetchAdminUserDetail,
  resetPledgeStanding,
  setUserRole,
  type AdminUserDetail,
  type AdminUserRole,
} from "@/lib/api/admin";
import type { ApiCampaignStatus } from "@/lib/api/campaigns";
import { useT } from "@/lib/i18n/client";
import { useAutoDismiss } from "@/lib/use-auto-dismiss";

const money = (value: number | string | null | undefined) => `${Number(value ?? 0).toLocaleString("vi-VN")}\u00A0₫`;
const date = (value?: string | null) => (value ? new Date(value).toLocaleDateString("vi-VN") : "—");

/** Chỉ cấp/thu quyền quản trị; "người tạo dự án" do người dùng tự xác minh, admin không gán tay. */
const ROLE_OPTIONS: AdminUserRole[] = ["user", "admin"];

type UserDetailDialogProps = {
  userId: string;
  onClose: () => void;
  /** Tài khoản admin đang đăng nhập: không tự đổi vai trò/xóa chính mình. */
  currentUserId?: string;
  /** Gọi sau khi đổi vai trò hoặc xóa để trang tải lại danh sách. */
  onChanged?: (change: "role" | "deleted") => void;
};

type DetailTab = "profile" | "campaigns" | "risks";

const PLEDGE_TIER_TONE: Record<NonNullable<AdminUserDetail["pledgeStanding"]>["tier"], string> = {
  good: "success",
  warned: "changes",
  limited: "changes",
  blocked: "failed",
};

const PLEDGE_TIER_LABEL: Record<NonNullable<AdminUserDetail["pledgeStanding"]>["tier"], string> = {
  good: "Bình thường",
  warned: "Đã nhắc nhở",
  limited: "Bị giới hạn (1 cam kết)",
  blocked: "Bị khóa vì bỏ cam kết",
};

/** Thông tin một tài khoản (vd. chủ dự án) để admin đánh giá trước khi duyệt. */
export function UserDetailDialog({ userId, onClose, currentUserId, onChanged }: UserDetailDialogProps) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const dialog = useDialog();
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [error, setError] = useState("");
  const [role, setRole] = useState<AdminUserRole | "">("");
  const [busy, setBusy] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [tab, setTab] = useState<DetailTab>("profile");
  useAutoDismiss(actionMessage, () => setActionMessage(null));

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchAdminUserDetail(userId)
      .then((loaded) => {
        if (cancelled) return;
        setDetail(loaded);
        setRole(loaded.user.role);
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : t("Không tải được thông tin người dùng.")));
    return () => {
      cancelled = true;
    };
  }, [userId, t]);

  const user = detail?.user;
  const byStatus = Object.entries(detail?.campaigns.byStatus ?? {}) as Array<[ApiCampaignStatus, number]>;
  const isSelf = Boolean(currentUserId && currentUserId === userId);
  // Tài khoản đã có chiến dịch/ủng hộ thì server không cho xóa: báo trước thay vì để bấm rồi lỗi.
  const hasHistory = Boolean(detail && (detail.campaigns.total > 0 || detail.donations.count > 0));
  // Còn chiến dịch dở dang, tiền chờ giải ngân hay vai trò trong tổ chức thì server không cấp quyền admin:
  // báo trước để khỏi nhập OTP rồi mới bị từ chối.
  const grantBlockers = user && user.role !== "admin" ? (detail?.adminGrantBlockers ?? []) : [];

  async function handleSaveRole() {
    if (!user || !role || role === user.role) return;
    const granting = role === "admin";
    const revoking = user.role === "admin";
    if (granting && grantBlockers.length > 0) return;
    const confirmed = await dialog.confirm({
      title: granting ? t("Cấp quyền quản trị") : t("Đổi vai trò tài khoản"),
      message: (
        <>
          <b>{user.name}</b>: {t(USER_ROLE_LABEL[user.role])} → <b>{t(USER_ROLE_LABEL[role])}</b>.{" "}
          {granting
            ? t("Tài khoản này sẽ duyệt chiến dịch, hoàn tiền và xem dữ liệu cá nhân của mọi người dùng.")
            : revoking
              ? t("Tài khoản sẽ mất toàn bộ quyền quản trị ngay lập tức.")
              : t("Thay đổi có hiệu lực ngay.")}{" "}
          {t("Cần nhập mã xác minh gửi qua email.")}
        </>
      ),
      confirmLabel: granting ? t("Cấp quyền") : t("Đổi vai trò"),
      tone: granting || revoking ? "danger" : "default",
    });
    if (!confirmed) return;
    setBusy(true);
    setActionMessage(null);
    try {
      const updated = await setUserRole(user.id, role);
      setDetail((current) => (current ? { ...current, user: { ...current.user, role: updated.role } } : current));
      setActionMessage({ tone: "success", text: t("Đã đổi vai trò thành {v1}.", { v1: t(USER_ROLE_LABEL[updated.role]) }) });
      onChanged?.("role");
    } catch (err) {
      setRole(user.role);
      setActionMessage({ tone: "error", text: err instanceof Error ? err.message : t("Không đổi được vai trò.") });
    } finally {
      setBusy(false);
    }
  }

  async function handlePledgeReset() {
    if (!user || !detail?.pledgeStanding) return;
    const confirmed = await dialog.confirm({
      title: t("Mở lại quyền cam kết trả sau"),
      message: (
        <>
          {t("Bỏ qua")} {detail.pledgeStanding.abandoned} {t("lần bỏ cam kết của")} <b>{user.name}</b>{t(". Lịch sử cam kết vẫn giữ nguyên; thao tác được ghi nhật ký và cần nhập mã xác minh gửi qua email.")}
        </>
      ),
      confirmLabel: t("Mở lại"),
    });
    if (!confirmed) return;
    setBusy(true);
    setActionMessage(null);
    try {
      const standing = await resetPledgeStanding(user.id);
      setDetail({ ...detail, pledgeStanding: standing, pledgeResetAt: new Date().toISOString() });
      setActionMessage({ tone: "success", text: t("Đã mở lại quyền cam kết trả sau.") });
    } catch (err) {
      setActionMessage({ tone: "error", text: err instanceof Error ? err.message : t("Không mở lại được.") });
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!user) return;
    const confirmed = await dialog.confirm({
      title: t("Xóa tài khoản"),
      message: (
        <>
          {hasHistory ? (
            <>
              {t("Tài khoản")} <b>{user.name}</b> {t("đã bị khóa và có lịch sử nên sẽ được")} <b>{t("ẩn danh hóa")}</b> {t("thay vì xóa hẳn: giữ giao dịch, bình luận, nhật ký; email/SĐT/tài khoản ngân hàng được lưu dạng mã hóa để chặn đăng ký lại.")}
            </>
          ) : (
            <>{t("Xóa vĩnh viễn tài khoản")} <b>{user.name}</b> ({user.email}{t("). Chỉ áp dụng cho tài khoản chưa có hoạt động;")}</>
          )}{" "}
          {t("thao tác không hoàn tác được và cần nhập mã xác minh gửi qua email.")}
        </>
      ),
      confirmLabel: t("Xóa tài khoản"),
      tone: "danger",
    });
    if (!confirmed) return;
    setBusy(true);
    setActionMessage(null);
    try {
      await deleteUser(user.id);
      onChanged?.("deleted");
      onClose();
    } catch (err) {
      setActionMessage({ tone: "error", text: err instanceof Error ? err.message : t("Không xóa được tài khoản.") });
      setBusy(false);
    }
  }

  const tabs: Array<{ key: DetailTab; label: string; count?: number; alert?: boolean }> = detail
    ? [
        { key: "profile", label: "Hồ sơ" },
        { key: "campaigns", label: "Chiến dịch", count: detail.campaigns.total },
        ...(detail.openRisks.length > 0
          ? [{ key: "risks" as const, label: "Cảnh báo rủi ro", count: detail.openRisks.length, alert: true }]
          : []),
      ]
    : [];
  const deleteBlocked = user
    ? user.deletedAt
      ? t("Tài khoản đã bị xóa")
      : user.role === "admin"
        ? t("Thu quyền quản trị trước khi xóa")
        : hasHistory && user.status !== "banned"
          ? t("Tài khoản đã có chiến dịch hoặc giao dịch: hãy khóa trước, tài khoản đã khóa sẽ được xóa kiểu ẩn danh hóa")
          : ""
    : "";

  return (
    <dialog
      ref={ref}
      className="app-dialog review-dialog user-detail-dialog"
      aria-labelledby="user-detail-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="review-head ud-head">
        <div className="ud-identity">
          {user && (
            <span className="user-detail-avatar" aria-hidden="true">
              {user.avatar ? (
                // eslint-disable-next-line @next/next/no-img-element -- ảnh đại diện do người dùng tải lên
                <img src={resolveMediaUrl(user.avatar)} alt="" />
              ) : (
                user.name.trim().charAt(0).toUpperCase()
              )}
            </span>
          )}
          <div className="ud-identity-text">
            <h2 id="user-detail-title">{user?.name ?? t("Đang tải…")}</h2>
            {user && (
              <p className="ud-meta">
                {user.email} · {t("Tham gia")} {date(user.createdAt)}
              </p>
            )}
            {user && (
              <div className="user-detail-tags">
                <AccountKind user={user} className="tag" />
                <span className={`table-status ${user.status === "active" ? "success" : user.status === "banned" ? "failed" : "changes"}`}>
                  {user.deletedAt ? t("Đã xóa") : t(USER_STATUS_LABEL[user.status])}
                </span>
                {user.emailVerified ? (
                  <span className="tag tag-green">{t("Email đã xác minh")}</span>
                ) : (
                  <span className="tag tag-amber">{t("Email chưa xác minh")}</span>
                )}
              </div>
            )}
          </div>
        </div>
        <button className="review-close" type="button" aria-label={t("Đóng")} onClick={onClose}>
          <Icon name="x" size={20} />
        </button>
      </header>

      <div className="review-body ud-body">
        {error && <p className="form-error" role="alert">{error}</p>}
        {!detail && !error && <p className="hint">{t("Đang tải thông tin…")}</p>}

        {detail && user && (
          <>
            <dl className="ud-stats">
              <div>
                <dt>{t("Chiến dịch đã tạo")}</dt>
                <dd>{detail.campaigns.total}</dd>
              </div>
              <div>
                <dt>{t("Tổng đã huy động")}</dt>
                <dd>{money(detail.campaigns.raisedAmount)}</dd>
              </div>
              <div>
                <dt>{t("Đã ủng hộ")}</dt>
                <dd>
                  {money(detail.donations.amount)}
                  <small>{detail.donations.count} {t("giao dịch")}</small>
                </dd>
              </div>
              <div className={detail.openRisks.length > 0 ? "is-alert" : undefined}>
                <dt>{t("Cảnh báo đang mở")}</dt>
                <dd>{detail.openRisks.length}</dd>
              </div>
            </dl>

            <div className="recon-presets recon-tabs ud-tabs" role="tablist" aria-label={t("Thông tin tài khoản")}>
              {tabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  className={tab === item.key ? "is-active" : undefined}
                  onClick={() => setTab(item.key)}
                >
                  {t(item.label)}
                  {item.count !== undefined && (
                    <span className={item.alert ? "recon-tab-badge" : "ud-tab-count"}>{item.count}</span>
                  )}
                </button>
              ))}
            </div>

            {tab === "profile" && (
              <div className="ud-panels" role="tabpanel">
                <section className="ud-panel">
                  <h3>{t("Liên hệ và xác minh")}</h3>
                  <dl className="ud-rows">
                    <div><dt>Email</dt><dd>{user.email}</dd></div>
                    <div><dt>{t("Số điện thoại")}</dt><dd>{user.phone || "—"}</dd></div>
                    <div><dt>{t("Tổ chức")}</dt><dd>{user.organization || "—"}</dd></div>
                    <div>
                      <dt>{t("Xác minh người tạo")}</dt>
                      <dd>
                        {user.creatorVerifiedAt ? date(user.creatorVerifiedAt) : t("Chưa xác minh")}
                        {user.legalName && <small>{user.legalName}</small>}
                      </dd>
                    </div>
                    {user.bio && <div className="ud-row-wide"><dt>{t("Giới thiệu")}</dt><dd>{user.bio}</dd></div>}
                  </dl>
                </section>

                {detail.pledgeStanding && user.role !== "admin" && (
                  <section className="ud-panel">
                    <h3>{t("Cam kết trả sau")}</h3>
                    <dl className="ud-rows">
                      <div>
                        <dt>{t("Mức")}</dt>
                        <dd>
                          <span className={`table-status ${PLEDGE_TIER_TONE[detail.pledgeStanding.tier]}`}>
                            {t(PLEDGE_TIER_LABEL[detail.pledgeStanding.tier])}
                          </span>
                        </dd>
                      </div>
                      <div>
                        <dt>{t("Đang cam kết")}</dt>
                        <dd>
                          {detail.pledgeStanding.openCampaigns}/{detail.pledgeStanding.maxOpenCampaigns} {t("dự án")}
                          {detail.pledgeStanding.newAccount && <small>{t("Tài khoản mới")}</small>}
                        </dd>
                      </div>
                      <div><dt>{t("Bỏ cam kết")}</dt><dd>{detail.pledgeStanding.expiredCount} {t("lần")}</dd></div>
                      <div><dt>{t("Trả sau khi quá hạn")}</dt><dd>{detail.pledgeStanding.paidCount} {t("lần")}</dd></div>
                      <div><dt>{t("Bị tính")}</dt><dd>{detail.pledgeStanding.abandoned} {t("lần")}</dd></div>
                    </dl>
                    {detail.pledgeStanding.abandoned > 0 && (
                      <button className="button button-outline button-sm" type="button" disabled={busy} onClick={() => void handlePledgeReset()}>
                        {t("Mở lại quyền cam kết")}
                      </button>
                    )}
                  </section>
                )}
              </div>
            )}

            {tab === "campaigns" && (
              <section role="tabpanel">
                {byStatus.length > 0 && (
                  <ul className="ud-status-chips">
                    {byStatus.map(([status, count]) => (
                      <li key={status}>
                        <span className={`table-status ${CAMPAIGN_STATUS_TONE[status]}`}>{t(CAMPAIGN_STATUS_LABEL[status])}</span>
                        <b>{count}</b>
                      </li>
                    ))}
                  </ul>
                )}
                {detail.campaigns.recent.length === 0 ? (
                  <p className="table-muted">{t("Chưa tạo chiến dịch nào.")}</p>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table ud-table">
                      <thead>
                        <tr>
                          <th scope="col">{t("Chiến dịch")}</th>
                          <th scope="col" className="num">{t("Đã huy động / mục tiêu")}</th>
                          <th scope="col">{t("Kết thúc")}</th>
                          <th scope="col">{t("Trạng thái")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.campaigns.recent.map((campaign) => (
                          <tr key={campaign.id}>
                            <td>
                              <a href={`/du-an/${campaign.id}`} target="_blank" rel="noreferrer">{t(campaign.title)}</a>
                              <small className="table-muted">{t(campaign.category)}</small>
                            </td>
                            <td className="num">
                              {money(campaign.currentAmount)}
                              <small className="table-muted">/ {money(campaign.goalAmount)}</small>
                            </td>
                            <td className="nowrap">{date(campaign.endDate)}</td>
                            <td>
                              <span className={`table-status ${CAMPAIGN_STATUS_TONE[campaign.status]}`}>{t(CAMPAIGN_STATUS_LABEL[campaign.status])}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {detail.campaigns.total > detail.campaigns.recent.length && (
                  <p className="table-muted ud-footnote">{t("Hiển thị")} {detail.campaigns.recent.length}/{detail.campaigns.total} {t("chiến dịch mới nhất.")}</p>
                )}
              </section>
            )}

            {tab === "risks" && (
              <section role="tabpanel">
                <div className="table-wrap">
                  <table className="data-table ud-table">
                    <thead>
                      <tr>
                        <th scope="col">{t("Mức")}</th>
                        <th scope="col">{t("Đối tượng")}</th>
                        <th scope="col" className="num">{t("Điểm")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.openRisks.map((alert) => (
                        <tr key={alert.id}>
                          <td><span className={`risk-level ${alert.level}`}>{t(RISK_LEVEL_LABEL[alert.level])}</span></td>
                          <td>
                            {alert.entityName}
                            <small className="table-muted">{alert.entityType === "user" ? t("Tài khoản") : t("Chiến dịch")}</small>
                          </td>
                          <td className="num">{Math.round(Number(alert.score) * 100)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}
      </div>

      {user && (
        <footer className="review-foot user-manage-foot">
          {isSelf ? (
            <span className="table-muted">{t("Đây là tài khoản của bạn: nhờ quản trị viên khác đổi vai trò.")}</span>
          ) : (
            <>
              <div className="user-manage-role">
                <label htmlFor="user-role-select">{t("Vai trò")}</label>
                <select
                  id="user-role-select"
                  value={role}
                  disabled={busy}
                  onChange={(event) => setRole(event.target.value as AdminUserRole)}
                >
                  {ROLE_OPTIONS.map((option) => (
                    <option key={option} value={option} disabled={option === "admin" && grantBlockers.length > 0}>
                      {t(USER_ROLE_LABEL[option])}
                    </option>
                  ))}
                </select>
                <button
                  className="button button-outline button-sm"
                  type="button"
                  disabled={busy || !role || role === user.role}
                  onClick={handleSaveRole}
                >
                  {t("Lưu vai trò")}
                </button>
              </div>
              {/* Nút bị khóa không hiện tooltip: lý do đặt ở phần tử bọc ngoài */}
              <span className="admin-actions" title={deleteBlocked || undefined}>
                <button type="button" disabled={busy || Boolean(deleteBlocked)} onClick={handleDelete}>
                  {t("Xóa tài khoản")}
                </button>
              </span>
            </>
          )}
          {actionMessage && (
            <p
              className={actionMessage.tone === "error" ? "form-error user-manage-message" : "hint user-manage-message"}
              role={actionMessage.tone === "error" ? "alert" : "status"}
            >
              {t(actionMessage.text)}
            </p>
          )}
          {!isSelf && grantBlockers.length > 0 && (
            <details className="ud-blockers user-manage-message">
              <summary>{t("Chưa cấp được quyền quản trị")}</summary>
              <ul>
                {grantBlockers.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
              <p>{t("Tài khoản quản trị không làm chủ dự án hay đại diện tổ chức được.")}</p>
            </details>
          )}
        </footer>
      )}
    </dialog>
  );
}
