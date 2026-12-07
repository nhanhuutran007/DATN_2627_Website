"""Phóng to chữ trong sơ đồ draw.io để in vào báo cáo vẫn đọc được.

Cách làm: cỡ chữ nhân f; mỗi hình mang chữ chỉ nở vừa đủ chứa chữ đã phóng (ô use case,
hộp hoạt động... vốn thừa chỗ trống nên nhiều hình không cần nở); vị trí (tâm hình, điểm gãy
của đường nối, khung bao, đường đời) giãn theo gx, gy vừa đủ để các hình không chồng nhau.
Hệ số f được chọn tự động sao cho chữ in ra trong khổ hình của báo cáo là lớn nhất.

Không sửa file gốc trong Document/02_*, 03_*; chỉ ghi bản phóng to ra thư mục đích.

    python phong_to_so_do.py <file.drawio> <thu_muc_ra> [--f 1.8] [--khung doc|ngang]
"""
import argparse
import copy
import html
import itertools
import math
import os
import re
import xml.etree.ElementTree as ET

# Khổ hiển thị trong báo cáo (pt): doc = \hinh (rộng \textwidth, cao 0.8\textheight);
# ngang = \hinhngang (rộng \textheight, cao 0.86\textwidth)
KHUNG = {"doc": (440.0, 590.0), "ngang": (658.0, 405.0)}
DEFAULT_FONT = 11.0
MARGIN = 6.0  # khoảng hở tối thiểu giữa hai hình (đơn vị draw.io)
CHAR_W = 0.46  # bề rộng trung bình một ký tự Times New Roman, theo em
LINE_H = 1.22
# Hộp chữ đo thật bằng trình dựng draw.io trên bản gốc: {id: [x, y, w, h, la_duong_noi]}
MEASURED = {}


def style_dict(style):
    out = {}
    for part in (style or "").split(";"):
        if not part:
            continue
        if "=" in part:
            k, v = part.split("=", 1)
            out.pop(k, None)
            out[k] = v  # khóa lặp lại: giá trị sau thắng, giống draw.io
        else:
            out[part] = None
    return out


def style_str(d):
    # Tên style (vd "swimlane") phải đứng trước các cặp khóa=giá trị: draw.io áp theo thứ tự,
    # tên style đứng sau sẽ ghi đè fontSize về mặc định.
    names = [k for k, v in d.items() if v is None]
    pairs = [f"{k}={v}" for k, v in d.items() if v is not None]
    return ";".join(names + pairs) + ";"


def plain_lines(value):
    v = html.unescape(value or "")
    v = re.sub(r"<br\s*/?>|</div>|</p>|</li>|\n", "\n", v, flags=re.I)
    v = re.sub(r"<[^>]+>", "", v)
    v = html.unescape(v)
    return [ln.strip() for ln in v.split("\n") if ln.strip()]


def num(el, k, d=0.0):
    v = el.get(k)
    return float(v) if v not in (None, "") else d


class Cell:
    def __init__(self, el):
        self.el = el
        self.id = el.get("id")
        self.parent = el.get("parent")
        self.vertex = el.get("vertex") == "1"
        self.edge = el.get("edge") == "1"
        self.st = style_dict(el.get("style"))
        self.value = el.get("value") or ""
        self.geo = el.find("mxGeometry")
        g = self.geo
        if g is not None and self.vertex and g.get("relative") != "1":
            self.x, self.y = num(g, "x"), num(g, "y")
            self.w, self.h = num(g, "width"), num(g, "height")
        else:
            self.x = self.y = self.w = self.h = 0.0

    @property
    def font(self):
        try:
            return float(self.st.get("fontSize") or DEFAULT_FONT)
        except ValueError:
            return DEFAULT_FONT

    @property
    def lines(self):
        return plain_lines(self.value)

    def box(self):
        return (self.x, self.y, self.x + self.w, self.y + self.h)

    @property
    def is_text(self):
        return "text" in self.st and self.st.get("text") is None


