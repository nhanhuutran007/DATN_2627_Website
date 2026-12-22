"""Vẽ các sơ đồ hoạt động (AD) của báo cáo trên cùng một khung in, 1 đơn vị draw.io = 1 pt trên giấy.

python ve_so_do_hoat_dong.py <thư mục ra> [AD03 AD13 …]
Mọi sơ đồ dùng chung khổ 439 x 606 pt và cỡ chữ: tên 13, tên làn 11 đậm (bằng tên tác nhân ở các sơ đồ khác), khối 11, nhãn nhánh 9,5.
Ảnh chèn vào báo cáo với width=\\textwidth nên chữ in ra đúng các cỡ này, không sơ đồ nào bị co.
Script tự kiểm: chữ vừa khối, vừa khung, đường nối không đi qua khối, nhãn không đè lên khối hay đường khác.
"""
import os
import sys
from xml.sax.saxutils import escape, quoteattr

from PIL import ImageFont

W, H = 439.0, 606.0
TEN, LAN, KHOI, NHAN = 13, 11, 11, 9.5
DONG = 1.17
Y0 = 46.0  # đáy hàng tên làn
FD = "C:/Windows/Fonts/"
F = {b: ImageFont.truetype(FD + ("timesbd.ttf" if b else "times.ttf"), 1000) for b in (0, 1)}


def rong(s, co, dam=0):
    return F[dam].getlength(s.replace("~", " ")) * co / 1000


def ngat(s, co, w):
    out = []
    for doan in s.split("\n"):
        d = ""
        for t in doan.split():
            if d and rong(d + " " + t, co) > w:
                out.append(d)
                d = t
            else:
                d = (d + " " + t).strip()
        out.append(d)
    # cân bằng: thu bề rộng tới khi số dòng tăng, tránh dòng cuối 1 chữ
    n, k = len(out), w
    if "\n" not in s:
        while k > 40:
            k -= 2
            t = ngat_tho(s, co, k)
            if len(t) > n:
                break
            out = t
    return out


def ngat_tho(s, co, w):
    out, d = [], ""
    for t in s.split():
        if d and rong(d + " " + t, co) > w:
            out.append(d)
            d = t
        else:
            d = (d + " " + t).strip()
    return out + [d]


