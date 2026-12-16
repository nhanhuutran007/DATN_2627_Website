"""Cập nhật ERD_GopMam.drawio theo schema thật của CSDL (13/12/2026).

Đầu vào: tệp TSV xuất từ information_schema (dòng C = cột, K = khóa ngoại, U = chỉ mục duy nhất).
Giữ nguyên vị trí cột bảng và đường nối cũ; dựng lại danh sách cột của từng bảng, xếp lại theo chiều dọc,
dời điểm neo/điểm gấp của đường nối theo dòng mới, thêm bảng và đường nối còn thiếu.
usage: python cap_nhat_erd_1312.py schema.tsv
"""
import html, os, re, sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
ERD = os.path.join(os.path.dirname(HERE), "02_TaiLieuThietKe", "01_ERD", "ERD_GopMam.drawio")
ROW0, ROWH, GAP = 36, 14, 40

cols, fks, uniq, pk = defaultdict(list), [], defaultdict(set), defaultdict(set)
for line in open(sys.argv[1], encoding="utf-8"):
    f = line.rstrip("\n").split("\t")
    if f[0] == "C":
        cols[f[1]].append((f[2], f[3], f[4] == "NO"))
    elif f[0] == "K":
        fks.append((f[1], f[2], f[3]))
    elif f[0] == "U":
        (pk if f[3] == "PRIMARY" else uniq)[f[1]].add(f[2])
cols.pop("migrations", None)
fkcols = defaultdict(set)
for t, c, _ in fks:
    fkcols[t].add(c)

HEAD = ('<div style="background:#2f5e8e;color:#fff;font-weight:bold;padding:4px 6px;font-size:12px">{}</div>'
        '<table style="width:96%;border-collapse:collapse;font-size:10px;margin:2px 8px 0 2px" cellpadding="0">')
ROW = ('<tr style="height:14px;line-height:14px"><td style="width:34px;color:#7a5c00;font-size:9px">{}</td>'
       '<td>{}</td><td style="text-align:right;color:#666">{}</td></tr>')
CELL_STYLE = ("fontFamily=Times New Roman;fontSize=13;html=1;verticalAlign=top;align=left;overflow=fill;whiteSpace=wrap;"
              "fillColor=#ffffff;strokeColor=#2f5e8e;rounded=0;spacing=0;")


def table_html(t):
    out = [HEAD.format(t)]
    for name, typ, nn in cols[t]:
        tags = [k for k, ok in (("PK", name in pk[t]), ("FK", name in fkcols[t]),
                                ("UQ", name in uniq[t] and name not in pk[t])) if ok]
        shown = f"<b>{name}</b>" if name in pk[t] else f"<u>{name}</u>" if name in fkcols[t] else name
        typ = "enum(…)" if typ.startswith("enum(") else typ.replace(" unsigned", "")
        out.append(ROW.format(",".join(tags), shown, typ + (" NN" if nn else "")))
    return "".join(out) + "</table>"


s = open(ERD, encoding="utf-8", newline="").read()
cell_re = re.compile(r"<mxCell id=\"(c\d+)\" value='(.*?)' style=\"([^\"]*)\" vertex=\"1\" parent=\"1\">"
                     r"<mxGeometry x=\"([-\d.]+)\" y=\"([-\d.]+)\" width=\"([-\d.]+)\" height=\"([-\d.]+)\" as=\"geometry\"/></mxCell>")
tables = {}  # id -> dict
for m in cell_re.finditer(s):
    cid, val, st, x, y, w, h = m.groups()
    name = re.search(r'font-size:12px">([^<]+)</div>', html.unescape(val)).group(1)
    rows = re.findall(r"<tr[^>]*><td[^>]*>[^<]*</td><td>(?:<[bu]>)?([^<]+)", html.unescape(val))
    tables[cid] = dict(name=name, x=float(x), y=float(y), w=float(w), h=float(h), rows=rows, raw=m.group(0))
by_name = {v["name"]: k for k, v in tables.items()}

# bảng mới: đặt cuối cột của nhóm phù hợp
nid = max(int(m) for m in re.findall(r'id="c(\d+)"', s)) + 1
NEW = {"organization_bank_changes": 1070, "campaign_risk_scans": 1520, "network_alerts": 3320, "network_blocks": 3320}
for t, x in NEW.items():
    if t not in by_name:
        cid = f"c{nid}"; nid += 1
        tables[cid] = dict(name=t, x=x, y=1e9, w=300, h=0, rows=[], raw=None)
        by_name[t] = cid
missing = set(cols) - set(by_name)
assert not missing, missing

# xếp lại theo chiều dọc từng cột x, giữ thứ tự cũ
old = {k: dict(v) for k, v in tables.items()}
for x in sorted({v["x"] for v in tables.values()}):
    y = 380
    for cid in sorted((k for k, v in tables.items() if v["x"] == x), key=lambda k: tables[k]["y"]):
        v = tables[cid]
        v["y"], v["h"] = y, ROW0 - 2 + ROWH * len(cols[v["name"]])
        v["new_rows"] = [c[0] for c in cols[v["name"]]]
        y += v["h"] + GAP


def row_y(cid, col, use_new=True):
    v = tables[cid] if use_new else old[cid]
    rows = v["new_rows"] if use_new else v["rows"]
    return ROW0 + ROWH * rows.index(col)


# đường nối cũ: dời theo dòng mới
edge_re = re.compile(r'(<mxCell id="(c\d+)" value="" style=")([^"]*)(" edge="1" parent="1" source="(c\d+)" target="(c\d+)">'
                     r'<mxGeometry relative="1" as="geometry"><Array as="points">)(.*?)(</Array>)')
seen = set()
used_x, top_y = set(), []


