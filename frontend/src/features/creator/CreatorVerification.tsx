"use client";

import { useEffect, useId, useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { ApiError, resendVerificationRequest } from "@/lib/api";
import { fetchCreatorVerification, verifyCreator, type CreatorRequirement, type CreatorVerification } from "@/lib/api/users";
import { formatDay } from "@/lib/format";
import { useT } from "@/lib/i18n/client";

/**
 * Xác minh người tạo dự án (như Kickstarter): không có vai trò "chủ dự án" chọn lúc đăng ký — ai cũng soạn nháp
 * được, nhưng phải xác minh một lần (email, họ tên pháp lý, số điện thoại, điều khoản) trước khi gửi duyệt.
 */

const PHONE_PATTERN = /^\+?[0-9 .-]{8,20}$/;

const REQUIREMENT_LABEL: Record<CreatorRequirement, string> = {
  email_verified: "Email đã xác minh",
  legal_name: "Họ tên pháp lý",
  phone: "Số điện thoại",
  terms: "Đồng ý điều khoản người tạo",
};

export function useCreatorVerification(enabled = true) {
  const [status, setStatus] = useState<CreatorVerification | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    fetchCreatorVerification()
      .then((value) => active && setStatus(value))
      .catch((err: unknown) => active && setError(err instanceof ApiError ? err.message : "Không tải được trạng thái xác minh."));
    return () => {
      active = false;
    };
  }, [enabled]);
  return { status, setStatus, error };
}

function validate(legalName: string, phone: string, accepted: boolean): string {
  const name = legalName.trim().replace(/\s+/g, " ");
  if (name.length < 4 || !name.includes(" ")) return "Nhập đầy đủ họ và tên như trên giấy tờ tùy thân.";
  if (name.length > 100) return "Họ tên pháp lý tối đa 100 ký tự.";
  if (!PHONE_PATTERN.test(phone.trim())) return "Số điện thoại chưa đúng định dạng (8–20 chữ số).";
  if (!accepted) return "Vui lòng đồng ý điều khoản dành cho người tạo dự án.";
  return "";
}

/** Form xác minh; dùng ở Cài đặt và ở bước "Kiểm tra" của trình tạo dự án. */
function CreatorVerificationForm({
  status,
  onVerified,
  onCancel,
}: {
  status: CreatorVerification;
  onVerified: (next: CreatorVerification) => void;
  onCancel?: () => void;
}) {
  const t = useT();
  const id = useId();
  const [legalName, setLegalName] = useState(status.legalName ?? "");
  const [phone, setPhone] = useState(status.phone ?? "");
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const resend = async () => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ tone: "ok", text: await resendVerificationRequest() });
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof ApiError ? err.message : t("Không gửi được email xác minh.") });
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (busy) return;
    const invalid = validate(legalName, phone, accepted);
    if (invalid) return setMessage({ tone: "error", text: t(invalid) });
    setBusy(true);
    setMessage(null);
    try {
      onVerified(await verifyCreator({ legalName: legalName.trim(), phone: phone.trim(), acceptTerms: true }));
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof ApiError ? err.message : t("Không xác minh được, vui lòng thử lại.") });
    } finally {
      setBusy(false);
    }
  };

  if (!status.emailVerified) {
    return (
      <div className="creator-verify-form">
        <p className="account-value">{t("Bước đầu tiên: xác minh email bằng đường link Góp Mầm đã gửi cho bạn.")}</p>
        <div className="account-edit-actions">
          <button className="account-pill" type="button" disabled={busy} onClick={() => void resend()}>
            {busy ? t("Đang gửi…") : t("Gửi lại email xác minh")}
          </button>
        </div>
        {message && (
          <p className={message.tone === "ok" ? "form-notice" : "form-error"} role={message.tone === "ok" ? "status" : "alert"}>
            {message.text}
          </p>
        )}
      </div>
    );
  }

  // <div role="form"> thay cho <form> lồng: ở trình tạo dự án khung này nằm trong form lớn của wizard,
  // nên Enter trong ô nhập được chặn để không gửi duyệt cả hồ sơ.
  return (
    <div
      className="creator-verify-form"
      role="form"
      aria-label={t("Xác minh người tạo dự án")}
      onKeyDown={(event) => {
        if (event.key === "Enter" && (event.target as HTMLElement).tagName === "INPUT") {
          event.preventDefault();
          void submit();
        }
      }}
    >
      <label className="field" htmlFor={`${id}-name`}>
        <span>{t("Họ tên pháp lý")}</span>
        <input
          id={`${id}-name`}
          value={legalName}
          maxLength={100}
          autoComplete="name"
          onChange={(event) => setLegalName(event.target.value)}
          placeholder={t("Như trên CCCD/hộ chiếu")}
        />
      </label>
      <label className="field" htmlFor={`${id}-phone`}>
        <span>{t("Số điện thoại")}</span>
        <input
          id={`${id}-phone`}
          value={phone}
          inputMode="tel"
          autoComplete="tel"
          onChange={(event) => setPhone(event.target.value)}
          placeholder="0901 234 567"
        />
      </label>
      <label className="check-row">
        <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
        <span>
          {t("Tôi đồng ý điều khoản dành cho người tạo dự án: thông tin khai là thật, tiền gây quỹ dùng đúng mục đích đã nêu, báo cáo tiến độ và chi tiêu kèm chứng từ, hoàn trả theo chính sách khi dự án không thực hiện được.")}
        </span>
      </label>
      <small className="account-hint">{t("Họ tên pháp lý và số điện thoại chỉ bạn và quản trị viên xem được. Sau khi xác minh, họ tên pháp lý không tự đổi được.")}</small>
      <div className="account-edit-actions">
        {onCancel && (
          <button className="account-pill" type="button" disabled={busy} onClick={onCancel}>{t("Hủy")}</button>
        )}
        <button
          className="account-pill account-pill-solid"
          type="button"
          disabled={busy}
          onClick={() => void submit()}
        >
          {busy ? t("Đang xác minh…") : t("Xác minh")}
        </button>
      </div>
      {message && (
        <p className={message.tone === "ok" ? "form-notice" : "form-error"} role={message.tone === "ok" ? "status" : "alert"}>
          {message.text}
        </p>
      )}
    </div>
  );
}

