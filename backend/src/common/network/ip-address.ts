import { BlockList, isIP, isIPv4, isIPv6 } from "node:net";

/**
 * Xử lý địa chỉ IP cho phân tích rủi ro và cấu hình reverse proxy.
 *
 * Đơn vị so sánh "cùng một điểm truy cập" khác nhau giữa hai phiên bản IP:
 * - IPv4: cả nhà ra Internet bằng một địa chỉ công khai (NAT44) nên so nguyên địa chỉ (/32).
 * - IPv6: không NAT, mỗi thiết bị một địa chỉ và phần định danh giao diện (64 bit cuối) tự đổi theo thời gian
 *   (RFC 8981), nên phải so tiền tố /64 — một mạng LAN. So nguyên địa chỉ sẽ không bao giờ thấy trùng.
 */

const V4_MAPPED_PREFIX = /^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/;

/** Dải không định tuyến trên Internet: không cho biết hai người có chung điểm truy cập hay không. */
const NON_PUBLIC = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], // "mạng này" (RFC 1122)
  ["10.0.0.0", 8], // riêng (RFC 1918)
  ["100.64.0.0", 10], // CGNAT giữa nhà mạng và thuê bao (RFC 6598)
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local (RFC 3927)
  ["172.16.0.0", 12], // riêng (RFC 1918), gồm mạng Docker mặc định
  ["192.168.0.0", 16], // riêng (RFC 1918)
  ["224.0.0.0", 3], // multicast và dành riêng
] as const) {
  NON_PUBLIC.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 127], // chưa xác định và loopback
  ["fc00::", 7], // unique local (RFC 4193)
  ["fe80::", 10], // link-local
  ["ff00::", 8], // multicast
] as const) {
  NON_PUBLIC.addSubnet(network, prefix, "ipv6");
}

/** Bỏ khoảng trắng, đưa IPv4 bọc trong IPv6 (`::ffff:a.b.c.d`) về IPv4; null khi không phải địa chỉ IP. */
export function normalizeIp(raw: string | null | undefined): string | null {
  const ip = raw?.trim().toLowerCase().replace(V4_MAPPED_PREFIX, "") ?? "";
  return isIP(ip) ? ip : null;
}

/**
 * IP định tuyến được trên Internet. Dải tài liệu (TEST-NET, RFC 5737) vẫn được chấp nhận: không xuất hiện
 * trong lưu lượng thật và được dữ liệu mẫu dùng để không đụng IP của người thật.
 */
export function isPublicIp(raw: string | null | undefined): boolean {
  const ip = normalizeIp(raw);
  return ip !== null && !NON_PUBLIC.check(ip, isIPv4(ip) ? "ipv4" : "ipv6");
}

/** 8 nhóm 16 bit của một địa chỉ IPv6 hợp lệ. */
function ipv6Groups(ip: string): string[] {
  // URL chuẩn hóa địa chỉ (RFC 5952): bỏ số 0 đầu nhóm, đổi phần IPv4 nhúng sang hệ 16.
  const canonical = new URL(`http://[${ip.split("%")[0]}]`).hostname.slice(1, -1);
  const [head, tail] = canonical.split("::");
  const left = head ? head.split(":") : [];
  if (tail === undefined) return left;
  const right = tail ? tail.split(":") : [];
  return [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right];
}

const ipv6Prefix = (ip: string, groups: number) => `${ipv6Groups(ip).slice(0, groups).join(":")}::/${groups * 16}`;

/** Điểm truy cập: IPv4 giữ nguyên, IPv6 lấy tiền tố /64. Nhận địa chỉ đã qua `normalizeIp`. */
export function accessPointKey(ip: string): string {
  return isIPv6(ip) ? ipv6Prefix(ip, 4) : ip;
}

/** Dải mạng lân cận: IPv4 /24, IPv6 /48 (cỡ thường cấp cho một địa điểm, RFC 6177). */
export function subnetKey(ip: string): string {
  return isIPv6(ip) ? ipv6Prefix(ip, 3) : `${ip.split(".").slice(0, 3).join(".")}.0/24`;
}

/** Địa chỉ IP hoặc CIDR hợp lệ, vd. `172.28.10.10`, `10.0.0.0/16`. */
export function isIpOrCidr(value: string): boolean {
  const [address, prefix, ...rest] = value.split("/");
  const version = isIP(address);
  if (version === 0 || rest.length > 0) return false;
  if (prefix === undefined) return true;
  return /^\d{1,3}$/.test(prefix) && Number(prefix) <= (version === 4 ? 32 : 128);
}
