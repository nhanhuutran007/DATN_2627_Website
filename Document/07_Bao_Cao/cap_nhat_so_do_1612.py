"""Vẽ lại KT03 (triển khai) và KT04 (phân vùng mạng) theo mạng ba tầng trên AWS, thêm lớp an ninh mạng vào CD02.

Chạy:  python cap_nhat_so_do_1612.py   (chạy lại nhiều lần được)
Phần Docker Compose của KT03 giữ nguyên trong tệp .drawio; phần AWS (mã ô bắt đầu bằng "a") do script này sinh.
"""
import re
from html import escape, unescape
from pathlib import Path

NGUON = Path(__file__).resolve().parent.parent / "02_TaiLieuThietKe" / "02_KienTrucHeThong"
F = "fontFamily=Times New Roman;fontSize=18;"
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


O = r'<mxCell (?:(?!/>)[^>])*>.*?</mxCell>|<mxCell [^>]*/>'
TANG = KHUNG.replace("dashed=1;", "").replace("strokeColor=#999999;", "strokeColor=#6c8ebf;")


def kt03():
    f = NGUON / "KT03_TrienKhai.drawio"
    s = f.read_bytes().decode("utf-8")
    giu = []
    for c in re.findall(O, s[s.index("<root>") + 6:s.index("</root>")], flags=re.S):
        i = re.search(r'id="([^"]+)"', c).group(1)
        if i[0] == "a" or i[0] == "w" or (i[0] == "c" and int(i[1:]) >= 18):
            continue  # phần AWS cũ
        c = c.replace(" (infra/compose.yaml, chạy với --env-file .env)", " (phát triển và kiểm thử)")
        giu.append(re.sub(r"fontSize=1[34];", "fontSize=18;", c).replace("fontSize=16;", "fontSize=24;"))
    aws = [
        dinh("a1", "Môi trường AWS – VPC trên 2 vùng sẵn sàng", KHUNG, 960, 170, 1120, 800),
        dinh("a2", "<b>Cloudflare</b><br>DNS, TLS 1.2 trở lên, chống DDoS", HOP + DO, 1370, 40, 300, 80),
        dinh("a3", "Tầng công khai", TANG, 985, 210, 1070, 170),
        dinh("a4", "<b>AWS WAF + Application Load Balancer</b><br>HTTPS (ACM)<br>/api/v1/* → backend · /* → frontend", HOP + XANH_LA, 1300, 240, 440, 110),
        dinh("a5", "<b>NAT Gateway</b><br>chỉ cho chiều ra", HOP + XANH_LA, 1810, 250, 220, 90),
        dinh("a6", "Tầng ứng dụng: ECS Fargate, không có IP công khai", TANG + "align=right;spacingRight=10;", 985, 420, 1070, 270),
        dinh("a7", "<b>frontend</b><br>2–4 task", HOP + XANH, 1020, 510, 200, 80),
        dinh("a8", "<b>backend</b><br>2–4 task<br>tác vụ định kỳ", HOP + XANH, 1290, 500, 230, 100),
        dinh("a9", "<b>ai-service</b><br>1 task", HOP + XANH, 1590, 510, 180, 80),
        dinh("a10", "<b>redis</b><br>1 task", HOP + XANH, 1830, 510, 180, 80),
        dinh("a11", "<i>frontend, backend tự co giãn theo CPU và số yêu cầu mỗi task</i>",
             F + "text;html=1;align=left;verticalAlign=middle;whiteSpace=wrap;", 1560, 630, 480, 40),
        dinh("a12", "Tầng dữ liệu:<br>không có tuyến<br>ra Internet", TANG, 985, 740, 470, 200),
        dinh("a13", "<b>Amazon RDS</b><br>MySQL 8.4, TLS<br>db.t4g.micro", TRU, 1200, 765, 230, 150),
        dinh("a14", "<b>Amazon S3</b><br>ảnh, video, chứng từ", TRU, 1500, 775, 210, 140),
        dinh("a15", "<b>Amazon ECR</b><br>image các dịch vụ", HOP + XAM, 1790, 740, 250, 80),
        dinh("a16", "<b>Amazon CloudWatch</b><br>chỉ số, nhật ký, cảnh báo", HOP + XAM, 1790, 860, 250, 80),
        canh("a20", "a2", "a4", "chỉ nhận dải IP Cloudflare", (.5, 1), (.5, 0)),
        canh("a21", "a4", "a7", "", (.2, 1), (.5, 0), [(1388, 400), (1120, 400)]),
        canh("a22", "a4", "a8", "", (.4, 1), (.8087, 0)),
        canh("a23", "a7", "a8", ""), canh("a24", "a8", "a9", ""),
        canh("a25", "a8", "a10", "", (.95, 0), (.5, 0), [(1508, 480), (1920, 480)]),
        canh("a26", "a8", "a13", "", (.1087, 1), (.5, 0)),
        canh("a27", "a8", "a14", "S3 endpoint", (.9, 1), (.5, 0), [(1497, 715), (1605, 715)]),
        canh("a28", "a6", "a5", "", (.972, 0), (.9773, 1)),
    ]
    f.write_bytes((s[:s.index("<root>") + 6] + "".join(giu + aws) + s[s.index("</root>"):]).encode("utf-8"))


