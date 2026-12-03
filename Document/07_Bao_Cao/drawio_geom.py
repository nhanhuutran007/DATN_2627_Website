"""Read vertex geometry from a .drawio file and map it onto the exported PNG."""
import re, sys, html, json
import numpy as np
from PIL import Image


def vertices(path):
    s = open(path, encoding="utf-8").read()
    out = []
    for m in re.finditer(r'<mxCell ((?:[^>"]|"[^"]*")*)>\s*<mxGeometry ((?:[^>"]|"[^"]*")*)', s):
        a, g = m.group(1), m.group(2)
        if 'vertex="1"' not in a:
            continue
        parent = re.search(r'parent="([^"]*)"', a).group(1)
        val = re.search(r'value="([^"]*)"', a)
        val = html.unescape(val.group(1)) if val else ""
        style = re.search(r'style="([^"]*)"', a)
        style = style.group(1) if style else ""
        num = lambda k: float(re.search(k + r'="([-0-9.]+)"', g).group(1)) if re.search(k + r'="([-0-9.]+)"', g) else 0.0
        out.append(dict(id=re.search(r'id="([^"]*)"', a).group(1), parent=parent, value=val, style=style,
                        x=num("x"), y=num("y"), w=num("width"), h=num("height")))
    return out


def extent_png(png):
    im = np.asarray(Image.open(png).convert("L"))
    ys, xs = np.where(im < 245)
    return xs.min(), ys.min(), xs.max(), ys.max(), im.shape[1], im.shape[0]


if __name__ == "__main__":
    vs = vertices(sys.argv[1])
    top = [v for v in vs if v["parent"] == "1"]
    minx = min(v["x"] for v in top); miny = min(v["y"] for v in top)
    maxx = max(v["x"] + v["w"] for v in top); maxy = max(v["y"] + v["h"] for v in top)
    print("geom", minx, miny, maxx, maxy)
    print("png", extent_png(sys.argv[2]))
    for v in top:
        t = re.sub(r"<[^>]+>", " ", v["value"])[:50].replace("\n", " ")
        print(v["id"], v["x"], v["y"], v["w"], v["h"], "|", t.encode("ascii", "replace").decode())
