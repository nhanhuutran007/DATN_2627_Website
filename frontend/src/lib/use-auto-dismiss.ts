"use client";

import { useEffect, useRef } from "react";

/** Thông báo kết quả thao tác (thành công hay thất bại) tự ẩn sau chừng này. */
export const NOTICE_TIMEOUT_MS = 5000;

/**
 * Tự xóa một thông báo sau `ms` mili giây kể từ lúc nó xuất hiện hoặc đổi nội dung.
 * `value` rỗng (null, undefined, "") thì không hẹn giờ; `clear` được giữ trong ref nên có thể
 * truyền hàm viết thẳng trong component mà không làm hẹn giờ chạy lại mỗi lần render.
 */
export function useAutoDismiss(value: unknown, clear: () => void, ms = NOTICE_TIMEOUT_MS): void {
  const clearRef = useRef(clear);
  useEffect(() => {
    clearRef.current = clear;
  });
  useEffect(() => {
    if (!value) return;
    const timer = window.setTimeout(() => clearRef.current(), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
}