def fix_edge(m):
    pre, eid, st, mid, a, b, pts, post = m.groups()
    d = dict(p.split("=", 1) for p in st.split(";") if "=" in p)
    oa, ob = old[a], old[b]
    ey_old = float(d["exitY"]) * oa["h"]
    k = round((ey_old - ROW0) / ROWH)
    col = oa["rows"][k]
    ref = tables[b]["name"]
    seen.add((tables[a]["name"], col))
    ny_off = float(d["entryY"]) * ob["h"]
    ey_new = row_y(a, col)
    d["exitY"] = f"{ey_new / tables[a]['h']:.4f}"
    d["entryY"] = f"{ny_off / tables[b]['h']:.4f}"
    st2 = ";".join(f"{k2}={v2}" for k2, v2 in d.items()) + ";"
    abs_e_old, abs_n_old = oa["y"] + ey_old, ob["y"] + ny_off
    abs_e_new, abs_n_new = tables[a]["y"] + ey_new, tables[b]["y"] + ny_off

    def mv(pm):
        x, y = float(pm.group(1)), float(pm.group(2))
        used_x.add(x)
        if abs(y - abs_e_old) < 3:
            y = abs_e_new
        elif abs(y - abs_n_old) < 3:
            y = abs_n_new
        else:
            top_y.append(y)
        return f'<mxPoint x="{x:g}" y="{y:g}"/>'
    pts2 = re.sub(r'<mxPoint x="([-\d.]+)" y="([-\d.]+)"/>', mv, pts)
    return pre + st2 + mid + pts2 + post


s = edge_re.sub(fix_edge, s)

# đường nối còn thiếu
EDGE_STYLE = ("fontFamily=Times New Roman;fontSize=13;html=1;edgeStyle=none;rounded=1;strokeColor=#6b7f99;strokeWidth=1;"
              "startArrow={start};endArrow=ERmandOne;startFill=0;endFill=0;startSize=9;endSize=9;"
              "exitX={ex};exitY={ey:.4f};entryX={nx};entryY={ny:.4f};exitDx=0;exitDy=0;entryDx=0;entryDy=0;")
new_edges = []
ty = min(top_y) if top_y else 230


def free_x(lo, hi, start):
    x = start
    while x in used_x and lo < x < hi:
        x += 4
    used_x.add(x)
    return x


for t, c, ref in fks:
    if (t, c) in seen or t == "migrations":
        continue
    a, b = by_name[t], by_name[ref]
    A, B = tables[a], tables[b]
    nn = dict((n, x) for n, _, x in [(q[0], q[1], q[2]) for q in cols[t]])[c]
    start = "ERoneToMany" if nn else "ERzeroToMany"
    ey = row_y(a, c)
    ny = 8 + 4 * sum(1 for e in new_edges if e[1] == b)
    if A["x"] == B["x"]:  # cùng cột: vòng bên trái
        x1 = free_x(A["x"] - 150, A["x"], A["x"] - 84)
        pts = [(x1, A["y"] + ey), (x1, B["y"] + ny)]
        ex, nx = 0, 0
    else:
        left = B["x"] < A["x"]
        ex, nx = (0, 1) if left else (1, 0)
        sx = A["x"] - 60 if left else A["x"] + A["w"] + 60
        x1 = free_x(sx - 90, sx + 90, sx)
        tx = B["x"] + B["w"] + 110 if left else B["x"] - 60
        x2 = free_x(tx - 140, tx + 140, tx)
        ty -= 3
        pts = [(x1, A["y"] + ey), (x1, ty), (x2, ty), (x2, B["y"] + ny)]
    style = EDGE_STYLE.format(start=start, ex=ex, ey=ey / A["h"], nx=nx, ny=ny / B["h"])
    pts_xml = "".join(f'<mxPoint x="{x:g}" y="{y:g}"/>' for x, y in pts)
    new_edges.append((f'<mxCell id="c{nid}" value="" style="{style}" edge="1" parent="1" source="{a}" target="{b}">'
                      f'<mxGeometry relative="1" as="geometry"><Array as="points">{pts_xml}</Array></mxGeometry></mxCell>', b))
    print("thêm đường nối", t, c, "->", ref)
    nid += 1

# ghi lại ô bảng
for cid, v in tables.items():
    xml = (f"<mxCell id=\"{cid}\" value='{html.escape(table_html(v['name']), quote=False)}' style=\"{CELL_STYLE}\" "
           f"vertex=\"1\" parent=\"1\"><mxGeometry x=\"{v['x']:g}\" y=\"{v['y']:g}\" width=\"{v['w']:g}\" "
           f"height=\"{v['h']:g}\" as=\"geometry\"/></mxCell>")
    if v["raw"]:
        s = s.replace(v["raw"], xml)
    else:
        s = s.replace("</root>", xml + "</root>")
s = s.replace("</root>", "".join(e for e, _ in new_edges) + "</root>")

# khung nhóm cao bằng nhau, tiêu đề số bảng
bottom = max(v["y"] + v["h"] for v in tables.values()) + 40
s = re.sub(r'(<mxCell id="c[2-7]" value="&lt;b&gt;[^"]*" style="[^"]*" vertex="1" parent="1"><mxGeometry x="[-\d.]+" y="330" '
           r'width="[-\d.]+" height=")[-\d.]+', lambda m: m.group(1) + f"{bottom - 330:g}", s)
s = re.sub(r"MySQL 8\.4, \d+ bảng nghiệp vụ", f"MySQL 8.4, {len(cols)} bảng nghiệp vụ", s)
open(ERD, "w", encoding="utf-8", newline="").write(s)
print(len(cols), "bảng,", len(fks), "khóa ngoại,", s.count('edge="1"'), "đường nối")
