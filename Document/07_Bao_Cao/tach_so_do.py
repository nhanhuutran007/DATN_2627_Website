"""Cut each table/class box out of a dense diagram and re-pack them, two columns per
portrait page, so the text can be printed at a readable size.

usage: python tach_so_do.py erd|cd01|cd02 image
"""
import sys, os, re
sys.path.insert(0, os.path.dirname(__file__))
from PIL import Image, ImageDraw, ImageFont
import numpy as np
from drawio_geom import vertices

REPORT = "D:/OneDrive/HUUNHAN/STUDENT/NAM3(HK3)/ĐATN/DATN_2627_Website/Document"
IMG = REPORT + "/07_Bao_Cao/image/"
FONT = ImageFont.truetype("C:/Windows/Fonts/timesbd.ttf", 34)
GAP, MARGIN, HEAD_H = 22, 16, 56
RATIO = 1.40  # page height / width available for one figure


def crop8(im, b):
    return clean(crop(im, b, pad=8))


def drop_footer(img):
    """Cut the last compartment of a class box (the small italic note "bang ...")."""
    a = np.asarray(img).astype(int)
    border = (a[..., 2] - a[..., 0] > 40) & (a.sum(axis=2) < 600)
    rows = [y for y in range(a.shape[0]) if border[y].mean() > 0.85]
    inner = [y for y in rows if 4 < y < a.shape[0] - 5]
    if not inner:
        return img
    return img.crop((0, 0, img.width, inner[-1] + 2))


def clean(img):
    """Remove connector lines that cross the box and trim to the box border."""
    a = np.asarray(img).astype(int).copy()
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    neutral = (abs(r - g) < 6) & (abs(g - b) < 6) & (r > 110) & (r < 215)
    for y in np.where(neutral.mean(axis=1) > 0.35)[0]:
        for yy in (y - 1, y, y + 1):
            if 0 <= yy < a.shape[0]:
                a[yy][neutral[yy]] = 255
    for x in np.where(neutral.mean(axis=0) > 0.35)[0]:
        for xx in (x - 1, x, x + 1):
            if 0 <= xx < a.shape[1]:
                a[:, xx][neutral[:, xx]] = 255
    dark = a.sum(axis=2) < 600
    cols = np.where(dark.mean(axis=0) > 0.6)[0]
    rows = np.where(dark.mean(axis=1) > 0.6)[0]
    out = Image.fromarray(a.astype("uint8"))
    if len(cols) >= 2 and len(rows) >= 2:
        h, w = dark.shape  # chỉ gọt viền thừa; viền bị đường nối đè thì giữ nguyên mép
        x0 = cols[0] if cols[0] <= 14 else 0
        y0 = rows[0] if rows[0] <= 14 else 0
        x1 = cols[-1] + 1 if cols[-1] >= w - 15 else w
        y1 = rows[-1] + 1 if rows[-1] >= h - 15 else h
        out = out.crop((x0, y0, x1, y1))
    return out


def crop(im, box, pad=3):
    x0, y0, x1, y1 = box
    return im.crop((max(0, x0 - pad), max(0, y0 - pad), x1 + pad, y1 + pad))


