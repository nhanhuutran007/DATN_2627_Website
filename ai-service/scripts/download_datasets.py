"""Tải các bộ dữ liệu công khai dùng huấn luyện mô hình AI về ``ai-service/data/datasets/``.

Mỗi bộ nằm trong một thư mục con, kèm ``SOURCE.json`` (nguồn, giấy phép, ngày tải, kích thước,
SHA-256 từng file) và ``_xem_nhanh/`` (1.000 dòng đầu dạng CSV để mở bằng Excel khi trình bày).
Sau mỗi lần chạy, ``MANIFEST.md`` ở thư mục gốc được viết lại từ các ``SOURCE.json``.

Thư mục này bị Git bỏ qua (vài GB). Chạy từ thư mục ``ai-service``::

    ..\\scripts\\python-ai.cmd scripts/download_datasets.py                 # tất cả
    ..\\scripts\\python-ai.cmd scripts/download_datasets.py kiva webrobots  # chọn bộ
    ..\\scripts\\python-ai.cmd scripts/download_datasets.py --manifest-only

Bộ trên Kaggle cần token: biến môi trường ``KAGGLE_API_TOKEN`` (token ``KGAT_…``), hoặc
``~/.kaggle/access_token``, hoặc ``~/.kaggle/kaggle.json`` (``username`` + ``key``). Cuộc thi
IEEE-CIS phải bấm *Accept* luật trên Kaggle trước khi tải.
"""

from __future__ import annotations

import argparse
import base64
import csv
import gzip
import hashlib
import io
import json
import os
import re
import sys
import urllib.error
import urllib.request
import zipfile
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "data" / "datasets"
USER_AGENT = "gopmam-dataset-downloader/1.0"
KAGGLE_API = "https://www.kaggle.com/api/v1"
WEBROBOTS_PAGE = "https://webrobots.io/kickstarter-datasets/"
WEBROBOTS_PATTERN = re.compile(
    r"https://s3\.amazonaws\.com/weruns/forfun/Kickstarter/"
    r"Kickstarter_(\d{4})-(\d{2})-(\d{2})T[0-9_]+Z\.json\.gz"
)
SAMPLE_ROWS = 1000
# Cột của bản Web Robots đưa vào file xem nhanh (bản gốc là JSON lồng nhau, rất nhiều cột).
WEBROBOTS_SAMPLE_COLUMNS = [
    "id",
    "name",
    "blurb",
    "category",
    "goal",
    "currency",
    "static_usd_rate",
    "country",
    "launched_at",
    "deadline",
    "state",
    "creator_id",
    "has_video",
    "staff_pick",
    "backers_count",
    "usd_pledged",
]


@dataclass(frozen=True)
class Dataset:
    """Một bộ dữ liệu: nguồn tải và cách nó được dùng trong đồ án."""

    name: str
    title: str
    kind: str  # kaggle-dataset | kaggle-competition | webrobots
    slug: str
    page: str
    used_for: str
    label: str
    notes: list[str] = field(default_factory=list)


