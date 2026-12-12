"use client";

import Link from "next/link";

import { Icon } from "@/components/ui/Icon";
import type { FundableOrganization, PickedOrganization } from "@/lib/api/organizations";
import { OrganizationLogo } from "./OrganizationLogo";
import { useT } from "@/lib/i18n/client";

type OrganizationPickerProps = {
  value: PickedOrganization | null;
  onChange: (organization: PickedOrganization | null) => void;
  /** Tổ chức đã xác minh mình đại diện hoặc cộng tác (`GET /organizations/fundable`); null = đang tải. */
  options: FundableOrganization[] | null;
  failed?: boolean;
  disabled?: boolean;
  /** Chưa đăng nhập: không tải danh sách, hiện lời mời đăng nhập (kèm đường quay lại) thay cho "Đang tải…". */
  loginHref?: string;
};

/**
 * Chọn tổ chức để tạo dự án: chỉ liệt kê tổ chức người dùng là người đại diện hoặc cộng tác viên,
 * người ngoài không lấy được danh nghĩa tổ chức khác để quyên góp.
 */
export function OrganizationPicker({ value, onChange, options, failed = false, disabled = false, loginHref }: OrganizationPickerProps) {
  const t = useT();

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
      {loginHref ? (
        <p className="hint">
          {t("Đăng nhập để chọn tổ chức đã xác minh mà bạn đại diện hoặc cộng tác.")}{" "}
          <Link href={loginHref}>{t("Đăng nhập")}</Link>
        </p>
      ) : failed ? (
        <p className="hint" role="alert">{t("Không tải được danh sách tổ chức. Vui lòng thử lại.")}</p>
      ) : options === null ? (
        <p className="hint">{t("Đang tải…")}</p>
      ) : options.length === 0 ? (
        <p className="hint">
          {t("Bạn chưa là người đại diện hay cộng tác viên của tổ chức đã xác minh nào. Chỉ đội ngũ của tổ chức mới được tạo dự án cho tổ chức.")}{" "}
          <Link href="/to-chuc/dang-ky">{t("Đăng ký tổ chức")}</Link>
        </p>
      ) : (
        <ul className="org-picker-list">
          {options.map((organization) => (
            <li key={organization.id}>
              <button type="button" disabled={disabled} onClick={() => onChange(organization)}>
                <OrganizationLogo organization={organization} size="sm" />
                <span>
                  <b>{organization.name}</b>
                  <small>
                    {organization.role === "representative" ? t("Bạn là người đại diện") : t("Bạn là cộng tác viên")} · {organization.province}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
