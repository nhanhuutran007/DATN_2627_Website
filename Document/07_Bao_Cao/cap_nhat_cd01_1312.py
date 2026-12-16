"""Cập nhật CD01_LopThucThe.drawio theo schema thật (13/12/2026): thuộc tính từng lớp «entity»,
thêm lớp mới, liên kết còn thiếu; giữ vị trí cột và đường nối cũ.
usage: python cap_nhat_cd01_1312.py schema.tsv
"""
import html, os, re, sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
CD = os.path.join(os.path.dirname(HERE), "03_SoDoUML", "04_ClassDiagram", "CD01_LopThucThe.drawio")
BASE, ROWH, GAP = 72, 14, 34
SKIP = {"created_at", "updated_at"}
NEW = {"organization_bank_changes": ("OrganizationBankChange", "organizations"),
       "campaign_risk_scans": ("CampaignRiskScan", "risk_alerts"),
       "network_alerts": ("NetworkAlert", "audit_logs"),
       "network_blocks": ("NetworkBlock", "audit_logs")}  # lớp mới, đặt cùng cột với bảng thứ hai

cols, fks, uniq, pk = defaultdict(list), [], defaultdict(set), defaultdict(set)
for line in open(sys.argv[1], encoding="utf-8"):
    f = line.rstrip("\n").split("\t")
    if f[0] == "C":
        cols[f[1]].append((f[2], f[3], f[4] == "YES"))
    elif f[0] == "K":
        fks.append((f[1], f[2], f[3]))
    elif f[0] == "U":
        (pk if f[3] == "PRIMARY" else uniq)[f[1]].add(f[2])
cols.pop("migrations", None)
fkcols = defaultdict(set)
for t, c, _ in fks:
    fkcols[t].add(c)


def camel(c):
    a = c.split("_")
    return a[0] + "".join(x.title() for x in a[1:])


def kind(typ):
    if typ.startswith("enum("):
        vals = re.findall(r"'([^']*)'", typ)
        n = 3
        while n > 1 and len("|".join(vals[:n])) > 34:
            n -= 1
        return "enum{" + "|".join(vals[:n] + (["…"] if len(vals) > n else [])) + "}"
    if typ == "tinyint(1)":
        return "boolean"
    if re.match(r"(tiny|small|big)?int|decimal|float|double", typ):
        return "number"
    if typ.startswith(("datetime", "date", "timestamp")):
        return "Date"
    if typ == "json":
        return "json"
    return "string"


def line_for(t, c, typ, null, old_lines):
    name = camel(c)
    o = old_lines.get(name)
    k = kind(typ)
    if o and not k.startswith("enum"):
        return o
    tags = " {PK}" if c in pk[t] else " {FK}" if c in fkcols[t] else ""
    return f"- {name}: {k}{'?' if null and c not in pk[t] else ''}{tags}"


s = open(CD, encoding="utf-8", newline="").read()
cell_re = re.compile(r"<mxCell id=\"(c\d+)\" value='(.*?)' style=\"([^\"]*)\" vertex=\"1\" parent=\"1\">"
                     r"<mxGeometry x=\"([-\d.]+)\" y=\"([-\d.]+)\" width=\"([-\d.]+)\" height=\"([-\d.]+)\" as=\"geometry\"/></mxCell>")
classes, by_table = {}, {}
for m in cell_re.finditer(s):
    cid, val, st, x, y, w, h = m.groups()
    v = html.unescape(val)
    t = re.search(r"bảng (\w+)</i>", v)
    if not t:
        continue
    attrs = re.search(r'line-height:14px">(.*?)</div>', v).group(1).split("<br>")
    classes[cid] = dict(table=t.group(1), val=v, style=st, x=float(x), y=float(y), w=float(w), h=float(h),
                        old={re.match(r"- (\w+)", a).group(1): a for a in attrs}, raw=m.group(0))
    by_table[t.group(1)] = cid
tmpl = next(iter(classes.values()))
nid = max(int(m) for m in re.findall(r'id="c(\d+)"', s)) + 1
for t, (cls, near) in NEW.items():
    if t in by_table:
        continue
    cid = f"c{nid}"; nid += 1
    v = re.sub(r"<b>\w+</b>", f"<b>{cls}</b>", tmpl["val"])
    v = re.sub(r"bảng \w+</i>", f"bảng {t}</i>", v)
    classes[cid] = dict(table=t, val=v, style=tmpl["style"], x=classes[by_table[near]]["x"], y=1e9, w=300, h=0,
                        old={}, raw=None)
    by_table[t] = cid
assert set(by_table) == set(cols), set(cols) ^ set(by_table)

for cid, c in classes.items():
    t = c["table"]
    lines = [line_for(t, n, typ, null, c["old"]) for n, typ, null in cols[t] if n not in SKIP]
    gone = set(c["old"]) - {camel(n) for n, _, _ in cols[t]}
    added = {camel(n) for n, _, _ in cols[t] if n not in SKIP} - set(c["old"])
    if gone or added:
        print(t, "bỏ", sorted(gone), "thêm", sorted(added))
    c["lines"] = lines
    c["val"] = re.sub(r'(line-height:14px">).*?(</div>)', lambda m: m.group(1) + "<br>".join(lines) + m.group(2),
                      c["val"], count=1)

old = {k: dict(v) for k, v in classes.items()}
for x in sorted({v["x"] for v in classes.values()}):
    y = 330
    for cid in sorted((k for k, v in classes.items() if v["x"] == x), key=lambda k: classes[k]["y"]):
        v = classes[cid]
        v["y"], v["h"] = y, BASE + ROWH * len(v["lines"])
        y += v["h"] + GAP

