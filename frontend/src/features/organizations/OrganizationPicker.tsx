"use client";

import { useEffect, useState } from "react";

import { Icon } from "@/components/ui/Icon";
import {
  ORGANIZATION_TYPE_LABEL,
  fetchOrganizations,
  toPicked,
  type Organization,
  type PickedOrganization,
} from "@/lib/api/organizations";
import { OrganizationLogo } from "./OrganizationLogo";
import { useT } from "@/lib/i18n/client";

type OrganizationPickerProps = {
  value: PickedOrganization | null;
  onChange: (organization: PickedOrganization | null) => void;
  disabled?: boolean;
};

const SEARCH_DELAY_MS = 300;

/** Tìm và chọn một tổ chức đã xác minh (danh bạ công khai chỉ trả tổ chức verified). */
export function OrganizationPicker({ value, onChange, disabled = false }: OrganizationPickerProps) {
  const t = useT();
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Organization[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (value) return;
    let active = true;
    const timer = window.setTimeout(() => {
      fetchOrganizations({ q: q.trim() || undefined, limit: 6 })
        .then((result) => {
          if (!active) return;
          setItems(result.items);
          setFailed(false);
        })
        .catch(() => {
          if (active) setFailed(true);
        });
    }, SEARCH_DELAY_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [q, value]);

  if (value) {
    return (
      <div className="org-picked">
        <OrganizationLogo organization={value} size="sm" />
        <span>
          <b>{value.name}</b>
          <small><Icon name="shield" size={13} /> {t("Tổ chức đã xác minh")}{value.province ? ` · ${value.province}` : ""}</small>
        </span>
        <button type="button" className="link-button" disabled={disabled} onClick={() => onChange(null)}>{t("Đổi tổ chức")}</button>
      </div>
    );
  }

  return (
    <div className="org-picker">
      <label className="org-picker-search">
        <Icon name="search" size={18} />
        <span className="sr-only">{t("Tìm tổ chức")}</span>
        <input
          type="search"
          value={q}
          placeholder={t("Tìm theo tên tổ chức…")}
          disabled={disabled}
          onChange={(event) => setQ(event.target.value)}
        />
      </label>
      {failed ? (
        <p className="hint" role="alert">{t("Không tải được danh sách tổ chức. Vui lòng thử lại.")}</p>
      ) : items === null ? (
        <p className="hint">{t("Đang tải…")}</p>
      ) : items.length === 0 ? (
        <p className="hint">
          {t("Không tìm thấy tổ chức đã xác minh nào")}{q.trim() ? t(" khớp “{v1}”", { v1: q.trim() }) : ""}{t(". Tổ chức cần")}{" "}
          <a href="/danh-cho-to-chuc" target="_blank" rel="noopener">{t("đăng ký và được xác minh")}</a> {t("trước.")}
        </p>
      ) : (
        <ul className="org-picker-list">
          {items.map((organization) => (
            <li key={organization.id}>
              <button type="button" disabled={disabled} onClick={() => onChange(toPicked(organization))}>
                <OrganizationLogo organization={organization} size="sm" />
                <span>
                  <b>{organization.name}</b>
                  <small>{t(ORGANIZATION_TYPE_LABEL[organization.type])} · {organization.province}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
