"use client";

import { useEffect, useState } from "react";

import { useDialog } from "@/components/ui/DialogProvider";
import { Pagination } from "@/components/ui/Pagination";
import { RISK_LEVEL_LABEL } from "@/features/admin/labels";
import { ApiError } from "@/lib/api";
import {
  blockNetworkAlert,
  closeNetworkAlert,
  fetchNetworkAlerts,
  fetchNetworkBlocks,
  liftNetworkBlock,
  type NetworkAlert,
  type NetworkAlertKind,
  type NetworkAlertList,
  type NetworkAlertStatus,
  type NetworkBlock,
} from "@/lib/api/networkSecurity";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import type { Translator } from "@/lib/i18n/translate";
import { useAutoDismiss } from "@/lib/use-auto-dismiss";

const PAGE_SIZE = 10;
const MIN_REASON = 5;

const KIND_LABEL: Record<NetworkAlertKind, string> = {
  port_scan: "Quét cổng",
  lateral: "Kết nối trái phép trong mạng nội bộ",
  password_guessing: "Dò mật khẩu",
  web_attack: "Tấn công web",
  flood: "Gửi yêu cầu dồn dập",
};

const STATUS_LABEL: Record<NetworkAlertStatus, string> = {
  open: "Chưa xử lý",
  resolved: "Đã xử lý",
  dismissed: "Đã bỏ qua",
};

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

/** Một câu tóm tắt bằng chứng của cảnh báo. */
function evidenceText(alert: NetworkAlert, t: Translator): string {
  const { events, ports = [], targets = [], accounts = 0, paths = [] } = alert.evidence;
  switch (alert.kind) {
    case "port_scan":
      return t("Thử {n} cổng, đều bị chặn: {ports}", { n: ports.length, ports: ports.slice(0, 12).join(", ") });
    case "lateral":
      return t("Thử kết nối tới {targets}, đều bị chặn", { targets: targets.slice(0, 6).join(", ") });
    case "password_guessing":
      if (accounts === 0) return t("{n} lần đăng nhập sai bằng các email không có tài khoản", { n: events });
      return t("{n} lần đăng nhập sai, nhắm vào {accounts} tài khoản có thật", { n: events, accounts });
    case "web_attack":
      return t("{n} yêu cầu tấn công bị tường lửa chặn, vào {paths}", { n: events, paths: paths.slice(0, 3).join(", ") });
    case "flood":
      return t("{n} yêu cầu bị chặn vì vượt giới hạn tần suất", { n: events });
  }
}

/** Nhật ký làm căn cứ và ngưỡng báo (khớp THRESHOLDS ở backend network-security/detection.ts). */
const KIND_BASIS: Record<NetworkAlertKind, { source: string; rule: string }> = {
  port_scan: { source: "VPC Flow Logs (kết nối bị từ chối)", rule: "Một IP ngoài thử từ 15 cổng trong 15 phút" },
  lateral: {
    source: "VPC Flow Logs (kết nối bị từ chối)",
    rule: "Một máy nội bộ thử từ 2 đích bị cấm, hoặc từ 5 gói SYN, trong 15 phút",
  },
  password_guessing: {
    source: "Nhật ký đăng nhập",
    rule: "Từ 10 lần sai trong 15 phút; mức Cao khi từ 15 lần trên ít nhất 5 tài khoản",
  },
  web_attack: { source: "Nhật ký tường lửa AWS WAF", rule: "Từ 5 yêu cầu bị chặn trong 15 phút; mức Cao khi từ 20" },
  flood: {
    source: "Nhật ký tường lửa AWS WAF",
    rule: "Vượt giới hạn yêu cầu mỗi phút; mức Cao khi từ 500 yêu cầu bị chặn",
  },
};