class SoDo:
    def __init__(self, ma, ten, lan, hang, canh, gian=None, kenh=None):
        self.ma, self.ten, self.lan, self.canh = ma, ten, lan, canh
        self.gian = gian or {}
        self.lw = W / len(lan)
        self.nw = self.lw - 22
        self.loi = []
        self.n = {}
        cao = []
        for r, h in enumerate(hang):
            m = 0
            for ten_k, (l, loai, chu) in h.items():
                k = self.khoi(l, loai, chu)
                k["r"] = r
                self.n[ten_k] = k
                if loai != "note":
                    m = max(m, k["h"])
            cao.append(m)
        for e in canh:  # khe có nhãn nhánh đi dọc thì rộng hơn
            if len(e) > 4 and "n" in e[4] and e[1][0] in "bt" and e[3][0] in "bt":
                r = max(self.n[e[0]]["r"], self.n[e[2]]["r"]) if e[1][0] == "t" else self.n[e[0]]["r"] + 1
                self.gian.setdefault(r, 1.3)
        self.gian.setdefault(0, 0.7)
        self.gian.setdefault(len(hang), 0.7)
        g = [self.gian.get(i, 1.0) for i in range(len(hang) + 1)]
        du = H - Y0 - sum(cao)
        dv = du / sum(g)
        self.don_vi = dv
        y = Y0
        self.tren, self.duoi = [], []
        for r, c in enumerate(cao):
            y += g[r] * dv
            self.tren.append(y)
            self.duoi.append(y + c)
            y += c
        for k in self.n.values():
            k["y"] = (self.tren[k["r"]] + self.duoi[k["r"]]) / 2 - k["h"] / 2
            if k["loai"] == "note" and k.get("dy"):
                k["y"] += k["dy"]
        if dv < 9:
            self.loi.append(f"khe dọc chỉ {dv:.1f} pt")

    def khoi(self, l, loai, chu):
        dy = 0
        if isinstance(l, tuple):
            l, dy = l
        cx = (l + 0.5) * self.lw
        if loai in ("dau", "cuoi"):
            w = h = 14 if loai == "dau" else 16
            d = []
        elif loai == "q":
            w = self.nw - 14
            d = chu.split("\n")
            h = max(38, 30 + 13 * len(d)) if len(d) > 1 else 38
            nua = len(d) * KHOI * DONG / 2
            for i, s in enumerate(d):
                yy = max(abs(-nua + i * KHOI * DONG), abs(-nua + (i + 1) * KHOI * DONG)) - 2
                if rong(s, KHOI) > w * (1 - yy / (h / 2)) + 3:
                    self.loi.append(f"chữ hình thoi rộng: {s}")
        else:
            w = self.nw
            d = ngat(chu, KHOI, w - 7)
            h = len(d) * KHOI * DONG + 7
        return dict(x=cx - w / 2, w=w, h=h, loai=loai, d=d, l=l, dy=dy)

    def cong(self, ten, p):
        k = self.n[ten]
        c, f = p[0], float(p[1:]) if len(p) > 1 else 0.5
        if k["loai"] == "q" and f != 0.5 and c in "tb":  # điểm nằm trên cạnh xiên của hình thoi
            fy = abs(f - 0.5) if c == "t" else 1 - abs(f - 0.5)
            return (k["x"] + f * k["w"], k["y"] + fy * k["h"]), (f, fy)
        if c == "t":
            return (k["x"] + f * k["w"], k["y"]), (f, 0)
        if c == "b":
            return (k["x"] + f * k["w"], k["y"] + k["h"]), (f, 1)
        if c == "l":
            return (k["x"], k["y"] + f * k["h"]), (0, f)
        return (k["x"] + k["w"], k["y"] + f * k["h"]), (1, f)

    def tuyen(self, e):
        a, pa, b, pb = e[:4]
        o = dict(e[4]) if len(e) > 4 else {}
        (x1, y1), ea = self.cong(a, pa)
        (x2, y2), eb = self.cong(b, pb)
        rb = self.n[b]["r"]
        tren = self.tren[rb] - min(9, self.gian.get(rb, 1) * self.don_vi * 0.55)
        if "x" in o:  # đi vòng theo rãnh dọc x (đơn vị: làn)
            X = o["x"] * self.lw
            if pb[0] == "t":
                P = [(x1, y1), (X, y1), (X, tren), (x2, tren), (x2, y2)]
            elif pa[0] == "b":
                yy = self.duoi[self.n[a]["r"]] + 6
                P = [(x1, y1), (x1, yy), (X, yy), (X, y2), (x2, y2)]
            else:
                P = [(x1, y1), (X, y1), (X, y2), (x2, y2)]
        elif pa[0] == "b" and pb[0] == "t":
            P = [(x1, y1), (x2, y2)] if abs(x1 - x2) < 0.1 else [(x1, y1), (x1, tren), (x2, tren), (x2, y2)]
        elif pa[0] in "lr" and pb[0] in "tb":
            P = [(x1, y1), (x2, y1), (x2, y2)]
        elif pa[0] in "bt" and pb[0] in "lr":
            P = [(x1, y1), (x1, y2), (x2, y2)]
        elif pa[0] == "t" and pb[0] == "b":
            P = [(x1, y1), (x2, y2)]
        else:
            if abs(y1 - y2) > 0.1:
                self.loi.append(f"{a}->{b} không thẳng hàng")
            P = [(x1, y1), (x2, y2)]
        return P, ea, eb, o

    def nhan(self, P, o):
        s = o["n"]
        w, h = rong(s, NHAN) + 2, NHAN * DONG
        i = o.get("doan", 0)
        if o.get("x") and "v" not in o and "tl" not in o and P[1][0] != P[0][0] and self.n[o["_a"]]["loai"] == "q" and o["x"] % 1 > 0.5:
            k = self.n[o["_a"]]  # nhánh đi vòng: nhãn nằm dưới góc phải của hình thoi
            x = P[1][0] - 3 - w
            nua = max(0.0, 1 - (x - k["x"] - k["w"] / 2) / (k["w"] / 2))
            return s, x, P[0][1] + k["h"] / 2 * nua + 1, w, h
        (xa, ya), (xb, yb) = P[i], P[i + 1]
        if abs(ya - yb) < 0.1:  # đoạn ngang: nhãn nằm trên đường, sát đầu nhánh
            v = o.get("v", 0)
            if v == "giua":
                x = (xa + xb) / 2 - w / 2
            else:
                x = xa + v if xb > xa else xa - w - v
                if abs(xb - xa) < 45:
                    x = (min(xb, xa) + 0.5) if xb < xa else max(xb, xa) - w - 0.5
            return s, x, ya - h - 1, w, h
        yg = o.get("tl", 0.5)
        return s, xa + 3, ya + (yb - ya) * yg - h / 2, w, h

    def xuat(self, thu_muc):
        c, tuyen, nh = [], [], []
        f = "fontFamily=Times New Roman;fontColor=#000000;html=1;spacing=0;"

        def v(id_, x, y, w, h, st, val=""):
            c.append(f'<mxCell id="{id_}" value={quoteattr(val)} style={quoteattr(f + st)} vertex="1" parent="1">'
                     f'<mxGeometry x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}" as="geometry"/></mxCell>')

        v("ten", 0, 0, W, 20, f"text;align=center;verticalAlign=middle;fontStyle=1;fontSize={TEN};", escape(f"{self.ma} – {self.ten}"))
        if rong(f"{self.ma} – {self.ten}", TEN, 1) > W:
            self.loi.append("tên quá dài")
        for i, t in enumerate(self.lan):
            v(f"lane{i}", i * self.lw, 24, self.lw, H - 24, "fillColor=none;strokeColor=#000000;strokeWidth=0.8;")
            v(f"lane{i}h", i * self.lw, 24, self.lw, Y0 - 24,
              f"fillColor=#F5F5F5;strokeColor=#000000;strokeWidth=0.8;align=center;verticalAlign=middle;fontStyle=1;fontSize={LAN};", escape(t))
            if rong(t, LAN, 1) > self.lw - 4:
                self.loi.append("tên làn rộng: " + t)
        giu, c_canh = len(c), None
        for j, e in enumerate(self.canh):
            P, ea, eb, o = self.tuyen(e)
            o["_a"] = e[0]
            tuyen.append((e, P))
            pts = "".join(f'<mxPoint x="{x:.2f}" y="{y:.2f}"/>' for x, y in P[1:-1])
            net = "dashed=1;endArrow=none;strokeColor=#666666;" if o.get("ghi") else "endArrow=block;endFill=1;endSize=4;strokeColor=#000000;"
            c.append(f'<mxCell id="canh{j}" style="edgeStyle=none;rounded=0;html=1;strokeWidth=0.8;{net}exitX={ea[0]};exitY={ea[1]};exitDx=0;exitDy=0;exitPerimeter=0;'
                     f'entryX={eb[0]};entryY={eb[1]};entryDx=0;entryDy=0;entryPerimeter=0;" edge="1" parent="1" source="{e[0]}" target="{e[2]}">'
                     f'<mxGeometry relative="1" as="geometry">{f"<Array as={chr(34)}points{chr(34)}>{pts}</Array>" if pts else ""}</mxGeometry></mxCell>')
            if "n" in o:
                nh.append((e, self.nhan(P, o)))
        c_canh = c[giu:]
        del c[giu:]
        for j, (e, (s, x, y, w, h)) in enumerate(nh):
            v(f"nhan{j}", x, y, w, h, f"text;fillColor=#FFFFFF;align=center;verticalAlign=middle;fontSize={NHAN};", escape(s))
        c += c_canh
        kieu = {"a": "rounded=1;absoluteArcSize=1;arcSize=14;fillColor=#DAE8FC;strokeColor=#6C8EBF;",
                "q": "rhombus;fillColor=#FFF2CC;strokeColor=#D6B656;",
                "note": "shape=note;size=8;fillColor=#F8CECC;strokeColor=#B85450;",
                "dau": "ellipse;fillColor=#000000;strokeColor=#000000;",
                "cuoi": "ellipse;fillColor=#FFFFFF;strokeColor=#000000;"}
        for t, k in self.n.items():
            v(t, k["x"], k["y"], k["w"], k["h"],
              kieu[k["loai"]] + f"strokeWidth=0.8;align=center;verticalAlign=middle;fontSize={KHOI};", "<br>".join(escape(s.replace("~", "\u00a0")) for s in k["d"]))
            if k["loai"] == "cuoi":
                v(t + "_trong", k["x"] + 3, k["y"] + 3, k["w"] - 6, k["h"] - 6, "ellipse;fillColor=#000000;strokeColor=#000000;")
        self.kiem(tuyen, nh)
        xml = (f'<mxfile host="app.diagrams.net"><diagram name="{self.ma}"><mxGraphModel grid="0" page="0"><root><mxCell id="0"/>'
               f'<mxCell id="1" parent="0"/>{"".join(c)}</root></mxGraphModel></diagram></mxfile>')
        with open(os.path.join(thu_muc, self.tep + ".drawio"), "w", encoding="utf-8", newline="\n") as fh:
            fh.write(xml)

    def kiem(self, tuyen, nh):
        def cat(p, q, k, m=0.6):
            if k["loai"] == "q":  # hình thoi: lấy mẫu
                cx, cy = k["x"] + k["w"] / 2, k["y"] + k["h"] / 2
                return any(abs(p[0] + (q[0] - p[0]) * t / 60 - cx) / (k["w"] / 2) + abs(p[1] + (q[1] - p[1]) * t / 60 - cy) / (k["h"] / 2) < 0.97
                           for t in range(61))
            return (min(p[0], q[0]) < k["x"] + k["w"] - m and max(p[0], q[0]) > k["x"] + m
                    and min(p[1], q[1]) < k["y"] + k["h"] - m and max(p[1], q[1]) > k["y"] + m)
        for e, P in tuyen:
            for p, q in zip(P, P[1:]):
                for t, k in self.n.items():
                    if cat(p, q, k):
                        self.loi.append(f"đường {e[0]}->{e[2]} qua khối {t}")
                if not (0 <= q[0] <= W and Y0 <= q[1] <= H):
                    self.loi.append(f"đường {e[0]}->{e[2]} ra ngoài khung")
        S = [(e, p, q) for e, P in tuyen for p, q in zip(P, P[1:])]
        for i, (e, p, q) in enumerate(S):
            for f_, r, s in S[i + 1:]:
                if e is f_ or e[0] == f_[0] or e[2] == f_[2]:
                    continue
                d1, d2 = abs(p[0] - q[0]) < .1, abs(r[0] - s[0]) < .1
                if d1 != d2:
                    (a, b), (u, w) = ((p, q), (r, s)) if d1 else ((r, s), (p, q))
                    if min(u[0], w[0]) + .5 < a[0] < max(u[0], w[0]) - .5 and min(a[1], b[1]) + .5 < u[1] < max(a[1], b[1]) - .5:
                        self.loi.append(f"hai đường cắt nhau {e[0]}->{e[2]} x {f_[0]}->{f_[2]}")
                elif d1 and abs(p[0] - r[0]) < 2.5 and min(max(p[1], q[1]), max(r[1], s[1])) - max(min(p[1], q[1]), min(r[1], s[1])) > 1:
                    self.loi.append(f"hai đường trùng dọc {e[0]}->{e[2]} / {f_[0]}->{f_[2]}")
                elif not d1 and abs(p[1] - r[1]) < 2.5 and min(max(p[0], q[0]), max(r[0], s[0])) - max(min(p[0], q[0]), min(r[0], s[0])) > 1:
                    self.loi.append(f"hai đường trùng ngang {e[0]}->{e[2]} / {f_[0]}->{f_[2]}")
        for e, (s, x, y, w, h) in nh:
            goc = [(x + 1, y + 1.5), (x + w - 1, y + 1.5), (x + 1, y + h - 1.5), (x + w - 1, y + h - 1.5)]
            for t, k in self.n.items():
                if any(cat(a, b, k) for a, b in zip(goc, goc[1:])):
                    self.loi.append(f"nhãn {s} ({e[0]}) đè khối {t}")
            for g, p, q in S:
                if min(p[0], q[0]) < x + w - 1 and max(p[0], q[0]) > x + 1 and min(p[1], q[1]) < y + h - 1 and max(p[1], q[1]) > y + 1:
                    self.loi.append(f"nhãn {s} ({e[0]}) đè đường {g[0]}->{g[2]}")
        ks = [(t, k) for t, k in self.n.items()]
        for i, (t, k) in enumerate(ks):
            if k["y"] < Y0 + 3 or k["y"] + k["h"] > H - 3:
                self.loi.append("khối ra ngoài khung: " + t)
            for u, m in ks[i + 1:]:
                if k["x"] < m["x"] + m["w"] and m["x"] < k["x"] + k["w"] and k["y"] < m["y"] + m["h"] + 3 and m["y"] < k["y"] + k["h"] + 3:
                    self.loi.append(f"khối sát nhau {t} / {u}")


