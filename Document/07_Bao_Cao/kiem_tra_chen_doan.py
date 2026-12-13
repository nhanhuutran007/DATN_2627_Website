"""Tìm hình/bảng chen vào giữa một đoạn văn (đoạn bị cắt ngang bởi hình/bảng)."""
import re, sys, fitz

doc = fitz.open(sys.argv[1])
BODY = 13.0
start = next(i for i, p in enumerate(doc) if p.get_label() == "1" and "CHƯƠNG 1" in p.get_text())
cap_re = re.compile(r"^(Hình|Bảng)\s+\d+\.\d+:")


def items(page):
    """Các dòng theo thứ tự đọc: (y, loại, chữ). loại: body / cap / other."""
    out = []
    for b in page.get_text("dict")["blocks"]:
        if b.get("type") == 1:
            out.append((b["bbox"][1], "img", ""))
            continue
        for l in b.get("lines", []):
            if l["dir"][0] < 0.9:  # chữ xoay (trang ngang)
                out.append((l["bbox"][1], "rot", ""))
                continue
            t = "".join(s["text"] for s in l["spans"]).strip()
            if not t:
                continue
            size = max(s["size"] for s in l["spans"])
            kind = "cap" if cap_re.match(t) else ("body" if abs(size - BODY) < 0.6 else "other")
            out.append((l["bbox"][1], kind, t))
    out.sort()
    h = page.rect.height
    return [x for x in out if h * 0.09 < x[0] < h * 0.95]  # bỏ số trang


def ends_sentence(t):
    return t.endswith((".", ":", "?", "!", ")", "”", "\"")) or len(t) < 40


pages = [(i, items(doc[i])) for i in range(start, len(doc))]
prev_tail = None  # dòng thân bài cuối cùng trước khối hình/bảng
float_seen = False
for i, its in pages:
    label = doc[i].get_label()
    if doc[i].get_text().lstrip().split("\n", 2)[1:2] == ["PHỤ LỤC"]:
        break
    for y, kind, t in its:
        if kind in ("cap", "img", "rot", "other"):
            if kind in ("cap", "img", "rot"):
                float_seen = True
            continue
        # dòng thân bài
        if float_seen and prev_tail is not None and not ends_sentence(prev_tail[1]) and t[:1].islower():
            print(f"tr.{prev_tail[0]:>4} → tr.{label:>4}: đoạn bị cắt bởi hình/bảng: “…{prev_tail[1][-45:]}” | “{t[:45]}…”")
        float_seen = False
        prev_tail = (label, t)
