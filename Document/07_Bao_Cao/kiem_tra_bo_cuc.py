"""Rà bố cục main.pdf theo QUY_TAC_BAO_CAO_CUOI_KY.md (mục 4 và 8).

Phát hiện:
  - trang ít nội dung (chữ tràn 1–3 dòng sang trang mới, trang gần trống giữa chương);
  - tiêu đề mục mồ côi ở cuối trang;
  - khoảng trắng lớn giữa trang;
  - dòng cuối đoạn chỉ 1–2 chữ;
  - chú thích hình/bảng dài hơn 1 dòng hoặc có ngoặc;
  - tham chiếu "??";
  - mục lục, danh mục hình, danh mục bảng có mục bị xuống hàng;
  - danh mục viết tắt dài quá 2 trang, tài liệu tham khảo dài quá 4 trang;
  - chữ, hình, bảng lấn xuống lề dưới 3 cm, lấn lề trái 3,5 cm hoặc lề phải 2 cm;
  - tổng số trang không tính phụ lục vượt giới hạn;
  - phần nội dung (Chương 1 tới hết chương cuối, tính cả trang chỉ có hình) dài quá 80 trang.

Chạy:  python kiem_tra_bo_cuc.py [main.pdf]
"""

from __future__ import annotations

import re
import sys

import fitz  # PyMuPDF

PDF = sys.argv[1] if len(sys.argv) > 1 else "main.pdf"
BODY_SIZE = 13.0
HEADING_RE = re.compile(r"^(\d+\.\d+(\.\d+)*\.?|CHƯƠNG \d+\.)\s+\S")
MAX_PAGES = 150  # báo cáo phải DƯỚI số này, không tính phụ lục
MAX_BODY_PAGES = 80  # hướng dẫn của trường, mục 2.1: nội dung 30–80 trang
BOTTOM_MARGIN = 85.04  # lề dưới 3 cm, tính bằng pt
BOTTOM_SLACK = 7  # phần chân chữ và công thức nằm dưới đường cơ sở của dòng cuối
LEFT_MARGIN, RIGHT_MARGIN = 99.2, 56.7  # lề trái 3,5 cm, lề phải 2 cm
SIDE_SLACK = 5
LISTS = ("MỤC LỤC", "DANH MỤC HÌNH VẼ", "DANH MỤC BẢNG BIỂU")
REFERENCES = "DANH MỤC TÀI LIỆU THAM KHẢO"
PARTS = LISTS + ("DANH MỤC CÁC CHỮ VIẾT TẮT", REFERENCES, "PHỤ LỤC")
CAPTION_RE = re.compile(r"^(Hình|Bảng) [A-Z0-9]+\.\d+:")


def page_lines(page: fitz.Page) -> list[dict]:
    """Các dòng chữ của trang (bỏ số trang ở lề trên), kèm cỡ chữ và độ đậm."""
    out = []
    height = page.rect.height
    for block in page.get_text("dict")["blocks"]:
        if block.get("type") != 0:
            continue
        for line in block["lines"]:
            text = "".join(span["text"] for span in line["spans"]).strip()
            if not text:
                continue
            y0, y1 = line["bbox"][1], line["bbox"][3]
            if y1 < height * 0.09 and re.fullmatch(r"[0-9ivxlcdm]+", text):
                continue  # số trang
            size = max(span["size"] for span in line["spans"])
            bold = any(span["flags"] & 16 or "Bold" in span["font"] for span in line["spans"])
            out.append({"text": text, "x0": line["bbox"][0], "x1": line["bbox"][2], "y0": y0, "y1": y1,
                        "size": size, "bold": bold, "block": id(block)})
    out.sort(key=lambda l: (round(l["y0"]), l["x0"]))
    return out


def content_bottom(page: fitz.Page, lines: list[dict]) -> float:
    bottoms = [l["y1"] for l in lines]
    for img in page.get_image_info():
        bottoms.append(img["bbox"][3])
    for d in page.get_drawings():
        if d["rect"].height > 20:
            bottoms.append(d["rect"].y1)
    return max(bottoms) if bottoms else 0.0


