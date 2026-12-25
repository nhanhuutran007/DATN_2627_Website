/**
 * Tick xanh "đã xác minh"; chú thích chỉ hiện khi rê chuột hoặc focus bằng bàn phím.
 * Chú thích nằm bên phải tick để không bị cắt ở hàng đầu của bảng có thanh cuộn.
 */
export function VerifiedTick({ label }: { label: string }) {
  return (
    <span className="verified-tick" tabIndex={0} role="img" aria-label={label} data-tip={label}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="11" fill="currentColor" />
        <path d="M7 12.4l3.3 3.3L17 9" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
