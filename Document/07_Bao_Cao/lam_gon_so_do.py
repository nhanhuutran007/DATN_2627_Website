"""Làm gọn ảnh sơ đồ trước khi đưa vào báo cáo.

- Cắt viền trắng thừa quanh mọi sơ đồ (UC, AD, SD, ST, KT, W...) để ảnh được phóng to tối đa.
- Ảnh tổng quan ERD/CD01/CD02: bỏ dòng tiêu đề và chú giải chữ nhỏ ở đầu ảnh (đã đưa vào đoạn văn);
  CD01 xóa dòng ghi chú "bảng ..." ở đáy mỗi lớp (tên bảng = tên lớp dạng snake_case số nhiều).

Đọc ảnh gốc ở Document/02_TaiLieuThietKe và Document/03_SoDoUML, ghi đè bản trong image/.
usage: python lam_gon_so_do.py
"""
import os, glob, sys
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from drawio_geom import vertices

HERE = os.path.dirname(os.path.abspath(__file__))
DOC = os.path.dirname(HERE)
IMG = os.path.join(HERE, "image")
PAD = 12


def find_source(name):
    hits = glob.glob(os.path.join(DOC, "0[23]_*", "**", name), recursive=True)
    return hits[0] if hits else None


def autocrop(im, pad=PAD):
    a = np.asarray(im.convert("L"))
    ys, xs = np.where(a < 240)
    if len(xs) == 0:
        return im
    return im.crop((max(0, xs.min() - pad), max(0, ys.min() - pad),
                    min(im.width, xs.max() + pad + 1), min(im.height, ys.max() + pad + 1)))


def geom_mapper(drawio, im):
    vs = [v for v in vertices(drawio) if v["parent"] == "1"]
    minx = min(v["x"] for v in vs)
    maxx = max(v["x"] + v["w"] for v in vs)
    s = 2.0
    off = (im.width - s * (maxx - minx)) / 2 - s * minx
    return vs, (lambda gx: s * gx + off)


def drop_header(drawio, im, keep_from):
    """Bỏ phần ảnh phía trên toạ độ drawio keep_from (tiêu đề + chú giải)."""
    vs, tr = geom_mapper(drawio, im)
    return im.crop((0, int(tr(keep_from)), im.width, im.height))


def blank_footers(drawio, im):
    """CD01: tô trắng ngăn cuối (ghi chú 'bảng ...') của mỗi lớp."""
    vs, tr = geom_mapper(drawio, im)
    a = np.asarray(im.convert("RGB")).copy()
    for v in vs:
        if v["w"] != 300 or v["h"] <= 60:
            continue
        x0, y0, x1, y1 = (int(tr(c)) for c in (v["x"], v["y"], v["x"] + v["w"], v["y"] + v["h"]))
        box = a[y0:y1, x0:x1].astype(int)
        border = (box[..., 2] - box[..., 0] > 40) & (box.sum(axis=2) < 600)
        rows = [y for y in range(box.shape[0]) if border[y, 6:-6].mean() > 0.85]
        inner = [y for y in rows if 6 < y < box.shape[0] - 8]
        if inner:
            sep = y0 + inner[-1]
            a[sep + 3:y1 - 6, x0 + 6:x1 - 6] = 255
    return Image.fromarray(a)


def main():
    done = []
    for path in sorted(glob.glob(os.path.join(IMG, "*.png"))):
        name = os.path.basename(path)
        if "_ChiTiet_" in name or name.startswith(("ai-", "ui-", "logo")):
            continue
        src = find_source(name)
        if not src:
            continue
        im = Image.open(src).convert("RGB")
        stem = name[:-4]
        if stem == "ERD_GopMam":
            im = drop_header(src[:-4] + ".drawio", im, 90)
        elif stem == "CD01_LopThucThe":
            d = src[:-4] + ".drawio"
            im = blank_footers(d, im)
            im = drop_header(d, im, 90)
        elif stem == "CD02_TangDichVuVaTichHop":
            im = drop_header(src[:-4] + ".drawio", im, 45)
        elif stem == "MoHinhQuanHe_GopMam":
            continue  # được vẽ lại bằng TikZ trong báo cáo
        out = autocrop(im)
        out.save(path, optimize=True)
        done.append((name, im.size, out.size))
    for d in done:
        print(*d)


if __name__ == "__main__":
    main()