def kind(c, verts):
    """leaf: hình mang chữ; affine: hình cấu trúc không chữ; frame: khung bao; lifeline."""
    st = c.st
    shape = st.get("shape", "")
    if shape == "umlLifeline":
        return "lifeline"
    if shape == "umlFrame":
        return "uframe"  # khung alt/loop của sơ đồ tuần tự: chỉ giãn theo gx, gy
    if "swimlane" in st or st.get("container") == "1":
        return "frame"
    x0, y0, x1, y1 = c.box()
    inside = 0
    for o in verts:
        if o is c or o.w * o.h >= c.w * c.h or o.st.get("shape") == "umlLifeline":
            continue
        cx, cy = o.x + o.w / 2, o.y + o.h / 2
        if x0 < cx < x1 and y0 < cy < y1:
            inside += 1
    if inside >= 2:
        return "frame"
    if not c.lines and shape != "umlActor":
        return "affine"  # thanh kích hoạt, nút bắt đầu/kết thúc, đường kẻ trang trí
    return "leaf"


def _shape_k(c):
    """Tỉ lệ hình ngoài / vùng chữ theo loại hình."""
    st = c.st
    if "ellipse" in st:
        return 1.25, 1.45
    if "rhombus" in st:
        return 1.85, 2.0
    return 1.0, 1.0


def _pads(c):
    st = c.st
    sp = float(st.get("spacing", 2) or 2)
    pw = 2 * sp + float(st.get("spacingLeft", 0) or 0) + float(st.get("spacingRight", 0) or 0) + 14
    ph = 2 * sp + float(st.get("spacingTop", 0) or 0) + float(st.get("spacingBottom", 0) or 0) + 4
    return pw, ph


def text_need(c, f, widen=1.0):
    w, h = _text_est(c, f, widen)
    m = MEASURED.get(c.id)
    if m and m[2] > 0 and m[3] > 0:
        w1, h1 = _text_est(c, 1.0, 1.0)
        w, h = w * m[2] / w1 if w1 else w, h * m[3] / h1 if h1 else h
    return w, h


def _text_est(c, f, widen=1.0):
    """Bề rộng, chiều cao vùng chữ (đơn vị draw.io) khi cỡ chữ nhân f.
    Ô tự xuống dòng được nới ngang tối đa `widen` lần; phần chữ còn thừa xuống dòng mới."""
    font = c.font
    kw, _ = _shape_k(c)
    pw, _ = _pads(c)
    inner = max((c.w - pw) / kw, 10)
    wrap = c.st.get("whiteSpace") == "wrap" and not c.is_text
    target = inner * widen
    n, widest = 0, 0.0
    for ln in c.lines:
        nat = len(ln) * CHAR_W * font * f
        if wrap and nat > target:
            n += math.ceil(nat / target)
            widest = max(widest, target)
        else:
            n += 1
            widest = max(widest, nat)
    return widest, max(n, 1) * font * LINE_H * f


def _need_box(c, f, widen):
    tw, th = text_need(c, f, widen)
    kw, kh = _shape_k(c)
    pw, ph = _pads(c)
    need_w, need_h = tw * kw + pw, th * kh + ph
    shape = c.st.get("shape", "")
    if shape == "note":
        need_w += float(c.st.get("size", 14)) * f
    if shape == "cylinder3":
        need_h += 2 * float(c.st.get("size", 15)) * f
    return need_w, need_h


def leaf_size(c, f, widen=1.0):
    """Kích thước mới của hình mang chữ: không nhỏ hơn cũ, đủ chứa chữ đã phóng.
    Ước lượng bề rộng chữ được hiệu chỉnh để ở f = 1 không đòi lớn hơn hình hiện có."""
    if c.st.get("shape") in ("umlActor", "note") or not c.lines:
        return c.w * f, c.h * f  # hình người, ghi chú (nhiều chữ): phóng đều
    w1, h1 = _need_box(c, 1.0, 1.0)
    nw, nh = _need_box(c, f, widen)
    nw *= min(1.0, c.w / w1)
    nh *= min(1.0, c.h / h1)
    return max(c.w, nw), max(c.h, nh)


def actor_box(c, w, h, f):
    tw, th = text_need(c, f)
    bw = max(w, tw)
    cx = c.x + c.w / 2
    return (cx - bw / 2, c.y, cx + bw / 2, c.y + h + th + 4)


