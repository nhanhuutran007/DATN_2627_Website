"""Đồng cỡ chữ tên tác nhân (tên làn, đầu đường đời, hình người) giữa các sơ đồ trong báo cáo.

Mỗi sơ đồ được co giãn khác nhau khi đưa vào khổ hình của báo cáo, nên cùng cỡ chữ draw.io lại in ra
mỗi hình một cỡ. Script tính cỡ in ra (pt) = fontSize x (pt in / đơn vị draw.io), rồi đặt lại fontSize
để mọi tên tác nhân in ra cùng một cỡ (mặc định 10,5 pt như tên làn của AD06, Hình 3.14). Đầu làn/đầu đường đời
được nới cho vừa chữ; phần dưới dời xuống tương ứng.

    python dong_co_tac_nhan.py <thu_muc_to> <TEN:khung> ... [--co 10.5] [--xem]
"""
import argparse
import math
import os
import xml.etree.ElementTree as ET

KHUNG = {"doc": (439.0, 592.0), "ngang": (658.0, 395.0)}
PAD = 10.0  # viền trắng quanh ảnh khi dựng (12 px ở tỉ lệ 2,5 mỗi bên)
CHAR_W = 0.5  # chữ đậm Times New Roman, theo em
CHAR_N = 0.47  # chữ thường
FONT_DEFAULT = 11.0


def sd(style):
    out = {}
    for part in (style or "").split(";"):
        if not part:
            continue
        if "=" in part:
            k, v = part.split("=", 1)
            out.pop(k, None)
            out[k] = v
        else:
            out[part] = None
    return out


def ss(d):
    names = [k for k, v in d.items() if v is None]
    pairs = [f"{k}={v}" for k, v in d.items() if v is not None]
    return ";".join(names + pairs) + ";"


def fnum(v, d=0.0):
    return float(v) if v not in (None, "") else d


def role(st):
    if "swimlane" in st:
        return "lane"
    if st.get("shape") == "umlLifeline":
        return "actor-life" if st.get("participant") == "umlActor" else "life"
    if st.get("shape") == "umlActor":
        return "actor"
    return None


def bbox(root):
    xs, ys = [], []
    for c in root.iter("mxCell"):
        g = c.find("mxGeometry")
        if g is None or g.get("relative") == "1":
            if g is not None and c.get("edge") == "1":
                for p in g.iter("mxPoint"):
                    if p.get("as") not in ("offset",):
                        xs.append(fnum(p.get("x")))
                        ys.append(fnum(p.get("y")))
            continue
        if c.get("vertex") == "1":
            x, y = fnum(g.get("x")), fnum(g.get("y"))
            xs += [x, x + fnum(g.get("width"))]
            ys += [y, y + fnum(g.get("height"))]
    return min(xs), min(ys), max(xs), max(ys)


def scale_pt(root, khung):
    x0, y0, x1, y1 = bbox(root)
    kw, kh = KHUNG[khung]
    return min(kw / (x1 - x0 + 2 * PAD), kh / (y1 - y0 + 2 * PAD))


def actors(root):
    out = []
    for c in root.iter("mxCell"):
        if c.get("vertex") != "1":
            continue
        st = sd(c.get("style"))
        r = role(st)
        if r:
            out.append((c, st, r))
    return out


def shift_below(root, y_from, dy, skip):
    """Dời mọi hình/điểm nằm dưới tung độ y_from xuống dy (trừ các hình trong skip)."""
    for c in root.iter("mxCell"):
        if c in skip:
            continue
        g = c.find("mxGeometry")
        if g is None:
            continue
        if c.get("vertex") == "1" and g.get("relative") != "1":
            if fnum(g.get("y")) >= y_from - 0.5:
                g.set("y", f"{fnum(g.get('y')) + dy:.1f}")
        elif c.get("edge") == "1":
            for p in g.iter("mxPoint"):
                if p.get("as") != "offset" and fnum(p.get("y")) >= y_from - 0.5:
                    p.set("y", f"{fnum(p.get('y')) + dy:.1f}")


def words_of(value):
    lines = (value or "").replace("<br/>", "<br>").replace("<br>", "\n").split("\n")
    return [ln.split() for ln in lines if ln.strip()]


def wrap_lines(value, width, font):
    """Chia tên đầu đường đời thành dòng (chỉ ngắt ở khoảng trắng và <br>)."""
    out = []
    for ws in words_of(value):
        cur = ""
        for wd in ws:
            t = (cur + " " + wd).strip()
            if cur and len(t) * CHAR_N * font > width:
                out.append(cur)
                cur = wd
            else:
                cur = t
        out.append(cur)
    return out or [""]


