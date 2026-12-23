"""Dựng PNG từ các tệp .drawio trong một thư mục bằng Chrome chạy ngầm và trình xem của draw.io.

python chup_so_do.py <thư mục> [tên tệp không đuôi ...]
Thư mục phải có sẵn render.html (chép từ khung_dung_so_do.html) và viewer.js (viewer-static.min.js của draw.io). Ảnh cắt đúng khổ 657 x 411 pt, 5 px/pt.
"""
import functools
import glob
import http.server
import os
import subprocess
import sys
import threading
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

from khung_so_do_ngang import H, W

S = 5
sys.stdout.reconfigure(encoding="utf-8")
thu = os.path.abspath(sys.argv[1])
ten = sys.argv[2:] or [os.path.basename(p)[:-7] for p in glob.glob(os.path.join(thu, "*.drawio"))]


class Im(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


may = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Im, directory=thu))
threading.Thread(target=may.serve_forever, daemon=True).start()
chrome = next(p for p in (r"C:\Program Files\Google\Chrome\Application\chrome.exe", r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe") if os.path.exists(p))


def chup(n):
    ra = os.path.join(thu, n + ".png")
    subprocess.run([chrome, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--user-data-dir=" + os.path.join(thu, "prof_" + n), f"--force-device-scale-factor={S}",
                    "--window-size=700,450", "--virtual-time-budget=15000", "--screenshot=" + ra, f"http://127.0.0.1:{may.server_port}/render.html?s=1&f={n}.drawio"],
                   capture_output=True, timeout=90)
    im = Image.open(ra).convert("RGB")
    y, x = np.where(np.asarray(im.convert("L")) < 200)
    x0, y1, w, h = x.min(), y.max() + 1, round(W * S), round(H * S)  # khung ngoài là mép trái và mép dưới
    lech = x.max() + 1 - x0 - w
    im.crop((x0 - 2, y1 - h - 2, x0 + w + 6, y1 + 4)).save(ra, optimize=True, dpi=(360, 360))
    return f"{n}: {Image.open(ra).size}" + (f"  LỆCH KHUNG {lech}px" if abs(lech) > 8 else "")


with ThreadPoolExecutor(4) as ex:
    for r in ex.map(chup, ten):
        print(r)
