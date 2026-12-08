"""Thu thập số liệu tổng hợp các chiến dịch trên GiveNow (givenow.vn) để đánh giá mô hình dự đoán.

GiveNow là nền tảng gây quỹ từ thiện Việt Nam chạy WordPress + plugin gây quỹ; danh sách chiến
dịch lấy qua REST API công khai của WordPress (``/wp-json/wp/v2/product``), mỗi lần 10 chiến
dịch, nghỉ vài giây giữa các lần gọi. ``robots.txt`` của trang không chặn đường dẫn này.

Chỉ lưu **số liệu cấp chiến dịch**: mục tiêu, số đã nhận, số lượt ủng hộ, lĩnh vực, đơn vị tổ
chức, ngày đăng, số ngày còn lại, và các con số đếm từ câu chuyện (số từ, số ảnh, có video).
Không lưu nội dung câu chuyện (thường kể chi tiết hoàn cảnh người thụ hưởng) và không lưu bất kỳ
thông tin nào về người ủng hộ.

Kết quả ở ``data/datasets/givenow/`` (bị Git bỏ qua): ``givenow_campaigns.csv`` + ``SOURCE.json``.
Chạy từ thư mục ``ai-service``::

    ..\\scripts\\python-ai.cmd -X utf8 scripts/scrape_givenow.py
    ..\\scripts\\python-ai.cmd -X utf8 scripts/scrape_givenow.py --limit 20   # thử nhanh

Lưu ý khi dùng làm nhãn: GiveNow không theo kiểu "tất cả hoặc không" (chiến dịch không đạt vẫn
nhận tiền) và API không trả ngày kết thúc của chiến dịch đã đóng; chỉ chiến dịch còn mở mới suy
ra được ngày kết thúc (= ngày thu thập + số ngày còn lại).
"""

from __future__ import annotations

import argparse
import csv
import html
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

BASE = "https://givenow.vn/wp-json/wp/v2"
OUT_DIR = Path(__file__).resolve().parents[1] / "data" / "datasets" / "givenow"
USER_AGENT = "gopmam-research-dataset/1.0 (do an tot nghiep, thu thap so lieu tong hop)"
PER_PAGE = 10
DELAY_SECONDS = 3.0
TIMEOUT_SECONDS = 90
RETRIES = 3
FIELDS = (
    "id,date,modified,link,title,product_cat,product_tag,acf,wpcf_product,content,"
    "wpcf_single_campaign"
)

COLUMNS = [
    "id",
    "link",
    "title",
    "name_words",
    "published_at",
    "modified_at",
    "category",
    "category_slug",
    "organizer",
    "organizer_slug",
    "goal_amount",
    "raised_amount",
    "raised_ratio",
    "backers",
    "days_remaining",
    "status",
    "estimated_end_date",
    "estimated_duration_days",
    "reached_goal",
    "is_paused",
    "project_is_done",
    "is_featured",
    "story_words",
    "image_count",
    "has_video",
]

_TAG = re.compile(r"<[^>]+>")
_BACKERS = re.compile(r"(\d[\d.]*)\s*lượt ủng hộ")
_VIDEO = re.compile(r"youtube\.com|youtu\.be|vimeo\.com|<video|<iframe", re.IGNORECASE)
_IMG = re.compile(r"<img\b", re.IGNORECASE)


def get_json(
    path: str, params: dict[str, object], base: str = BASE
) -> tuple[object, dict[str, str]]:
    """GET ``base + path`` và trả (JSON, header); thử lại khi lỗi mạng hoặc 5xx."""
    url = f"{base}{path}?{urllib.parse.urlencode(params)}"
    request = urllib.request.Request(
        url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"}
    )
    for attempt in range(1, RETRIES + 1):
        try:
            with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
                headers = {key.lower(): value for key, value in response.headers.items()}
                return json.loads(response.read().decode("utf-8")), headers
        except urllib.error.HTTPError as error:
            if error.code < 500 or attempt == RETRIES:
                raise
        except (urllib.error.URLError, TimeoutError):
            if attempt == RETRIES:
                raise
        wait = DELAY_SECONDS * attempt * 2
        print(f"  lỗi, thử lại sau {wait:.0f}s ({attempt}/{RETRIES})", flush=True)
        time.sleep(wait)
    raise RuntimeError("unreachable")


