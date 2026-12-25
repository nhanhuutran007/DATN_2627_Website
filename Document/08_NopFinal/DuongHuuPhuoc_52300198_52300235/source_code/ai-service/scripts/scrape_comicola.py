"""Thu thập số liệu tổng hợp các dự án gây quỹ trên Comicola (crowdfunding.comicola.com).

Comicola là nền tảng gây quỹ cho truyện tranh, sách, hoạt hình, phim, boardgame… của Việt Nam,
chạy WordPress + plugin gây quỹ như GiveNow. Danh sách dự án lấy qua REST API công khai
(``/wp-json/wp/v2/product``, ``robots.txt`` chỉ chặn trang quản trị và giỏ hàng), mỗi lần 10 dự
án, nghỉ vài giây giữa các lần gọi.

Chỉ lưu số liệu cấp dự án (mục tiêu, số đã nhận, tổng người ủng hộ, số mức quà, lĩnh vực, người
tạo, ngày đăng, số ngày còn lại, số từ/ảnh/video của phần giới thiệu); không lưu danh sách người
ủng hộ. Kết quả ở ``data/datasets/comicola/`` (bị Git bỏ qua). Chạy từ thư mục ``ai-service``::

    ..\\scripts\\python-ai.cmd -X utf8 scripts/scrape_comicola.py

Giống GiveNow, API không trả ngày kết thúc của dự án đã đóng nên thời hạn gây quỹ chỉ suy ra
được cho dự án còn mở.
"""

from __future__ import annotations

import csv
import html
import json
import re
import sys
import time
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from scrape_givenow import (  # noqa: E402
    _IMG,
    _VIDEO,
    DELAY_SECONDS,
    PER_PAGE,
    get_json,
    plain_text,
    to_int,
    word_count,
)

BASE = "https://crowdfunding.comicola.com/wp-json/wp/v2"
OUT_DIR = Path(__file__).resolve().parents[1] / "data" / "datasets" / "comicola"
FIELDS = "id,date,modified,link,title,product_cat,wpcf_product,content,wpcf_single_campaign"
# Danh mục dùng để xếp trang chủ, không phải lĩnh vực của dự án.
NON_TOPIC_CATEGORIES = {"du-an", "noi-bat", "home-featured", "dang-dien-ra", "uncategorized"}

COLUMNS = [
    "id",
    "link",
    "title",
    "name_words",
    "published_at",
    "modified_at",
    "category",
    "category_slug",
    "creator",
    "goal_amount",
    "raised_amount",
    "raised_ratio",
    "backers",
    "reward_tiers",
    "days_remaining",
    "status",
    "estimated_end_date",
    "estimated_duration_days",
    "reached_goal",
    "story_words",
    "image_count",
    "has_video",
]

_BACKERS = re.compile(r"([\d.,]+)\s*</span>\s*Người ủng hộ")
_REWARD = re.compile(r"Ủng hộ nhận quà|wpneo-reward|reward_", re.IGNORECASE)
_REWARD_BACKERS = re.compile(r"\d+\s*Người ủng hộ")


def load_categories() -> dict[int, tuple[str, str]]:
    """id danh mục → (tên, slug)."""
    data, _ = get_json("/product_cat", {"per_page": 100, "_fields": "id,name,slug"}, base=BASE)
    return {item["id"]: (html.unescape(item["name"]), item["slug"]) for item in data}  # type: ignore[index]


def to_row(
    item: dict[str, object],
    categories: dict[int, tuple[str, str]],
    scraped_on: date,
) -> dict[str, object]:
    """Rút gọn một dự án thành một dòng số liệu."""
    funding = item.get("wpcf_product") or {}
    assert isinstance(funding, dict)
    title = plain_text(item["title"]["rendered"])  # type: ignore[index]
    content = str(item.get("content", {}).get("rendered", ""))  # type: ignore[union-attr]
    campaign_html = str(item.get("wpcf_single_campaign") or "")

    goal = to_int(funding.get("funding_goal"))
    raised = to_int(funding.get("total_raised")) or 0
    days_remaining = to_int(funding.get("days_remaining")) or 0
    published = datetime.fromisoformat(str(item["date"]))
    backers = _BACKERS.search(campaign_html)

    topics = [
        categories[cat_id]
        for cat_id in list(item.get("product_cat") or [])  # type: ignore[arg-type]
        if cat_id in categories and categories[cat_id][1] not in NON_TOPIC_CATEGORIES
    ]
    category, category_slug = topics[0] if topics else ("", "")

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
        "creator": str(funding.get("display_name", "")).strip(),
        "goal_amount": goal,
        "raised_amount": raised,
        "raised_ratio": round(raised / goal, 4) if goal else None,
        "backers": to_int(backers.group(1)) if backers else None,
        # Mỗi mức quà hiện một dòng "N Người ủng hộ"; dòng tổng ở đầu trang đã bị trừ ra.
        "reward_tiers": max(len(_REWARD_BACKERS.findall(plain_text(campaign_html))) - 1, 0),
        "days_remaining": days_remaining,
        "status": "open" if is_open else "closed",
        "estimated_end_date": end_date.isoformat() if end_date else "",
        "estimated_duration_days": (end_date - published.date()).days if end_date else "",
        "reached_goal": int(raised >= goal) if goal else "",
        "story_words": word_count(plain_text(content)),
        "image_count": len(_IMG.findall(content)),
        "has_video": int(bool(_VIDEO.search(content))),
    }


def main() -> int:
    """Thu thập toàn bộ dự án rồi ghi CSV + SOURCE.json."""
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    scraped_at = datetime.now(UTC)
    scraped_on = (scraped_at + timedelta(hours=7)).date()

    print("Tải danh mục…", flush=True)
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
            base=BASE,
        )
        total_pages = int(headers.get("x-wp-totalpages", "1"))
        for item in data:  # type: ignore[union-attr]
            rows.append(to_row(item, categories, scraped_on))
        print(
            f"Trang {page}/{total_pages}: {len(rows)}/{headers.get('x-wp-total', '?')} dự án",
            flush=True,
        )
        page += 1
        time.sleep(DELAY_SECONDS)

    csv_path = OUT_DIR / "comicola_campaigns.csv"
    with csv_path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=COLUMNS)
        writer.writeheader()
        writer.writerows(rows)

    closed = [row for row in rows if row["status"] == "closed" and row["goal_amount"]]
    reached = sum(int(row["reached_goal"]) for row in closed)
    source = {
        "name": "Comicola Crowdfunding (crowdfunding.comicola.com) — gây quỹ sáng tạo Việt Nam",
        "url": "https://crowdfunding.comicola.com/",
        "method": "WordPress REST API công khai /wp-json/wp/v2/product (robots.txt không chặn)",
        "scraped_at": scraped_at.isoformat(timespec="seconds"),
        "rows": len(rows),
        "closed_with_goal": len(closed),
        "closed_reached_goal": reached,
        "privacy": "Chỉ số liệu cấp dự án; không lưu danh sách hay thông tin người ủng hộ.",
        "label_note": (
            "reached_goal = số đã nhận ≥ mục tiêu tại thời điểm thu thập. API không có ngày kết "
            "thúc của dự án đã đóng nên estimated_duration_days chỉ có cho dự án còn mở."
        ),
        "files": [csv_path.name],
    }
    (OUT_DIR / "SOURCE.json").write_text(
        json.dumps(source, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    print(f"\nĐã ghi {len(rows)} dự án → {csv_path}")
    print(f"Đã đóng có mục tiêu: {len(closed)}, đạt mục tiêu: {reached}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