DAU, CUOI = "dau", "cuoi"
SD = {}

SD["AD03_TaoVaGuiDuyetChienDich"] = lambda: SoDo("AD03", "Tạo chiến dịch (8 bước) và gửi xét duyệt", ["Chủ dự án", "Hệ thống", "Dịch vụ AI / Email"], [
    {"s": (0, DAU, "")},
    {"b1": (0, "a", "Bước 1: chọn lĩnh vực, địa điểm, bên thụ hưởng"), "o": (1, "a", "Chỉ cho chọn tổ chức đã xác minh và có quyền tạo dự án")},
    {"b2": (0, "a", "Bước 2–4: ảnh, video, câu chuyện, mục tiêu, ngày kết thúc"), "f": (1, "a", "Kiểm tra tệp: video tối đa 2 phút, 200 MB"),
     "ai": (2, "a", "Dự đoán khả năng đạt mục tiêu, gợi ý thời hạn")},
    {"b5": (0, "a", "Bước 5–6: dự toán, mốc kiểm chứng, quà tri ân")},
    {"b7": (0, "a", "Bước 7: tài khoản ngân hàng nhận tiền"), "otp": (2, "a", "Gửi email mã OTP 6~số, hiệu lực 10 phút")},
    {"b8": (0, "a", "Bước 8: xem trước, xác minh người tạo, bấm Gửi duyệt"), "x": (1, "a", "Xác minh OTP, lưu tài khoản nhận tiền, ghi nhật ký")},
    {"loi": (0, "a", "Báo lỗi ở các trường chưa đạt"), "q": (1, "q", "Hồ sơ hợp lệ?")},
    {"p": (1, "a", "Chuyển sang pending, sàng lọc bằng luật, chấm điểm rủi ro 0–100")},
    {"q2": (1, "q", "Rủi ro thấp,\nbật tự duyệt?")},
    {"kq": (0, "a", "Nhận thông báo kết quả gửi duyệt"), "td": (1, "a", "Tự duyệt: chuyển sang approved")},
    {"e": (0, CUOI, ""), "g": (1, "a", "Giữ pending, không tự từ chối, xếp hàng đợi theo điểm rủi ro")},
], [
    ("s", "b", "b1", "t"), ("b1", "r", "o", "l"), ("o", "b", "b2", "t"), ("b2", "r", "f", "l"), ("f", "r", "ai", "l"), ("ai", "b", "b5", "t"),
    ("b5", "b", "b7", "t"), ("b7", "r", "otp", "l"), ("otp", "b", "x", "r"), ("x", "l", "b8", "r"), ("b8", "b.75", "q", "t"),
    ("q", "l", "loi", "r", {"n": "[Không]"}), ("loi", "t.25", "b8", "b.25"), ("q", "b", "p", "t", {"n": "[Có]"}), ("p", "b", "q2", "t"),
    ("q2", "b", "td", "t", {"n": "[Có]"}), ("q2", "r", "g", "r", {"x": 1.965, "n": "[Không]"}), ("td", "l", "kq", "r"), ("g", "l", "kq", "b.8"), ("kq", "b", "e", "t"),
])

