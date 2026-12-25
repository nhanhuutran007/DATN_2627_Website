import { api } from "../api";
import type { ApiCampaign } from "./campaigns";

/** Huy hiệu tự tính ở máy chủ theo ngưỡng cố định (xem `BADGE_RULES` ở backend). */
export type CreatorBadge =
  | "repeat_creator"
  | "funded_creator"
  | "regular_updates"
  | "superbacker"
  | "verified_organization";

export type CreatorProfile = {
  id: string;
  name: string;
  avatar: string | null;
  bio: string | null;
  joinedAt: string;
  stats: { launched: number; successful: number; updates: number; backedLastYear: number };
  badges: CreatorBadge[];
  organizations: Array<{ slug: string; name: string }>;
  campaigns: ApiCampaign[];
};

/** Hồ sơ công khai của người tạo dự án; 404 khi người đó chưa phát hành chiến dịch nào. */
export function fetchCreatorProfile(id: string): Promise<CreatorProfile> {
  return api.get<CreatorProfile>(`/creators/${encodeURIComponent(id)}`);
}