DATASETS: dict[str, Dataset] = {
    "kickstarter_kaggle": Dataset(
        name="kickstarter_kaggle",
        title="Kickstarter Projects 2009–2018 (Kaggle kemical/kickstarter-projects)",
        kind="kaggle-dataset",
        slug="kemical/kickstarter-projects",
        page="https://www.kaggle.com/datasets/kemical/kickstarter-projects",
        used_for="Dự đoán khả năng thành công (mô hình đang chạy, mục 2 notebook)",
        label="state = successful (1) / failed (0)",
    ),
    "kickstarter_webrobots": Dataset(
        name="kickstarter_webrobots",
        title="Kickstarter — bản thu thập hằng tháng của Web Robots (2018–nay)",
        kind="webrobots",
        slug="webrobots",
        page=WEBROBOTS_PAGE,
        used_for=(
            "Dự đoán khả năng thành công: dữ liệu mới hơn + đặc trưng có video, "
            "kinh nghiệm người tạo (mục 2 notebook)"
        ),
        label="state cuối cùng = successful (1) / failed (0), gộp nhiều đợt thu thập theo id",
        notes=[
            "Web Robots công bố miễn phí, không ghi giấy phép cụ thể: chỉ dùng cho học tập, "
            "không phát hành lại.",
            "Mỗi đợt chỉ là ảnh chụp trang khám phá của Kickstarter: dự án thất bại xuất hiện "
            "ít hơn thực tế, nên gộp nhiều đợt và nêu rõ độ lệch khi báo cáo.",
        ],
    ),
    "kiva": Dataset(
        name="kiva",
        title="Kiva Crowdfunding (Kaggle kiva/data-science-for-good-kiva-crowdfunding)",
        kind="kaggle-dataset",
        slug="kiva/data-science-for-good-kiva-crowdfunding",
        page="https://www.kaggle.com/datasets/kiva/data-science-for-good-kiva-crowdfunding",
        used_for=(
            "Mô hình riêng cho nhóm sinh kế/xã hội "
            "(thử nghiệm, đã bỏ khỏi notebook từ 2026.12-real.5)"
        ),
        label="khoản vay được góp đủ (1) / hết hạn khi chưa đủ (0): funded_amount < loan_amount",
    ),
    "ieee_cis": Dataset(
        name="ieee_cis",
        title="IEEE-CIS Fraud Detection (cuộc thi Kaggle ieee-fraud-detection)",
        kind="kaggle-competition",
        slug="ieee-fraud-detection",
        page="https://www.kaggle.com/competitions/ieee-fraud-detection/data",
        used_for="Phát hiện giao dịch bất thường (mục 3 notebook)",
        label="isFraud",
        notes=["Luật cuộc thi: chỉ dùng phi thương mại, không phát hành lại dữ liệu."],
    ),
    "donorschoose": Dataset(
        name="donorschoose",
        title="DonorsChoose.org (Kaggle hanselhansel/donorschoose)",
        kind="kaggle-dataset",
        slug="hanselhansel/donorschoose",
        page="https://www.kaggle.com/datasets/hanselhansel/donorschoose",
        used_for=("Gợi ý dự án (độ tương đồng lĩnh vực, mục 4) và mô hình riêng Giáo dục (mục 5)"),
        label="Project Current Status = Fully Funded (1) / Expired (0)",
    ),
}


# ---------------------------------------------------------------- HTTP


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: D401
        return None


def kaggle_auth_header() -> str:
    """Header Authorization cho Kaggle API (không bao giờ in token ra màn hình)."""
    token = os.environ.get("KAGGLE_API_TOKEN", "").strip()
    access_file = Path.home() / ".kaggle" / "access_token"
    if not token and access_file.exists():
        token = access_file.read_text(encoding="utf-8").strip()
    if token:
        return f"Bearer {token}"
    legacy = Path.home() / ".kaggle" / "kaggle.json"
    if legacy.exists():
        creds = json.loads(legacy.read_text(encoding="utf-8"))
        pair = f"{creds['username']}:{creds['key']}".encode()
        return "Basic " + base64.b64encode(pair).decode()
    raise SystemExit(
        "Thiếu token Kaggle: đặt biến KAGGLE_API_TOKEN, hoặc tạo ~/.kaggle/access_token "
        "hoặc ~/.kaggle/kaggle.json."
    )


def kaggle_get(path: str, *, follow: bool = True) -> tuple[int, dict, bytes | None, str | None]:
    """Gọi Kaggle API. Trả (status, headers, body, location chuyển hướng)."""
    request = urllib.request.Request(
        f"{KAGGLE_API}{path}",
        headers={"Authorization": kaggle_auth_header(), "User-Agent": USER_AGENT},
    )
    opener = urllib.request.build_opener(_NoRedirect)
    try:
        response = opener.open(request, timeout=60)
        return response.status, dict(response.headers), response.read(), None
    except urllib.error.HTTPError as error:
        if error.code in (301, 302, 303, 307, 308):
            return error.code, dict(error.headers), None, error.headers.get("Location")
        body = error.read().decode("utf-8", "replace")[:300]
        raise SystemExit(f"Kaggle trả {error.code} cho {path}: {body}") from error