SD["AD04_XetDuyetChienDich"] = lambda: SoDo("AD04", "Xét duyệt và phát hành chiến dịch", ["Quản trị viên", "Hệ thống", "Chủ dự án"], [
    {"s": (0, DAU, "")},
    {"m": (0, "a", "Mở hàng đợi chờ duyệt, xếp theo điểm rủi ro")},
    {"x": (0, "a", "Xem hồ sơ, dự toán, tài khoản nhận tiền, kết quả sàng lọc và dự đoán")},
    {"q": (0, "q", "Quyết định?")},
    {"ld": (0, "a", "Nhập lý do (≥~10~ký~tự); từ chối cần thêm mã quy tắc"), "e2": (2, CUOI, "")},
    {"l1": (0, "a", "Báo lỗi 409: sai bước chuyển hoặc người tạo bị khóa"), "q1": (1, "q", "Được phép\nchuyển?"), "sua": (2, "a", "Sửa hồ sơ, gửi duyệt lại")},
    {"e1": (0, CUOI, ""), "cn": (1, "a", "Cập nhật trạng thái, ghi nhật ký, gửi thông báo và email"), "kq": (2, "q", "Đã duyệt?")},
    {"ph": (2, "a", "Bấm Phát hành, giữ đủ số ngày gây quỹ")},
    {"q2": (1, "q", "Đủ điều kiện\nphát hành?"), "l2": (2, "a", "Báo lỗi: chưa duyệt, sai thời hạn hoặc tổ chức bị tạm ngưng")},
    {"ac": (1, "a", "Chuyển sang active, ghi ngày bắt đầu, dời hạn các mốc, ghi nhật ký"), "ck": (2, "a", "Dự án công khai, bắt đầu nhận cam kết")},
    {"e": (2, CUOI, "")},
], [
    ("s", "b", "m", "t"), ("m", "b", "x", "t"), ("x", "b", "q", "t"), ("q", "r", "q1", "t", {"n": "[Phê duyệt]"}),
    ("q", "b", "ld", "t", {"n": "[Từ chối / bổ sung]"}), ("ld", "r", "q1", "t.3"), ("q1", "l", "l1", "r", {"n": "[Không]"}), ("l1", "b", "e1", "t"),
    ("q1", "b", "cn", "t", {"n": "[Có]"}), ("cn", "r", "kq", "l"), ("kq", "t", "sua", "b", {"n": "[Không]"}), ("sua", "t", "e2", "b"),
    ("kq", "b", "ph", "t", {"n": "[Có]"}), ("ph", "l", "q2", "t"), ("q2", "r", "l2", "l", {"n": "[Không]"}), ("q2", "b", "ac", "t", {"n": "[Có]"}),
    ("ac", "r", "ck", "l"), ("ck", "b", "e", "t"), ("l2", "r", "e", "r", {"x": 2.965}),
])

