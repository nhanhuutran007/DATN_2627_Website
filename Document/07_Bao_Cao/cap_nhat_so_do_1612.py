"""Cập nhật KT03 (Cloudflare, AWS WAF, CloudWatch; bỏ tuyến /ai/ đã gỡ) và sinh KT04 (phân vùng mạng trên AWS).

Chạy:  python cap_nhat_so_do_1612.py
"""
import re
from html import escape
from pathlib import Path

NGUON = Path(__file__).resolve().parent.parent / "02_TaiLieuThietKe" / "02_KienTrucHeThong"
F = "fontFamily=Times New Roman;fontSize=13;"
HOP = F + "rounded=1;arcSize=6;whiteSpace=wrap;html=1;"
XANH_LA, XANH, VANG, XAM = ("fillColor=#d5e8d4;strokeColor=#82b366;", "fillColor=#dae8fc;strokeColor=#6c8ebf;",
                            "fillColor=#fff2cc;strokeColor=#d6b656;", "fillColor=#f5f5f5;strokeColor=#666666;")
DO = "fillColor=#f8cecc;strokeColor=#b85450;"
TRU = F + "shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;backgroundOutline=1;size=15;" + VANG
KHUNG = (F + "rounded=1;arcSize=3;whiteSpace=wrap;html=1;fillColor=none;strokeColor=#999999;dashed=1;"
         "verticalAlign=top;align=left;spacingLeft=10;spacingTop=4;fontStyle=1;")
NOI = F + "html=1;edgeStyle=orthogonalEdgeStyle;rounded=0;endArrow=block;endFill=1;labelBackgroundColor=#ffffff;"


def dinh(i, chu, kieu, x, y, w, h):
    return (f'<mxCell id="{i}" value="{escape(chu)}" style="{kieu}" vertex="1" parent="1">'
            f'<mxGeometry x="{x}" y="{y}" width="{w}" height="{h}" as="geometry"/></mxCell>')


def canh(i, a, b, chu="", ra=(1, .5), vao=(0, .5), diem=(), them=""):
    st = f"{NOI}{them}exitX={ra[0]};exitY={ra[1]};exitDx=0;exitDy=0;entryX={vao[0]};entryY={vao[1]};entryDx=0;entryDy=0;"
    p = "".join(f'<mxPoint x="{x}" y="{y}"/>' for x, y in diem)
    p = f'<Array as="points">{p}</Array>' if p else ""
    return (f'<mxCell id="{i}" value="{escape(chu)}" style="{st}" edge="1" parent="1" source="{a}" target="{b}">'
            f'<mxGeometry relative="1" as="geometry">{p}</mxGeometry></mxCell>')


def kt03():
    f = NGUON / "KT03_TrienKhai.drawio"
    s = f.read_bytes().decode("utf-8")
    if "AWS WAF" in s:
        return print("KT03 đã cập nhật")
    cells = re.findall(r"<mxCell .*?</mxCell>|<mxCell [^>]*/>", s, flags=re.S)
    dy = 110
    out = []
    for c in cells:
        i = re.search(r'id="([^"]+)"', c).group(1)
        n = int(i[1:]) if i[0] == "c" else 0
        if i == "c13":  # Nginx không còn chuyển tiếp tới dịch vụ AI
            continue
        if n >= 18:  # nhóm AWS dời xuống để chừa chỗ cho Cloudflare
            c = re.sub(r'( y=")(\d+)(")', lambda m: f"{m[1]}{int(m[2]) + dy}{m[3]}", c)
        if i == "c18":
            c = c.replace('height="860"', 'height="780"')
        if i == "c3":
            c = c.replace(" (infra/compose.yaml, chạy với --env-file .env)", " (phát triển và kiểm thử)")
        if i == "c4":
            c = c.replace(":8080 → 80", "chỉ mở cổng 8080")
        if i == "c19":
            c = c.replace("&lt;b&gt;Application Load Balancer&lt;/b&gt; (trải 2 AZ)",
                          "&lt;b&gt;AWS WAF + Application Load Balancer&lt;/b&gt; (2 AZ)")
        out.append(c)
    out += [
        dinh("c40", "<b>Cloudflare</b><br>DNS, TLS 1.2 trở lên, chống DDoS", HOP + DO, 1370, 70, 300, 70),
        canh("c41", "c40", "c19", "HTTPS, chỉ dải IP Cloudflare", (.5, 1), (.5, 0)),
        dinh("c42", "<b>Amazon CloudWatch</b><br>chỉ số, nhật ký, 7 cảnh báo", HOP + XAM, 1800, 250, 240, 80),
        canh("c43", "c19", "c42", "", them="dashed=1;"),
    ]
    dau, cuoi = s[:s.index("<root>") + 6], s[s.index("</root>"):]
    f.write_bytes((dau + "".join(out) + cuoi).encode("utf-8"))


