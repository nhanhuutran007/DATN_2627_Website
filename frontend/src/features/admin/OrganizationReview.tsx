"use client";

import { Fragment, useEffect, useState } from "react";

import { useDialog } from "@/components/ui/DialogProvider";
import { Icon } from "@/components/ui/Icon";
import { PAGE_SIZE, Pagination } from "@/components/ui/Pagination";
import { ApiError, resolveMediaUrl } from "@/lib/api";
import {
  ORGANIZATION_STATUS_LABEL,
  ORGANIZATION_TYPE_LABEL,
  fetchAdminOrganizations,
  reviewOrganization,
  type Organization,
  type OrganizationStatus,
  type ReviewDecision,
} from "@/lib/api/organizations";
import { formatVnd } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import type { Translator } from "@/lib/i18n/translate";
import { useAutoDismiss } from "@/lib/use-auto-dismiss";

type StatusFilter = OrganizationStatus | "open" | "";

const STATUS_TONE: Record<OrganizationStatus, string> = {
  pending: "pending",
  needs_info: "changes",
  verified: "success",
  rejected: "failed",
  suspended: "failed",
};

/** Hành động được phép theo trạng thái (khớp ma trận ở backend). */
const ACTIONS: Record<OrganizationStatus, ReviewDecision[]> = {
  pending: ["verified", "needs_info", "rejected"],
  needs_info: ["verified", "rejected"],
  verified: ["suspended"],
  suspended: ["verified"],
  rejected: [],
};

const ACTION_LABEL: Record<ReviewDecision, string> = {
  verified: "Xác minh",
  needs_info: "Yêu cầu bổ sung",
  rejected: "Từ chối",
  suspended: "Tạm ngưng",
};

const MIN_NOTES = 10;

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

function waiting(value: string, t: Translator): string {
  const days = Math.floor((Date.now() - new Date(value).getTime()) / 86_400_000);
  return days <= 0 ? t("hôm nay") : t("{days} ngày trước", { days });
}