SD["AD11_CanhBaoRuiRo"] = lambda: SoDo("AD11", "Quét cảnh báo rủi ro và tài khoản ủng hộ ảo", ["Quản trị viên", "Hệ thống (Backend)", "Dịch vụ AI (FastAPI)"], [
    {"s": (0, DAU, "")},
    {"b": (0, "a", "Bấm Quét cảnh báo rủi ro, hoặc tác vụ chạy mỗi 6 giờ và 10 phút"), "l": (1, "a", "Lấy chiến dịch chờ duyệt, đã duyệt, đang gây quỹ hoặc chưa giải ngân")},
    {"q": (1, "q", "Còn chiến dịch\nchưa chấm?")},
    {"d": (1, "a", "Tính đặc trưng giao dịch và dấu hiệu cam kết ảo: trùng IP, thiết bị, ngân hàng, dồn dập"),
     "ai": (2, "a", "Chấm bằng luật và học máy, mô hình chỉ nâng điểm; trả mức, lý do, bằng chứng")},
    {"q2": (1, "q", "AI phản hồi?")},
    {"xem": (0, "a", "Xem cảnh báo theo điểm, lý do, bằng chứng và tài khoản nghi ngờ"), "dp": (1, "a", "Dự phòng: backend tự chấm bằng luật")},
    {"q3": (0, "q", "Có tài khoản ảo?"), "cb": (1, "a", "Từ mức Vừa (0,35): mở cảnh báo; thấp hơn: đóng cảnh báo cũ")},
    {"huy": (1, "a", "Xác minh OTP, hủy cam kết chưa trả, có thể khóa tài khoản, ghi nhật ký")},
    {"xn": (0, "a", "Xác nhận hoặc bác bỏ cảnh báo, có thể tạm dừng chiến dịch")},
    {"e": (0, CUOI, "")},
], [
    ("s", "b", "b", "t"), ("b", "r", "l", "l"), ("l", "b", "q", "t"), ("q", "b", "d", "t", {"n": "[Có]"}), ("q", "l", "xem", "t", {"n": "[Không]"}),
    ("d", "r", "ai", "l"), ("ai", "b", "q2", "t"), ("q2", "b", "dp", "t", {"n": "[Không]"}), ("q2", "r", "cb", "t.8", {"x": 1.965, "n": "[Có]"}),
    ("dp", "b", "cb", "t"), ("cb", "r", "q", "r", {"x": 2.965, "n": "chiến dịch tiếp theo", "v": 14}), ("xem", "b", "q3", "t"),
    ("q3", "r", "huy", "l", {"x": 1.037, "n": "[Có]"}), ("q3", "b", "xn", "t", {"n": "[Không]", "tl": 0.3}), ("huy", "b", "xn", "r"), ("xn", "b", "e", "t"),
])

