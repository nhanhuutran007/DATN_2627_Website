"""Kiểm tra mỗi hình/bảng trong PDF nằm dưới đúng tiêu đề mục chứa nó trong mã nguồn."""
import re, sys, fitz

ROOT = sys.argv[1]          # thư mục build (có main.aux, main.pdf, content/)
aux = open(f"{ROOT}/main.aux", encoding="utf-8", errors="ignore").read()
for n in range(1, 6):
    try:
        aux += open(f"{ROOT}/content/Chapter{n}.aux", encoding="utf-8", errors="ignore").read()
    except FileNotFoundError:
        pass
num = {m.group(1): m.group(2) for m in re.finditer(r"\\newlabel\{((?:fig|tab):[^}]+)\}\{\{([^}]+)\}", aux)}

# nhãn -> số mục trong mã nguồn
expect = {}
refsec = {}
for ch in range(1, 6):
    src = open(f"{ROOT}/content/Chapter{ch}.tex", encoding="utf-8").read()
    sub = subsub = 0
    for line in src.splitlines():
        s = line.strip()
        if s.startswith("%"):
            continue
        if s.startswith("\\subsection{"):
            sub += 1; subsub = 0
        elif s.startswith("\\subsubsection{"):
            subsub += 1
        sec = f"{ch}.{sub}" + (f".{subsub}" if subsub else "")
        for m in re.finditer(r"\\(?:ref|pageref|autoref)\{((?:fig|tab):[A-Za-z0-9_:\-]+)\}", s):
            refsec.setdefault(m.group(1), sec)
        for m in re.finditer(r"(?<!ref)\{((?:fig|tab):[A-Za-z0-9_:\-]+)\}", s):
            if s[max(0, m.start() - 4):m.start()] in ("\\ref", "eref"):
                continue
            expect.setdefault(m.group(1), sec)

# đi qua PDF theo thứ tự đọc
doc = fitz.open(f"{ROOT}/main.pdf")
start = next(i for i, p in enumerate(doc) if p.get_label() == "1" and "CHƯƠNG 1" in p.get_text())
cur = None
seen = {}
head_re = re.compile(r"^(\d+\.\d+(?:\.\d+)?)\s+\S")
cap_re = re.compile(r"^(Hình|Bảng)\s+(\d+\.\d+):")
for i in range(start, len(doc)):
    page = doc[i]
    if page.get_text().lstrip().split("\n", 2)[1:2] == ["PHỤ LỤC"]:
        break
    lines = []
    for b in page.get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            t = "".join(sp["text"] for sp in l["spans"]).strip()
            if not t:
                continue
            bold = any("Bold" in sp["font"] or sp["flags"] & 16 for sp in l["spans"])
            size = max(sp["size"] for sp in l["spans"])
            lines.append((l["bbox"][1], l["bbox"][0], t, bold, size))
    for y, x, t, bold, size in sorted(lines):
        m = head_re.match(t)
        if m and bold and size >= 12.5:
            cur = m.group(1)
        m = cap_re.match(t)
        if m and (m.group(1), m.group(2)) not in seen:
            seen[(m.group(1), m.group(2))] = (cur, page.get_label())

bad = 0
for lab, sec in expect.items():
    n = num.get(lab)
    n = ("Hình" if lab.startswith("fig") else "Bảng", n)
    if not n[1] or n not in seen:
        continue
    got, pg = seen[n]
    if got != sec:
        bad += 1
        print(f"{lab:28} {n[0]} {n[1]:6} trang {pg:>4}: nằm dưới mục {got}, đúng ra mục {sec}")
print(f"kiểm {len([l for l in expect if (("Hình" if l.startswith("fig") else "Bảng"), num.get(l)) in seen])} hình/bảng, sai {bad}")

print("--- so với mục có lời dẫn đầu tiên:")
for lab, sec in expect.items():
    r = refsec.get(lab)
    if r and r != sec:
        print(f"{lab:28} đặt ở mục {sec}, được dẫn lần đầu ở mục {r}")