def kt04():
    sg = "<br><i>{}</i>"
    c = ['<mxCell id="0"/><mxCell id="1" parent="0"/>',
         dinh("t", "<b>KT04 – Phân vùng mạng và các lớp bảo vệ trên AWS</b>", F + "text;html=1;align=center;verticalAlign=middle;fontSize=22;", 0, 0, 1760, 40),
         dinh("v", "VPC 10.0.0.0/16, mỗi tầng có một subnet ở mỗi vùng sẵn sàng", KHUNG, 440, 60, 1050, 720),
         dinh("g1", "Tầng công khai<br>10.0.101.0/24, 10.0.102.0/24", TANG, 460, 105, 290, 655),
         dinh("g2", "Tầng ứng dụng, không có IP công khai – 10.0.11.0/24, 10.0.12.0/24", TANG, 790, 105, 680, 395),
         dinh("g3", "Tầng dữ liệu,<br>không có tuyến<br>ra Internet<br>10.0.1.0/24<br>10.0.2.0/24", TANG, 1060, 540, 410, 220),
         dinh("u", "<b>Internet</b><br>người dùng, SePay", HOP + XAM, 0, 290, 170, 80),
         dinh("cf", "<b>Cloudflare</b><br>TLS 1.2 trở lên<br>chống DDoS", HOP + DO, 230, 280, 170, 100),
         dinh("alb", "<b>AWS WAF + ALB</b><br>giới hạn tần suất<br>lọc SQLi, XSS<br>chặn IP có thời hạn" + sg.format("alb-sg"), HOP + XANH_LA, 490, 255, 230, 150),
         dinh("nat", "<b>NAT Gateway</b><br>chỉ cho chiều ra", HOP + XANH_LA, 490, 600, 230, 80),
         dinh("fe", "<b>Frontend</b> :3000" + sg.format("frontend-sg"), HOP + XANH, 830, 160, 220, 80),
         dinh("be", "<b>Backend</b> :4000" + sg.format("backend-sg"), HOP + XANH, 830, 340, 220, 80),
         dinh("ai", "<b>Dịch vụ AI</b> :8000" + sg.format("ai-sg"), HOP + XANH, 1220, 160, 220, 80),
         dinh("rd", "<b>Redis</b> :6379" + sg.format("redis-sg"), HOP + VANG, 1220, 340, 220, 80),
         dinh("db", "<b>MySQL</b> :3306" + sg.format("rds-sg") + "<br>network ACL", TRU, 1220, 570, 220, 160),
         dinh("cw", "<b>CloudWatch</b><br>nhật ký WAF,<br>VPC Flow Logs", HOP + XAM, 1560, 330, 190, 100),
         canh("e1", "u", "cf", ""), canh("e2", "cf", "alb", ""),
         canh("e3", "alb", "fe", "/*", (1, .2), (0, .5), [(770, 285), (770, 200)]),
         canh("e4", "alb", "be", "", (1, .8333), (0, .5)),
         canh("e5", "fe", "be", "", (.5, 1), (.5, 0)),
         canh("e6", "be", "ai", "", (1, .25), (0, .5), [(1135, 360), (1135, 200)]),
         canh("e7", "be", "rd", ""),
         canh("e8", "be", "db", "", (.9, 1), (0, .78), [(1028, 695)]),
         canh("e9", "be", "nat", "", (.15, 1), (1, .5), [(863, 640)]),
         canh("e10", "nat", "u", "SePay, email, Gemini", (0, .5), (.5, 1), [(85, 640)]),
         canh("e11", "v", "cw", "", (1, .4444), (0, .5), them="dashed=1;"),
         ]
    s = ('<mxfile host="drawio" type="device"><diagram name="KT04_PhanVungMang" id="KT04_PhanVungMang">'
         '<mxGraphModel dx="1400" dy="900" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" '
         'page="0" pageScale="1" math="0" shadow="0"><root>' + "".join(c) + "</root></mxGraphModel></diagram></mxfile>")
    (NGUON / "KT04_PhanVungMang.drawio").write_bytes(s.encode("utf-8"))


