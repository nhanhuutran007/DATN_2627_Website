"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { PAGE_SIZE, Pagination } from "@/components/ui/Pagination";
import { ApiError } from "@/lib/api";
import { fetchAuditLogs, type AuditLogEntry, type AuditLogQuery } from "@/lib/api/admin";
import { formatDateTime } from "@/lib/format";

import { auditFieldLabel, auditGuidance, auditValue, describeDevice, shortId } from "./auditDetail";
import {
  AUDIT_ACTION_LABEL,
  AUDIT_ENTITY_LABEL,
  AUDIT_GROUP_LABEL,
  auditGroup,
  type AuditGroup,
} from "./auditLabels";
import { sectionTabHref } from "./sections";
import { useT } from "@/lib/i18n/client";

type Filters = {
  group: AuditGroup | "";
  entity: string;
  from: string;
  to: string;
  hideSessions: boolean;
  actor: { id: string; label: string } | null;
  /** Lọc theo một đối tượng cụ thể (mở từ phần chi tiết). */
  target: { id: string; label: string } | null;
};

const DEFAULT_FILTERS: Filters = { group: "", entity: "", from: "", to: "", hideSessions: true, actor: null, target: null };

function toQuery(filters: Filters, page: number): AuditLogQuery {
  return {
    group: filters.group || undefined,
    entity: filters.entity || undefined,
    entityId: filters.target?.id,
    userId: filters.actor?.id,
    from: filters.from || undefined,
    to: filters.to || undefined,
    hideSessions: filters.hideSessions ? "true" : undefined,
    limit: PAGE_SIZE,
    offset: page * PAGE_SIZE,
  };
}

type DetailProps = {
  entry: AuditLogEntry;
  actorLabel: string;
  onShowUser?: (userId: string) => void;
  onFilterEntity: () => void;
};