def plain_text(fragment: str) -> str:
    """Bỏ thẻ HTML và giải mã thực thể."""
    return html.unescape(_TAG.sub(" ", fragment or "")).strip()


def word_count(text: str) -> int:
    """Đếm từ (theo khoảng trắng) như đặc trưng ``name_words`` của mô hình."""
    return len(text.split())


def to_int(value: object) -> int | None:
    """Chuyển chuỗi số tiền (có thể có dấu chấm ngăn cách) sang số nguyên."""
    if value is None:
        return None
    digits = re.sub(r"[^\d]", "", str(value))
    return int(digits) if digits else None


def load_categories() -> dict[int, tuple[str, str]]:
    """id lĩnh vực → (tên, slug)."""
    data, _ = get_json("/product_cat", {"per_page": 100, "_fields": "id,name,slug"})
    return {item["id"]: (html.unescape(item["name"]), item["slug"]) for item in data}  # type: ignore[index]


def load_organizers(ids: set[int]) -> dict[int, tuple[str, str]]:
    """id thẻ (đơn vị tổ chức) → (tên, slug)."""
    result: dict[int, tuple[str, str]] = {}
    id_list = sorted(ids)
    for start in range(0, len(id_list), 50):
        chunk = id_list[start : start + 50]
        data, _ = get_json(
            "/product_tag",
            {"include": ",".join(map(str, chunk)), "per_page": 100, "_fields": "id,name,slug"},
        )
        for item in data:  # type: ignore[union-attr]
            result[item["id"]] = (html.unescape(item["name"]), item["slug"])
        time.sleep(DELAY_SECONDS)
    return result


def to_row(
    item: dict[str, object],
    categories: dict[int, tuple[str, str]],
    scraped_on: date,
) -> dict[str, object]:
    """Rút gọn một chiến dịch thành một dòng số liệu (không giữ nội dung câu chuyện)."""
    funding = item.get("wpcf_product") or {}
    acf = item.get("acf") or {}
    assert isinstance(funding, dict) and isinstance(acf, dict)
    title = plain_text(item["title"]["rendered"])  # type: ignore[index]
    content = item.get("content", {}).get("rendered", "")  # type: ignore[union-attr]
    campaign_html = str(item.get("wpcf_single_campaign") or "")

    goal = to_int(funding.get("funding_goal"))
    raised = to_int(funding.get("total_raised")) or 0
    days_remaining = to_int(funding.get("days_remaining")) or 0
    published = datetime.fromisoformat(str(item["date"]))
    backers_match = _BACKERS.search(campaign_html)

    cat_ids = list(item.get("product_cat") or [])  # type: ignore[arg-type]
    category, category_slug = categories.get(cat_ids[0], ("", "")) if cat_ids else ("", "")
    tag_ids = list(item.get("product_tag") or [])  # type: ignore[arg-type]

    is_open = days_remaining > 0
    end_date = scraped_on + timedelta(days=days_remaining) if is_open else None
    return {
        "id": item["id"],
        "link": item.get("link", ""),
        "title": title,
        "name_words": word_count(title),
        "published_at": published.isoformat(),
        "modified_at": str(item.get("modified", "")),
        "category": category,
        "category_slug": category_slug,
        "organizer": str(funding.get("display_name", "")).strip(),
        "organizer_slug": tag_ids[0] if tag_ids else "",
        "goal_amount": goal,
        "raised_amount": raised,
        "raised_ratio": round(raised / goal, 4) if goal else None,
        "backers": to_int(backers_match.group(1)) if backers_match else None,
        "days_remaining": days_remaining,
        "status": "open" if is_open else "closed",
        "estimated_end_date": end_date.isoformat() if end_date else "",
        "estimated_duration_days": (end_date - published.date()).days if end_date else "",
        "reached_goal": int(raised >= goal) if goal else "",
        "is_paused": int(bool(acf.get("is_pause"))),
        "project_is_done": int(bool(acf.get("project_is_done"))),
        "is_featured": int(str(acf.get("is_featured", "0")) == "1"),
        "story_words": word_count(plain_text(str(content))),
        "image_count": len(_IMG.findall(str(content))),
        "has_video": int(bool(_VIDEO.search(str(content)))),
    }