SD["AD06_HoanTien"] = lambda: SoDo("AD06", "Hoàn tiền (ngoại lệ do quản trị viên xử lý)", ["Người ủng hộ", "Hệ thống", "Quản trị viên"], [
    {"s": (1, DAU, "")},
    {"t": (1, "a", "Tác vụ tất toán (2~phút) quét khoản của chiến dịch thất bại, bị hủy hoặc bị từ chối"),
     "gc": (2, "note", "Người ủng hộ không tự gửi yêu cầu hoàn. Quản trị viên hoàn trực tiếp được khi có sự cố thanh toán.")},
    {"gp": (0, "a", "Cam kết được giải phóng, không trừ tiền, nhận thông báo"), "q": (1, "q", "Khoản đã\nthu tiền?")},
    {"e1": (0, CUOI, ""), "h": (1, "a", "Tạo hồ sơ hoàn pending nếu chưa giải ngân, ghi nhật ký")},
    {"tk": (0, "a", "Nhận thông báo, bổ sung tài khoản nhận hoàn, nhập OTP"), "q2": (1, "q", "Khoản qua\nSePay?")},
    {"hd": (2, "a", "Xem hàng đợi hồ sơ hoàn, xuất CSV")},
    {"tc": (1, "a", "Hồ sơ rejected kèm ghi chú, ghi nhật ký"), "q3": (2, "q", "Duyệt?")},
    {"ck": (2, "a", "Chuyển khoản trả lại, nhập mã giao dịch, chứng từ và OTP")},
    {"nh": (0, "a", "Nhận thông báo và email kết quả hoàn tiền"), "gd": (1, "a", "Trong một giao dịch: khoản thành refunded, trừ tiến độ, hồ sơ approved, ghi nhật ký")},
    {"e": (0, CUOI, "")},
], [
    ("s", "b", "t", "t"), ("t", "b", "q", "t"), ("q", "l", "gp", "r", {"n": "[Không]"}), ("gp", "b", "e1", "t"), ("q", "b", "h", "t", {"n": "[Có]"}),
    ("h", "b", "q2", "t"), ("q2", "l", "tk", "r", {"n": "[Có]"}), ("q2", "r", "hd", "t", {"n": "[Không]"}), ("tk", "b", "hd", "l"), ("hd", "b", "q3", "t"),
    ("q3", "l", "tc", "r", {"n": "[Không]"}), ("q3", "b", "ck", "t", {"n": "[Có]"}), ("ck", "b", "gd", "r"), ("tc", "l", "nh", "t"), ("gd", "l", "nh", "r"),
    ("nh", "b", "e", "t"),
])