/** Chi tiết một bản ghi: việc cần làm (nếu có), bối cảnh, rồi bảng thay đổi đã diễn giải. */
function AuditDetail({ entry, actorLabel, onShowUser, onFilterEntity }: DetailProps) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const guidance = auditGuidance(entry.action, entry.newValues);
  const before = entry.oldValues ?? {};
  const after = entry.newValues ?? {};
  const hasBefore = Object.keys(before).length > 0;
  const show = (field: string, value: unknown) => auditValue(field, value, entry.entity, t);
  const rows = [...new Set([...Object.keys(before), ...Object.keys(after)])].map((field) => {
    const oldText = show(field, before[field]);
    const newText = show(field, after[field]);
    return { field, oldText, newText, changed: hasBefore && oldText !== newText };
  });
  // Trường đổi lên đầu để admin thấy ngay điều gì đã thay đổi.
  rows.sort((a, b) => Number(b.changed) - Number(a.changed));
  const changedCount = rows.filter((row) => row.changed).length;
  const entityName = t(AUDIT_ENTITY_LABEL[entry.entity] ?? entry.entity);

  const copyId = () => {
    if (!entry.entityId) return;
    void navigator.clipboard?.writeText(entry.entityId).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="audit-changes">
      {guidance && (
        <div className={`audit-guide audit-guide-${guidance.tone}`} role="note">
          <Icon name={guidance.tone === "info" ? "lifebuoy" : "alert"} size={16} />
          <div>
            <b>{guidance.tone === "danger" ? t("Cần xử lý ngay") : guidance.tone === "warning" ? t("Cần chú ý") : t("Ý nghĩa")}</b>
            <p>{t(guidance.text)}</p>
            {guidance.link && (
              <Link className="audit-guide-link" href={sectionTabHref(guidance.link.section, guidance.link.tab ?? "")}>
                {t(guidance.link.label)} <Icon name="arrow-right" size={14} />
              </Link>
            )}
          </div>
        </div>
      )}

      <dl className="audit-meta">
        <div>
          <dt>{t("Hành động")}</dt>
          <dd>
            {t(AUDIT_ACTION_LABEL[entry.action] ?? entry.action)}
            <small className="mono"> {entry.action}</small>
          </dd>
        </div>
        <div>
          <dt>{t("Thời gian")}</dt>
          <dd>{formatDateTime(entry.createdAt)}</dd>
        </div>
        <div>
          <dt>{t("Người thực hiện")}</dt>
          <dd>
            {entry.userId ? actorLabel : t("Hệ thống (tự động)")}
            {entry.actor?.email && <small> · {entry.actor.email}</small>}
          </dd>
        </div>
        <div>
          <dt>{t("Đối tượng")}</dt>
          <dd>
            {entry.entityLabel ? <>{entry.entityLabel} <small>({entityName})</small></> : entityName}
            {entry.entityId && (
              <span className="audit-id">
                <code title={entry.entityId}>{entry.entityId}</code>
                <button type="button" onClick={copyId} title={t("Sao chép mã")} aria-label={t("Sao chép mã")}>
                  <Icon name={copied ? "check" : "copy"} size={13} />
                </button>
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>{t("Địa chỉ IP")}</dt>
          <dd className="mono">{entry.ipAddress ?? "—"}</dd>
        </div>
        <div>
          <dt>{t("Thiết bị")}</dt>
          <dd title={entry.userAgent ?? undefined}>{entry.userAgent ? describeDevice(entry.userAgent) : "—"}</dd>
        </div>
      </dl>

      <div className="audit-detail-actions">
        {entry.entityId && (
          <button className="link-inline" type="button" onClick={onFilterEntity}>
            {t("Xem toàn bộ lịch sử của đối tượng này")}
          </button>
        )}
        {entry.entity === "user" && entry.entityId && onShowUser && (
          <button className="link-inline" type="button" onClick={() => onShowUser(entry.entityId!)}>
            {t("Mở hồ sơ tài khoản")}
          </button>
        )}
        {entry.userId && onShowUser && entry.userId !== entry.entityId && (
          <button className="link-inline" type="button" onClick={() => onShowUser(entry.userId!)}>
            {t("Mở hồ sơ người thực hiện")}
          </button>
        )}
      </div>

      {rows.length > 0 && (
        <>
          <p className="audit-changes-title">
            {hasBefore
              ? changedCount > 0
                ? t("Đã thay đổi {n} trường", { n: changedCount })
                : t("Không có trường nào thay đổi giá trị")
              : t("Thông tin được ghi lại")}
          </p>
          <table>
            <thead>
              <tr>
                <th>{t("Trường")}</th>
                {hasBefore && <th>{t("Trước")}</th>}
                <th>{hasBefore ? t("Sau") : t("Giá trị")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ field, oldText, newText, changed }) => (
                <tr key={field} className={hasBefore && !changed ? "audit-same" : undefined}>
                  <td title={field}>{auditFieldLabel(field, t)}</td>
                  {hasBefore && <td className={changed ? "audit-old" : undefined}>{oldText}</td>}
                  <td className={changed ? "audit-new" : undefined}>
                    {newText}
                    {hasBefore && !changed && <small> {t("(không đổi)")}</small>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <details className="audit-raw">
            <summary>{t("Dữ liệu gốc (cho kỹ thuật)")}</summary>
            <pre>{JSON.stringify({ oldValues: entry.oldValues ?? null, newValues: entry.newValues ?? null, userAgent: entry.userAgent ?? null }, null, 2)}</pre>
          </details>
        </>
      )}
    </div>
  );
}

/** Nhật ký kiểm toán: lọc theo nhóm, đối tượng, người thực hiện, khoảng ngày; hiển thị tên thay cho mã. */
export function AuditLogViewer({ onShowUser }: { onShowUser?: (userId: string) => void }) {
  const t = useT();
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [items, setItems] = useState<AuditLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  // Gọi API rồi cập nhật state trong callback (không setState đồng bộ để dùng được trong effect lần đầu).
  const fetchPage = useCallback(
    (next: Filters, nextPage: number) =>
      fetchAuditLogs(toQuery(next, nextPage))
        .then((result) => {
          setItems(result.items);
          setTotal(result.total);
          setPage(nextPage);
          setExpanded(null);
          setError(null);
        })
        .catch((err: unknown) => setError(err instanceof ApiError ? err.message : t("Không tải được nhật ký kiểm toán")))
        .finally(() => setLoading(false)),
    [t],
  );

  useEffect(() => {
    void fetchPage(DEFAULT_FILTERS, 0);
  }, [fetchPage]);

  const load = (next: Filters, nextPage: number) => {
    setLoading(true);
    return fetchPage(next, nextPage);
  };

  const apply = (patch: Partial<Filters>) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    void load(next, 0);
  };

  const filtered =
    filters.group || filters.entity || filters.from || filters.to || filters.actor || filters.target || !filters.hideSessions;

  return (
    <section className="admin-card admin-table-card" id="nhat-ky-kiem-toan">
      <div className="card-heading">
        <div>
          <p className="eyebrow">{t("Truy vết thay đổi")}</p>
          <h2>{loading && items.length === 0 ? t("Nhật ký kiểm toán") : t("{v1} bản ghi", { v1: total.toLocaleString("vi-VN") })}</h2>
        </div>
      </div>

      <div className="admin-filter-bar">
        <select
          className="filter-button"
          aria-label={t("Lọc theo nhóm hành động")}
          value={filters.group}
          onChange={(event) => apply({ group: event.target.value as Filters["group"] })}
        >
          <option value="">{t("Mọi nhóm hành động")}</option>
          {(Object.keys(AUDIT_GROUP_LABEL) as AuditGroup[]).map((group) => (
            <option key={group} value={group}>{t(AUDIT_GROUP_LABEL[group])}</option>
          ))}
        </select>
        <select
          className="filter-button"
          aria-label={t("Lọc theo đối tượng")}
          value={filters.entity}
          onChange={(event) => apply({ entity: event.target.value, target: null })}
        >
          <option value="">{t("Mọi đối tượng")}</option>
          {Object.entries(AUDIT_ENTITY_LABEL).map(([value, label]) => (
            <option key={value} value={value}>{t(label)}</option>
          ))}
        </select>
        <div className="admin-filter-range recon-dates">
          <input className="filter-button" type="date" aria-label={t("Từ ngày")} value={filters.from} max={filters.to || undefined} onChange={(event) => apply({ from: event.target.value })} />
          <span aria-hidden="true">–</span>
          <input className="filter-button" type="date" aria-label={t("Đến ngày")} value={filters.to} min={filters.from || undefined} onChange={(event) => apply({ to: event.target.value })} />
        </div>
        <label className="audit-toggle">
          <input type="checkbox" checked={filters.hideSessions} onChange={(event) => apply({ hideSessions: event.target.checked })} />
          {t("Ẩn đăng nhập/đăng xuất")}
        </label>
        {filters.actor && (
          <span className="audit-chip">
            {t("Người thực hiện:")} <b>{t(filters.actor.label)}</b>
            <button type="button" aria-label={t("Bỏ lọc người thực hiện")} onClick={() => apply({ actor: null })}>{t("×")}</button>
          </span>
        )}
        {filters.target && (
          <span className="audit-chip">
            {t("Đối tượng:")} <b>{filters.target.label}</b>
            <button type="button" aria-label={t("Bỏ lọc đối tượng")} onClick={() => apply({ target: null })}>{t("×")}</button>
          </span>
        )}
        {filtered && (
          <button className="link-inline" type="button" onClick={() => apply(DEFAULT_FILTERS)}>{t("Xóa bộ lọc")}</button>
        )}
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}

      <div className="table-scroll">
        <table>
          <thead><tr><th>{t("Thời gian")}</th><th>{t("Hành động")}</th><th>{t("Đối tượng")}</th><th>{t("Người thực hiện")}</th><th>IP</th></tr></thead>
          <tbody>
            {items.map((entry) => {
              const group = auditGroup(entry.action);
              const needsAttention = auditGuidance(entry.action, entry.newValues)?.tone === "danger";
              const isOpen = expanded === entry.id;
              const actorLabel = entry.actor?.name ?? (entry.userId ? t("Tài khoản {v1}", { v1: shortId(entry.userId) }) : t("Hệ thống"));
              return (
                <Fragment key={entry.id}>
                  <tr
                    className={`audit-row${isOpen ? " is-open" : ""}`}
                    tabIndex={0}
                    aria-expanded={isOpen}
                    title={isOpen ? t("Thu gọn") : t("Bấm để xem chi tiết")}
                    onClick={(event) => {
                      // Bấm vào tên người/đối tượng (nút lọc) không mở/đóng dòng.
                      if ((event.target as HTMLElement).closest("button, a")) return;
                      setExpanded(isOpen ? null : entry.id);
                    }}
                    onKeyDown={(event) => {
                      if (event.target !== event.currentTarget) return;
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setExpanded(isOpen ? null : entry.id);
                      }
                    }}
                  >
                    <td className="audit-time">{formatDateTime(entry.createdAt)}</td>
                    <td>
                      <span className={`audit-action audit-${group ?? "other"}`} title={entry.action}>
                        {t(AUDIT_ACTION_LABEL[entry.action] ?? entry.action)}
                      </span>
                      {needsAttention && !isOpen && <span className="audit-flag" title={t("Cần chú ý")} aria-label={t("Cần chú ý")}>!</span>}
                    </td>
                    <td>
                      {entry.entityLabel && entry.entity === "user" && entry.entityId && onShowUser ? (
                        <button className="link-inline audit-entity-name" type="button" title={t("Xem thông tin tài khoản")} onClick={() => onShowUser(entry.entityId!)}>
                          {entry.entityLabel}
                        </button>
                      ) : entry.entityLabel ? (
                        <b className="audit-entity-name">{entry.entityLabel}</b>
                      ) : null}
                      <small className="audit-sub">
                        {t(AUDIT_ENTITY_LABEL[entry.entity] ?? entry.entity)}
                        {entry.entityId && <> · <span className="mono">{shortId(entry.entityId)}</span></>}
                      </small>
                    </td>
                    <td>
                      {entry.userId ? (
                        <button
                          className="link-inline audit-entity-name"
                          type="button"
                          title={t("Chỉ xem thao tác của người này")}
                          onClick={() => apply({ actor: { id: entry.userId!, label: actorLabel } })}
                        >
                          {actorLabel}
                        </button>
                      ) : (
                        <span className="table-muted">{t("Hệ thống")}</span>
                      )}
                      {entry.actor?.email && <small className="audit-sub">{entry.actor.email}</small>}
                    </td>
                    <td className="mono">{entry.ipAddress ?? "—"}</td>
                  </tr>
                  {isOpen && (
                    <tr className="table-detail-row">
                      <td colSpan={5}>
                        <AuditDetail
                          entry={entry}
                          actorLabel={actorLabel}
                          onShowUser={onShowUser}
                          onFilterEntity={() =>
                            apply({
                              entity: entry.entity,
                              target: { id: entry.entityId!, label: entry.entityLabel ?? `${t(AUDIT_ENTITY_LABEL[entry.entity] ?? entry.entity)} #${shortId(entry.entityId!)}` },
                            })
                          }
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {!loading && items.length === 0 && (
              <tr><td colSpan={5}><span className="table-muted">{t("Không có bản ghi nào khớp bộ lọc.")}</span></td></tr>
            )}
          </tbody>
        </table>
      </div>
      <Pagination page={page} total={total} onChange={(next) => void load(filters, next)} disabled={loading} />
      <p className="risk-footnote">
        <Icon name="shield" size={15} /> {t("Nhật ký chỉ ghi thêm, không thể sửa/xóa — dùng để truy vết duyệt hồ sơ, thanh toán, đăng nhập và hành động quản trị. Bấm tên người thực hiện để chỉ xem thao tác của người đó.")}
      </p>
    </section>
  );
}
