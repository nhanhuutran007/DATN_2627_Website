"use client";

import { useState } from "react";

import { ApiError, AuthUser, resendVerificationRequest } from "@/lib/api";
import { useT } from "@/lib/i18n/client";

/** Nhắc xác minh email khi tài khoản chưa xác minh; cho phép gửi lại email. */
export function EmailVerificationNotice({ user }: { user: AuthUser }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  if (user.emailVerified !== false) {
    return null;
  }

  const resend = async () => {
    setBusy(true);
    setResult(null);
    try {
      setResult({ tone: "ok", text: await resendVerificationRequest() });
    } catch (error) {
      setResult({
        tone: "error",
        text: error instanceof ApiError ? error.message : t("Không gửi được email, vui lòng thử lại sau."),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="form-notice verify-notice" role="status">
      <p>
        <b>{t("Xác minh email của bạn.")}</b> {t("Chúng tôi đã gửi liên kết xác minh tới")} <b>{user.email}</b>{t(". Không thấy email? Hãy kiểm tra thư mục spam hoặc")}{" "}
        <button className="link-inline" type="button" onClick={resend} disabled={busy}>
          {busy ? t("đang gửi…") : t("gửi lại")}
        </button>
        .
      </p>
      {result && <p className={result.tone === "ok" ? "" : "verify-notice-error"}>{t(result.text)}</p>}
    </div>
  );
}
