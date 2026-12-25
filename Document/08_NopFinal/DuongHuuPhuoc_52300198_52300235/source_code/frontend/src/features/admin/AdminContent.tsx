"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";

import { useDialog } from "@/components/ui/DialogProvider";
import { Icon } from "@/components/ui/Icon";
import { Pagination, pageSlice } from "@/components/ui/Pagination";
import { ApiError } from "@/lib/api";
import { downloadCampaignStatsCsv, downloadDailyDonationsCsv } from "@/lib/api/admin";
import { foldVietnamese } from "@/lib/api/campaigns";
import { createCategory, fetchAdminCategories, reorderCategories, updateCategory, type AdminCategory } from "@/lib/api/categories";
import { ACCEPTED_IMAGE_TYPES, uploadImage, validateImageFile } from "@/lib/api/media";
import { categoryCover, categoryIcon } from "@/lib/covers";
import { useT } from "@/lib/i18n/client";
import { useAutoDismiss } from "@/lib/use-auto-dismiss";

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

/** Ngày theo lịch địa phương dạng yyyy-mm-dd (toISOString lệch ngày trước 7h sáng giờ VN). */
const isoDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

type CategoryStatusFilter = "" | "active" | "inactive";

/** Hậu tố tiêu đề theo bộ lọc trạng thái, vd. "25 lĩnh vực đang nhận chiến dịch". */
const CATEGORY_STATUS_SUFFIX: Record<CategoryStatusFilter, string> = {
  "": "",
  active: " đang nhận chiến dịch",
  inactive: " ngừng nhận chiến dịch",
};