def edge_points(c, by_id):
    g = c.geo
    pts = []
    src = tgt = None
    if g is not None:
        for p in g.findall("mxPoint"):
            if p.get("as") == "sourcePoint":
                src = (num(p, "x"), num(p, "y"))
            elif p.get("as") == "targetPoint":
                tgt = (num(p, "x"), num(p, "y"))
        arr = g.find("Array")
        if arr is not None:
            pts = [(num(p, "x"), num(p, "y")) for p in arr.findall("mxPoint")]
    s = by_id.get(c.el.get("source"))
    t = by_id.get(c.el.get("target"))

    def port(v, kx, ky):
        if kx in c.st and ky in c.st:
            return (v.x + v.w * float(c.st[kx]), v.y + v.h * float(c.st[ky]))
        return None

    if src is None and s is not None:
        src = port(s, "exitX", "exitY") or (s.x + s.w / 2, s.y + s.h / 2)
    if tgt is None and t is not None:
        tgt = port(t, "entryX", "entryY") or (t.x + t.w / 2, t.y + t.h / 2)
    # điểm tâm: cắt tới mép hình để nhãn nằm giữa đoạn đường thấy được
    if src is not None and tgt is not None:
        nxt = pts[0] if pts else tgt
        prv = pts[-1] if pts else src
        if s is not None and "exitX" not in c.st:
            src = _clip(s, src, nxt)
        if t is not None and "entryX" not in c.st:
            tgt = _clip(t, tgt, prv)
    return src, tgt, pts


def _clip(v, inside, outside):
    """Giao điểm của đoạn inside->outside với mép hộp của hình v."""
    x0, y0, x1, y1 = v.box()
    (ax, ay), (bx, by) = inside, outside
    best = 1.0
    for t_num, t_den in ((x0 - ax, bx - ax), (x1 - ax, bx - ax), (y0 - ay, by - ay), (y1 - ay, by - ay)):
        if t_den:
            t = t_num / t_den
            if 0 < t < best:
                px, py = ax + (bx - ax) * t, ay + (by - ay) * t
                if x0 - 0.5 <= px <= x1 + 0.5 and y0 - 0.5 <= py <= y1 + 0.5:
                    best = t
    return (ax + (bx - ax) * best, ay + (by - ay) * best) if best < 1.0 else inside


def label_boxes(cells, by_id, f):
    """Hộp chữ (ước lượng, đã phóng f, đặt ở tọa độ cũ) của nhãn trên đường nối."""
    out = []
    for c in cells:
        if not c.edge or not c.lines:
            continue
        src, tgt, pts = edge_points(c, by_id)
        if src is None or tgt is None:
            continue
        path = [src] + pts + [tgt]
        segs = list(zip(path, path[1:]))
        total = sum(math.dist(a, b) for a, b in segs) or 1
        half, acc = total / 2, 0.0
        mx, my = path[0]
        for a, b in segs:
            d = math.dist(a, b)
            if acc + d >= half and d > 0:
                t = (half - acc) / d
                mx, my = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
                break
            acc += d
        n = len(c.lines)
        w = max(len(ln) for ln in c.lines) * CHAR_W * c.font * f
        h = n * c.font * LINE_H * f
        horizontal = abs(tgt[0] - src[0]) > abs(tgt[1] - src[1]) and not pts
        m = MEASURED.get(c.id)
        if m:
            # vị trí thật; phóng f quanh tâm
            cx, cy = m[0] + m[2] / 2, m[1] + m[3] / 2
            w, h = m[2] * f, m[3] * f
            box = (cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)
        elif horizontal and c.st.get("verticalAlign", "") == "bottom":
            box = (mx - w / 2, my - h, mx + w / 2, my)
        else:
            box = (mx - w / 2, my - h / 2, mx + w / 2, my + h / 2)
        span = abs(tgt[0] - src[0]) if horizontal else 0.0
        out.append(("label:" + c.id, box, span))
    return out


