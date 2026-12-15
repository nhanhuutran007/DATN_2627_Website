import { isIpOrCidr } from "../common/network/ip-address";

export type AppConfig = {
  corsOrigins: string[];
  port: number;
  /**
   * Số hop reverse-proxy đáng tin (Express `trust proxy`), dùng để đọc đúng
   * `req.ip` từ `X-Forwarded-For` khi có Nginx/ALB đứng trước. Chỉ tin đúng số
   * hop đã biết, không dùng `true` (tin mọi hop) để tránh giả mạo IP.
   */
  trustProxyHops: number;
  /**
   * IP/CIDR của reverse proxy đáng tin (`TRUSTED_PROXIES`). Có giá trị thì dùng thay cho số hop: chỉ
   * `X-Forwarded-For` do đúng các máy này gửi mới được đọc, nên gọi thẳng vào backend (không qua Nginx) không
   * giả được IP. Dùng số hop khi IP proxy thay đổi (ALB).
   */
  trustedProxies: string[];
  /** Cổng riêng cho Prometheus (`METRICS_PORT`); null = tắt. Không đi qua Nginx nên không công khai. */
  metricsPort: number | null;
};

const DEFAULT_PORT = 4000;
const DEFAULT_TRUST_PROXY_HOPS = 1;

export function readAppConfig(): AppConfig {
  const port = Number(process.env.PORT ?? DEFAULT_PORT);

  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }

  const corsOrigins = (process.env.CORS_ORIGINS ?? "http://localhost:3000")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (corsOrigins.length === 0) {
    throw new Error("CORS_ORIGINS must contain at least one origin");
  }

  const trustProxyHops = Number(
    process.env.TRUST_PROXY_HOPS ?? DEFAULT_TRUST_PROXY_HOPS,
  );
  if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0) {
    throw new Error("TRUST_PROXY_HOPS must be a non-negative integer");
  }

  const trustedProxies = (process.env.TRUSTED_PROXIES ?? "")
    .split(",")
    .map((proxy) => proxy.trim())
    .filter(Boolean);
  const invalidProxy = trustedProxies.find((proxy) => !isIpOrCidr(proxy));
  if (invalidProxy) {
    throw new Error(`TRUSTED_PROXIES must be a comma-separated list of IPs or CIDRs (got "${invalidProxy}")`);
  }

  const metricsPort = process.env.METRICS_PORT?.trim() ? Number(process.env.METRICS_PORT) : null;
  if (metricsPort !== null && (!Number.isInteger(metricsPort) || metricsPort < 1 || metricsPort > 65_535 || metricsPort === port)) {
    throw new Error("METRICS_PORT must be an integer between 1 and 65535, different from PORT");
  }

  assertProductionSecrets(process.env);

  return { corsOrigins, port, trustProxyHops, trustedProxies, metricsPort };
}

const MIN_SECRET_LENGTH = 32;
/** Giá trị mặc định ghi sẵn trong repo (compose, code): ai đọc mã nguồn cũng biết. */
const PUBLIC_DEFAULT_MARKERS = ["change-me", "default-secret"];

/**
 * Production không được chạy bằng khóa mặc định: khóa JWT lộ thì ai cũng tự ký được token (kể cả
 * admin). Thiếu hoặc yếu thì dừng khởi động thay vì âm thầm dùng `"default-secret"`.
 */
export function assertProductionSecrets(env: NodeJS.ProcessEnv): void {
  if (env.NODE_ENV !== "production") return;
  const problems: string[] = [];
  const isPublicDefault = (value: string) => PUBLIC_DEFAULT_MARKERS.some((marker) => value.includes(marker));

  for (const name of ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"] as const) {
    const value = env[name]?.trim() ?? "";
    if (!value) problems.push(`${name} chưa được đặt`);
    else if (isPublicDefault(value)) problems.push(`${name} đang dùng giá trị mặc định`);
    else if (value.length < MIN_SECRET_LENGTH) problems.push(`${name} phải dài ít nhất ${MIN_SECRET_LENGTH} ký tự`);
  }
  if (env.JWT_ACCESS_SECRET && env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    problems.push("JWT_ACCESS_SECRET và JWT_REFRESH_SECRET phải khác nhau");
  }
  // Khóa webhook ví demo được phép để trống (webhook khi đó từ chối mọi yêu cầu), nhưng không được là giá trị mặc định.
  const webhook = env.PAYMENT_WEBHOOK_SECRET?.trim() ?? "";
  if (webhook && isPublicDefault(webhook)) problems.push("PAYMENT_WEBHOOK_SECRET đang dùng giá trị mặc định");

  if (problems.length > 0) {
    throw new Error(`Cấu hình bảo mật không hợp lệ cho production: ${problems.join("; ")}.`);
  }
}
