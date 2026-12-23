"""Khung vẽ dùng chung cho các sơ đồ xoay ngang của báo cáo (UC00, ST, SD, KT), 1 đơn vị draw.io = 1 pt trên giấy.

Mọi sơ đồ có cùng khổ 657 x 411 pt (trọn vùng chữ của một trang A4 xoay ngang, chừa chỗ cho chú thích)
và cùng cỡ chữ: tên sơ đồ 13 đậm, mọi chữ còn lại 11. Nội dung từng sơ đồ nằm ở ve_so_do_ngang.py.
Lớp Ve tự kiểm: chữ vừa khối, đường nối không xuyên khối, nhãn không đè khối, đường hay nhãn khác, không ra ngoài khung.
"""
import os
import re
from xml.sax.saxutils import escape, quoteattr

from PIL import ImageFont

W, H = 657.0, 411.0
TEN, CO, DONG = 13, 11, 13.2
Y0 = 22.0  # mép trên của khung, phía trên là tên sơ đồ
FD = "C:/Windows/Fonts/"
F = {k: ImageFont.truetype(FD + v, 1000) for k, v in {(0, 0): "times.ttf", (1, 0): "timesbd.ttf", (0, 1): "timesi.ttf", (1, 1): "timesbi.ttf"}.items()}

MAU = {
    "xanh": "fillColor=#DAE8FC;strokeColor=#6C8EBF;",
    "luc": "fillColor=#D5E8D4;strokeColor=#82B366;",
    "do": "fillColor=#F8CECC;strokeColor=#B85450;",
    "vang": "fillColor=#FFF2CC;strokeColor=#D6B656;",
    "xam": "fillColor=#F5F5F5;strokeColor=#666666;",
    "trang": "fillColor=#FFFFFF;strokeColor=#000000;",
    "ghichu": "fillColor=#FFFDE7;strokeColor=#BFA000;",
    "vung": "fillColor=none;strokeColor=#6C8EBF;",
    "vungnet": "fillColor=none;strokeColor=#666666;dashed=1;",
}


def rong(s, co=CO, dam=0, ng=0):
    return F[dam, ng].getlength(s.replace("~", " ")) * co / 1000


def tach(s):
    """Chuỗi có <b>, <i>, xuống dòng -> danh sách dòng, mỗi dòng là danh sách (từ, đậm, nghiêng)."""
    out, d, b, i = [], [], 0, 0
    for t in re.findall(r"</?[bi]>|\n|[^\s<]+|<", s):
        if t in ("<b>", "</b>"):
            b = int(t == "<b>")
        elif t in ("<i>", "</i>"):
            i = int(t == "<i>")
        elif t == "\n":
            out.append(d)
            d = []
        else:
            d.append((t, b, i))
    return out + [d]


def dai(tu, co=CO):
    return sum(rong(t, co, b, i) for t, b, i in tu) + sum(rong(" ", co) for _ in tu[1:])


def ngat(s, w, co=CO, can_bang=True):
    """Ngắt dòng theo bề rộng w, cân bằng để dòng cuối không cụt."""
    def tho(doan, k):
        ds, d = [], []
        for t in doan:
            if d and dai(d + [t], co) > k:
                ds.append(d)
                d = [t]
            else:
                d = d + [t]
        return ds + [d]
    out = []
    for doan in tach(s):
        ds, k = tho(doan, w), w
        while can_bang and len(ds) > 1 and k > 30:
            k -= 2
            t = tho(doan, k)
            if len(t) > len(ds) or max(dai(x, co) for x in t) > w:
                break
            ds = t
        out += ds
    return out


def html(ds):
    r = []
    for d in ds:
        s = ""
        for t, b, i in d:
            x = escape(t.replace("~", "\u00a0"))
            x = f"<b>{x}</b>" if b else x
            s += (" " if s else "") + (f"<i>{x}</i>" if i else x)
        r.append(s.replace("</b> <b>", " ").replace("</i> <i>", " "))
    return "<br>".join(r)