SD["AD14_GiaiNganChoChuDuAn"] = lambda: SoDo("AD14", "Giải ngân một lần cho chủ dự án", ["Chủ dự án", "Hệ thống", "Quản trị viên"], [
    {"s": (0, DAU, "")},
    {"tk": (0, "a", "Khai báo tài khoản nhận tiền ở bước 7, xác nhận bằng OTP"), "mo": (2, "a", "Mở tab Giải ngân: chiến dịch thành công hoặc đã đóng")},
    {"th": (1, "a", "Tổng hợp số đã thu, cam kết chưa thu, tài khoản nhận tiền")},
    {"gc": (0, "note", "Điều kiện giải ngân: hết cam kết chưa thu, đã thu > 0, có tài khoản nhận, hết cảnh báo mức Cao; tổ chức không bị tạm ngưng, thu hồi hay đang đổi tài khoản."),
     "q": (1, "q", "Đủ điều kiện\ngiải ngân?"), "ck": (2, "a", "Chuyển khoản tới chủ dự án, nhập mã giao dịch, chứng từ, ghi chú và OTP")},
    {"cho": (1, "a", "Chờ người ủng hộ trả tiền hoặc cam kết hết hạn")},
    {"q2": (1, "q", "Hợp lệ, chưa\ngiải ngân?"), "l": (2, "a", "Báo lỗi 403 hoặc 409; không tự giải ngân chiến dịch của mình")},
    {"luu": (1, "a", "Lưu bản ghi giải ngân, mỗi chiến dịch một lần, ghi nhật ký"), "e2": (2, CUOI, "")},
    {"nh": (0, "a", "Nhận thông báo và email: số tiền, tài khoản, mã giao dịch"), "kh": (1, "a", "Khóa hoàn tiền; khoản đến muộn gắn nhãn Cần chuyển bổ sung")},
    {"e": (0, CUOI, "")},
], [
    ("s", "b", "tk", "t"), ("tk", "b", "th", "l"), ("mo", "b", "th", "r"), ("th", "b", "q", "t"), ("q", "r", "ck", "l", {"n": "[Có]"}), ("q", "b", "cho", "t", {"n": "[Không]"}), ("cho", "l", "th", "l.8", {"x": 1.035}), ("ck", "b", "q2", "t"),
    ("q2", "r", "l", "l", {"n": "[Không]"}), ("l", "b", "e2", "t"), ("q2", "b", "luu", "t", {"n": "[Có]"}), ("luu", "b", "kh", "t"), ("kh", "l", "nh", "r"), ("nh", "b", "e", "t"),
])

SD["AD08_CapNhatTienDo"] = lambda: SoDo("AD08", "Cập nhật tiến độ và minh bạch sử dụng quỹ", ["Chủ dự án", "Hệ thống", "Người ủng hộ, theo dõi"], [
    {"s": (0, DAU, "")},
    {"m": (0, "a", "Mở bảng điều khiển, chọn mốc tiến độ")},
    {"n": (0, "a", "Nhập nội dung, số tiền đã chi, tải ảnh hóa đơn, biên lai")},
    {"l": (0, "a", "Báo lỗi: thiếu quyền, chứng từ trùng hoặc chi vượt số đã huy động"), "q": (1, "q", "Báo cáo hợp lệ?")},
    {"e1": (0, CUOI, ""), "lu": (1, "a", "Lưu bài cập nhật và chứng từ, ghi nhật ký")},
    {"q2": (1, "q", "Đổi hạn, ngân\nsách mốc?")},
    {"ld": (1, "a", "Bắt buộc lý do công khai, lưu lịch sử; mốc đã hoàn thành không đổi được")},
    {"q3": (1, "q", "Mốc đã\nhoàn thành?")},
    {"ht": (1, "a", "Đánh dấu hoàn thành, ghi thời điểm và nhật ký")},
    {"tt": (0, "a", "Có thể đăng thêm bài cập nhật dạng tin tức"), "g": (1, "a", "Gửi thông báo; mốc quá hạn được nhắc mỗi giờ"),
     "x": (2, "a", "Nhận thông báo, xem tiến độ, chi tiêu, chứng từ")},
    {"e": (0, CUOI, ""), "e3": (2, CUOI, "")},
], [
    ("s", "b", "m", "t"), ("m", "b", "n", "t"), ("n", "r", "q", "t"), ("q", "l", "l", "r", {"n": "[Không]"}), ("l", "b", "e1", "t"), ("q", "b", "lu", "t", {"n": "[Có]"}),
    ("lu", "b", "q2", "t"), ("q2", "b", "ld", "t", {"n": "[Có]"}), ("ld", "b", "q3", "t"), ("q2", "r", "q3", "t.7", {"x": 1.965, "n": "[Không]"}),
    ("q3", "b", "ht", "t", {"n": "[Có]"}), ("ht", "b", "g", "t"), ("q3", "r", "g", "t.8", {"x": 1.965, "n": "[Không]"}), ("g", "l", "tt", "r"), ("g", "r", "x", "l"),
    ("tt", "b", "e", "t"), ("x", "b", "e3", "t"),
])

