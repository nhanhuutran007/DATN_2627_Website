"""Tách một sơ đồ tuần tự draw.io quá dài thành hai phần tại tung độ `cat`.

Cả hai phần giữ đủ các đường đời (đầu đường đời ở trên cùng); phần 2 được dời lên sát đầu
đường đời. Thanh kích hoạt đi qua chỗ cắt được cắt đôi. Tiêu đề thêm "(phần 1/2)", "(phần 2/2)".

    python tach_so_do_tuan_tu.py <file.drawio> <cat_y> <thu_muc_ra>
"""
import copy
import os
import sys
import xml.etree.ElementTree as ET


def f(v):
    return float(v) if v not in (None, "") else 0.0


def top_of(cell):
    g = cell.find("mxGeometry")
    if cell.get("edge") == "1":
        ys = [f(p.get("y")) for p in g.iter("mxPoint") if p.get("as") != "offset"]
        return min(ys) if ys else None
    return f(g.get("y"))


def part(src, cut, which, out):
    tree = ET.parse(src)
    root = tree.getroot().find(".//root")
    cells = list(root)
    lifelines = [c for c in cells if "umlLifeline" in (c.get("style") or "")]
    head_bottom = max(f(c.find("mxGeometry").get("y")) for c in lifelines) + 60
    title = min((c for c in cells if c.get("vertex") == "1" and "text;" in (c.get("style") or "")),
                key=lambda c: f(c.find("mxGeometry").get("y")), default=None)
    shift = (cut - head_bottom) if which == 2 else 0.0
    max_y = 0.0
    for c in cells:
        if c.get("id") in ("0", "1") or c in lifelines or c is title:
            continue
        g = c.find("mxGeometry")
        if g is None:
            continue
        y = top_of(c)
        if y is None:
            continue
        is_bar = c.get("vertex") == "1" and not c.get("value")
        h = f(g.get("height"))
        if which == 1:
            if y >= cut:
                root.remove(c)
                continue
            if is_bar and y + h > cut:
                g.set("height", f"{cut - y + 10:g}")
            bottom = y + f(g.get("height"))
        else:
            bottom = y + h if c.get("vertex") == "1" else y
            if (c.get("vertex") == "1" and bottom <= cut and not is_bar) or (c.get("edge") == "1" and y < cut):
                root.remove(c)
                continue
            if is_bar:
                if bottom <= cut:
                    root.remove(c)
                    continue
                if y < cut:
                    g.set("y", f"{cut:g}")
                    g.set("height", f"{bottom - cut:g}")
            # dời lên
            if c.get("edge") == "1":
                for p in g.iter("mxPoint"):
                    if p.get("as") != "offset":
                        p.set("y", f"{f(p.get('y')) - shift:g}")
            else:
                g.set("y", f"{f(g.get('y')) - shift:g}")
            bottom = bottom - shift
        max_y = max(max_y, bottom)
    for c in lifelines:
        g = c.find("mxGeometry")
        g.set("height", f"{max_y - f(g.get('y')) + 30:g}")
    if title is not None:
        v = title.get("value") or ""
        tag = f" (phần {which}/2)"
        title.set("value", v.replace("&lt;/b&gt;", tag + "&lt;/b&gt;") if "&lt;/b&gt;" in v
                  else v.replace("</b>", tag + "</b>") if "</b>" in v else v + tag)
    base = os.path.splitext(os.path.basename(src))[0]
    tree.write(os.path.join(out, f"{base}_P{which}.drawio"), encoding="unicode")


if __name__ == "__main__":
    src, cut, out = sys.argv[1], float(sys.argv[2]), sys.argv[3]
    os.makedirs(out, exist_ok=True)
    part(src, cut, 1, out)
    part(src, cut, 2, out)