def squash(text: str) -> str:
    """Bỏ khoảng trắng: chữ có dấu trích từ PDF hay bị dính hoặc tách khoảng."""
    return re.sub(r"\s+", "", text)


def rows_of(lines: list[dict]) -> list[str]:
    """Gộp các mảnh chữ cùng một hàng thành một chuỗi."""
    rows: list[list[dict]] = []
    for line in sorted(lines, key=lambda l: l["y1"]):
        if rows and abs(rows[-1][0]["y1"] - line["y1"]) < 5:
            rows[-1].append(line)
        else:
            rows.append([line])
    return [" ".join(l["text"] for l in sorted(r, key=lambda l: l["x0"])) for r in rows]


def check_parts(doc: fitz.Document) -> list[tuple[int, str, str]]:
    """Kiểm tra mục lục, danh mục, TLTK, lề dưới và tổng số trang."""
    issues = []
    part = None
    pages: dict[str, list[int]] = {}
    for i, page in enumerate(doc):
        label = page.get_label() or str(i + 1)
        lines = page_lines(page)
        title = next((l["text"] for l in lines[:2] if l["size"] > 15.5 and l["bold"]), "")
        title = next((p for p in PARTS if squash(p) == squash(title)), title)
        if title in PARTS:
            part = title
        elif title and part != "PHỤ LỤC":
            part = None
        if part:
            pages.setdefault(part, []).append(i)
        if part in LISTS:
            for row in rows_of([l for l in lines if l["size"] < 15.5]):
                if not re.search(r"(\d+|[ivxl]+)$", row):
                    issues.append((i, label, f"{part}: mục bị xuống hàng: “{row[:75]}”"))
        limit = page.rect.height - BOTTOM_MARGIN + BOTTOM_SLACK
        bottom = content_bottom(page, lines)
        if i > 1 and bottom > limit:  # bỏ qua hai trang bìa có khung
            issues.append((i, label, f"nội dung lấn lề dưới {(bottom - limit + BOTTOM_SLACK) / 28.35:.1f} cm"))
        boxes = [(l["x0"], l["x1"]) for l in lines] + [(im["bbox"][0], im["bbox"][2]) for im in page.get_image_info()]
        if i > 1 and boxes:
            left = LEFT_MARGIN - min(b[0] for b in boxes)
            right = max(b[1] for b in boxes) - (page.rect.width - RIGHT_MARGIN)
            if max(left, right) > SIDE_SLACK:
                issues.append((i, label, f"nội dung lấn lề trái {max(left, 0) / 28.35:.1f} cm, lề phải {max(right, 0) / 28.35:.1f} cm"))
    for name in ("DANH MỤC CÁC CHỮ VIẾT TẮT", REFERENCES):
        found = pages.get(name, [])
        if not found:
            issues.append((0, "-", f"không tìm thấy phần {name}"))
        elif len(found) > (limit := 4 if name == REFERENCES else 2):
            issues.append((found[0], doc[found[0]].get_label(), f"{name} dài {len(found)} trang (tối đa {limit})"))
    total = len(doc) - len(pages.get("PHỤ LỤC", []))
    print(f"Tổng {len(doc)} trang, không tính phụ lục: {total} trang")
    references, first_chapter = pages.get(REFERENCES), next((i for i, p in enumerate(doc) if p.get_label() == "1"), None)
    if references and first_chapter is not None:
        body = references[0] - first_chapter
        print(f"Phần nội dung (Chương 1 tới hết chương cuối): {body} trang; phụ lục: {len(pages.get('PHỤ LỤC', []))} trang")
        if body > MAX_BODY_PAGES:
            issues.append((first_chapter, "1", f"phần nội dung dài {body} trang (tối đa {MAX_BODY_PAGES})"))
    if total >= MAX_PAGES:
        issues.append((0, "-", f"{total} trang không tính phụ lục (phải dưới {MAX_PAGES})"))
    return issues


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # in được tiếng Việt trên cửa sổ lệnh Windows
    doc = fitz.open(PDF)
    issues: list[tuple[int, str, str]] = check_parts(doc)
    first_body = None
    for i, page in enumerate(doc):
        if page.get_label() == "1" or (first_body is None and "CHƯƠNG 1." in page.get_text()[:200]):
            first_body = i
            break
    first_body = first_body or 0

    for i in range(first_body, len(doc)):
        page = doc[i]
        label = page.get_label() or str(i + 1)
        lines = page_lines(page)
        top, bottom_limit = page.rect.height * 0.12, page.rect.height * 0.9
        text_h = bottom_limit - top
        fill = (content_bottom(page, lines) - top) / text_h if lines or page.get_image_info() else 0
        next_text = doc[i + 1].get_text()[:400] if i + 1 < len(doc) else ""
        chapter_end = "CHƯƠNG" in next_text.split("\n", 3)[0:3].__str__() or i + 1 == len(doc)
        body_lines = [l for l in lines if abs(l["size"] - BODY_SIZE) < 0.6]

        # 1) Trang ít nội dung
        figure_only = bool(page.get_image_info()) and all(CAPTION_RE.match(l["text"]) for l in body_lines)  # trang một sơ đồ: bị giới hạn bởi tỷ lệ ảnh
        if fill < 0.9 and not figure_only:  # mọi trang phải lấp ít nhất 90% vùng chữ
            kind = "cuối chương" if chapter_end else "GIỮA chương"
            issues.append((i, label, f"trang chỉ lấp {fill:.0%} ({len(body_lines)} dòng thân bài, {kind})"))

        # 2) Tiêu đề mồ côi cuối trang
        if lines:
            last = lines[-1]
            if HEADING_RE.match(last["text"]) and last["bold"] and last["size"] >= 13.5:
                issues.append((i, label, f"tiêu đề mồ côi cuối trang: {last['text'][:70]}"))

        # 3) Khoảng trắng lớn giữa trang (giữa hai phần nội dung liên tiếp)
        rects = [(l["y0"], l["y1"]) for l in lines] + [(im["bbox"][1], im["bbox"][3]) for im in page.get_image_info()]
        rects.sort()
        prev = None
        for y0, y1 in rects:
            if prev is not None and y0 - prev > text_h * 0.22:
                issues.append((i, label, f"khoảng trắng {int(y0 - prev)}pt giữa trang (y={int(prev)}→{int(y0)})"))
            prev = max(prev or 0, y1)

        # 4) Dòng cuối đoạn quá ngắn (1–2 chữ)
        for k, l in enumerate(body_lines):
            words = l["text"].split()
            if len(words) > 2 or l["bold"]:
                continue
            nxt = body_lines[k + 1] if k + 1 < len(body_lines) else None
            prv = body_lines[k - 1] if k > 0 else None
            if prv is None or prv["x1"] - prv["x0"] < 300:
                continue  # không phải phần đuôi của đoạn dài
            ends_par = nxt is None or nxt["x0"] - prv["x0"] > 20 or nxt["y0"] - l["y1"] > 14
            if ends_par and not CAPTION_RE.match(l["text"]):
                issues.append((i, label, f"dòng cuối đoạn chỉ {len(words)} chữ: “{l['text']}”"))

        # 5) Chú thích
        for k, l in enumerate(lines):
            if CAPTION_RE.match(l["text"]):
                cap = l["text"]
                nxt = lines[k + 1] if k + 1 < len(lines) else None
                if nxt and nxt["block"] == l["block"] and nxt["y0"] - l["y1"] < 6 and nxt["size"] == l["size"]:
                    issues.append((i, label, f"chú thích dài hơn 1 dòng: {cap[:60]}"))
                if "(" in cap:
                    issues.append((i, label, f"chú thích có ngoặc: {cap[:70]}"))

        if "??" in page.get_text():
            issues.append((i, label, "có tham chiếu “??”"))

    for _, label, msg in issues:
        print(f"tr.{label:>4}: {msg}")
    print(f"--- {len(issues)} mục cần xem")


if __name__ == "__main__":
    main()