SD["AD13_XacMinhToChucVaGayQuyChoToChuc"] = lambda: SoDo("AD13", "Đăng ký, xác minh tổ chức và gây quỹ cho tổ chức", ["Người đại diện", "Hệ thống", "Quản trị viên"], [
    {"s": (0, DAU, "")},
    {"d": (0, "a", "Điền hồ sơ tổ chức, tài khoản ngân hàng, tải ảnh giấy phép")},
    {"l": (0, "a", "Báo lỗi: trùng giấy phép hoặc đã đủ 3 tổ chức"), "q": (1, "q", "Hồ sơ hợp lệ?")},
    {"e1": (0, CUOI, ""), "p": (1, "a", "Lưu hồ sơ ở trạng thái pending, ghi nhật ký"), "x": (2, "a", "Đối chiếu ảnh giấy phép, quyết định kèm lý do")},
    {"bs": (0, "a", "Bổ sung hồ sơ và gửi lại"), "q2": (1, "q", "Được phép\nxét duyệt?"), "l2": (2, "a", "Báo lỗi 409, hoặc 403 nếu tự xét tổ chức của mình")},
    {"kq": (0, "q", "Được xác minh?"), "cn": (1, "a", "Cập nhật trạng thái, ghi nhật ký, gửi thông báo và email"), "e2": (2, CUOI, "")},
    {"tao": (0, "a", "Người đại diện, cộng~tác~viên tạo chiến dịch cho tổ chức"), "ck": (1, "a", "Hiện trang công khai của tổ chức, khóa thông tin pháp lý"),
     "gc": (2, "note", "Về sau có thể bị tạm ngưng (tạm dừng dự án) hoặc thu hồi (đình chỉ dự án).")},
    {"l3": (0, "a", "Báo lỗi: chưa xác minh, thiếu tài khoản hoặc không có quyền"), "q3": (1, "q", "Đủ điều kiện\ngây quỹ?")},
    {"e3": (0, CUOI, ""), "g": (1, "a", "Gắn tổ chức vào chiến dịch, tiền giải ngân về tài khoản tổ chức"), "xd": (2, "a", "Xét duyệt như chiến dịch thường (AD04)")},
    {"tg": (1, "a", "Trang tổ chức cộng số tiền đã huy động"), "e": (2, CUOI, "")},
], [
    ("s", "b", "d", "t"), ("d", "r", "q", "t"), ("q", "l", "l", "r", {"n": "[Không]"}), ("l", "b", "e1", "t"), ("q", "b", "p", "t", {"n": "[Có]"}), ("p", "r", "x", "l"),
    ("x", "b", "q2", "t"), ("q2", "r", "l2", "l", {"n": "[Không]"}), ("l2", "b", "e2", "t"), ("q2", "b", "cn", "t", {"n": "[Có]"}), ("cn", "l", "kq", "r"),
    ("kq", "t", "bs", "b", {"n": "[Không]"}), ("bs", "r", "p", "l", {"x": 1.037}), ("kq", "b", "ck", "t", {"n": "[Có]", "tl": 0.3}), ("ck", "l", "tao", "r"), ("ck", "r", "gc", "l", {"ghi": 1}),
    ("tao", "b", "q3", "t"), ("q3", "l", "l3", "r", {"n": "[Không]"}), ("l3", "b", "e3", "t"), ("q3", "b", "g", "t", {"n": "[Có]"}), ("g", "r", "xd", "l"),
    ("xd", "b", "tg", "t"), ("tg", "r", "e", "l"),
])

if __name__ == "__main__":
    ra, chon = sys.argv[1], sys.argv[2:]
    os.makedirs(ra, exist_ok=True)
    for tep, f in SD.items():
        if chon and tep[:4] not in chon:
            continue
        s = f()
        s.tep = tep
        s.xuat(ra)
        print(s.ma, f"khe dọc {s.don_vi:.1f} pt", "OK" if not s.loi else "\n   " + "\n   ".join(dict.fromkeys(s.loi)))