def required_scale(items):
    """items: (tên, tâm cũ, nửa kích thước mới, nửa kích thước cũ).
    Trả gx, gy nhỏ nhất (>=1) để mọi cặp vốn tách rời vẫn tách rời."""
    gx = gy = 1.0
    diag = []
    for (_, ca, na, oa), (_, cb, nb, ob) in itertools.combinations(items, 2):
        dx, dy = abs(ca[0] - cb[0]), abs(ca[1] - cb[1])
        # chạm nhẹ (<= 4 đơn vị) vẫn coi là tách rời: khi phóng sẽ chồng hẳn lên nhau
        sep_x = dx >= oa[0] + ob[0] - 4
        sep_y = dy >= oa[1] + ob[1] - 4
        if not sep_x and not sep_y:
            continue  # vốn đã chồng nhau (nhãn nằm trên hình...), giữ nguyên quan hệ
        rx = (na[0] + nb[0] + MARGIN) / dx if dx > 0 else math.inf
        ry = (na[1] + nb[1] + MARGIN) / dy if dy > 0 else math.inf
        if sep_x and not sep_y:
            gx = max(gx, rx)
        elif sep_y and not sep_x:
            gy = max(gy, ry)
        else:
            diag.append((rx, ry))
    for rx, ry in diag:
        if gx >= rx or gy >= ry:
            continue
        if rx / gx <= ry / gy:
            gx = rx
        else:
            gy = ry
    return gx, gy


def load(path):
    tree = ET.parse(path)
    cells = [Cell(el) for el in tree.getroot().iter("mxCell")]
    for c in cells:
        if c.vertex and c.parent not in ("0", "1"):
            raise SystemExit(f"Hình lồng nhóm chưa hỗ trợ: {c.id}")
    return tree, cells