def main() -> int:
    """Thu thập toàn bộ chiến dịch (hoặc ``--limit`` chiến dịch đầu) rồi ghi CSV + SOURCE.json."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--limit", type=int, default=0, help="chỉ lấy N chiến dịch đầu (thử nhanh)")
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    scraped_at = datetime.now(UTC)
    scraped_on = (scraped_at + timedelta(hours=7)).date()  # ngày theo giờ Việt Nam

    print("Tải danh sách lĩnh vực…", flush=True)
    categories = load_categories()
    time.sleep(DELAY_SECONDS)

    rows: list[dict[str, object]] = []
    page, total_pages = 1, 1
    while page <= total_pages:
        data, headers = get_json(
            "/product",
            {
                "per_page": PER_PAGE,
                "page": page,
                "orderby": "id",
                "order": "asc",
                "_fields": FIELDS,
            },
        )
        total_pages = int(headers.get("x-wp-totalpages", "1"))
        total = headers.get("x-wp-total", "?")
        for item in data:  # type: ignore[union-attr]
            rows.append(to_row(item, categories, scraped_on))
        print(f"Trang {page}/{total_pages}: {len(rows)}/{total} chiến dịch", flush=True)
        if args.limit and len(rows) >= args.limit:
            rows = rows[: args.limit]
            break
        page += 1
        time.sleep(DELAY_SECONDS)

    tag_ids = {int(row["organizer_slug"]) for row in rows if row["organizer_slug"] != ""}
    if tag_ids:
        print(f"Tải tên {len(tag_ids)} đơn vị tổ chức…", flush=True)
        organizers = load_organizers(tag_ids)
        for row in rows:
            tag_id = row["organizer_slug"]
            if tag_id != "":
                name, slug = organizers.get(int(tag_id), ("", ""))
                row["organizer_slug"] = slug
                row["organizer"] = row["organizer"] or name

    csv_path = OUT_DIR / "givenow_campaigns.csv"
    with csv_path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=COLUMNS)
        writer.writeheader()
        writer.writerows(rows)

    closed = [row for row in rows if row["status"] == "closed" and row["goal_amount"]]
    reached = sum(int(row["reached_goal"]) for row in closed)
    source = {
        "name": "GiveNow (givenow.vn) — chiến dịch gây quỹ từ thiện Việt Nam",
        "url": "https://givenow.vn/",
        "method": "WordPress REST API công khai /wp-json/wp/v2/product (robots.txt không chặn)",
        "scraped_at": scraped_at.isoformat(timespec="seconds"),
        "rows": len(rows),
        "closed_with_goal": len(closed),
        "closed_reached_goal": reached,
        "privacy": (
            "Chỉ số liệu cấp chiến dịch; không lưu nội dung câu chuyện hay thông tin người ủng hộ."
        ),
        "label_note": (
            "reached_goal = số đã nhận ≥ mục tiêu tại thời điểm thu thập. GiveNow không theo kiểu "
            "tất cả hoặc không; chiến dịch đã đóng không có ngày kết thúc trong API nên "
            "estimated_duration_days chỉ có cho chiến dịch còn mở."
        ),
        "files": [csv_path.name],
    }
    (OUT_DIR / "SOURCE.json").write_text(
        json.dumps(source, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    print(f"\nĐã ghi {len(rows)} chiến dịch → {csv_path}")
    print(f"Đã đóng có mục tiêu: {len(closed)}, đạt mục tiêu: {reached}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