edge_re = re.compile(r'(<mxCell id="(c\d+)" value="" style=")([^"]*)(" edge="1" parent="1" source="(c\d+)" target="(c\d+)">'
                     r'<mxGeometry relative="1" as="geometry"><Array as="points">)(.*?)(</Array>)')
pairs, used_x, top_y = set(), set(), []


def fix(m):
    pre, eid, st, mid, a, b, pts, post = m.groups()
    pairs.add((classes[a]["table"], classes[b]["table"]))
    d = dict(p.split("=", 1) for p in st.split(";") if "=" in p)
    ends = []
    for key, c in (("exitY", a), ("entryY", b)):
        off = float(d[key]) * old[c]["h"]
        new_off = min(off, classes[c]["h"] - 10)
        d[key] = f"{new_off / classes[c]['h']:.4f}"
        ends.append((old[c]["y"] + off, classes[c]["y"] + new_off))
    st2 = ";".join(f"{k}={v}" for k, v in d.items()) + ";"

    def mv(pm):
        x, y = float(pm.group(1)), float(pm.group(2))
        used_x.add(x)
        for o, n in ends:
            if abs(y - o) < 3:
                return f'<mxPoint x="{x:g}" y="{n:g}"/>'
        top_y.append(y)
        return pm.group(0)
    return pre + st2 + mid + re.sub(r'<mxPoint x="([-\d.]+)" y="([-\d.]+)"/>', mv, pts) + post


s = edge_re.sub(fix, s)

EDGE = ('<mxCell id="{id}" value="" style="fontFamily=Times New Roman;fontSize=13;html=1;endArrow=none;edgeStyle=none;'
        'rounded=1;strokeColor=#7a8aa0;fontSize=10;exitDx=0;exitDy=0;entryDx=0;entryDy=0;exitX={ex};exitY={ey:.4f};'
        'entryX={nx};entryY={ny:.4f};" edge="1" parent="1" source="{a}" target="{b}"><mxGeometry relative="1" '
        'as="geometry"><Array as="points">{pts}</Array></mxGeometry></mxCell>'
        '<mxCell id="{id}_s" value="{ls}" style="edgeLabel;html=1;fontSize=9;labelBackgroundColor=#ffffff;'
        'fontFamily=Times New Roman;" vertex="1" connectable="0" parent="{id}"><mxGeometry x="-0.97" relative="1" '
        'as="geometry"><mxPoint x="0" y="-8" as="offset"/></mxGeometry></mxCell>'
        '<mxCell id="{id}_t" value="{lt}" style="edgeLabel;html=1;fontSize=9;labelBackgroundColor=#ffffff;'
        'fontFamily=Times New Roman;" vertex="1" connectable="0" parent="{id}"><mxGeometry x="0.97" relative="1" '
        'as="geometry"><mxPoint x="0" y="-8" as="offset"/></mxGeometry></mxCell>')
new = []
ty = min(top_y) if top_y else 300


def free_x(start, step):
    x = start
    while x in used_x:
        x += step
    used_x.add(x)
    return x


for t, c, ref in fks:
    if (t, ref) in pairs:
        continue
    pairs.add((t, ref))
    a, b = by_table[t], by_table[ref]
    A, B = classes[a], classes[b]
    null = dict((n, nl) for n, _, nl in cols[t])[c]
    ey = BASE - 30 + ROWH * [n for n, _, _ in cols[t] if n not in SKIP].index(c)
    ny = 10 + 4 * sum(1 for e in new if e == b)
    if A["x"] == B["x"]:
        x1 = free_x(A["x"] - 40, -4)
        ex = nx = 0
        pts = [(x1, A["y"] + ey), (x1, B["y"] + ny)]
    else:
        left = B["x"] < A["x"]
        ex, nx = (0, 1) if left else (1, 0)
        x1 = free_x(A["x"] - 40 if left else A["x"] + A["w"] + 40, -4 if left else 4)
        x2 = free_x(B["x"] + B["w"] + 40 if left else B["x"] - 40, 4 if left else -4)
        ty -= 3
        pts = [(x1, A["y"] + ey), (x1, ty), (x2, ty), (x2, B["y"] + ny)]
    ls = "0..1" if c in uniq[t] or c in pk[t] else "0..*"
    lt = "0..1" if null else "1"
    s = s.replace("</root>", EDGE.format(id=f"c{nid}", ex=ex, ey=ey / A["h"], nx=nx, ny=ny / B["h"], a=a, b=b, ls=ls,
                                         lt=lt, pts="".join(f'<mxPoint x="{x:g}" y="{y:g}"/>' for x, y in pts))
                  + "</root>")
    new.append(b)
    print("thêm liên kết", t, "->", ref)
    nid += 1

for cid, v in classes.items():
    xml = (f"<mxCell id=\"{cid}\" value='{html.escape(v['val'], quote=False)}' style=\"{v['style']}\" vertex=\"1\" "
           f"parent=\"1\"><mxGeometry x=\"{v['x']:g}\" y=\"{v['y']:g}\" width=\"{v['w']:g}\" height=\"{v['h']:g}\" "
           f"as=\"geometry\"/></mxCell>")
    s = s.replace(v["raw"], xml) if v["raw"] else s.replace("</root>", xml + "</root>")
s = re.sub(r"– \d+ thực thể", f"– {len(cols)} thực thể", s)
open(CD, "w", encoding="utf-8", newline="").write(s)
print(len(classes), "lớp")
