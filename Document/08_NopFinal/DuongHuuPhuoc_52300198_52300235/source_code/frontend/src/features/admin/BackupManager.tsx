"use client";

import { useCallback, useEffect, useState, type DragEvent, type FormEvent } from "react";

import { Icon } from "@/components/ui/Icon";
import { ApiError } from "@/lib/api";
import { downloadBackup, fetchBackupStatus, restoreBackup, type BackupStatus, type RestoreBackupResult } from "@/lib/api/admin";
import { useT } from "@/lib/i18n/client";
import type { Translator } from "@/lib/i18n/translate";
import { useAutoDismiss } from "@/lib/use-auto-dismiss";

/** Phải khớp `RESTORE_CONFIRMATION` ở backend. */
const RESTORE_CONFIRMATION = "KHÔI PHỤC";
/** Quá số ngày này chưa sao lưu thì nhắc. */
const STALE_DAYS = 7;

type BackupPreview = {
  createdAt: string;
  schemaVersion: string | null;
  tables: Array<{ name: string; rows: number }>;
  rows: number;
};

const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);
const dateTime = (value: string) => new Date(value).toLocaleString("vi-VN");

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} MB`;
}

/** Đọc file sao lưu ngay trên trình duyệt để admin xem trước nội dung trước khi ghi đè. */
async function readPreview(file: File, t: Translator): Promise<BackupPreview> {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const gzipped = head[0] === 0x1f && head[1] === 0x8b;
  const text = gzipped
    ? await new Response(file.stream().pipeThrough(new DecompressionStream("gzip"))).text()
    : await file.text();
  const data = JSON.parse(text) as { format?: string; createdAt?: string; schemaVersion?: string | null; tables?: Record<string, unknown[]> };
  if (data.format !== "gopmam-backup" || !data.tables || typeof data.tables !== "object") {
    throw new Error(t("Đây không phải file sao lưu của hệ thống."));
  }
  const tables = Object.entries(data.tables)
    .map(([name, rows]) => ({ name, rows: Array.isArray(rows) ? rows.length : 0 }))
    .sort((a, b) => b.rows - a.rows || a.name.localeCompare(b.name));
  return {
    createdAt: data.createdAt ?? "",
    schemaVersion: data.schemaVersion ?? null,
    tables,
    rows: tables.reduce((sum, table) => sum + table.rows, 0),
  };
}

/** Sao lưu toàn bộ dữ liệu ra file và khôi phục (ghi đè) từ file sao lưu. */
export function BackupManager() {
  const t = useT();
  const [status, setStatus] = useState<BackupStatus | null>(null);
  /** Thời điểm tải trạng thái, dùng tính số ngày chưa sao lưu (không gọi Date.now() khi render). */
  const [checkedAt, setCheckedAt] = useState(0);
  const [busy, setBusy] = useState<"export" | "restore" | null>(null);
  const [exportNotice, setExportNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  useAutoDismiss(exportNotice, () => setExportNotice(null));
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  useAutoDismiss(previewError, () => setPreviewError(null));
  const [backupFirst, setBackupFirst] = useState(true);
  const [confirm, setConfirm] = useState("");
  const [restoreError, setRestoreError] = useState<string | null>(null);
  useAutoDismiss(restoreError, () => setRestoreError(null));
  const [restored, setRestored] = useState<RestoreBackupResult | null>(null);

  const loadStatus = useCallback(() => {
    fetchBackupStatus()
      .then((result) => {
        setStatus(result);
        setCheckedAt(Date.now());
      })
      .catch(() => setStatus(null));
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const last = status?.lastBackup ?? null;
  const daysSinceLast = last ? Math.floor((checkedAt - new Date(last.createdAt).getTime()) / 86_400_000) : null;
  const stale = status !== null && (daysSinceLast === null || daysSinceLast >= STALE_DAYS);
  // Chỉ chặn khi biết chắc cả hai phiên bản; thiếu thông tin thì để backend kiểm tra.
  const schemaMismatch = Boolean(preview && status?.schemaVersion && preview.schemaVersion !== status.schemaVersion);

  const exportNow = async () => {
    setBusy("export");
    setExportNotice(null);
    try {
      await downloadBackup();
      setExportNotice({ tone: "ok", text: t("Đã tạo và tải bản sao lưu về máy.") });
      loadStatus();
    } catch (err) {
      setExportNotice({ tone: "error", text: errorText(err, t("Không tạo được bản sao lưu.")) });
    } finally {
      setBusy(null);
    }
  };

  const chooseFile = async (chosen: File | null) => {
    setFile(chosen);
    setPreview(null);
    setPreviewError(null);
    setRestoreError(null);
    setRestored(null);
    setConfirm("");
    if (!chosen) return;
    if (status && chosen.size > status.maxBytes) {
      setPreviewError(t("File quá lớn ({v1}); tối đa {v2}.", { v1: fileSize(chosen.size), v2: fileSize(status.maxBytes) }));
      return;
    }
    try {
      setPreview(await readPreview(chosen, t));
    } catch (err) {
      setPreviewError(err instanceof SyntaxError ? t("File sao lưu không phải JSON hợp lệ.") : err instanceof Error ? err.message : t("Không đọc được file."));
    }
  };

  const drop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDragging(false);
    if (busy === null) void chooseFile(event.dataTransfer.files?.[0] ?? null);
  };

  const restore = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file || schemaMismatch || confirm.trim() !== RESTORE_CONFIRMATION) return;
    setBusy("restore");
    setRestoreError(null);
    try {
      if (backupFirst) await downloadBackup();
      setRestored(await restoreBackup(file, confirm.trim()));
      setFile(null);
      setPreview(null);
      setConfirm("");
    } catch (err) {
      setRestoreError(errorText(err, t("Khôi phục thất bại, dữ liệu hiện tại được giữ nguyên.")));
    } finally {
      setBusy(null);
      loadStatus();
    }
  };

  return (
    <section className="admin-card admin-table-card" id="sao-luu">
      <div className="card-heading">
        <div>
          <p className="eyebrow">{t("Hệ thống")}</p>
          <h2>
            {status === null
              ? t("Sao lưu & khôi phục dữ liệu")
              : last
                ? t("Sao lưu gần nhất: {v1}", { v1: dateTime(last.createdAt) })
                : t("Chưa có bản sao lưu nào")}
          </h2>
          {last && (
            <p className="backup-last">
              {last.by && <>{t("bởi")} {last.by}</>}
              {last.rows !== null && <> · {last.rows.toLocaleString("vi-VN")} {t("dòng")}</>}
              {last.bytes !== null && <> · {fileSize(last.bytes)}</>}
            </p>
          )}
        </div>
      </div>

      {stale && (
        <p className="backup-stale" role="status">
          <Icon name="shield" size={15} />
          {last
            ? t("Đã {daysSinceLast} ngày chưa sao lưu. Nên tạo bản sao lưu mới.", { daysSinceLast: daysSinceLast ?? 0 })
            : t("Hệ thống chưa từng được sao lưu. Nên tạo bản sao lưu đầu tiên.")}
        </p>
      )}

      <div className="export-grid">
        <article>
          <h3>{t("Tạo bản sao lưu")}</h3>
          <p>
            {t("Tải về toàn bộ dữ liệu hiện tại (tài khoản, chiến dịch, giao dịch, bình luận, nhật ký…) dưới dạng một file")}
            <code> .json.gz</code>{t(". Ảnh tải lên không nằm trong file, chỉ có đường dẫn tới ảnh. Cần nhập mã xác minh gửi qua email.")}
          </p>
          <button className="button button-primary button-sm backup-export" type="button" disabled={busy !== null} onClick={exportNow}>
            {busy === "export" ? t("Đang sao lưu…") : t("Tải bản sao lưu")}
          </button>
          {exportNotice && (
            <p className={exportNotice.tone === "ok" ? "admin-notice" : "form-error"} role="status">{t(exportNotice.text)}</p>
          )}
        </article>

        <article className="backup-restore-card">
          <h3>{t("Khôi phục từ bản sao lưu")}</h3>
          <p>
            <b>{t("Ghi đè toàn bộ dữ liệu hiện tại")}</b> {t("bằng dữ liệu trong file. Dữ liệu phát sinh sau thời điểm sao lưu sẽ mất. Nếu có lỗi giữa chừng, hệ thống giữ nguyên dữ liệu cũ. Cần nhập mã xác minh gửi qua email.")}
          </p>
          <label
            className={`backup-drop${dragging ? " is-dragging" : ""}${busy !== null ? " is-disabled" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={drop}
          >
            <input
              className="sr-only"
              type="file"
              accept=".gz,.json,application/gzip,application/json"
              disabled={busy !== null}
              onChange={(event) => void chooseFile(event.target.files?.[0] ?? null)}
            />
            <Icon name="database" size={20} />
            {file ? (
              <span><b>{file.name}</b><small>{fileSize(file.size)} {t("· bấm để chọn file khác")}</small></span>
            ) : (
              <span>
                <b>{t("Kéo thả file sao lưu vào đây hoặc bấm để chọn")}</b>
                <small>{t(".json.gz hoặc .json")}{status ? t(" · tối đa {v1}", { v1: fileSize(status.maxBytes) }) : ""}</small>
              </span>
            )}
          </label>
          {previewError && <p className="form-error" role="alert">{previewError}</p>}
        </article>
      </div>

      {restored && (
        <div className="admin-notice backup-done" role="status">
          <span>
            {t("Đã khôi phục")} {restored.rows.toLocaleString("vi-VN")} {t("dòng trong")} {restored.tables} {t("bảng từ bản sao lưu lúc")} {dateTime(restored.createdAt)}{t(". Phiên đăng nhập có thể không còn hợp lệ nếu tài khoản của bạn khác trong bản sao lưu.")}
          </span>
          <button className="button button-outline button-sm" type="button" onClick={() => window.location.reload()}>{t("Tải lại trang")}</button>
        </div>
      )}

      {preview && file && (
        <form className="backup-restore" onSubmit={restore}>
          <h3>{t("Nội dung file")} {file.name}</h3>
          <dl className="review-facts">
            <div><dt>{t("Sao lưu lúc")}</dt><dd>{preview.createdAt ? dateTime(preview.createdAt) : "—"}</dd></div>
            <div><dt>{t("Tổng số dòng")}</dt><dd>{preview.rows.toLocaleString("vi-VN")}<small>{preview.tables.length} {t("bảng")}</small></dd></div>
            <div><dt>{t("Phiên bản cấu trúc")}</dt><dd className="backup-schema">{preview.schemaVersion ?? "—"}</dd></div>
          </dl>
          {schemaMismatch && (
            <p className="form-error" role="alert">
              {t("File thuộc cấu trúc CSDL khác (")}{preview.schemaVersion ?? t("không rõ")}{t(", hiện tại")} {status?.schemaVersion}{t(") nên không thể khôi phục. Hãy dùng bản sao lưu tạo từ phiên bản hệ thống hiện tại.")}
            </p>
          )}
          <ul className="backup-tables">
            {preview.tables.map((table) => (
              <li key={table.name}><code>{table.name}</code><span>{table.rows.toLocaleString("vi-VN")}</span></li>
            ))}
          </ul>

          {!schemaMismatch && (
            <>
              <label className="backup-check">
                <input type="checkbox" checked={backupFirst} onChange={(event) => setBackupFirst(event.target.checked)} />
                {t("Tải bản sao lưu dữ liệu hiện tại về máy trước khi khôi phục (khuyên dùng)")}
              </label>
              <label className="field">
                <span>{t("Gõ")} <b>{t(RESTORE_CONFIRMATION)}</b> {t("để xác nhận ghi đè toàn bộ dữ liệu")}</span>
                <input value={confirm} autoComplete="off" disabled={busy !== null} onChange={(event) => setConfirm(event.target.value)} />
              </label>
              {restoreError && <p className="form-error" role="alert">{restoreError}</p>}
              <button
                className="button button-primary backup-danger"
                type="submit"
                disabled={busy !== null || confirm.trim() !== RESTORE_CONFIRMATION}
              >
                {busy === "restore" ? t("Đang khôi phục…") : t("Khôi phục dữ liệu")}
              </button>
            </>
          )}
        </form>
      )}

      <p className="risk-footnote">
        <Icon name="shield" size={15} /> {t("File sao lưu có dữ liệu cá nhân — chỉ lưu ở nơi an toàn.")}
      </p>
    </section>
  );
}