class Ve:
    def __init__(self, tep, ten):
        self.tep, self.loi, self.khoi, self.duong, self.nhan = tep, [], {}, [], []
        self.nen, self.c_duong, self.c_nhan, self.c_khoi, self.dem = [], [], [], [], 0
        self._v(self.nen, "ten", 0, 0, W, 19, f"text;align=center;verticalAlign=middle;fontStyle=1;fontSize={TEN};", escape(ten))
        self._v(self.nen, "khung", 0, Y0, W, H - Y0, "fillColor=#FFFFFF;strokeColor=#000000;")
        if rong(ten, TEN, 1) > W:
            self.loi.append("tên quá dài")

    def _v(self, ds, id_, x, y, w, h, st, val=""):
        f = f"html=1;fontFamily=Times New Roman;fontColor=#000000;spacing=0;strokeWidth=0.8;{'' if 'fontSize' in st else f'fontSize={CO};'}"
        ds.append(f'<mxCell id="{id_}" value={quoteattr(val)} style={quoteattr(st + f)} vertex="1" parent="1">'
                  f'<mxGeometry x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}" as="geometry"/></mxCell>')

    def id(self, t):
        self.dem += 1
        return f"{t}{self.dem}"

    # ---- khối ----
    def hop(self, id_, x, y, w, h, chu, mau="xanh", dang="", can="center", dem=4):
        """Khối có chữ; h=None thì vừa chữ. dang: '' chữ nhật bo góc, tru (hình trụ), elip, note, vuong, tt (trạng thái)."""
        ds = ngat(chu, w - 2 * dem - (5 if dang == "note" else 0), can_bang=can != "left")
        cao = len(ds) * DONG + (12 if dang == "tru" else 5)
        h = h or cao
        if h < cao - 1:
            self.loi.append(f"{id_}: chữ cao {cao:.0f} > {h:.0f}")
        r = max((dai(d) for d in ds), default=0)
        if dang == "elip":
            r = r / 0.9
        if r > w - 2 * dem + 0.5:
            self.loi.append(f"{id_}: chữ rộng {r:.0f} > {w - 2 * dem:.0f}")
        st = {"": "rounded=1;absoluteArcSize=1;arcSize=6;", "vuong": "", "tru": "shape=cylinder3;boundedLbl=1;backgroundOutline=1;size=5;",
              "elip": "ellipse;", "note": "shape=note;size=8;", "tt": "rounded=1;absoluteArcSize=1;arcSize=18;"}[dang]
        st += MAU[mau] + f"align={can};verticalAlign=middle;" + (f"spacingLeft={dem};" if can == "left" else "")
        self._v(self.c_khoi, id_, x, y, w, h, st, html(ds))
        self.khoi[id_] = (x, y, w, h)
        return self.khoi[id_]

    def vung(self, x, y, w, h, chu="", mau="vungnet", can="left", rongchu=None):
        """Khung nhóm, tiêu đề ở góc trên; không tính là vật cản của đường nối."""
        self._v(self.nen, self.id("vung"), x, y, w, h, "rounded=1;absoluteArcSize=1;arcSize=10;" + MAU[mau])
        if chu:
            self.chu(x + 5 if can == "left" else x + w - 5, y + 2, chu, can, rongchu or w - 10, nen=False)

    def chu(self, x, y, chu, can="left", w=200, nen=True):
        """Chữ rời; x là mép trái, giữa hoặc phải theo can, y là mép trên."""
        ds = ngat(chu, w)
        r, h = max(dai(d) for d in ds) + 2, len(ds) * DONG
        x0 = x if can == "left" else x - r if can == "right" else x - r / 2
        self._v(self.c_nhan, self.id("chu"), x0, y, r, h, ("fillColor=#FFFFFF;strokeColor=none;" if nen else "text;") + f"align={can};verticalAlign=middle;", html(ds))
        self.nhan.append((chu, x0, y, r, h))
        return x0, y, r, h

    def nguoi(self, id_, cx, y, cao=30):
        self._v(self.c_khoi, id_, cx - cao * 0.26, y, cao * 0.52, cao, "shape=umlActor;fillColor=#FFFFFF;strokeColor=#000000;")
        self.khoi[id_] = (cx - cao * 0.26, y, cao * 0.52, cao)

    def cham(self, id_, cx, cy, cuoi=False):
        r = 7 if cuoi else 6
        self._v(self.c_khoi, id_, cx - r, cy - r, 2 * r, 2 * r, "ellipse;strokeColor=#000000;fillColor=" + ("#FFFFFF;" if cuoi else "#000000;"))
        if cuoi:
            self._v(self.c_khoi, id_ + "_trong", cx - 4.5, cy - 4.5, 9, 9, "ellipse;fillColor=#000000;strokeColor=#000000;")
        self.khoi[id_] = (cx - r, cy - r, 2 * r, 2 * r)

    # ---- đường nối ----
    def diem(self, p):
        """'id:r.3' -> điểm ở cạnh phải, 30% chiều dài cạnh; hoặc (x, y)."""
        if isinstance(p, tuple):
            return p, None, None
        i, c = p.split(":")
        x, y, w, h = self.khoi[i]
        f = float(c[1:]) if len(c) > 1 else 0.5
        fx, fy = {"l": (0, f), "r": (1, f), "t": (f, 0), "b": (f, 1)}[c[0]]
        return (x + fx * w, y + fy * h), i, (fx, fy)

    def noi(self, a, b, qua=(), net=False, mui="block", nhan=None, nan=True):
        """Đường nối từ a tới b qua các điểm; phần tử None trong điểm lấy theo tọa độ điểm trước hoặc sau."""
        (pa, ia, ea), (pb, ib, eb) = self.diem(a), self.diem(b)
        if nan and not qua and ea and eb:  # hai cổng gần thẳng hàng thì nắn cho thẳng
            u = 0 if ea[1] in (0, 1) and eb[1] in (0, 1) else 1
            if abs(pa[u] - pb[u]) < 9:
                k = self.khoi[ib]
                pb = (pa[0], pb[1]) if u == 0 else (pb[0], pa[1])
                eb = ((pb[0] - k[0]) / k[2], eb[1]) if u == 0 else (eb[0], (pb[1] - k[1]) / k[3])
        P = [pa]
        for k, (x, y) in enumerate(qua):  # None: điểm đầu lấy theo a, điểm cuối lấy theo b
            cuoi = k == len(qua) - 1
            P.append(((pa[0] if k == 0 else pb[0]) if x is None else x, (pb[1] if cuoi and (k or x is None) else P[-1][1]) if y is None else y))
        P.append(pb)
        for p, q in zip(P, P[1:]):
            if mui != "none" and abs(p[0] - q[0]) > 0.3 and abs(p[1] - q[1]) > 0.3:
                self.loi.append(f"đường {a}->{b} có đoạn xiên {p} {q}")
        st = "edgeStyle=none;rounded=0;html=1;strokeWidth=0.8;strokeColor=#000000;" + ("dashed=1;" if net else "")
        st += {"block": "endArrow=block;endFill=1;endSize=4;", "open": "endArrow=open;endSize=5;", "none": "endArrow=none;", "tamgiac": "endArrow=block;endFill=0;endSize=8;"}[mui]
        g = ""
        if ea:
            st += f"exitX={ea[0]};exitY={ea[1]};exitDx=0;exitDy=0;exitPerimeter=0;"
        else:
            g += f'<mxPoint x="{pa[0]:.2f}" y="{pa[1]:.2f}" as="sourcePoint"/>'
        if eb:
            st += f"entryX={eb[0]};entryY={eb[1]};entryDx=0;entryDy=0;entryPerimeter=0;"
        else:
            g += f'<mxPoint x="{pb[0]:.2f}" y="{pb[1]:.2f}" as="targetPoint"/>'
        if P[1:-1]:
            g += '<Array as="points">' + "".join(f'<mxPoint x="{x:.2f}" y="{y:.2f}"/>' for x, y in P[1:-1]) + "</Array>"
        s = (f' source="{ia}"' if ia else "") + (f' target="{ib}"' if ib else "")
        self.c_duong.append(f'<mxCell id="{self.id("canh")}" style="{st}" edge="1" parent="1"{s}><mxGeometry relative="1" as="geometry">{g}</mxGeometry></mxCell>')
        self.duong.append((f"{a}->{b}", ia, ib, P))
        if nhan:
            self.chu(*nhan)
        return P

    # ---- kiểm và xuất ----
    def kiem(self):
        def cat(p, q, k, m):
            """Đoạn pq có đi vào hộp k (thu vào m mỗi bên) không, đúng cho cả đoạn xiên."""
            x0, y0, x1, y1 = k[0] + m, k[1] + m, k[0] + k[2] - m, k[1] + k[3] - m
            t0, t1, dx, dy = 0.0, 1.0, q[0] - p[0], q[1] - p[1]
            for d, s in ((-dx, p[0] - x0), (dx, x1 - p[0]), (-dy, p[1] - y0), (dy, y1 - p[1])):
                if abs(d) < 1e-9:
                    if s < 0:
                        return False
                elif d < 0:
                    t0 = max(t0, s / d)
                else:
                    t1 = min(t1, s / d)
            return t0 < t1
        S = [(n, a, b, p, q) for n, a, b, P in self.duong for p, q in zip(P, P[1:])]
        for n, a, b, p, q in S:
            for i, k in self.khoi.items():
                if cat(p, q, k, 0.8):
                    self.loi.append(f"đường {n} xuyên khối {i}")
            for c, *k in self.nhan:
                if cat(p, q, k, 1.6):
                    self.loi.append(f"đường {n} cắt nhãn '{c[:28]}'")
        for i, (n, *_, p, q) in enumerate(S):
            for m, *_, r, s in S[i + 1:]:
                if m == n:
                    continue
                for u in (0, 1):
                    v = 1 - u
                    if abs(p[u] - q[u]) < .1 and abs(r[u] - s[u]) < .1 and abs(p[u] - r[u]) < 2.5 and min(max(p[v], q[v]), max(r[v], s[v])) - max(min(p[v], q[v]), min(r[v], s[v])) > 1:
                        self.loi.append(f"đường trùng {n} / {m}")
                    if abs(p[u] - q[u]) < .1 and abs(r[v] - s[v]) < .1 and min(r[u], s[u]) + .5 < p[u] < max(r[u], s[u]) - .5 and min(p[v], q[v]) + .5 < r[v] < max(p[v], q[v]) - .5:
                        self.cheo = getattr(self, "cheo", []) + [f"{n} x {m}"]
        A = [("khối " + i, *k) for i, k in self.khoi.items()] + [(f"nhãn '{c[:28]}'", *k) for c, *k in self.nhan]
        for i, (n, x, y, w, h) in enumerate(A):
            if x < 1.5 or y < Y0 + 1 or x + w > W - 1.5 or y + h > H - 1.5:
                self.loi.append(f"{n} ra ngoài khung")
            for m, x2, y2, w2, h2 in A[i + 1:]:
                if x + .6 < x2 + w2 and x2 + .6 < x + w and y + .9 < y2 + h2 and y2 + .9 < y + h:
                    self.loi.append(f"{n} đè {m}")

    def xuat(self, thu_muc):
        c = self.nen + self.c_nhan + self.c_duong + self.c_khoi
        xml = (f'<mxfile host="app.diagrams.net"><diagram name="{self.tep.split("_")[0]}"><mxGraphModel grid="0" page="0"><root><mxCell id="0"/>'
               f'<mxCell id="1" parent="0"/>{"".join(c)}</root></mxGraphModel></diagram></mxfile>')
        with open(os.path.join(thu_muc, self.tep + ".drawio"), "w", encoding="utf-8", newline="\n") as fh:
            fh.write(xml)