def stream_to_file(url: str, target: Path, headers: dict[str, str] | None = None) -> None:
    """Tải về file .part rồi đổi tên (không để lại file dở khi bị ngắt)."""
    partial = target.with_name(target.name + ".part")
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, **(headers or {})})
    with urllib.request.urlopen(request, timeout=120) as response, partial.open("wb") as out:
        total = int(response.headers.get("Content-Length") or 0)
        done = 0
        while chunk := response.read(1 << 20):
            out.write(chunk)
            done += len(chunk)
            if total:
                print(f"\r  {target.name}: {done / total:6.1%} của {total / 1e6:,.0f} MB", end="")
        print()
    partial.replace(target)


# ---------------------------------------------------------------- nguồn


def kaggle_meta(dataset: Dataset) -> dict:
    """Giấy phép + phiên bản của bộ dữ liệu trên Kaggle (cuộc thi: link luật)."""
    if dataset.kind == "kaggle-competition":
        return {"rules": f"https://www.kaggle.com/competitions/{dataset.slug}/rules"}
    _, _, body, _ = kaggle_get(f"/datasets/view/{dataset.slug}")
    view = json.loads(body or b"{}")
    licenses = [view.get("licenseName")] + [item.get("name") for item in view.get("licenses", [])]
    return {
        "license": sorted({name for name in licenses if name}),
        "kaggle_title": view.get("title"),
        "kaggle_last_updated": view.get("lastUpdated"),
        "kaggle_version": view.get("currentVersionNumber"),
    }


def download_kaggle(dataset: Dataset, folder: Path) -> dict:
    if dataset.kind == "kaggle-competition":
        path = f"/competitions/data/download-all/{dataset.slug}"
    else:
        path = f"/datasets/download/{dataset.slug}"
    meta = kaggle_meta(dataset)
    status, _, body, location = kaggle_get(path)
    archive = folder / "_download.zip"
    if location:  # link ký sẵn của Google Storage: tải KHÔNG kèm header Authorization
        stream_to_file(location, archive)
    elif body:
        archive.write_bytes(body)
    else:
        raise SystemExit(f"Kaggle không trả dữ liệu cho {dataset.slug} (HTTP {status})")
    with zipfile.ZipFile(archive) as zf:
        zf.extractall(folder)
    archive.unlink()
    return meta


