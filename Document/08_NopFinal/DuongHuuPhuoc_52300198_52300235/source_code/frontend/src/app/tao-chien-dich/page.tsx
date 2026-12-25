import type { Metadata } from "next";

import { CampaignWizard } from "@/features/campaign-create/CampaignWizard";
import { api } from "@/lib/api";
import { isLiveId } from "@/lib/format";
import { fetchOrganization, toPicked, type PickedOrganization } from "@/lib/api/organizations";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Tạo chiến dịch"),
    description: t("Soạn hồ sơ chiến dịch gây quỹ theo từng bước và gửi quản trị viên xét duyệt."),
    robots: { index: false },
  };
}

type CreateCampaignPageProps = {
  searchParams: Promise<{ "linh-vuc"?: string | string[]; "to-chuc"?: string | string[]; sua?: string | string[] }>;
};

/** Chỉ nhận lĩnh vực đang mở (theo `GET /categories`), tránh chọn sẵn giá trị tùy ý từ URL. */
async function resolveCategory(value: string | string[] | undefined): Promise<string | undefined> {
  if (typeof value !== "string" || !value) return undefined;
  try {
    const categories = await api.get<Array<{ name: string; isActive: boolean }>>("/categories");
    return categories.some((item) => item.isActive && item.name === value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** `?to-chuc=<slug>` từ trang tổ chức: API công khai chỉ trả tổ chức đã xác minh. */
async function resolveOrganization(value: string | string[] | undefined): Promise<PickedOrganization | undefined> {
  if (typeof value !== "string" || !value) return undefined;
  try {
    return toPicked(await fetchOrganization(value));
  } catch {
    return undefined;
  }
}

/** Trang toàn màn hình (không header/footer, xem ChromeGate), bố cục theo trang tạo gây quỹ của GoFundMe. */
export default async function CreateCampaignPage({ searchParams }: CreateCampaignPageProps) {
  const params = await searchParams;
  const edit = params.sua;
  const [initialCategory, initialOrganization] = await Promise.all([
    resolveCategory(params["linh-vuc"]),
    resolveOrganization(params["to-chuc"]),
  ]);
  return (
    <main>
      <CampaignWizard
        initialCategory={initialCategory}
        initialOrganization={initialOrganization}
        // `?sua=<id>`: hồ sơ do trình duyệt nạp kèm token; quyền sửa kiểm tra ở máy chủ.
        editId={typeof edit === "string" && isLiveId(edit) ? edit : undefined}
      />
    </main>
  );
}