class TuanTu(Ve):
    """Sơ đồ tuần tự: khai báo đường đời, khoảng cách và danh sách bước; chiều dọc tự chia đều cho vừa khung."""

    def __init__(self, tep, ten, doi, khe, buoc):
        super().__init__(tep, ten)
        self.X = [doi_x := 0.0] + [doi_x := doi_x + k for k in khe]
        r0, r1 = (max(rong(s, CO, ng) for s in t.lstrip("@").split("\n")) / 2 + 4 for t, ng in ((doi[0], doi[0][0] == "@"), (doi[-1], 0)))
        du = W - 10 - r0 - r1 - self.X[-1]
        self.X = [5 + r0 + x + (du * x / self.X[-1]) for x in self.X]  # khe là tỷ lệ, tổng luôn lấp hết khổ
        dau = Y0 + 4
        hd = max(32, max(t.count("\n") + 1 for t in doi if t[0] != "@") * DONG + 4)  # chiều cao hộp tên
        dinh = 43 if any(t[0] == "@" for t in doi) else hd + 1
        for i, t in enumerate(doi):
            ds = t.lstrip("@").split("\n")
            if t[0] == "@":
                self.nguoi(f"dau{i}", self.X[i], dau, 30 - (len(ds) - 1) * 12)
                self.chu(self.X[i], dau + 31 - (len(ds) - 1) * 13, "\n".join(f"<b>{s}</b>" for s in ds), "center")
            else:
                w = max(rong(s) for s in ds) + 9
                self.hop(f"dau{i}", self.X[i] - w / 2, dau + dinh - hd, w, hd, t)
        y0 = dau + dinh + 2
        # bước nào không chồng nhau theo chiều ngang thì được xếp so le, khe s lớn nhất mà vẫn vừa khung
        def xep(s):
            O, ve, mo, cham, truoc = [], [], [], {}, y0

            def tren(lo, hi):
                return max([b for l, h, b in O if l < hi - 1 and h > lo + 1] + [y0])

            for b in buoc:
                if b[0] == "m":
                    _, a, z, chu, *o = b
                    lo, hi = sorted((self.X[a], self.X[z]))
                    h = len(ngat(chu, hi - lo - 15)) * DONG + 1
                    y = max(tren(lo, hi) + s, truoc + 9 + s - h, mo[-1][1] + 2 if mo else 0)
                    truoc = y + h
                    O.append((lo, hi, truoc))
                    ve.append(("m", a, z, chu, y, truoc, bool(o)))
                    for k in (a, z):
                        cham.setdefault(k, [truoc, truoc])[1] = truoc
                elif b[0] == "tu":
                    ds = ngat(b[2], b[3])
                    h, lo, hi = max(len(ds) * DONG, 16), self.X[b[1]], self.X[b[1]] + 20 + max(dai(d) for d in ds)
                    y = max(tren(lo, hi) + s, truoc + 9 + s - h / 2)
                    truoc = y + h / 2 + 5
                    O.append((lo, hi, y + h))
                    ve.append(("tu", b[1], ds, y, h, b[2], b[3]))
                    cham.setdefault(b[1], [y, y])[1] = y + h
                elif b[0] == "khung":
                    lo, hi = max(self.X[b[3][0]] + b[3][1], 4), min(self.X[b[4][0]] + b[4][1], W - 4)
                    y = max(tren(lo, hi), truoc) + max(s * 0.8, 4.5)
                    O += [(lo, hi, y + 1), (lo, lo + rong(b[1], CO, 1) + 20 + rong(f"[{b[2]}]", CO, 0, 1), y + 15)]
                    mo.append([b, y, [], lo, hi])
                    truoc = y
                elif b[0] == "nhanh":
                    k = mo[-1]
                    y = max(tren(k[3], k[4]), truoc) + max(s * 0.8, 4.5)
                    O += [(k[3], k[4], y + 1), (k[3], k[3] + 7 + rong(f"[{b[1]}]", CO, 0, 1), y + 14)]
                    k[2].append((y, b[1]))
                    truoc = y
                else:
                    k = mo.pop()
                    y = max(tren(k[3], k[4]), truoc) + max(s * 0.7, 4)
                    O.append((k[3], k[4], y))
                    ve.append(("khung", *k[:3], y))
                    truoc = y
            return max(b for *_, b in O), ve, cham

        lo, hi = -6.0, 16.0
        for _ in range(30):
            s = (lo + hi) / 2
            lo, hi = (s, hi) if xep(s)[0] <= H - 7 else (lo, s)
        s = self.khe = lo
        if s < 2:
            self.loi.append(f"khe dọc chỉ {s:.1f} pt")
        y, ve, cham = xep(s)
        ng = 3.0  # nửa bề rộng thanh kích hoạt
        for i, x in enumerate(self.X):  # đường đời và thanh kích hoạt
            self.nen.append(f'<mxCell id="doi{i}" style="edgeStyle=none;html=1;dashed=1;endArrow=none;strokeWidth=0.8;strokeColor={"#000000" if doi[i][0] == "@" else "#6C8EBF"};" edge="1" parent="1"><mxGeometry relative="1" as="geometry">'
                            f'<mxPoint x="{x:.2f}" y="{y0 - 1:.2f}" as="sourcePoint"/><mxPoint x="{x:.2f}" y="{H - 4:.2f}" as="targetPoint"/></mxGeometry></mxCell>')
            if doi[i][0] != "@" and i in cham:
                a, z = cham[i]
                self._v(self.nen, f"kich{i}", x - ng, a - 3, 2 * ng, min(z + 2, H - 5) - a + 3, "fillColor=#FFFFFF;strokeColor=#000000;")
        self.bien = []
        for v in ve:
            if v[0] == "m":
                _, a, z, chu, yt, yd, tra = v
                d = 1 if z > a else -1
                xa = self.X[a] + (0 if doi[a][0] == "@" else ng * d)
                xz = self.X[z] - (0 if doi[z][0] == "@" else ng * d)
                self.noi((xa, yd), (xz, yd), net=tra, mui="open" if tra else "block")
                self.chu((xa + xz) / 2 - 2.5 * d, yt - 0.5, chu, "center", abs(self.X[a] - self.X[z]) - 15)
                if self.nhan[-1][3] > abs(self.X[a] - self.X[z]) - 12.5:
                    self.loi.append(f"chữ rộng hơn khoảng giữa hai đường đời: {chu}")
            elif v[0] == "tu":
                _, a, ds, yt, h, chu, w = v
                x, ym = self.X[a] + ng, yt + h / 2
                self.noi((x, ym - 5), (x, ym + 5), [(x + 14, ym - 5), (x + 14, ym + 5)])
                self.chu(x + 18, yt, chu, "left", w)
            else:
                _, (_, loai, dk, (i0, l0), (i1, l1)), yt, nh, yd = v
                x0, x1 = max(self.X[i0] + l0, 4), min(self.X[i1] + l1, W - 4)
                self._v(self.nen, self.id("kh"), x0, yt, x1 - x0, yd - yt, "fillColor=none;strokeColor=#000000;")
                r = rong(loai, CO, 1) + 14
                self._v(self.c_nhan, self.id("the"), x0, yt, r, 14.5, "shape=card;flipH=1;flipV=1;size=5;fillColor=#FFFFFF;strokeColor=#000000;")
                self.chu(x0 + 4, yt + 0.7, f"<b>{loai}</b>", nen=False)
                self.chu(x0 + r + 4, yt + 1, f"<i>[{dk}]</i>", w=400)
                self.bien += [(x0, yt, yd), (x1, yt, yd)]
                for yn, t in nh:
                    self.c_duong.append(f'<mxCell id="{self.id("nh")}" style="edgeStyle=none;html=1;dashed=1;endArrow=none;strokeWidth=0.8;strokeColor=#000000;" edge="1" parent="1"><mxGeometry relative="1" as="geometry">'
                                        f'<mxPoint x="{x0:.2f}" y="{yn:.2f}" as="sourcePoint"/><mxPoint x="{x1:.2f}" y="{yn:.2f}" as="targetPoint"/></mxGeometry></mxCell>')
                    self.chu(x0 + 5, yn + 1, f"<i>[{t}]</i>", w=400)
        for x, a, z in self.bien:  # biên khung không được đi qua chữ hay thanh kích hoạt
            for c, xn, yn, w, h in self.nhan:
                if xn - .5 < x < xn + w + .5 and a < yn + h - 1 and yn + 1 < z:
                    self.loi.append(f"biên khung x={x:.0f} cắt '{c[:28]}'")
            for i, xd in enumerate(self.X):
                if abs(x - xd) < ng + 2:
                    self.loi.append(f"biên khung x={x:.0f} trùng đường đời {i}")