/** Quản trị nội dung: danh mục lĩnh vực và xuất thống kê ẩn danh. */
export function CategoryManager({ onShowCampaigns }: { onShowCampaigns?: (category: string) => void }) {
  const t = useT();
  const dialog = useDialog();
  const [categories, setCategories] = useState<AdminCategory[] | null>(null);
  const [page, setPage] = useState(0);
  const [keyword, setKeyword] = useState("");
  const [statusFilter, setStatusFilter] = useState<CategoryStatusFilter>("");
  const [requestKey, setRequestKey] = useState(0);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  useAutoDismiss(notice, () => setNotice(null));
  const fileInput = useRef<HTMLInputElement>(null);
  const [imageTarget, setImageTarget] = useState<AdminCategory | null>(null);

  useEffect(() => {
    let active = true;
    fetchAdminCategories()
      .then((items) => {
        if (active) setCategories(items);
      })
      .catch((err: unknown) => {
        if (active) setNotice({ tone: "error", text: errorText(err, t("Không tải được danh mục.")) });
      });
    return () => {
      active = false;
    };
  }, [requestKey, t]);

  const run = async (key: string, action: () => Promise<unknown>, success: string) => {
    setBusy(key);
    setNotice(null);
    try {
      await action();
      setRequestKey((value) => value + 1);
      setNotice({ tone: "ok", text: success });
    } catch (err) {
      setNotice({ tone: "error", text: errorText(err, t("Không lưu được thay đổi.")) });
    } finally {
      setBusy(null);
    }
  };

  const create = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = name.trim();
    if (value.length < 2) return;
    void run("create", async () => {
      await createCategory({ name: value });
      setName("");
    }, t("Đã thêm lĩnh vực “{value}”.", { value }));
  };

  const rename = async (category: AdminCategory) => {
    const result = await dialog.prompt({
      title: t("Đổi tên lĩnh vực"),
      message: category.campaignCount > 0
        ? <>{category.campaignCount} {t("chiến dịch đang thuộc")} <b>{category.name}</b> {t("sẽ được chuyển sang tên mới.")}</>
        : <>{t("Đổi tên lĩnh vực")} <b>{category.name}</b>.</>,
      label: t("Tên mới"),
      defaultValue: category.name,
      minLength: 2,
      maxLength: 100,
      confirmLabel: t("Đổi tên"),
    });
    if (!result || result.value.trim() === category.name) return;
    const value = result.value.trim();
    void run(category.id, () => updateCategory(category.id, { name: value }), t("Đã đổi “{name}” thành “{value}”.", { name: category.name, value }));
  };

  const toggle = async (category: AdminCategory) => {
    const confirmed = await dialog.confirm(
      category.isActive
        ? {
          title: t("Ngừng nhận chiến dịch mới"),
          message: (
            <>
              {t("Không cho tạo chiến dịch mới trong lĩnh vực")} <b>{category.name}</b>.
              {category.campaignCount > 0 && <> {category.campaignCount} {t("chiến dịch hiện có vẫn giữ nguyên.")}</>} {t("Có thể mở lại bất cứ lúc nào.")}
            </>
          ),
          confirmLabel: t("Ngừng nhận"),
          tone: "danger",
        }
        : {
          title: t("Mở lại lĩnh vực"),
          message: <>{t("Lĩnh vực")} <b>{category.name}</b> {t("sẽ xuất hiện lại trong form tạo chiến dịch và bộ lọc.")}</>,
          confirmLabel: t("Mở lại"),
        },
    );
    if (!confirmed) return;
    void run(
      category.id,
      () => updateCategory(category.id, { isActive: !category.isActive }),
      category.isActive
        ? t("Đã ngừng nhận chiến dịch mới cho “{name}”; chiến dịch cũ giữ nguyên.", { name: category.name })
        : t("Đã mở lại lĩnh vực “{name}”.", { name: category.name }),
    );
  };

  const pickImage = (category: AdminCategory) => {
    setImageTarget(category);
    fileInput.current?.click();
  };

  const uploadCategoryImage = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    const category = imageTarget;
    if (!file || !category) return;
    const invalid = validateImageFile(file);
    if (invalid) {
      setNotice({ tone: "error", text: invalid });
      return;
    }
    void run(category.id, async () => {
      const uploaded = await uploadImage(file, "category_image");
      await updateCategory(category.id, { imageUrl: uploaded.url });
    }, t("Đã cập nhật ảnh đại diện cho “{name}”.", { name: category.name }));
  };

  const resetImage = async (category: AdminCategory) => {
    const confirmed = await dialog.confirm({
      title: t("Dùng lại ảnh mặc định"),
      message: <>{t("Bỏ ảnh đã tải lên của lĩnh vực")} <b>{category.name}</b> {t("và dùng lại ảnh minh họa có sẵn.")}</>,
      confirmLabel: t("Dùng ảnh mặc định"),
    });
    if (!confirmed) return;
    void run(category.id, () => updateCategory(category.id, { imageUrl: "" }), t("Đã dùng lại ảnh mặc định cho “{name}”.", { name: category.name }));
  };

  const move = (index: number, delta: -1 | 1) => {
    if (!categories || !categories[index + delta]) return;
    const ids = categories.map((category) => category.id);
    [ids[index], ids[index + delta]] = [ids[index + delta], ids[index]];
    // Gửi cả danh sách để backend đổi thứ tự trong một giao dịch, không để lệch/trùng thứ tự.
    void run(categories[index].id, () => reorderCategories(ids), t("Đã cập nhật thứ tự hiển thị."));
  };

  const folded = foldVietnamese(keyword.trim());
  const visible = (categories ?? []).filter((category) => {
    if (statusFilter === "active" && !category.isActive) return false;
    if (statusFilter === "inactive" && category.isActive) return false;
    return !folded || foldVietnamese(category.name).includes(folded);
  });
  const filtering = Boolean(folded || statusFilter);

  return (
    <section className="admin-card admin-table-card" id="danh-muc">
      <div className="card-heading">
        <div>
          <p className="eyebrow">{t("Nội dung")}</p>
          <h2>{categories ? t("{length} lĩnh vực{v2}", { length: visible.length, v2: t(CATEGORY_STATUS_SUFFIX[statusFilter]) }) : t("Lĩnh vực chiến dịch")}</h2>
        </div>
        <form className="category-create" onSubmit={create}>
          <label className="sr-only" htmlFor="new-category">{t("Tên lĩnh vực mới")}</label>
          <input id="new-category" placeholder={t("Tên lĩnh vực mới")} maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
          <button className="button button-primary button-sm" type="submit" disabled={busy === "create" || name.trim().length < 2}>{t("Thêm")}</button>
        </form>
      </div>
      <div className="admin-filter-bar">
        <input
          className="filter-button admin-filter-search"
          type="search"
          placeholder={t("Tìm lĩnh vực theo tên…")}
          aria-label={t("Tìm lĩnh vực")}
          value={keyword}
          onChange={(event) => {
            setKeyword(event.target.value);
            setPage(0);
          }}
        />
        <select
          className="filter-button"
          aria-label={t("Lọc theo trạng thái nhận chiến dịch")}
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value as CategoryStatusFilter);
            setPage(0);
          }}
        >
          <option value="">{t("Tất cả trạng thái")}</option>
          <option value="active">{t("Đang nhận chiến dịch")}</option>
          <option value="inactive">{t("Ngừng nhận chiến dịch")}</option>
        </select>
        {filtering && (
          <button
            className="link-inline"
            type="button"
            onClick={() => {
              setKeyword("");
              setStatusFilter("");
              setPage(0);
            }}
          >
            {t("Xóa bộ lọc")}
          </button>
        )}
      </div>
      {notice && (
        <p className={notice.tone === "ok" ? "admin-notice" : "form-error"} role={notice.tone === "ok" ? "status" : "alert"}>{t(notice.text)}</p>
      )}
      <input
        ref={fileInput}
        className="sr-only"
        type="file"
        accept={ACCEPTED_IMAGE_TYPES.join(",")}
        tabIndex={-1}
        aria-hidden="true"
        onChange={uploadCategoryImage}
      />
      <div className="table-scroll">
        <table>
          <thead><tr><th title={t("Thứ tự hiển thị")}>#</th><th>{t("Ảnh")}</th><th>{t("Lĩnh vực")}</th><th>{t("Chiến dịch")}</th><th>{t("Trạng thái")}</th><th /></tr></thead>
          <tbody>
            {categories === null ? (
              <tr><td colSpan={6}><span className="table-muted">{t("Đang tải…")}</span></td></tr>
            ) : visible.length === 0 ? (
              <tr><td colSpan={6}><span className="table-muted">{t("Không có lĩnh vực nào khớp bộ lọc.")}</span></td></tr>
            ) : (
              pageSlice(visible, page).map((category) => {
                // Vị trí trong toàn danh sách (dùng cho sắp xếp và cột #), không phải trong trang đang lọc.
                const index = categories.indexOf(category);
                const cover = categoryCover(category.name, category.imageUrl);
                return (
                <tr key={category.id} className={category.isActive ? undefined : "category-inactive"}>
                  <td className="table-muted">{index + 1}</td>
                  <td>
                    <span className="category-thumb" title={cover ? (cover.uploaded ? t("Ảnh đã tải lên") : t("Ảnh minh họa mặc định")) : t("Chưa có ảnh")}>
                      {cover ? (
                        <Image src={cover.src} alt={t("Ảnh lĩnh vực {name}", { name: category.name })} fill sizes="72px" unoptimized={cover.uploaded} />
                      ) : (
                        <Icon name={categoryIcon(category.name)} size={20} />
                      )}
                    </span>
                  </td>
                  <td>
                    <b>{category.name}</b>
                    <span className="category-image-source">{category.imageUrl ? t("Ảnh đã tải lên") : cover ? t("Ảnh mặc định") : t("Chưa có ảnh")}</span>
                  </td>
                  <td>
                    {category.campaignCount > 0 && onShowCampaigns ? (
                      <button
                        className="link-inline"
                        type="button"
                        title={t("Xem các chiến dịch thuộc {name}", { name: category.name })}
                        onClick={() => onShowCampaigns(category.name)}
                      >
                        {category.campaignCount.toLocaleString("vi-VN")} {t("chiến dịch")}
                      </button>
                    ) : (
                      <span className="table-muted">{category.campaignCount.toLocaleString("vi-VN")} {t("chiến dịch")}</span>
                    )}
                  </td>
                  <td>
                    <span className={`table-status ${category.isActive ? "success" : "failed"}`}>
                      {category.isActive ? t("Đang nhận") : t("Ngừng nhận")}
                    </span>
                  </td>
                  <td>
                    <div className="admin-actions category-actions">
                      <span className="category-move">
                        <button type="button" aria-label={t("Đưa {name} lên", { name: category.name })} title={t("Đưa lên")} disabled={filtering || index === 0 || busy !== null} onClick={() => move(index, -1)}>↑</button>
                        <button type="button" aria-label={t("Đưa {name} xuống", { name: category.name })} title={t("Đưa xuống")} disabled={filtering || index === categories.length - 1 || busy !== null} onClick={() => move(index, 1)}>↓</button>
                      </span>
                      <button type="button" disabled={busy === category.id} onClick={() => rename(category)}>{t("Đổi tên")}</button>
                      <button type="button" disabled={busy === category.id} onClick={() => pickImage(category)}>{t("Đổi ảnh")}</button>
                      {category.imageUrl && (
                        <button type="button" disabled={busy === category.id} onClick={() => void resetImage(category)}>{t("Ảnh mặc định")}</button>
                      )}
                      <button
                        className={category.isActive ? "table-danger-action" : undefined}
                        type="button"
                        disabled={busy === category.id}
                        onClick={() => void toggle(category)}
                      >
                        {category.isActive ? t("Ngừng nhận") : t("Mở lại")}
                      </button>
                    </div>
                  </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {categories && <Pagination page={page} total={visible.length} onChange={setPage} />}
    </section>
  );
}

export function StatsExport() {
  const t = useT();
  const [today] = useState(() => isoDay(new Date()));
  const [from, setFrom] = useState(() => isoDay(new Date(Date.now() - 30 * 86_400_000)));
  const [to, setTo] = useState(today);
  const [busy, setBusy] = useState<"campaigns" | "daily" | null>(null);
  const [error, setError] = useState<string | null>(null);
  useAutoDismiss(error, () => setError(null));

  const download = async (kind: "campaigns" | "daily") => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === "campaigns") await downloadCampaignStatsCsv();
      else await downloadDailyDonationsCsv({ from, to });
    } catch (err) {
      setError(errorText(err, t("Không xuất được CSV.")));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="admin-card admin-table-card export-card" id="xuat-thong-ke">
      <div className="card-heading">
        <div><p className="eyebrow">{t("Báo cáo")}</p><h2>{t("Xuất thống kê")}</h2></div>
      </div>
      <div className="export-grid">
        <article>
          <h3>{t("Theo chiến dịch")}</h3>
          <p>{t("Mục tiêu, số đã huy động, tỷ lệ đạt, lượt ủng hộ/xem, tiến độ mốc và chi đã báo cáo của mọi chiến dịch.")}</p>
          <button className="button button-primary button-sm" type="button" disabled={busy !== null} onClick={() => download("campaigns")}>
            {busy === "campaigns" ? t("Đang xuất…") : t("Tải CSV chiến dịch")}
          </button>
        </article>
        <article>
          <h3>{t("Ủng hộ theo ngày")}</h3>
          <p>{t("Số lượt và số tiền ủng hộ thành công/đã hoàn theo từng ngày (giờ Việt Nam) và lĩnh vực.")}</p>
          <div className="recon-filter">
            <label className="field"><span>{t("Từ ngày")}</span><input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} /></label>
            <label className="field"><span>{t("Đến ngày")}</span><input type="date" value={to} min={from} max={today} onChange={(event) => setTo(event.target.value)} /></label>
            <button className="button button-primary button-sm" type="button" disabled={busy !== null} onClick={() => download("daily")}>
              {busy === "daily" ? t("Đang xuất…") : t("Tải CSV theo ngày")}
            </button>
          </div>
        </article>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <p
        className="risk-footnote"
        title={`${t("File chỉ chứa số liệu tổng hợp: không tên, email, số điện thoại hay danh tính người ủng hộ; chủ dự án được giả danh (mã CDA-…). Mỗi lần xuất được ghi nhật ký thao tác.")} ${t("Ngày ghi dạng năm-tháng-ngày theo giờ Việt Nam. Mở bằng Excel mà cột ngày hiện")} ##### ${t("là do cột hẹp: bấm đúp vào mép tiêu đề cột để nới rộng.")}`}
      >
        <Icon name="shield" size={15} /> {t("File chỉ có số liệu tổng hợp, không có thông tin cá nhân")}
      </p>
    </section>
  );
}
