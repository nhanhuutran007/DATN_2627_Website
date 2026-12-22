# -*- coding: utf-8 -*-
"""Sắp danh mục tài liệu tham khảo (main.bbl do bibtex sinh) theo hướng dẫn của trường, mục 2.5 và 2.6:
  - A. Văn bản quy phạm pháp luật (luật trước, nghị định sau), ghi theo mẫu của mục 2.6.1;
  - B. Tài liệu tham khảo kiểu APA, chia "Tiếng Việt" và "Tiếng Anh";
  - trích dẫn trong bài: hai tác giả nối bằng "và", từ ba tác giả ghi "và cộng sự".

Chạy SAU bibtex, TRƯỚC hai lần pdflatex cuối:
    pdflatex main && bibtex main && python tach_tltk.py && pdflatex main && pdflatex main

Tài liệu tiếng Việt được nhận diện theo khóa trong VIET_KEYS; thêm tài liệu
tiếng Việt mới thì thêm khóa của nó vào đây. Văn bản pháp luật mới thì thêm vào VAN_BAN,
đúng thứ tự hiệu lực rồi tới ngày ban hành.
"""
import io
import re
import sys

sys.stdout.reconfigure(encoding="utf-8")
VIET_KEYS = {"givenow", "comicola"}
VAN_BAN = [
    ("luat_gddt_2023", "Luật Giao dịch điện tử (Luật số 20/2023/QH15) ngày 22/06/2023."),
    ("nd93_2021", "Nghị định số 93/2021/NĐ-CP của Chính phủ ngày 27/10/2021 về vận động, tiếp nhận, "
                  "phân phối và sử dụng các nguồn đóng góp tự nguyện hỗ trợ khắc phục khó khăn do thiên tai, "
                  "dịch bệnh, sự cố; hỗ trợ bệnh nhân mắc bệnh hiểm nghèo."),
    ("nd13_2023", "Nghị định số 13/2023/NĐ-CP của Chính phủ ngày 17/04/2023 về bảo vệ dữ liệu cá nhân."),
    ("nd52_2024", "Nghị định số 52/2024/NĐ-CP của Chính phủ ngày 15/05/2024 quy định về thanh toán "
                  "không dùng tiền mặt."),
]
BBL = "main.bbl"
BS = chr(92)

s = io.open(BBL, encoding="utf-8").read()
if "Tiếng Việt" in s:
    raise SystemExit("main.bbl đã được chia nhóm, bỏ qua")

head, rest = s.split(BS + "bibitem", 1)
rest = BS + "bibitem" + rest
end_mark = BS + "end{thebibliography}"
body, tail = rest.rsplit(end_mark, 1)

items = [BS + "bibitem" + x for x in body.split(BS + "bibitem") if x.strip()]


def key_of(item):
    m = re.search(r"\]\{%\s*([^}\s]+)\}", item)
    return m.group(1) if m else ""


def cite_label(item):
    """Nhãn trích dẫn: "A và B", "A và cộng sự" thay cho "A & B", "A, B, & C", "A et al."."""
    start = item.index("citeauthoryear {%") + len("citeauthoryear {%")
    end = item.index("}{%\n{" + BS + "protect " + BS + "APACyear", start)
    full, short = re.split(r"\}\{%\n", item[start:end], maxsplit=1)
    if "BOthers" in short:
        name = re.split("%", short.strip())[0].strip() + " và cộng sự"
    elif BS + "BBA" in full:
        parts = re.split(re.escape(BS) + r"\s*" + re.escape(BS) + r"BBA\s*\{\}", full)
        name = " và ".join(re.sub(r"%|\n|" + re.escape(BS) + r"BCBL\s*\{\}", "", p).strip(" ,") for p in parts)
    else:
        return item
    return item[:start] + "\n" + name + "}{%\n" + name + item[end:]


items = [cite_label(i) for i in items]
legal_keys = [k for k, _ in VAN_BAN]
by_key = {key_of(i): i for i in items}
legal = []
for n, (key, text) in enumerate((v for v in VAN_BAN if v[0] in by_key), 1):
    legal.append(by_key[key].split(BS + "APACinsertmetastar", 1)[0] + "%d. %s\n\n" % (n, text))
viet = [i for i in items if key_of(i) in VIET_KEYS]
eng = [i for i in items if key_of(i) not in VIET_KEYS and key_of(i) not in legal_keys]
missing = (VIET_KEYS | set(legal_keys)) - set(by_key)
if missing:
    print("Cảnh báo: tài liệu tiếng Việt chưa được trích dẫn:", sorted(missing))


def heading(text):
    return BS + "item[]" + BS + "textbf{" + text + "}\n\n"


out = (head + heading("A. Văn bản quy phạm pháp luật") + "".join(legal)
       + heading("B. Tài liệu tham khảo") + heading("Tiếng Việt")
       + BS + "renewcommand{" + BS + "BRetrieved}[1]{Truy cập {#1}, từ }%\n" + "".join(viet)
       + heading("Tiếng Anh")
       + BS + "renewcommand{" + BS + "BRetrieved}[1]{Retrieved {#1}, from }%\n" + "".join(eng) + end_mark + tail)
io.open(BBL, "w", encoding="utf-8", newline="").write(out)
print("Văn bản pháp luật:", len(legal), "| Tiếng Việt:", len(viet), "| Tiếng Anh:", len(eng))