function activityText(status: CreatorVerification, t: ReturnType<typeof useT>): string {
  const { launchedCampaigns, backedCampaigns } = status.activity;
  return t("Đã phát hành {launched} dự án · Đã ủng hộ {backed} dự án", { launched: launchedCampaigns, backed: backedCampaigns });
}

/** Dòng "Người tạo dự án" ở Cài đặt › Tài khoản (thay cho dòng "Vai trò" cũ). */
export function CreatorVerificationSettings() {
  const t = useT();
  const { status, setStatus, error } = useCreatorVerification();
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");

  return (
    <section className="account-row" id="nguoi-tao" aria-labelledby="account-creator-label">
      <div className="account-row-main">
        <h2 id="account-creator-label" className="account-label">{t("Người tạo dự án")}</h2>
        {!status ? (
          <p className={error ? "form-error" : "account-value is-empty"}>{error ? t(error) : t("Đang tải…")}</p>
        ) : status.verified ? (
          <>
            <p className="account-value">
              <span className="tag tag-green">{t("Đã xác minh")}</span> {status.legalName}
            </p>
            <small className="account-hint">
              {status.verifiedAt && <>{t("Xác minh ngày {date}.", { date: formatDay(status.verifiedAt) })} </>}
              {activityText(status, t)}
            </small>
          </>
        ) : editing ? (
          <CreatorVerificationForm
            status={status}
            onCancel={() => setEditing(false)}
            onVerified={(next) => {
              setStatus(next);
              setEditing(false);
              setNotice(t("Đã xác minh. Bạn có thể gửi duyệt dự án."));
            }}
          />
        ) : (
          <>
            <p className="account-value is-empty">{t("Chưa xác minh. Bạn vẫn ủng hộ và soạn dự án bình thường; cần xác minh trước khi gửi duyệt dự án.")}</p>
            <small className="account-hint">{activityText(status, t)}</small>
          </>
        )}
        {notice && <p className="form-notice" role="status">{notice}</p>}
      </div>
      {status && !status.verified && !editing && (
        <div className="account-edit-actions">
          <button className="account-pill" type="button" onClick={() => setEditing(true)}>{t("Xác minh")}</button>
        </div>
      )}
    </section>
  );
}

/** Khung ở bước "Kiểm tra" của trình tạo dự án: đã xác minh thì một dòng, chưa thì hiện danh sách + form. */
export function CreatorVerificationCard({
  status,
  error,
  onVerified,
  highlight,
}: {
  status: CreatorVerification | null;
  error: string;
  onVerified: (next: CreatorVerification) => void;
  highlight?: boolean;
}) {
  const t = useT();
  if (!status) {
    return error ? <p className="form-error" role="alert">{t(error)}</p> : null;
  }
  if (status.verified) {
    return (
      <p className="creator-verify-done">
        <Icon name="check" size={15} /> {t("Người tạo đã xác minh:")} <b>{status.legalName}</b>
      </p>
    );
  }
  return (
    <div className={`checklist-box creator-verify-card${highlight ? " is-invalid" : ""}`} id="xac-minh-nguoi-tao">
      <h3>{t("Xác minh người tạo dự án")}</h3>
      <p className="hint">{t("Làm một lần cho mọi dự án sau này. Hồ sơ chỉ gửi duyệt được khi bạn đã xác minh.")}</p>
      <ul>
        {(Object.keys(REQUIREMENT_LABEL) as CreatorRequirement[]).map((key) => {
          const ok = !status.missing.includes(key);
          return (
            <li className={ok ? "is-ok" : "is-missing"} key={key}>
              <Icon name={ok ? "check" : "alert"} size={15} />
              <span>{t(REQUIREMENT_LABEL[key])}</span>
            </li>
          );
        })}
      </ul>
      <CreatorVerificationForm status={status} onVerified={onVerified} />
    </div>
  );
}
