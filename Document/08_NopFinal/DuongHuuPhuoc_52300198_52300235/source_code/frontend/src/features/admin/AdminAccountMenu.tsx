"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { useT } from "@/lib/i18n/client";

type AdminAccountMenuProps = {
  user: { name: string; email: string };
  onLogout: () => void | Promise<void>;
};

/**
 * Menu tài khoản ở thanh trên khu quản trị, cùng kiểu với menu tài khoản của header trang chủ:
 * thông tin tài khoản, lối ra trang công khai, thông báo, cài đặt và đăng xuất.
 */
export function AdminAccountMenu({ user, onLogout }: AdminAccountMenuProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Bấm ra ngoài hoặc nhấn Esc thì đóng menu.
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <div className="gh-dropdown admin-account-dropdown" ref={ref}>
      <button
        className="admin-account"
        type="button"
        aria-expanded={open}
        aria-controls="admin-account-menu"
        aria-label={t("Menu tài khoản: {name}", { name: user.name })}
        onClick={() => setOpen((value) => !value)}
      >
        <span>{user.name.charAt(0).toUpperCase()}</span>
        <b>{user.name}</b>
        <Icon name="chevron-down" size={14} className={open ? "gh-caret is-open" : "gh-caret"} />
      </button>
      {open && (
        <div className="gh-menu gh-menu-end gh-account-menu" id="admin-account-menu">
          <div className="gh-account-head">
            <b>{user.name}</b>
            <small>{user.email}</small>
            <span className="tag tag-blue">{t("Quản trị viên")}</span>
          </div>
          <ul className="gh-menu-list">
            <li>
              <Link className="gh-menu-item gh-menu-external" href="/" target="_blank" rel="noopener" onClick={close}>
                <span>{t("Xem trang công khai")}</span>
                <Icon name="arrow-right" size={15} />
              </Link>
            </li>
            <li>
              <Link className="gh-menu-item" href="/thong-bao" onClick={close}>
                <span>{t("Thông báo")}</span>
              </Link>
            </li>
            <li>
              <Link className="gh-menu-item" href="/ho-so" onClick={close}>
                <span>{t("Cài đặt tài khoản")}</span>
              </Link>
            </li>
          </ul>
          <button
            className="gh-menu-item gh-menu-logout"
            type="button"
            onClick={() => {
              close();
              void onLogout();
            }}
          >
            {t("Đăng xuất")}
          </button>
        </div>
      )}
    </div>
  );
}