def widen_heads(root):
    """Nới hộp đầu đường đời (giữ tâm) tới sát khoảng giữa hai đường đời kề nhau."""
    lifes = sorted((c for c, st, r in actors(root) if r in ("life", "actor-life")),
                   key=lambda c: fnum(c.find("mxGeometry").get("x")) + fnum(c.find("mxGeometry").get("width")) / 2)
    centers = [fnum(c.find("mxGeometry").get("x")) + fnum(c.find("mxGeometry").get("width")) / 2 for c in lifes]
    for i, c in enumerate(lifes):
        if role(sd(c.get("style"))) != "life":
            continue
        gaps = [centers[i] - centers[i - 1]] if i else []
        gaps += [centers[i + 1] - centers[i]] if i + 1 < len(lifes) else []
        g = c.find("mxGeometry")
        w = max(fnum(g.get("width")), min(gaps) - 16 if gaps else fnum(g.get("width")))
        g.set("x", f"{centers[i] - w / 2:.1f}")
        g.set("width", f"{w:.1f}")


def fit_obj(root):
    """Cỡ chữ lớn nhất (đơn vị draw.io) để từ dài nhất của mỗi đầu đường đời vừa bề rộng hộp."""
    widen_heads(root)
    best = 1e9
    for c, st, r in actors(root):
        if r != "life":
            continue
        w = fnum(c.find("mxGeometry").get("width")) - 10
        longest = max((len(wd) for ws in words_of(c.get("value")) for wd in ws), default=1)
        best = min(best, w / (longest * CHAR_N))
    return best


def apply(root, font, font_obj=None):
    """Đặt cỡ chữ tác nhân = font, đầu đường đời thành phần = font_obj (đơn vị draw.io);
    nới đầu làn/đầu đường đời cho vừa."""
    acts = actors(root)
    lanes = [a for a in acts if a[2] == "lane"]
    if lanes:
        need = font * 2.0
        lane_cells = {c for c, _, _ in lanes}
        top = min(fnum(c.find("mxGeometry").get("y")) for c in lane_cells)
        # nội dung trong làn (kể cả nút bắt đầu) phải nằm dưới hẳn đầu làn
        content_top = min(
            (fnum(c.find("mxGeometry").get("y")) for c in root.iter("mxCell")
             if c.get("vertex") == "1" and c not in lane_cells and c.find("mxGeometry") is not None
             and fnum(c.find("mxGeometry").get("y")) > top + 0.5),
            default=top + need + 12)
        dy = max(0.0, top + need + 12 - content_top)
        if dy:
            shift_below(root, top + 1, dy, lane_cells)
        for c, st, _ in lanes:
            g = c.find("mxGeometry")
            st["fontSize"] = f"{font:.1f}"
            st["startSize"] = f"{need:.1f}"
            st["verticalAlign"] = "middle"
            st.pop("spacingTop", None)
            g.set("height", f"{fnum(g.get('height')) + dy:.1f}")
            c.set("style", ss(st))
    lifes = [a for a in acts if a[2] == "life"]
    if lifes and font_obj:
        dy = 0.0
        for c, st, _ in lifes:
            w = fnum(c.find("mxGeometry").get("width"))
            n = len(wrap_lines(c.get("value"), w - 10, font_obj))
            st["whiteSpace"] = "wrap"
            dy = max(dy, n * font_obj * 1.25 + 12 - fnum(st.get("size"), 40))
        top = min(fnum(c.find("mxGeometry").get("y")) for c, _, _ in lifes)
        size0 = min(fnum(st.get("size"), 40) for _, st, _ in lifes)
        if dy > 0:
            shift_below(root, top + size0, dy, {c for c, _, _ in lifes})
        for c, st, _ in lifes:
            g = c.find("mxGeometry")
            st["fontSize"] = f"{font_obj:.1f}"
            if dy > 0:
                st["size"] = f"{fnum(st.get('size'), 40) + dy:.1f}"
                g.set("height", f"{fnum(g.get('height')) + dy:.1f}")
            c.set("style", ss(st))
    for c, st, r in acts:
        if r in ("actor", "actor-life"):
            st["fontSize"] = f"{font:.1f}"
            st["fontStyle"] = "1"
            st["labelBackgroundColor"] = "#ffffff"
            v = c.get("value") or ""
            if "<br" not in v and len(v) > 16 and " " in v:  # tên dài: ngắt hai dòng cho gọn
                ws = v.split(" ")
                cut = min(range(1, len(ws)), key=lambda i: abs(len(" ".join(ws[:i])) - len(" ".join(ws[i:]))))
                c.set("value", " ".join(ws[:cut]) + "<br>" + " ".join(ws[cut:]))
                st["html"] = "1"
            c.set("style", ss(st))
    # sơ đồ use case: đưa đường nối xuống dưới để không vẽ đè lên tên tác nhân
    if not lanes and not any(r in ("life", "actor-life") for _, _, r in acts):
        parent = root.find(".//root")
        edges = [c for c in parent if c.get("edge") == "1"]
        for e in edges:
            parent.remove(e)
        at = 2  # sau hai ô gốc "0" và "1"
        for i, e in enumerate(edges):
            parent.insert(at + i, e)
    # sơ đồ tuần tự: tên dưới hình người không được nằm trên đường tin nhắn đầu tiên
    for c, st, r in acts:
        if r != "actor-life":
            continue
        g = c.find("mxGeometry")
        top = fnum(g.get("y"))
        n = len((c.get("value") or "").split("<br>"))
        # chừa thêm một dòng cho nhãn của tin nhắn đầu tiên (nằm ngay trên mũi tên)
        label_bottom = top + fnum(st.get("size"), 40) + n * font * 1.25 + font + 12
        first = min((fnum(p.get("y")) for e in root.iter("mxCell") if e.get("edge") == "1"
                     for p in e.iter("mxPoint") if p.get("as") != "offset"), default=label_bottom)
        if first < label_bottom:
            life_cells = {x for x, _, rr in acts if rr in ("life", "actor-life")}
            dy = label_bottom - first
            # dời mọi thứ dưới đầu đường đời (tin nhắn, thanh kích hoạt, khung alt) cùng một lượt
            shift_below(root, top + fnum(st.get("size"), 40) + 1, dy, life_cells)
            for x in life_cells:
                gx = x.find("mxGeometry")
                gx.set("height", f"{fnum(gx.get('height')) + dy:.1f}")


