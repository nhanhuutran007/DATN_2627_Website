"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useT } from "@/lib/i18n/client";

/** Lỗi ngoài dự kiến khi hiển thị một trang: báo theo ngôn ngữ đã chọn và cho thử lại. */
export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const t = useT();
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="container status-page">
      <div role="alert">
        <h1>{t("Đã có lỗi xảy ra")}</h1>
        <p>{t("Trang này tạm thời không hiển thị được. Bạn hãy thử lại; nếu vẫn lỗi, vui lòng quay lại sau ít phút.")}</p>
        {error.digest && <p className="hint">{t("Mã lỗi: {code}", { code: error.digest })}</p>}
        <div className="status-actions">
          <button className="button button-primary" type="button" onClick={() => retry()}>{t("Thử lại")}</button>
          <Link className="button button-outline" href="/">{t("Về trang chủ")}</Link>
        </div>
      </div>
    </main>
  );
}