def transform(path, f, sx=1.0, sy=1.0, widen=1.0):
    """Trả (cây XML đã phóng, (gx, gy), khung bao mới)."""
    tree, cells = load(path)
    by_id = {c.id: c for c in cells}
    verts = [c for c in cells if c.vertex]
    W = max(c.x + c.w for c in verts) - min(c.x for c in verts)
    kinds = {c.id: kind(c, verts) for c in verts}
    # tiêu đề: ô chữ trải ngang nằm trên cùng
    wide = [c for c in verts if c.is_text and c.w > 0.6 * W]
    top_y = min(c.y for c in verts)
    title_id = next((c.id for c in sorted(wide, key=lambda c: c.y) if c.y <= top_y + 5), None)
    items = []
    newsize = {}
    for c in verts:
        k = kinds[c.id]
        cx, cy = c.x + c.w / 2, c.y + c.h / 2
        if k == "leaf":
            nw, nh = leaf_size(c, f, widen)
            newsize[c.id] = (nw, nh)
            if c.id == title_id:
                continue  # tiêu đề trải ngang cả sơ đồ
            if c.st.get("shape") == "umlActor":
                ob = actor_box(c, c.w, c.h, 1.0)
                nb = actor_box(c, nw, nh, f)
                items.append((c.id, (cx, (ob[1] + ob[3]) / 2), ((nb[2] - nb[0]) / 2, (nb[3] - nb[1]) / 2),
                              ((ob[2] - ob[0]) / 2, (ob[3] - ob[1]) / 2)))
            else:
                m = MEASURED.get(c.id)
                if c.is_text and m and m[2] < 0.8 * c.w:
                    # ô chữ rộng hơn nhiều so với chữ (điều kiện [..] trong khung alt): dùng vùng chữ thật
                    items.append((c.id, (m[0] + m[2] / 2, m[1] + m[3] / 2), (m[2] * f / 2, m[3] * f / 2),
                                  (m[2] / 2, m[3] / 2)))
                else:
                    items.append((c.id, (cx, cy), (nw / 2, nh / 2), (c.w / 2, c.h / 2)))
        elif k == "lifeline":
            size = float(c.st.get("size", 40))
            if c.st.get("participant") == "umlActor":
                nw, nsize = c.w * f, size * f
            else:
                tw, th = text_need(c, f, f)
                nw = max(c.w, tw + 16)
                nsize = max(size, th + 12)
            newsize[c.id] = (nw, nsize)
            head = size
            m = MEASURED.get(c.id)
            if c.st.get("participant") == "umlActor" and m:
                head = max(size, m[1] + m[3] - c.y)  # tên người nằm dưới hình người
            hw = max(c.w, m[2]) / 2 if m else c.w / 2
            items.append((c.id, (cx, c.y + head / 2), (hw * f if m else nw / 2, head * f / 2), (hw, head / 2)))
    spans = []
    for name, box, span in label_boxes(cells, by_id, f):
        if span > 0:
            spans.append(((box[2] - box[0]) / f, span))
        ow = (box[2] - box[0]) / f
        oh = (box[3] - box[1]) / f
        cy = (box[1] + box[3]) / 2
        items.append((name, ((box[0] + box[2]) / 2, cy), (ow * f / 2, oh * f / 2), (ow / 2, oh / 2)))
    gx, gy = required_scale(items)
    # làn (swimlane): hình ở hai làn khác nhau không được lấn sang nhau, kể cả khi lệch dòng
    lanes = sorted((c for c in verts if "swimlane" in c.st), key=lambda c: c.x)

    def lane_of(pt):
        for i, ln in enumerate(lanes):
            if ln.x <= pt[0] <= ln.x + ln.w and ln.y <= pt[1] <= ln.y + ln.h:
                return i
        return None

    if lanes:
        tagged = [(lane_of(it[1]), it) for it in items if not it[0].startswith("label:")]
        for (la, (_, ca, na, oa)), (lb, (_, cb, nb, ob)) in itertools.combinations(tagged, 2):
            if la is None or lb is None or la == lb:
                continue
            dx = abs(ca[0] - cb[0])
            if dx >= oa[0] + ob[0] - 0.5 and dx > 0:
                gx = max(gx, (na[0] + nb[0] + 4 * MARGIN) / dx)
    # nhãn tin nhắn (sơ đồ tuần tự) phải vừa khoảng giữa hai đường đời như bản gốc
    for ow, span in spans:
        if ow <= span * 1.1:
            # cho phép nhãn dài hơn khoảng giữa hai đường đời tối đa 15%
            gx = max(gx, ow * f / (1.15 * span))
    gx, gy = gx * sx, gy * sy

    sw = min(f, 1.8)
    for c in cells:
        st = c.st
        if c.vertex or c.edge:
            st["fontSize"] = f"{c.font * f:g}"
            for k in ("spacingTop", "spacingLeft", "spacingRight", "spacingBottom", "spacing", "endSize",
                      "startSize" if c.edge else "_"):
                if k in st and st[k] not in (None, ""):
                    try:
                        st[k] = f"{float(st[k]) * f:g}"
                    except ValueError:
                        pass
            st["strokeWidth"] = f"{float(st.get('strokeWidth', 1) or 1) * sw:g}"
        if c.vertex:
            k = kinds[c.id]
            cx, cy = c.x + c.w / 2, c.y + c.h / 2
            if k == "leaf":
                nw, nh = newsize[c.id]
                if c.is_text:
                    nw = max(nw, c.w * gx)  # chữ căn trái/phải giữ đúng vị trí đã giãn
                if st.get("shape") in ("note", "cylinder3") and "size" in st:
                    st["size"] = f"{float(st['size']) * f:g}"
                if st.get("shape") == "umlActor":
                    c.nbox = (cx * gx - nw / 2, c.y * gy + (c.y + c.h - c.y) * 0 - 0, nw, nh)
                    # giữ chân người tại vị trí giãn của tâm cũ
                    c.nbox = (cx * gx - nw / 2, cy * gy - nh / 2, nw, nh)
                else:
                    c.nbox = (cx * gx - nw / 2, cy * gy - nh / 2, nw, nh)
            elif k == "lifeline":
                nw, nsize = newsize[c.id]
                st["size"] = f"{nsize:g}"
                top, bottom = c.y * gy, (c.y + c.h) * gy
                c.nbox = (cx * gx - nw / 2, top, nw, max(bottom - top, nsize + 10))
            elif k == "affine":
                nw = c.w * gx if c.w > 30 else c.w * min(f, 1.6)
                nh = c.h * gy if c.h > 30 else c.h * min(f, 1.6)
                c.nbox = (cx * gx - nw / 2, cy * gy - nh / 2, nw, nh)
            else:
                for k2 in ("startSize", "width", "height"):
                    if k2 in st and st[k2] not in (None, ""):
                        st[k2] = f"{float(st[k2]) * f:g}"
                c.nbox = (c.x * gx, c.y * gy, c.w * gx, c.h * gy)
        c.el.set("style", style_str(st))
    # khung bao phải ôm trọn các hình bên trong sau khi phóng
    for c in verts:
        if kinds[c.id] != "frame":
            continue
        x0, y0, x1, y1 = c.box()
        X0, Y0, w, h = c.nbox
        X1, Y1 = X0 + w, Y0 + h
        if "startSize" in c.st:
            head = float(c.st["startSize"])
        elif c.st.get("shape") == "umlFrame":
            head = float(c.st.get("height", 20))
        elif c.lines and c.st.get("verticalAlign") == "top":
            head = c.font * f * 1.6
        else:
            head = 0.0
        pad = 8 * f
        for o in verts:
            if o is c or kinds[o.id] in ("frame", "uframe", "lifeline"):
                continue
            ocx, ocy = o.x + o.w / 2, o.y + o.h / 2
            if not (x0 < ocx < x1 and y0 < ocy < y1):
                continue
            a, b, ww, hh = o.nbox
            X0, Y0 = min(X0, a - pad), min(Y0, b - pad - head)
            X1, Y1 = max(X1, a + ww + pad), max(Y1, b + hh + pad)
        c.nbox = (X0, Y0, X1 - X0, Y1 - Y0)
        # hình người vốn đứng ngoài khung thì vẫn phải ở ngoài khung
        for o in verts:
            if o.st.get("shape") != "umlActor":
                continue
            m = MEASURED.get(o.id)
            half = max(o.nbox[2], (m[2] * f if m else o.nbox[2])) / 2 + 6 * f
            ocx = o.nbox[0] + o.nbox[2] / 2
            if o.x + o.w <= x0:
                ocx = min(ocx, X0 - half)
            elif o.x >= x1:
                ocx = max(ocx, X1 + half)
            else:
                continue
            o.nbox = (ocx - o.nbox[2] / 2,) + o.nbox[1:]
    # căn lại các làn: cùng đỉnh/đáy, biên giữa hai làn kề nhau nằm giữa khoảng trống
    if lanes:
        members = {i: [] for i in range(len(lanes))}
        for o in verts:
            if kinds[o.id] in ("leaf", "affine"):
                i = lane_of((o.x + o.w / 2, o.y + o.h / 2))
                if i is not None:
                    members[i].append(o.nbox)
        top = min(ln.nbox[1] for ln in lanes)
        bottom = max(ln.nbox[1] + ln.nbox[3] for ln in lanes)
        pad = 10 * f
        lefts = [min((b[0] for b in members[i]), default=lanes[i].x * gx) for i in range(len(lanes))]
        rights = [max((b[0] + b[2] for b in members[i]), default=(lanes[i].x + lanes[i].w) * gx)
                  for i in range(len(lanes))]
        bounds = [lefts[0] - pad]
        for i in range(len(lanes) - 1):
            bounds.append((rights[i] + lefts[i + 1]) / 2)
        bounds.append(rights[-1] + pad)
        body = max((o.font for o in verts if kinds[o.id] == "leaf"), default=13.0) * f
        for i, ln in enumerate(lanes):
            ln.nbox = (bounds[i], top, bounds[i + 1] - bounds[i], bottom - top)
            # tên làn không nhỏ hơn chữ trong sơ đồ
            if float(ln.st.get("fontSize", 0)) < body:
                ln.st["fontSize"] = f"{body:g}"
                ln.st["startSize"] = f"{max(float(ln.st.get('startSize', 30)), body * 2.2):g}"
            # căn tên làn lên trên để nút bắt đầu nằm trong khung tiêu đề không đè lên chữ
            ln.st["verticalAlign"] = "top"
            ln.st["spacingTop"] = f"{0.12 * float(ln.st.get('startSize', 30)):.1f}"
            ln.el.set("style", style_str(ln.st))
    xs, ys = [], []
    for c in cells:
        g = c.geo
        if g is None:
            continue
        if c.vertex:
            x, y, w, h = c.nbox
            g.set("x", f"{x:.1f}")
            g.set("y", f"{y:.1f}")
            g.set("width", f"{w:.1f}")
            g.set("height", f"{h:.1f}")
            if not (c.id == title_id):
                xs += [x, x + w]
                ys += [y, y + h]
        else:
            for p in g.iter("mxPoint"):
                if p.get("as") == "offset":
                    p.set("x", f"{num(p, 'x') * f:.1f}")
                    p.set("y", f"{num(p, 'y') * f:.1f}")
                else:
                    p.set("x", f"{num(p, 'x') * gx:.1f}")
                    p.set("y", f"{num(p, 'y') * gy:.1f}")
                    xs.append(num(p, "x"))
                    ys.append(num(p, "y"))
    # tiêu đề trải ngang: căn lại theo bề rộng mới
    for c in verts:
        if c.id == title_id:
            x, y, w, h = c.nbox
            nw = max(xs) - min(xs)
            ny = min(ys) - h - 6 * f
            c.geo.set("x", f"{min(xs):.1f}")
            c.geo.set("y", f"{ny:.1f}")
            c.geo.set("width", f"{nw:.1f}")
            ys += [ny, ny + h]
    return tree, (gx, gy), (max(xs) - min(xs), max(ys) - min(ys))