/** Hàng chờ xác minh tổ chức: admin xem giấy phép rồi quyết định, mọi quyết định ghi nhật ký thao tác. */
export function OrganizationReview() {
  const t = useT();
  const dialog = useDialog();
  const [status, setStatus] = useState<StatusFilter>("open");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<Organization[] | null>(null);
  const [total, setTotal] = useState(0);
  const [requestKey, setRequestKey] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  useAutoDismiss(notice, () => setNotice(null));

  useEffect(() => {
    let active = true;
    fetchAdminOrganizations({ status, q: query, limit: PAGE_SIZE, offset: page * PAGE_SIZE })
      .then((result) => {
        if (!active) return;
        setItems(result.items);
        setTotal(result.total);
      })
      .catch((err: unknown) => {
        if (active) setNotice({ tone: "error", text: errorText(err, t("Không tải được danh sách tổ chức.")) });
      });
    return () => {
      active = false;
    };
  }, [status, query, page, requestKey, t]);

  const decide = async (organization: Organization, decision: ReviewDecision) => {
    let notes: string | undefined;
    if (decision === "verified") {
      const ok = await dialog.confirm({
        title: organization.status === "suspended" ? t("Mở lại tổ chức") : t("Xác minh tổ chức"),
        message: (
          <>
            {t("Đã đối chiếu giấy phép")} <b>{organization.registrationNumber}</b> {t("của")} <b>{organization.name}</b>{t("? Tổ chức sẽ hiển thị công khai và nhận chiến dịch gây quỹ.")}
          </>
        ),
        confirmLabel: organization.status === "suspended" ? t("Mở lại") : t("Xác minh"),
      });
      if (!ok) return;
    } else {
      const result = await dialog.prompt({
        title: `${t(ACTION_LABEL[decision])}: ${organization.name}`,
        message:
          decision === "needs_info"
            ? t("Ghi rõ người đại diện cần bổ sung gì; họ sẽ nhận ghi chú này qua thông báo và email.")
            : decision === "suspended"
              ? t("Trang tổ chức sẽ tạm ẩn và không nhận chiến dịch mới; chiến dịch đang chạy giữ nguyên.")
              : t("Người đại diện sẽ thấy lý do; hồ sơ bị từ chối không còn giữ số giấy phép."),
        label: t("Lý do (lưu nhật ký thao tác)"),
        placeholder: decision === "needs_info" ? t("VD: Ảnh giấy phép bị mờ, vui lòng chụp lại rõ số quyết định…") : t("VD: Số giấy phép không khớp với cơ quan cấp…"),
        minLength: MIN_NOTES,
        maxLength: 1000,
        confirmLabel: t(ACTION_LABEL[decision]),
        tone: decision === "needs_info" ? undefined : "danger",
      });
      if (!result) return;
      notes = result.value.trim();
    }
    setBusy(organization.id);
    setNotice(null);
    try {
      await reviewOrganization(organization.id, decision, notes);
      setNotice({ tone: "ok", text: t("Đã cập nhật “{name}”: {v2}.", { name: organization.name, v2: t(ORGANIZATION_STATUS_LABEL[decision].label).toLowerCase() }) });
      setRequestKey((key) => key + 1);
    } catch (err) {
      setNotice({ tone: "error", text: errorText(err, t("Không lưu được quyết định.")) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="admin-card admin-table-card" id="to-chuc">
      <div className="card-heading">
        <div>
          <p className="eyebrow">{t("Tổ chức")}</p>
          <h2>{items ? t("{v1} hồ sơ tổ chức", { v1: total.toLocaleString("vi-VN") }) : t("Xác minh tổ chức")}</h2>
        </div>
      </div>
      <div className="admin-policy">
        <Icon name="shield" size={22} />
        <p>
          <b>{t("Đối chiếu giấy tờ trước khi xác minh")}</b>
          <span>{t("Kiểm tra ảnh giấy phép khớp tên tổ chức, số giấy phép và cơ quan cấp. Chỉ tổ chức đã xác minh mới hiển thị công khai và nhận chiến dịch gây quỹ.")}</span>
        </p>
      </div>
      <form
        className="admin-filter-bar"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(0);
          setQuery(q.trim());
        }}
      >
        <input
          className="filter-button admin-filter-search"
          type="search"
          placeholder={t("Tìm theo tên tổ chức…")}
          aria-label={t("Tìm tổ chức")}
          value={q}
          onChange={(event) => setQ(event.target.value)}
        />
        <select
          className="filter-button"
          aria-label={t("Lọc theo trạng thái")}
          value={status}
          onChange={(event) => {
            setPage(0);
            setStatus(event.target.value as StatusFilter);
          }}
        >
          <option value="open">{t("Chờ xác minh")}</option>
          <option value="needs_info">{t("Cần bổ sung")}</option>
          <option value="verified">{t("Đã xác minh")}</option>
          <option value="suspended">{t("Tạm ngưng")}</option>
          <option value="rejected">{t("Đã từ chối")}</option>
          <option value="">{t("Tất cả trạng thái")}</option>
        </select>
        <button className="button button-primary admin-filter-submit" type="submit">{t("Lọc")}</button>
      </form>
      {notice && (
        <p className={notice.tone === "ok" ? "admin-notice" : "form-error"} role={notice.tone === "ok" ? "status" : "alert"}>{t(notice.text)}</p>
      )}
      <div className="table-scroll">
        <table>
          <thead>
            <tr><th>{t("Tổ chức")}</th><th>{t("Người đại diện")}</th><th>{t("Giấy phép")}</th><th>{t("Gửi lúc")}</th><th>{t("Trạng thái")}</th><th /></tr>
          </thead>
          <tbody>
            {items === null ? (
              <tr><td colSpan={6}><span className="table-muted">{t("Đang tải…")}</span></td></tr>
            ) : items.length === 0 ? (
              <tr><td colSpan={6}><span className="table-muted">{t("Không có hồ sơ nào khớp bộ lọc.")}</span></td></tr>
            ) : (
              items.map((organization) => {
                const open = expanded === organization.id;
                return (
                  <Fragment key={organization.id}>
                    <tr>
                      <td>
                        <b>{organization.name}</b>
                        <span className="table-cell-note">{t(ORGANIZATION_TYPE_LABEL[organization.type])} · {organization.province}</span>
                      </td>
                      <td>
                        {organization.representative?.name ?? "—"}
                        <span className="table-cell-note">{organization.representativeTitle}</span>
                      </td>
                      <td>
                        {organization.registrationNumber}
                        <span className="table-cell-note">{organization.issuedBy}</span>
                      </td>
                      <td>
                        {new Date(organization.submittedAt).toLocaleDateString("vi-VN")}
                        <span className="table-cell-note">{waiting(organization.submittedAt, t)}</span>
                      </td>
                      <td>
                        <span className={`table-status ${STATUS_TONE[organization.status]}`}>{t(ORGANIZATION_STATUS_LABEL[organization.status].label)}</span>
                      </td>
                      <td>
                        <div className="admin-actions">
                          <button type="button" aria-expanded={open} onClick={() => setExpanded(open ? null : organization.id)}>
                            {open ? t("Thu gọn") : t("Xem hồ sơ")}
                          </button>
                          {ACTIONS[organization.status].map((decision) => (
                            <button
                              key={decision}
                              className={decision === "rejected" || decision === "suspended" ? "table-danger-action" : undefined}
                              type="button"
                              disabled={busy === organization.id}
                              onClick={() => void decide(organization, decision)}
                            >
                              {organization.status === "suspended" && decision === "verified" ? t("Mở lại") : t(ACTION_LABEL[decision])}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                    {open && (
                      <tr className="table-detail-row">
                        <td colSpan={6}>
                          <div className="org-review-detail">
                            <div>
                              <h3>{t("Sứ mệnh")}</h3>
                              <p>{organization.mission}</p>
                              <dl className="org-mine-facts">
                                <div><dt>Email</dt><dd>{organization.email}</dd></div>
                                <div><dt>{t("Điện thoại")}</dt><dd>{organization.phone}</dd></div>
                                <div><dt>{t("Địa chỉ")}</dt><dd>{organization.address}, {organization.province}</dd></div>
                                {organization.website && (
                                  <div><dt>Website</dt><dd><a href={organization.website} target="_blank" rel="noopener noreferrer nofollow">{organization.website}</a></dd></div>
                                )}
                                {organization.representative?.email && <div><dt>{t("Email người đại diện")}</dt><dd>{organization.representative.email}</dd></div>}
                                <div>
                                  <dt>{t("Tài khoản ngân hàng")}</dt>
                                  <dd>
                                    {organization.bankAccountNumber
                                      ? `${organization.bankName} · ${organization.bankAccountNumber} · ${organization.bankAccountName}`
                                      : t("Chưa khai báo")}
                                  </dd>
                                </div>
                                {organization.status === "verified" && (
                                  <div><dt>{t("Đã huy động")}</dt><dd>{formatVnd(organization.totalRaised ?? 0)} · {organization.campaignCount ?? 0} {t("chiến dịch")}</dd></div>
                                )}
                              </dl>
                              {organization.reviewNotes && <p className="own-reason"><b>{t("Ghi chú lần xét trước:")}</b> {organization.reviewNotes}</p>}
                            </div>
                            {organization.documentUrl && (
                              <a className="org-review-doc" href={resolveMediaUrl(organization.documentUrl)} target="_blank" rel="noopener noreferrer">
                                {/* eslint-disable-next-line @next/next/no-img-element -- ảnh giấy phép do người dùng tải lên */}
                                <img src={resolveMediaUrl(organization.documentUrl)} alt={t("Ảnh giấy phép của {name}", { name: organization.name })} />
                                <span>{t("Mở ảnh giấy phép")}</span>
                              </a>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <Pagination page={page} total={total} onChange={setPage} />
    </section>
  );
}
