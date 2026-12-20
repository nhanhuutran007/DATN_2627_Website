"""Thu thập dữ liệu cấp dự án của Comicola Crowdfunding (crowdfunding.comicola.com) làm tập kiểm chứng Việt Nam.

Comicola là nền tảng gây quỹ cộng đồng đổi quà (truyện tranh, sách, hoạt hình, boardgame) của Việt Nam, cùng
kiểu với Kickstarter mà mô hình dự đoán thành công đang học. Tập này dùng để ĐO mô hình trên dự án Việt Nam
(khoảng vài chục dự án — không đủ để huấn luyện).

Nguyên tắc thu thập:
- ``robots.txt`` cho phép trang ``/campaign/`` và ``/all-campaigns/``; điều khoản sử dụng không cấm thu thập tự động.
- Chỉ lấy thông tin CẤP DỰ ÁN đang công khai. Trang dự án có bảng người ủng hộ (tên, số điện thoại che một phần):
  script cắt bỏ phần đó ngay khi tải về, trước mọi bước phân tích, và không lưu HTML.
- Giãn ``--delay`` giây giữa các yêu cầu (mặc định 2 giây), User-Agent ghi rõ mục đích học thuật.

Các trường (``comicola_campaigns.csv``):
- ``slug``, ``url``, ``title``, ``category`` (mọi thẻ lĩnh vực của trang, nối "|")
- ``category_main``: lĩnh vực chính, bỏ các thẻ chung của trang ("Dự án", "Nổi bật", "Trang chủ", "Uncategorized")
- ``contest_batch``: 1 nếu thuộc đợt "Sáng tạo Liên Quân" (nhiều dự án cùng mở một ngày trong một chương trình,
  không phải dự án gây quỹ độc lập) — nên báo kết quả cả khi có và khi bỏ nhóm này
- ``goal_vnd``, ``raised_vnd``, ``percent`` (số trên trang), ``backers``, ``interested`` (số người quan tâm)
- ``days_left``, ``ended`` (trang ghi "Dự án đã kết thúc"), ``succeeded`` (chỉ với dự án đã kết thúc: đã gây ≥ mục tiêu;
  nhãn "Thành công" trên trang hiện cho mọi dự án kể cả 0% nên KHÔNG dùng)
- ``date_published``, ``date_modified`` (JSON-LD của trang; ngày đăng trang — mốc gần đúng của ngày ra mắt, trang
  không có ngày bắt đầu/kết thúc gây quỹ)
- ``reward_count``, ``reward_min_vnd``, ``reward_max_vnd``, ``has_video``, ``description_words``, ``name_words``
- ``scraped_at``

Chạy từ thư mục ``ai-service``::

    python scripts/scrape_comicola.py                 # ghi data/vn/comicola_campaigns.csv + SOURCE.json
    python scripts/scrape_comicola.py --limit 3       # thử vài dự án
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
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

BASE = "https://crowdfunding.comicola.com"
USER_AGENT = "Mozilla/5.0 (compatible; GopMamResearch/0.1; academic thesis project, campaign-level data only)"
OUT_DIR = Path(__file__).resolve().parent.parent / "data" / "vn"
FIELDS = [
    "slug", "url", "title", "category", "category_main", "contest_batch", "goal_vnd", "raised_vnd", "percent", "backers", "interested",
    "days_left", "ended", "succeeded", "date_published", "date_modified", "reward_count", "reward_min_vnd",
    "reward_max_vnd", "has_video", "description_words", "name_words", "scraped_at",
]


GENERIC_TAGS = {"dự án", "nổi bật", "trang chủ", "uncategorized @vi", "uncategorized"}
CONTEST_TAGS = {"sáng tạo liên quân"}


def derive(row: dict) -> dict:
    """Cột suy ra từ ``category`` (tính lại được bằng ``--rebuild`` mà không cần tải lại trang)."""
    tags = [tag for tag in str(row.get("category") or "").split("|") if tag]
    specific = [tag for tag in tags if tag.lower() not in GENERIC_TAGS]
    row["contest_batch"] = int(any(tag.lower() in CONTEST_TAGS for tag in tags))
    row["category_main"] = specific[0] if specific else "Khác"
    return row


def fetch(url: str) -> str:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept-Language": "vi"})
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read().decode("utf-8", errors="replace")


def div_span(page: str, marker: str) -> tuple[int, int] | None:
    """Vị trí [đầu, cuối) của thẻ ``<div …>`` chứa ``marker`` trong thẻ mở, tính đúng cặp div lồng nhau."""
    at = page.find(marker)
    if at < 0:
        return None
    start = page.rfind("<div", 0, at)
    depth, pos = 0, start
    for match in re.finditer(r"<div|</div>", page[start:]):
        depth += 1 if match.group(0) == "<div" else -1
        if depth == 0:
            pos = start + match.end()
            return start, pos
    return start, len(page)


def div_html(page: str, marker: str) -> str:
    span = div_span(page, marker)
    return page[span[0] : span[1]] if span else ""


def strip_backers(page: str) -> str:
    """Cắt bỏ tab "Danh sách ủng hộ" (tên, số điện thoại của người ủng hộ) trước khi phân tích."""
    span = div_span(page, 'id="wpneo-tab-baker_list"')
    if span:
        page = page[: span[0]] + page[span[1] :]
    # Phòng khi cấu trúc khác: bỏ mọi bảng có cột "Số điện thoại".
    return re.sub(r"<table[\s\S]*?</table>", lambda m: "" if "điện thoại" in m.group(0) else m.group(0), page)


def text_of(fragment: str) -> str:
    fragment = re.sub(r"<(script|style)[\s\S]*?</\1>", " ", fragment)
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()


def money(value: str) -> int:
    return int(re.sub(r"[^\d]", "", value) or 0)


def section(page: str, class_name: str) -> str:
    return div_html(page, f'class="{class_name}')


def campaign_urls(limit_pages: int = 50) -> list[str]:
    """Đọc lần lượt các trang danh sách ``/all-campaigns/page/N/`` tới khi hết dự án mới."""
    seen: list[str] = []
    for page_no in range(1, limit_pages + 1):
        url = f"{BASE}/all-campaigns/" if page_no == 1 else f"{BASE}/all-campaigns/page/{page_no}/"
        try:
            page = fetch(url)
        except urllib.error.HTTPError as error:
            if error.code == 404:
                break
            raise
        found = re.findall(r'href="(https://crowdfunding\.comicola\.com/campaign/[^"?#]+/)"', page)
        fresh = [u for u in dict.fromkeys(found) if u not in seen]
        if not fresh:
            break
        seen.extend(fresh)
        print(f"  trang danh sách {page_no}: +{len(fresh)} dự án", file=sys.stderr)
        time.sleep(ARGS.delay)
    return seen


def parse_campaign(url: str, page: str) -> dict:
    page = strip_backers(page)
    summary = text_of(section(page, "wpneo-campaign-summary"))
    title_block = text_of(section(page, "wpneo-campaign-title"))
    raised = re.search(r"([\d,.]+)\s*₫\s*Đã ủng hộ", summary)
    goal = re.search(r"([\d,.]+)\s*₫\s*Mục tiêu", summary)
    percent = re.search(r"Raised Percent\s*:\s*([\d.,]+)\s*%", text_of(section(page, "wpneo-raised-percent")))
    backers = re.search(r"([\d,.]+)\s*Người ủng hộ", summary)
    interested = re.search(r"([\d,.]+)\s*Người quan tâm", summary)
    info = text_of(section(page, "wpneo-campaign-single-left-info"))
    days_left = re.search(r"(\d+)\s*ngày còn lại", info)
    ended = "Dự án đã kết thúc" in info

    title_match = re.search(r'<meta property="og:title" content="([^"]+)"', page)
    title = html.unescape(title_match.group(1)).replace(" - Comicola Crowdfunding", "").strip() if title_match else title_block
    # Lĩnh vực: danh sách ``ul.thm-single-category`` (có thể nhiều mục, nối bằng "|").
    category_list = re.search(r'<ul class="thm-single-category">([\s\S]*?)</ul>', page)
    category = "|".join(
        dict.fromkeys(
            name
            for name in (text_of(span) for span in re.findall(r"<span>([\s\S]*?)</span>", category_list.group(1)))
            if name and "featured" not in name.lower()  # mục "Home Featured" của trang chủ, không phải lĩnh vực
        )
    ) if category_list else ""

    published = re.search(r'"datePublished":"([^"]+)"', page)
    modified = re.search(r'"dateModified":"([^"]+)"', page)
    rewards = [money(m) for m in re.findall(
        r'class="patrios-reward-cont">\s*<h3>\s*<span class="woocommerce-Price-amount amount">(?:<bdi>)?\s*([\d,.]+)', page)]
    # Khối mô tả có thẻ đóng lệch: cắt từ đầu khối tới cột mức quà / tab kế tiếp / chân trang.
    story_start = page.find('class="tab-description')
    story = ""
    if story_start >= 0:
        ends = [i for i in (page.find(marker, story_start) for marker in ('class="tab-rewards', 'id="wpneo-tab-', "<footer")) if i > 0]
        story = page[story_start : min(ends) if ends else story_start + 100_000]
    main = section(page, "wpneocf-container")
    has_video = bool(re.search(r"youtube\.com/(embed|watch)|youtu\.be/|vimeo\.com|<video", main))

    goal_vnd = money(goal.group(1)) if goal else None
    raised_vnd = money(raised.group(1)) if raised else None
    succeeded = None
    if ended and goal_vnd:
        succeeded = int((raised_vnd or 0) >= goal_vnd)
    return derive({
        "slug": url.rstrip("/").rsplit("/", 1)[-1],
        "url": url,
        "title": title,
        "category": category,
        "goal_vnd": goal_vnd,
        "raised_vnd": raised_vnd,
        "percent": float(percent.group(1).replace(",", "")) if percent else None,
        "backers": money(backers.group(1)) if backers else None,
        "interested": money(interested.group(1)) if interested else None,
        "days_left": int(days_left.group(1)) if days_left else None,
        "ended": int(ended),
        "succeeded": succeeded,
        "date_published": published.group(1) if published else None,
        "date_modified": modified.group(1) if modified else None,
        "reward_count": len(rewards),
        "reward_min_vnd": min(rewards) if rewards else None,
        "reward_max_vnd": max(rewards) if rewards else None,
        "has_video": int(has_video),
        "description_words": len(text_of(story).split()),
        "name_words": len(title.split()),
        "scraped_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    })


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    csv_path = OUT_DIR / "comicola_campaigns.csv"
    if ARGS.rebuild:
        with csv_path.open(encoding="utf-8-sig", newline="") as handle:
            rows = [derive(row) for row in csv.DictReader(handle)]
        with csv_path.open("w", encoding="utf-8-sig", newline="") as handle:
            writer = csv.DictWriter(handle, fieldnames=FIELDS)
            writer.writeheader()
            writer.writerows({field: row.get(field) for field in FIELDS} for row in rows)
        print(f"Đã tính lại cột suy ra cho {len(rows)} dự án.", file=sys.stderr)
        return
    print("Đọc danh sách dự án…", file=sys.stderr)
    urls = campaign_urls()
    if ARGS.limit:
        urls = urls[: ARGS.limit]
    rows, failed = [], []
    for index, url in enumerate(urls, 1):
        try:
            row = parse_campaign(url, fetch(url))
            rows.append(row)
            print(f"  [{index}/{len(urls)}] {row['slug']}: {row['raised_vnd']}/{row['goal_vnd']} ₫, kết thúc={row['ended']}", file=sys.stderr)
        except (urllib.error.URLError, TimeoutError) as error:
            failed.append({"url": url, "error": str(error)})
            print(f"  [{index}/{len(urls)}] LỖI {url}: {error}", file=sys.stderr)
        time.sleep(ARGS.delay)

    with csv_path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)
    ended = [r for r in rows if r["ended"] and r["succeeded"] is not None]
    source = {
        "name": "Comicola Crowdfunding — dự án gây quỹ cộng đồng đổi quà tại Việt Nam",
        "url": f"{BASE}/all-campaigns/",
        "collected_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "method": "Đọc trang danh sách và trang dự án công khai (robots.txt cho phép); chỉ lấy thông tin cấp dự án, bỏ bảng người ủng hộ.",
        "rows": len(rows),
        "ended_with_label": len(ended),
        "succeeded": sum(r["succeeded"] for r in ended),
        "contest_batch_rows": sum(r["contest_batch"] for r in rows),
        "failed_requests": failed,
        "notes": [
            "Nhãn 'Thành công' trên trang hiện cho mọi dự án (kể cả 0%); succeeded tự tính = đã kết thúc và đã gây >= mục tiêu.",
            "Không có ngày bắt đầu/kết thúc gây quỹ; date_published là ngày đăng trang (mốc gần đúng của ngày ra mắt).",
            "contest_batch = đợt 'Sáng tạo Liên Quân' (mở cùng ngày 24/05/2022, đều không đạt mục tiêu): báo kết quả cả khi có và khi bỏ.",
            "Không chứa dữ liệu cá nhân của người ủng hộ.",
        ],
    }
    (OUT_DIR / "comicola_SOURCE.json").write_text(json.dumps(source, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Đã ghi {len(rows)} dự án vào {csv_path} ({len(ended)} đã kết thúc có nhãn, {source['succeeded']} thành công).", file=sys.stderr)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("--delay", type=float, default=2.0, help="Số giây chờ giữa hai yêu cầu (mặc định 2)")
    parser.add_argument("--limit", type=int, default=0, help="Chỉ lấy N dự án đầu (để thử)")
    parser.add_argument("--rebuild", action="store_true", help="Chỉ tính lại cột suy ra từ CSV đã có, không tải trang")
    ARGS = parser.parse_args()
    main()
