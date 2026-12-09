"use client";

import { useEffect, useState } from "react";

import { ApiError } from "@/lib/api";
import {
  fetchEmailSettings,
  updateEmailSettings,
  type EmailCategorySetting,
  type EmailSettings,
  type EmailSettingsPatch,
} from "@/lib/api/emailSettings";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { useAutoDismiss } from "@/lib/use-auto-dismiss";

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

function Switch({
  checked,
  disabled,
  labelId,
  descId,
  onChange,
}: {
  checked: boolean;
  disabled: boolean;
  labelId: string;
  descId?: string;
  onChange: () => void;
}) {
  const t = useT();
  return (
    <label className="account-switch">
      <input
        type="checkbox"
        role="switch"
        aria-labelledby={labelId}
        aria-describedby={descId}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
      />
      <span className="account-switch-track" aria-hidden="true" />
      <span className="sr-only">{checked ? t("Đang bật") : t("Đang tắt")}</span>
    </label>
  );
}

/**
 * Admin bật/tắt từng loại email hệ thống gửi người dùng, hoặc tắt tất cả — để không đốt hết hạn mức gửi
 * của nhà cung cấp (vd. Resend 100 thư/ngày) khi đang thử nghiệm. Thông báo trong web vẫn tạo như thường.
 */
export function EmailSettingsManager() {
  const t = useT();
  const [settings, setSettings] = useState<EmailSettings | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Chỉ báo khi lưu lỗi: công tắc đã tự cho thấy trạng thái mới nên không cần thông báo "đã bật/tắt".
  const [saveError, setSaveError] = useState("");
  useAutoDismiss(saveError, () => setSaveError(""));

  useEffect(() => {
    let active = true;
    fetchEmailSettings()
      .then((value) => active && setSettings(value))
      .catch((err: unknown) => active && setError(errorText(err, t("Không tải được cài đặt email."))));
    return () => {
      active = false;
    };
  }, [t]);

  const save = async (patch: EmailSettingsPatch) => {
    setBusy(true);
    setSaveError("");
    try {
      setSettings(await updateEmailSettings(patch));
    } catch (err) {
      setSaveError(errorText(err, t("Không lưu được cài đặt email.")));
    } finally {
      setBusy(false);
    }
  };

  const setAll = (value: boolean) => {
    if (!settings) return;
    void save({ categories: Object.fromEntries(settings.categories.map((c) => [c.key, value])) });
  };

  const setBulk = (value: boolean) => {
    if (!settings) return;
    void save({ categories: Object.fromEntries(settings.categories.filter((c) => c.bulk).map((c) => [c.key, value])) });
  };

  const toggle = (category: EmailCategorySetting) => {
    void save({ categories: { [category.key]: !category.enabled } });
  };

  if (error) {
    return (
      <section className="admin-card">
        <p className="form-error" role="alert">{error}</p>
      </section>
    );
  }
  if (!settings) {
    return (
      <section className="admin-card">
        <p className="hint">{t("Đang tải cài đặt email…")}</p>
      </section>
    );
  }

  const otpOff = !settings.enabled || settings.categories.some((c) => c.key === "step_up_code" && !c.enabled);

  return (
    <div className="email-settings">
      <section className="admin-card email-master" aria-labelledby="email-master-title">
        <div className="email-master-row">
          <div>
            <h2 id="email-master-title">{t("Gửi email cho người dùng")}</h2>
            <p className="email-category-desc" id="email-master-desc">{t("Email bị tắt không gửi đi; thông báo trong web vẫn hiện.")}</p>
          </div>
          <Switch
            checked={settings.enabled}
            disabled={busy}
            labelId="email-master-title"
            descId="email-master-desc"
            onChange={() => void save({ enabled: !settings.enabled })}
          />
        </div>
        <div
          className="email-master-actions"
          role="group"
          aria-label={t("Bật/tắt nhanh")}
          title={settings.updatedAt ? t("Cập nhật lần cuối {v1}", { v1: formatDateTime(settings.updatedAt) }) : undefined}
        >
          <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => setBulk(false)}>
            {t("Tắt email hàng loạt")}
          </button>
          <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => setAll(false)}>
            {t("Tắt tất cả loại")}
          </button>
          <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => setAll(true)}>
            {t("Bật tất cả loại")}
          </button>
        </div>
        {otpOff && (
          <p className="email-warning" role="note">{t("Mã OTP đang tắt — thao tác cần mã xác minh sẽ không nhận được email.")}</p>
        )}
        {saveError && (
          <p className="form-error" role="alert">{saveError}</p>
        )}
      </section>

      <section className={`admin-card email-groups${settings.enabled ? "" : " is-muted"}`} aria-label={t("Từng loại email")}>
        {settings.groups.map((group) => {
          const items = settings.categories.filter((c) => c.group === group.key);
          if (items.length === 0) return null;
          return (
            <div key={group.key} className="email-group">
              <h3 id={`email-group-${group.key}`}>{t(group.label)}</h3>
              <ul className="email-category-list" aria-labelledby={`email-group-${group.key}`}>
                {items.map((category) => (
                  // Mô tả chi tiết chỉ hiện khi rê chuột, để danh sách gọn.
                  <li key={category.key} className="email-category" title={t(category.description)}>
                    <p className="email-category-title" id={`email-cat-${category.key}`}>
                      {t(category.label)}
                      {category.bulk && <span className="stat-flag is-warn">{t("Hàng loạt")}</span>}
                    </p>
                    <Switch
                      checked={category.enabled}
                      disabled={busy}
                      labelId={`email-cat-${category.key}`}
                      onChange={() => toggle(category)}
                    />
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>
    </div>
  );
}