/** Bằng chứng đầy đủ của cảnh báo, để đối chiếu lại với nhật ký gốc. */
function EvidenceDetails({ alert, t }: { alert: NetworkAlert; t: Translator }) {
  const { events, ports = [], targets = [], accounts, rules = [], paths = [] } = alert.evidence;
  const basis = KIND_BASIS[alert.kind];
  const rows: Array<[string, string]> = [
    [t("Nguồn nhật ký"), t(basis.source)],
    [t("Điều kiện báo"), t(basis.rule)],
    [t("Số sự kiện"), events.toLocaleString("vi-VN")],
  ];
  if (accounts !== undefined) rows.push([t("Tài khoản có thật bị thử"), String(accounts)]);
  if (rules.length) rows.push([t("Luật đã chặn"), rules.join(", ")]);
  if (paths.length) rows.push([t("Đường dẫn bị nhắm tới"), paths.join(", ")]);
  if (ports.length) rows.push([t("Cổng đã thử"), ports.join(", ")]);
  if (targets.length) rows.push([t("Đích đã thử"), targets.join(", ")]);
  rows.push([t("Mã cảnh báo"), alert.id]);
  return (
    <details className="net-evidence">
      <summary>{t("Minh chứng")}</summary>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function networkText(alert: NetworkAlert, t: Translator): string {
  if (!alert.network) return "";
  const { country, org, kind } = alert.network;
  return [country, org, kind === "hosting" ? t("trung tâm dữ liệu") : null].filter(Boolean).join(" · ");
}

/**
 * Cảnh báo tấn công mạng và danh sách IP đang bị chặn ở tường lửa. Hệ thống chỉ phát hiện; chặn luôn do admin
 * quyết định, có thời hạn và cần OTP.
 */
export function NetworkSecurityPanel({ onChanged }: { onChanged: () => void }) {
  const t = useT();
  const dialog = useDialog();
  const [status, setStatus] = useState<NetworkAlertStatus | "">("open");
  const [page, setPage] = useState(0);
  const [list, setList] = useState<NetworkAlertList | null>(null);
  const [blocks, setBlocks] = useState<NetworkBlock[]>([]);
  const [requestKey, setRequestKey] = useState(0);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  useAutoDismiss(notice, () => setNotice(null));

  useEffect(() => {
    let active = true;
    Promise.all([fetchNetworkAlerts({ status, offset: page * PAGE_SIZE, limit: PAGE_SIZE }), fetchNetworkBlocks()])
      .then(([alerts, current]) => {
        if (!active) return;
        setList(alerts);
        setBlocks(current);
      })
      .catch((err: unknown) => {
        if (active) setNotice({ tone: "error", text: errorText(err, t("Không tải được cảnh báo an ninh mạng.")) });
      });
    return () => {
      active = false;
    };
  }, [status, page, requestKey, t]);

  const run = async (id: string, action: () => Promise<unknown>, done: string) => {
    setBusy(id);
    setNotice(null);
    try {
      await action();
      setNotice({ tone: "ok", text: done });
      setRequestKey((key) => key + 1);
      onChanged();
    } catch (err) {
      setNotice({ tone: "error", text: errorText(err, t("Không thực hiện được thao tác.")) });
    } finally {
      setBusy("");
    }
  };

  const block = async (alert: NetworkAlert) => {
    const result = await dialog.prompt({
      title: t("Chặn {ip}", { ip: alert.sourceIp }),
      message:
        alert.knownAccounts > 0
          ? t("{n} tài khoản đã đăng nhập từ IP này trong 30 ngày qua và cũng sẽ bị chặn.", { n: alert.knownAccounts })
          : t("Mọi truy cập từ IP này sẽ bị chặn cho tới khi hết hạn."),
      select: {
        label: t("Thời hạn"),
        required: true,
        options: [
          { value: "1", label: t("1 giờ") },
          { value: "24", label: t("24 giờ") },
          { value: "168", label: t("7 ngày") },
        ],
      },
      label: t("Lý do (lưu nhật ký thao tác)"),
      minLength: MIN_REASON,
      maxLength: 500,
      confirmLabel: t("Chặn IP"),
      tone: "danger",
    });
    if (!result) return;
    await run(
      alert.id,
      () => blockNetworkAlert(alert.id, Number(result.choice), result.value.trim()),
      t("Đã chặn {ip}.", { ip: alert.sourceIp }),
    );
  };

  const lift = async (item: NetworkBlock) => {
    const ok = await dialog.confirm({ title: t("Gỡ chặn {ip}?", { ip: item.cidr }), confirmLabel: t("Gỡ chặn") });
    if (ok) await run(item.id, () => liftNetworkBlock(item.id), t("Đã gỡ chặn {ip}.", { ip: item.cidr }));
  };

  return (
    <>
      {notice && (
        <p className={notice.tone === "ok" ? "admin-notice" : "form-error"} role={notice.tone === "ok" ? "status" : "alert"}>
          {notice.text}
        </p>
      )}
      <section className="admin-card risk-card" id="an-ninh-mang">
        <div className="card-heading">
          <div>
            <p className="eyebrow">{t("An ninh mạng")}</p>
            <h2>{t("Cảnh báo tấn công")}</h2>
          </div>
          <select
            className="filter-button"
            aria-label={t("Lọc theo trạng thái cảnh báo")}
            value={status}
            onChange={(event) => {
              setPage(0);
              setStatus(event.target.value as NetworkAlertStatus | "");
            }}
          >
            <option value="open">{t(STATUS_LABEL.open)}</option>
            <option value="resolved">{t(STATUS_LABEL.resolved)}</option>
            <option value="dismissed">{t(STATUS_LABEL.dismissed)}</option>
            <option value="">{t("Tất cả trạng thái")}</option>
          </select>
        </div>
        {list && !list.enforced && (
          <p className="email-warning" role="note">
            {t("Máy này không có tường lửa AWS: chỉ phát hiện dò mật khẩu, và lệnh chặn chỉ được ghi lại.")}
          </p>
        )}
        {list === null ? (
          <p className="table-muted">{t("Đang tải…")}</p>
        ) : list.items.length === 0 ? (
          <p className="table-muted">{t("Không có cảnh báo nào.")}</p>
        ) : (
          <div className="risk-list">
            {list.items.map((alert) => (
              <article key={alert.id}>
                <span className={`risk-level ${alert.level}`}>{t(RISK_LEVEL_LABEL[alert.level])}</span>
                <div>
                  <h3>{t(KIND_LABEL[alert.kind])}</h3>
                  <p>
                    <b>{alert.sourceIp}</b>
                    {alert.network && ` · ${networkText(alert, t)}`}
                  </p>
                  <p title={alert.evidence.rules?.join(", ")}>{evidenceText(alert, t)}</p>
                  <small>
                    {formatDateTime(alert.firstSeenAt)} – {formatDateTime(alert.lastSeenAt)}
                    {alert.knownAccounts > 0 && ` · ${t("{n} tài khoản dùng IP này", { n: alert.knownAccounts })}`}
                    {alert.resolutionNote && ` · ${alert.resolutionNote}`}
                  </small>
                  <EvidenceDetails alert={alert} t={t} />
                </div>
                <div>
                  {alert.status === "open" ? (
                    <div className="risk-actions">
                      {alert.blockable && !alert.blockedUntil && (
                        <button className="resolve" type="button" disabled={busy === alert.id} onClick={() => void block(alert)}>
                          {t("Chặn IP")}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy === alert.id}
                        onClick={() => void run(alert.id, () => closeNetworkAlert(alert.id, "resolved"), t("Đã đóng cảnh báo."))}
                      >
                        {t("Đã xử lý")}
                      </button>
                      <button
                        type="button"
                        title={t("Không báo lại nguồn này trong 24 giờ")}
                        disabled={busy === alert.id}
                        onClick={() => void run(alert.id, () => closeNetworkAlert(alert.id, "dismissed"), t("Đã bỏ qua cảnh báo."))}
                      >
                        {t("Bỏ qua")}
                      </button>
                    </div>
                  ) : (
                    <span>{t(STATUS_LABEL[alert.status])}</span>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
        <Pagination page={page} total={list?.total ?? 0} pageSize={PAGE_SIZE} onChange={setPage} />
      </section>

      {blocks.length > 0 && (
        <section className="admin-card admin-table-card" id="ip-dang-chan">
          <div className="card-heading">
            <h2>{t("IP đang bị chặn")}</h2>
          </div>
          <table>
            <thead>
              <tr>
                <th>{t("Địa chỉ")}</th>
                <th>{t("Lý do")}</th>
                <th>{t("Người chặn")}</th>
                <th>{t("Hết hạn")}</th>
                <th>{t("Thao tác")}</th>
              </tr>
            </thead>
            <tbody>
              {blocks.map((item) => (
                <tr key={item.id}>
                  <td><b>{item.cidr}</b></td>
                  <td>{item.reason}</td>
                  <td>{item.createdByName ?? "—"}</td>
                  <td>{formatDateTime(item.expiresAt)}</td>
                  <td>
                    <button type="button" disabled={busy === item.id} onClick={() => void lift(item)}>{t("Gỡ chặn")}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