def score(ext, khung, font=13.0, f=1.0):
    kw, kh = KHUNG[khung]
    return font * f * min(kw / ext[0], kh / ext[1])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("out_dir")
    ap.add_argument("--f", type=float, default=0, help="hệ số phóng chữ; 0 = tự chọn")
    ap.add_argument("--khung", choices=list(KHUNG) + ["auto"], default="auto")
    ap.add_argument("--fmax", type=float, default=2.6)
    ap.add_argument("--sx", type=float, default=1.0, help="giãn thêm theo chiều ngang")
    ap.add_argument("--sy", type=float, default=1.0, help="giãn thêm theo chiều dọc")
    ap.add_argument("--nhan", help="labels.json: hộp chữ đo thật của bản gốc")
    a = ap.parse_args()
    base = os.path.splitext(os.path.basename(a.src))[0]
    if a.nhan:
        import json
        MEASURED.update(json.load(open(a.nhan, encoding="utf-8")).get(base, {}))
    _, _, ext0 = transform(a.src, 1.0)
    khungs = list(KHUNG) if a.khung == "auto" else [a.khung]
    res = []
    fvals = [a.f] if a.f else [round(1.0 + 0.1 * i, 2) for i in range(int(round((a.fmax - 1.0) * 10)) + 1)]
    for fv in fvals:
        for wd in sorted({1.0, round(math.sqrt(fv), 3), fv}):
            _, _, ext = transform(a.src, fv, a.sx, a.sy, wd)
            for k in khungs:
                # trang ngang chỉ chọn khi chữ to hơn rõ rệt (>=10%)
                bonus = 1.0 if k == "doc" else 1 / 1.1
                res.append((score(ext, k, f=fv) * bonus, fv, wd, k))
    top = max(r[0] for r in res)
    # f nhỏ nhất đạt >=97% mức tốt nhất (tránh hình phình to vô ích)
    _, best, wd, khung = min((r for r in res if r[0] >= 0.97 * top), key=lambda r: (r[1], -r[0]))
    before = score(ext0, khung)
    tree, (gx, gy), ext = transform(a.src, best, a.sx, a.sy, wd)
    after = score(ext, khung, f=best)
    os.makedirs(a.out_dir, exist_ok=True)
    tree.write(os.path.join(a.out_dir, base + ".drawio"), encoding="unicode")
    print(f"{base}: f={best:.2f} nở ngang={wd:.2f} gx={gx:.2f} gy={gy:.2f} chữ {before:.1f}pt -> ~{after:.1f}pt ({khung})")


if __name__ == "__main__":
    main()