def cd02():
    f = NGUON.parent.parent / "03_SoDoUML" / "04_ClassDiagram" / "CD02_TangDichVuVaTichHop.drawio"
    s = f.read_bytes().decode("utf-8")
    if "NetworkSecurityService" in s:
        return print("CD02 đã cập nhật")
    o = re.compile(r"""<mxCell id="(c\d+)" value='(.*?)' style="([^"]*)" vertex="1" parent="1"><mxGeometry x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" as="geometry"/></mxCell>""")
    cells = {re.search(r"&lt;b&gt;(\w+)&lt;/b&gt;", m[2])[1]: m for m in o.finditer(s) if "&lt;b&gt;" in m[2]}

    def lop(i, mau, ten, pt, ghi, x, y, h):  # chép khung của một lớp có sẵn, thay tên và phương thức
        v = re.sub(r"<b>\w+</b>", f"<b>{ten}</b>", unescape(mau[2]))
        v = re.sub(r'(line-height:14px">).*?(</div>)', lambda m: m[1] + "<br>".join(f"+ {p}()" for p in pt) + m[2], v, count=1)
        v = re.sub(r"<i>@Cron.*?</i>", f"<i>{ghi}</i>", v)
        return (f"<mxCell id=\"{i}\" value='{escape(v, quote=False)}' style=\"{mau[3]}\" vertex=\"1\" parent=\"1\">"
                f"<mxGeometry x=\"{x:g}\" y=\"{y:g}\" width=\"{mau[6]}\" height=\"{h:g}\" as=\"geometry\"/></mxCell>")

    ra = cells["RiskAlertService"]
    cot, y0, h = float(ra[4]), float(ra[5]), 156
    moi_y = y0 + float(ra[7]) + 26
    for m in list(cells.values()):  # dời các lớp phía dưới trong cùng cột
        if float(m[4]) == cot and float(m[5]) > y0:
            s = s.replace(m[0], m[0].replace(f'y="{m[5]}"', f'y="{float(m[5]) + h + 26:g}"'))
    them = [lop("c200", ra, "NetworkSecurityService", ["scheduledScan", "scan", "list", "close", "block", "lift"],
                "@Cron 2 phút (network-security.scan)", cot, moi_y, h)]
    itf, impl = cells["PaymentGateway"], cells["DemoWalletGateway"]
    them += [lop("c201", itf, "NetworkTelemetryGateway", ["rejectedFlows", "blockedRequests", "syncBlocks"], "",
                 float(itf[4]), 1042, 100),
             impl[0].replace(f'id="{impl[1]}"', 'id="c202"').replace("DemoWalletGateway", "AwsNetworkTelemetryGateway")
             .replace("ví demo khi chạy thử, ký HMAC-SHA256", "CloudWatch Logs, WAF IP set").replace(f'y="{impl[5]}"', 'y="1042"')]
    noi = re.search(r'<mxCell id="c\d+" value="[^"]*" style="[^"]*" edge="1" parent="1" source="' + impl[1]
                    + r'" target="' + itf[1] + r'">.*?</mxCell>', s, flags=re.S)[0]
    them.append(re.sub(r'id="c\d+"', 'id="c203"', noi, count=1).replace(f'source="{impl[1]}"', 'source="c202"')
                .replace(f'target="{itf[1]}"', 'target="c201"'))
    s = re.sub(r'(<mxGeometry x="1920" y=")1042("[^>]*height="110")', r"\g<1>1170\2", s)
    f.write_bytes(s.replace("</root>", "".join(them) + "</root>").encode("utf-8"))


kt03()
kt04()
cd02()