def widen(img, extra):
    """Nới rộng hộp lớp thêm `extra` px mà không kéo méo chữ: nhân bản hai cột không có chữ
    (một cột sát viền trái, một cột sát viền phải) nên chữ căn giữa vẫn ở giữa."""
    if extra <= 0:
        return img
    a = np.asarray(img)
    h, w = a.shape[:2]

    def clean_col(xs):
        for x in xs:
            if (np.abs(a[:, x].astype(int) - a[:, x - 1].astype(int)).sum(axis=1) < 30).all() and \
               (np.abs(a[:, x].astype(int) - a[:, x + 1].astype(int)).sum(axis=1) < 30).all():
                return x
        return None

    xl = clean_col(range(4, w // 3)) or 5
    xr = clean_col(range(w - 5, 2 * w // 3, -1)) or w - 6
    el, er = extra // 2, extra - extra // 2
    out = np.concatenate([a[:, :xl], np.repeat(a[:, xl:xl + 1], el, axis=1), a[:, xl:xr],
                          np.repeat(a[:, xr:xr + 1], er, axis=1), a[:, xr:]], axis=1)
    return Image.fromarray(out)


def stack(parts, indent=44, gap=10, width=0):
    """Giao diện ở trên, các lớp hiện thực thụt vào bên dưới, mép phải thẳng hàng; nối bằng
    đường nét đứt có tam giác rỗng (quan hệ hiện thực hóa) đi dọc lề trái."""
    w = max([width, parts[0].width] + [p.width + indent for p in parts[1:]])
    head = widen(parts[0], w - parts[0].width)
    impls = [widen(p, w - indent - p.width) for p in parts[1:]]
    h = head.height + sum(p.height + gap for p in impls)
    out = Image.new("RGB", (w, h), "white")
    out.paste(head, (0, 0))
    d = ImageDraw.Draw(out)
    y, xl = head.height + gap, indent // 2
    mids = []
    for p in impls:
        out.paste(p, (indent, y))
        mids.append(y + p.height // 2)
        y += p.height + gap
    if impls:
        top = head.height + 14  # đỉnh tam giác chạm đáy hộp giao diện
        def dash(x0, y0, x1, y1):
            n = int(max(abs(x1 - x0), abs(y1 - y0)) // 8)
            for i in range(0, n, 2):
                t0, t1 = i / n, min(1, (i + 1) / n)
                d.line((x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0, x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1),
                       fill=(30, 30, 30), width=2)
        dash(xl, top, xl, mids[-1])
        for m in mids:
            dash(xl, m, indent, m)
        d.polygon([(xl, head.height), (xl - 9, top), (xl + 9, top)], outline=(30, 30, 30), fill="white", width=2)
    return out


def erd_groups():
    im = Image.open(REPORT + "/02_TaiLieuThietKe/01_ERD/ERD_GopMam.png").convert("RGB")
    a = np.asarray(im).astype(int)
    from scipy import ndimage
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    hdr = (b - r > 60) & (r < 90) & (b > 100) & (b < 190)
    lab, _ = ndimage.label(hdr)
    boxes = []
    for sl in ndimage.find_objects(lab):
        y0, y1, x0, x1 = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
        if x1 - x0 < 200 or y1 - y0 < 20:
            continue
        y = y1
        while y < a.shape[0] - 1 and a[y, x0][2] - a[y, x0][0] > 40 and a[y, x0][0] < 120:
            y += 1
        boxes.append((x0, y0, x1, y))
    xs = sorted({bx[0] for bx in boxes})
    lefts = [x for i, x in enumerate(xs) if i == 0 or x - xs[i - 1] > 50]
    order = [0, 0, 1, 2, 2, 3, 4, 5]  # 8 cột bảng -> 6 nhóm
    assert len(lefts) == len(order), lefts
    cols = {x: order[max(i for i, l in enumerate(lefts) if x >= l - 50)] for x in xs}
    names = ["Định danh và bảo mật", "Tổ chức thụ hưởng", "Chiến dịch", "Tài chính",
             "Cộng đồng", "Vận hành, AI và hệ thống"]
    groups = [[] for _ in names]
    for bx in sorted(boxes, key=lambda t: (t[0], t[1])):
        groups[cols[bx[0]]].append(crop(im, bx))
    return list(zip(names, groups))


def drawio_boxes(drawio, png, minw):
    vs = [v for v in vertices(drawio) if v["parent"] == "1"]
    im = Image.open(png).convert("RGB")
    side = os.path.join(REPORT, "..", ".playwright-mcp", "boxes_" + os.path.basename(png)[:-4] + ".json")
    if os.path.exists(side):  # hộp điểm ảnh ghi lúc render (render.html: boxes())
        import json
        bx = json.load(open(side))
        box = lambda v: tuple(int(round(c)) for c in (bx[v["id"]][0], bx[v["id"]][1], bx[v["id"]][0] + bx[v["id"]][2],
                                                       bx[v["id"]][1] + bx[v["id"]][3]))
        return vs, im, box
    off = (im.width - 2 * max(v["x"] + v["w"] for v in vs)) / 2
    box = lambda v: tuple(int(round(2 * c + off)) for c in (v["x"], v["y"], v["x"] + v["w"], v["y"] + v["h"]))
    return vs, im, box


def cd01_groups():
    vs, im, box = drawio_boxes(REPORT + "/03_SoDoUML/04_ClassDiagram/CD01_LopThucThe.drawio",
                               REPORT + "/03_SoDoUML/04_ClassDiagram/CD01_LopThucThe.png", 200)
    cls = [v for v in vs if v["w"] == 300 and v["h"] > 60]
    xs = sorted({v["x"] for v in cls})
    names = ["Tài khoản và bảo mật", "Tổ chức, lĩnh vực và hồ sơ chiến dịch", "Chiến dịch và mức quà",
             "Tiến độ và tệp", "Tài chính", "Cộng đồng và thông báo", "Vận hành, AI và hệ thống"]
    assert len(xs) == len(names), xs
    return [(n, [drop_footer(crop8(im, box(v))) for v in sorted((c for c in cls if c["x"] == x), key=lambda c: c["y"])])
            for n, x in zip(names, xs)]


def box_crop(im, b, style):
    """Cắt đúng khung hộp rồi kẻ lại viền theo màu nét của hộp (đường nối đi sát/ đè viền
    và nền ô tiêu đề có thể làm mất một phần viền trong ảnh dựng)."""
    x0, y0, x1, y1 = b
    img = im.crop((x0, y0, x1 + 1, y1 + 1)).copy()
    m = re.search(r"strokeColor=(#[0-9a-fA-F]{6})", style or "")
    col = tuple(int(m.group(1)[i:i + 2], 16) for i in (1, 3, 5)) if m else (51, 51, 51)
    ImageDraw.Draw(img).rectangle((0, 0, img.width - 1, img.height - 1), outline=col, width=2)
    return img


def cd02_groups():
    # cắt hộp từ bản dựng không có đường nối (.playwright-mcp/CD02_khong_duong_noi.png, cùng tọa độ
    # với bản gốc) để mũi tên «use» đi xuyên qua không dính vào hộp; chưa có thì dùng ảnh gốc
    png = os.path.join(REPORT, "..", ".playwright-mcp", "CD02_khong_duong_noi.png")
    if not os.path.exists(png):
        png = REPORT + "/03_SoDoUML/04_ClassDiagram/CD02_TangDichVuVaTichHop.png"
    vs, im, box = drawio_boxes(REPORT + "/03_SoDoUML/04_ClassDiagram/CD02_TangDichVuVaTichHop.drawio", png, 200)
    heads = sorted([v for v in vs if v["h"] == 26], key=lambda v: v["x"])
    cut = lambda v: box_crop(im, box(v), v["style"])
    raw = []
    for hd in heads:
        name = re.sub(r"<[^>]+>", "", hd["value"]).strip()
        members = [v for v in vs if v["h"] > 40 and hd["x"] <= v["x"] < hd["x"] + hd["w"] and v["y"] >= 80
                   and v["w"] < 400]
        if hd["w"] < 400:
            raw.append((name, [[cut(v)] for v in sorted(members, key=lambda v: v["y"])]))
        else:  # cột cổng tích hợp: giao diện bên trái, lớp hiện thực bên phải
            left = sorted([v for v in members if v["x"] == hd["x"]], key=lambda v: v["y"])
            right = [v for v in members if v["x"] != hd["x"]]
            items = []
            for i, itf in enumerate(left):
                nxt = left[i + 1]["y"] if i + 1 < len(left) else 1e9
                impl = sorted([v for v in right if itf["y"] <= v["y"] < nxt], key=lambda v: v["y"])
                items.append([cut(itf)] + [cut(v) for v in impl])
            raw.append((name, items))
    # mọi hộp cùng bề rộng cột, lớp hiện thực thụt vào nhưng thẳng mép phải với giao diện
    colw = max(max(p[0].width, *(q.width + 44 for q in p[1:])) if len(p) > 1 else p[0].width
               for _, items in raw for p in items)
    return [(name, [stack(p, width=colw) for p in items]) for name, items in raw]


def heading(text, w):
    img = Image.new("RGB", (w, HEAD_H), "white")
    d = ImageDraw.Draw(img)
    font = FONT  # tiêu đề dài hơn cột thì giảm cỡ chữ cho vừa, không để bị cắt
    while d.textlength(text, font=font) > w - 8 and font.size > 16:
        font = font.font_variant(size=font.size - 1)
    d.text((4, 10 + (FONT.size - font.size) // 2), text, font=font, fill=(20, 20, 20))
    d.line((0, HEAD_H - 6, w, HEAD_H - 6), fill=(150, 150, 150), width=2)
    return img


def layout(groups, ratio):
    colw = max(p.width for _, items in groups for p in items)
    W = 2 * colw + GAP + 2 * MARGIN
    Hmax = int(W * ratio)
    pages, page, col, y = [], [], 0, MARGIN
    names_on = []

    def new_col():
        nonlocal col, y, page, names_on
        col += 1
        y = MARGIN
        if col == 2:
            pages.append((page, names_on))
            page, names_on, col = [], [], 0

    for name, items in groups:
        first = True
        i = 0
        while i < len(items):
            p = items[i]
            need = p.height + (HEAD_H if (first or y == MARGIN) else 0)
            if y + need > Hmax - MARGIN and y > MARGIN:
                new_col()
                continue
            if first or y == MARGIN:
                label = name if first else name + " (tiếp theo)"
                page.append((heading(label, colw), col, y))
                y += HEAD_H
                if name not in names_on:
                    names_on.append(name)
                first = False
            page.append((p, col, y))
            y += p.height + GAP
            i += 1
        y += GAP // 2
    if page:
        pages.append((page, names_on))
    return W, pages


def pack(groups, prefix, outdir):
    best = None
    for k in range(11):
        r = RATIO + 0.02 * k
        W, pages = layout(groups, r)
        if best is None or len(pages) < len(best[1]):
            best = (W, pages, r)
    W, pages, r = best
    print('ratio', round(r, 2))
    files = []
    for k, (page, names) in enumerate(pages, 1):
        h = max(y + im.height for im, c, y in page) + MARGIN
        canvas = Image.new("RGB", (W, h), "white")
        for im, c, y in page:
            canvas.paste(im, (MARGIN + c * ((W - 2 * MARGIN + GAP) // 2), y))
        fn = f"{prefix}_{k}.png"
        canvas.save(os.path.join(outdir, fn), optimize=True)
        files.append((fn, names, canvas.size))
    return files


if __name__ == "__main__":
    which, outdir = sys.argv[1], sys.argv[2]
    groups = {"erd": erd_groups, "cd01": cd01_groups, "cd02": cd02_groups}[which]()
    prefix = {"erd": "ERD_ChiTiet", "cd01": "CD01_ChiTiet", "cd02": "CD02_ChiTiet"}[which]
    for fn, names, size in pack(groups, prefix, outdir):
        print(fn, size, " | ".join(names))
