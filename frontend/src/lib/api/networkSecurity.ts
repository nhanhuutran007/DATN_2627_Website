import { api } from "../api";

export type NetworkAlertKind = "port_scan" | "lateral" | "password_guessing" | "web_attack" | "flood";
export type NetworkAlertStatus = "open" | "resolved" | "dismissed";

export type NetworkAlert = {
  id: string;
  kind: NetworkAlertKind;
  level: "low" | "medium" | "high";
  /** IPv4, hoặc tiền tố /64 với IPv6. */
  sourceIp: string;
  evidence: {
    events: number;
    ports?: number[];
    targets?: string[];
    accounts?: number;
    rules?: string[];
    paths?: string[];
  };
  status: NetworkAlertStatus;
  firstSeenAt: string;
  lastSeenAt: string;
  resolutionNote: string | null;
  network: { country: string | null; org: string | null; kind: "hosting" | "mobile" | "access" | null } | null;
  /** Số tài khoản đã đăng nhập từ IP này trong 30 ngày. */
  knownAccounts: number;
  blockable: boolean;
  blockedUntil: string | null;
};

export type NetworkAlertList = {
  items: NetworkAlert[];
  total: number;
  /** false khi chạy local: không có tường lửa thật để chặn. */
  enforced: boolean;
};

export type NetworkBlock = {
  id: string;
  cidr: string;
  reason: string;
  createdByName: string | null;
  expiresAt: string;
};

export function fetchNetworkAlerts(query: {
  status: NetworkAlertStatus | "";
  offset: number;
  limit: number;
}): Promise<NetworkAlertList> {
  const params = new URLSearchParams({ offset: String(query.offset), limit: String(query.limit) });
  if (query.status) params.set("status", query.status);
  return api.get<NetworkAlertList>(`/admin/network-security/alerts?${params}`);
}

export function closeNetworkAlert(id: string, status: "resolved" | "dismissed"): Promise<NetworkAlert> {
  return api.patch<NetworkAlert>(`/admin/network-security/alerts/${encodeURIComponent(id)}`, { status });
}

export function fetchNetworkBlocks(): Promise<NetworkBlock[]> {
  return api.get<NetworkBlock[]>("/admin/network-security/blocks");
}

/** Chặn IP nguồn của cảnh báo ở tường lửa trong số giờ đã chọn; cần OTP. */
export function blockNetworkAlert(alertId: string, hours: number, reason: string): Promise<NetworkBlock> {
  return api.post<NetworkBlock>("/admin/network-security/blocks", { alertId, hours, reason });
}

export function liftNetworkBlock(id: string): Promise<void> {
  return api.del<void>(`/admin/network-security/blocks/${encodeURIComponent(id)}`);
}