def printed(root, khung):
    k = scale_pt(root, khung)
    sizes = sorted({round(fnum(st.get("fontSize"), FONT_DEFAULT) * k, 1) for _, st, _ in actors(root)})
    return k, sizes


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("dir")
    ap.add_argument("items", nargs="+", help="TEN:doc hoặc TEN:ngang")
    ap.add_argument("--co", type=float, default=10.5,
                    help="cỡ in ra (pt) của tên tác nhân; 10,5 pt = tên làn của AD06 (Hình 3.14) đo trên bản in")
    ap.add_argument("--co-dt", type=float, default=0,
                    help="cỡ in ra (pt) của tên đầu đường đời thành phần; 0 = lớn nhất vừa mọi hình")
    ap.add_argument("--ti-le", help="JSON {tên: pt in ra mỗi đơn vị draw.io} đo trên PDF đã dựng; "
                    "dùng thay cho ước lượng theo khung hình (chính xác hơn)")
    ap.add_argument("--xem", action="store_true", help="chỉ in cỡ hiện tại, không sửa")
    a = ap.parse_args()
    items = [it.split(":") for it in a.items]
    trees = {n: ET.parse(os.path.join(a.dir, n + ".drawio")) for n, _ in items}
    khung = dict(items)
    target = a.co
    import json
    measured = json.load(open(a.ti_le, encoding="utf-8")) if a.ti_le else {}

    def scale_of(n, root, kh):
        return measured.get(n) or scale_pt(root, kh)
    # đầu đường đời thành phần (":DonationsService"...): một cỡ chung cho mọi sơ đồ tuần tự,
    # lấy theo hình chật nhất để tên không tràn khỏi hộp
    fits = {n: fit_obj(trees[n].getroot()) * scale_of(n, trees[n].getroot(), kh) for n, kh in items}
    for n, v in fits.items():
        if v < 1e8:
            print(f"  {n}: tên thành phần vừa tối đa {v:.1f} pt")
    obj = min([v for v in fits.values() if v < 1e8] + [target]) if a.co_dt <= 0 else a.co_dt
    print(f"tác nhân {target} pt; đầu đường đời thành phần {obj:.1f} pt")
    for n, kh in items:
        root = trees[n].getroot()
        k = scale_of(n, root, kh)
        before = sorted({round(fnum(st.get("fontSize"), FONT_DEFAULT) * k, 1) for _, st, _ in actors(root)})
        if a.xem:
            print(f"{n:38s} {before}")
            continue
        for _ in range(4):  # nới đầu làn làm đổi tỉ lệ in: lặp đến khi ổn định
            apply(root, target / k, obj / k)
            k2 = scale_of(n, root, kh)
            if abs(k2 - k) < 1e-3:
                break
            k = k2
        after = sorted({round(fnum(st.get("fontSize"), FONT_DEFAULT) * k, 1) for _, st, _ in actors(root)})
        trees[n].write(os.path.join(a.dir, n + ".drawio"), encoding="unicode")
        print(f"{n:38s} {before} -> {after}")


if __name__ == "__main__":
    main()