def remote_size(url: str) -> int:
    """Dung lượng file trên S3 (HEAD), 0 nếu không đọc được."""
    request = urllib.request.Request(url, method="HEAD", headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return int(response.headers.get("Content-Length") or 0)
    except (urllib.error.URLError, TimeoutError, ValueError):
        return 0


def webrobots_snapshots(selection: str) -> list[tuple[str, str]]:
    """(nhãn yyyy-mm-dd, url) theo lựa chọn: ``yearly`` | ``latest`` | ``all`` | ``2024-12,…``."""
    request = urllib.request.Request(WEBROBOTS_PAGE, headers={"User-Agent": USER_AGENT})
    html = urllib.request.urlopen(request, timeout=60).read().decode("utf-8", "replace")
    found: dict[str, str] = {}
    for match in WEBROBOTS_PATTERN.finditer(html):
        found.setdefault("-".join(match.groups()), match.group(0))
    dates = sorted(found)
    if not dates:
        raise SystemExit(f"Không tìm thấy link dữ liệu trên {WEBROBOTS_PAGE}")
    if selection == "all":
        chosen = dates
    elif selection == "latest":
        chosen = dates[-1:]
    elif selection == "yearly":
        # Đợt ĐẦY ĐỦ NHẤT (file lớn nhất) mỗi năm từ 2018 + đợt mới nhất. Nhiều đợt 2021–2023 chỉ
        # thu được vài MB (trang nguồn lỗi), nên không lấy đơn giản đợt cuối năm.
        best: dict[str, tuple[int, str]] = {}
        for day in dates:
            if day >= "2018":
                size = remote_size(found[day])
                if size > best.get(day[:4], (-1, ""))[0]:
                    best[day[:4]] = (size, day)
        chosen = sorted({*(day for _, day in best.values()), dates[-1]})
    else:
        months = {item.strip() for item in selection.split(",") if item.strip()}
        chosen = [day for day in dates if day[:7] in months]
    return [(day, found[day]) for day in chosen]


def download_webrobots(folder: Path, selection: str) -> dict:
    snapshots = webrobots_snapshots(selection)
    for day, url in snapshots:
        target = folder / f"Kickstarter_{day}.json.gz"
        if target.exists():
            print(f"  đã có {target.name}")
            continue
        stream_to_file(url, target)
    return {
        "license": ["Không ghi giấy phép — dữ liệu miễn phí của Web Robots (webrobots.io)"],
        "snapshots": [{"date": day, "url": url} for day, url in snapshots],
    }


# ---------------------------------------------------------------- mô tả + xem nhanh


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while chunk := handle.read(1 << 22):
            digest.update(chunk)
    return digest.hexdigest()


def data_files(folder: Path) -> list[Path]:
    return sorted(
        path
        for path in folder.rglob("*")
        if path.is_file()
        and "_xem_nhanh" not in path.parts
        and path.name != "SOURCE.json"
        and not path.name.endswith(".part")
    )


def webrobots_sample_row(record: dict) -> dict:
    data = record.get("data", record)
    category = data.get("category") or {}
    return {
        "id": data.get("id"),
        "name": data.get("name"),
        "blurb": data.get("blurb"),
        "category": category.get("parent_name") or category.get("name"),
        "goal": data.get("goal"),
        "currency": data.get("currency"),
        "static_usd_rate": data.get("static_usd_rate"),
        "country": data.get("country"),
        "launched_at": _iso(data.get("launched_at")),
        "deadline": _iso(data.get("deadline")),
        "state": data.get("state"),
        "creator_id": (data.get("creator") or {}).get("id"),
        "has_video": data.get("video") is not None,
        "staff_pick": data.get("staff_pick"),
        "backers_count": data.get("backers_count"),
        "usd_pledged": data.get("usd_pledged"),
    }


def _iso(epoch: object) -> str | None:
    if not isinstance(epoch, (int, float)) or epoch <= 0:
        return None
    return datetime.fromtimestamp(epoch, UTC).strftime("%Y-%m-%d %H:%M")


def write_samples(folder: Path) -> list[str]:
    """1.000 dòng đầu mỗi file dữ liệu → ``_xem_nhanh/*.csv`` (UTF-8 có BOM để Excel đọc đúng)."""
    out_dir = folder / "_xem_nhanh"
    out_dir.mkdir(exist_ok=True)
    for stale in out_dir.glob("*.csv"):  # file của dữ liệu đã xóa / tải lại
        stale.unlink()
    written = []
    for path in data_files(folder):
        target = out_dir / (path.name.split(".")[0] + "_1000_dong.csv")
        if path.name.endswith(".json.gz"):
            with (
                gzip.open(path, "rt", encoding="utf-8") as src,
                target.open("w", encoding="utf-8-sig", newline="") as dst,
            ):
                writer = csv.DictWriter(dst, fieldnames=WEBROBOTS_SAMPLE_COLUMNS)
                writer.writeheader()
                for index, line in enumerate(src):
                    if index >= SAMPLE_ROWS:
                        break
                    writer.writerow(webrobots_sample_row(json.loads(line)))
        elif path.suffix.lower() == ".csv":
            with path.open("rb") as raw:
                text = io.TextIOWrapper(raw, encoding="utf-8", errors="replace", newline="")
                rows = csv.reader(text)
                with target.open("w", encoding="utf-8-sig", newline="") as dst:
                    writer = csv.writer(dst)
                    for index, row in enumerate(rows):
                        if index > SAMPLE_ROWS:
                            break
                        writer.writerow(row)
        else:
            continue
        written.append(target.name)
    return written


def describe_folder(dataset: Dataset, folder: Path, meta: dict) -> dict:
    files = [
        {
            "path": path.relative_to(folder).as_posix(),
            "size_bytes": path.stat().st_size,
            "sha256": sha256(path),
        }
        for path in data_files(folder)
    ]
    payload = {
        "name": dataset.name,
        "title": dataset.title,
        "page": dataset.page,
        "used_for": dataset.used_for,
        "label": dataset.label,
        "notes": dataset.notes,
        "downloaded_at": datetime.now(UTC).replace(microsecond=0).isoformat(),
        **meta,
        "files": files,
        "samples": write_samples(folder),
    }
    (folder / "SOURCE.json").write_text(
        json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return payload


def write_manifest() -> Path:
    """Gộp mọi ``SOURCE.json`` thành ``MANIFEST.md`` (bảng tổng quan để trình bày)."""
    lines = [
        "# Bộ dữ liệu huấn luyện đã tải",
        "",
        f"Tạo lúc {datetime.now().astimezone():%d/%m/%Y %H:%M} bởi "
        "`scripts/download_datasets.py`. Chi tiết từng bộ (SHA-256 từng file) ở "
        "`<thư mục>/SOURCE.json`; 1.000 dòng đầu mỗi file ở `<thư mục>/_xem_nhanh/`.",
        "",
        "| Thư mục | Bộ dữ liệu | Dùng cho | Nhãn | Giấy phép | Số file | Dung lượng | Ngày tải |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for name in DATASETS:
        source = ROOT / name / "SOURCE.json"
        if not source.exists():
            lines.append(f"| `{name}/` | (chưa tải) | {DATASETS[name].used_for} | | | | | |")
            continue
        info = json.loads(source.read_text(encoding="utf-8"))
        size = sum(item["size_bytes"] for item in info["files"]) / 1e6
        licenses = ", ".join(item for item in info.get("license") or [] if item) or "xem trang"
        if info.get("rules"):
            licenses = f"luật cuộc thi ({info['rules']})"
        lines.append(
            f"| `{name}/` | [{info['title']}]({info['page']}) | {info['used_for']} | "
            f"{info['label']} | {licenses} | {len(info['files'])} | {size:,.0f} MB | "
            f"{info['downloaded_at'][:10]} |"
        )
    notes = [
        f"- **{dataset.title}:** {note}" for dataset in DATASETS.values() for note in dataset.notes
    ]
    if notes:
        lines += ["", "## Lưu ý", "", *notes]
    target = ROOT / "MANIFEST.md"
    target.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return target


# ---------------------------------------------------------------- main


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):  # PowerShell 5.1 mặc định cp1252 -> lỗi chữ có dấu
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "names",
        nargs="*",
        help=f"bộ cần tải (mặc định: tất cả): {', '.join(DATASETS)}; 'webrobots' = "
        "kickstarter_webrobots",
    )
    parser.add_argument(
        "--webrobots",
        default="yearly",
        help="đợt Web Robots: yearly (mặc định, đợt lớn nhất mỗi năm) | latest | all | yyyy-mm,…",
    )
    parser.add_argument("--force", action="store_true", help="tải lại cả bộ đã có")
    parser.add_argument(
        "--manifest-only", action="store_true", help="chỉ viết lại SOURCE.json + MANIFEST.md"
    )
    args = parser.parse_args(argv)
    aliases = {"webrobots": "kickstarter_webrobots", "kickstarter": "kickstarter_kaggle"}
    names = [aliases.get(name, name) for name in args.names] or list(DATASETS)
    unknown = [name for name in names if name not in DATASETS]
    if unknown:
        parser.error(f"không có bộ dữ liệu: {', '.join(unknown)}")

    ROOT.mkdir(parents=True, exist_ok=True)
    for name in names:
        dataset = DATASETS[name]
        folder = ROOT / name
        folder.mkdir(exist_ok=True)
        print(f"[{name}] {dataset.title}")
        source = folder / "SOURCE.json"
        previous = json.loads(source.read_text(encoding="utf-8")) if source.exists() else {}
        meta = {
            key: value
            for key, value in previous.items()
            if key
            in {
                "license",
                "rules",
                "snapshots",
                "kaggle_title",
                "kaggle_last_updated",
                "kaggle_version",
            }
        }
        if not args.manifest_only:
            if dataset.kind == "webrobots":
                meta = download_webrobots(folder, args.webrobots)
            elif args.force or not data_files(folder):
                if args.force:
                    for path in data_files(folder):
                        path.unlink()
                meta = download_kaggle(dataset, folder)
            else:
                print("  đã có dữ liệu, bỏ qua tải (--force để tải lại)")
                if dataset.kind.startswith("kaggle") and not (
                    meta.get("license") or meta.get("rules")
                ):
                    meta |= kaggle_meta(dataset)
        if not data_files(folder):
            print("  chưa có file dữ liệu")
            continue
        info = describe_folder(dataset, folder, meta)
        total = sum(item["size_bytes"] for item in info["files"]) / 1e6
        print(f"  {len(info['files'])} file, {total:,.0f} MB → {source}")
    print("Đã viết", write_manifest())
    return 0


if __name__ == "__main__":
    sys.exit(main())