def kt04():
    sg = "<br><i>{}</i>"
    c = ['<mxCell id="0"/><mxCell id="1" parent="0"/>',
         dinh("t", "<b>KT04 – Phân vùng mạng và các lớp bảo vệ trên AWS</b>", F + "text;html=1;align=center;verticalAlign=middle;fontSize=16;", 0, 0, 1500, 40),
         dinh("v", "VPC – mỗi dịch vụ một security group, mặc định chặn mọi kết nối vào", KHUNG, 470, 60, 1030, 560),
         dinh("u", "<b>Internet</b><br>người dùng, SePay", HOP + XAM, 0, 290, 150, 80),
         dinh("cf", "<b>Cloudflare</b><br>TLS 1.2 trở lên<br>chống DDoS", HOP + DO, 250, 280, 160, 100),
         dinh("alb", "<b>AWS WAF + ALB</b><br>giới hạn tần suất<br>lọc SQLi, XSS" + sg.format("alb-sg"), HOP + XANH_LA, 560, 270, 190, 120),
         dinh("fe", "<b>Frontend</b> :3000" + sg.format("frontend-sg"), HOP + XANH, 900, 130, 190, 80),
         dinh("be", "<b>Backend</b> :4000" + sg.format("backend-sg"), HOP + XANH, 900, 290, 190, 80),
         dinh("ai", "<b>Dịch vụ AI</b> :8000" + sg.format("ai-sg"), HOP + XANH, 1260, 130, 190, 80),
         dinh("rd", "<b>Redis</b> :6379" + sg.format("redis-sg"), HOP + VANG, 1260, 290, 190, 80),
         dinh("db", "<b>MySQL</b> :3306" + sg.format("rds-sg, không có đường ra"), TRU, 1245, 440, 220, 130),
         dinh("cw", "<b>CloudWatch</b><br>chỉ số, nhật ký, cảnh báo", HOP + XAM, 560, 490, 220, 70),
         canh("e1", "u", "cf", "HTTPS"), canh("e2", "cf", "alb", "HTTPS"),
         canh("e3", "alb", "fe", "/*", (1, .3), (0, .5), [(825, 306), (825, 170)]),
         canh("e4", "alb", "be", "/api/v1/*"),
         canh("e5", "fe", "be", "SSR", (.5, 1), (.5, 0)),
         canh("e6", "be", "ai", "", (1, .25), (0, .5), [(1175, 310), (1175, 170)]),
         canh("e7", "be", "rd", ""),
         canh("e8", "be", "db", "", (1, .75), (0, .5), [(1175, 350), (1175, 505)]),
         canh("e9", "alb", "cw", "", (.5, 1), (.43, 0), them="dashed=1;"),
         ]
    s = ('<mxfile host="drawio" type="device"><diagram name="KT04_PhanVungMang" id="KT04_PhanVungMang">'
         '<mxGraphModel dx="1400" dy="900" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" '
         'page="0" pageScale="1" math="0" shadow="0"><root>' + "".join(c) + "</root></mxGraphModel></diagram></mxfile>")
    (NGUON / "KT04_PhanVungMang.drawio").write_bytes(s.encode("utf-8"))


kt03()
kt04()
