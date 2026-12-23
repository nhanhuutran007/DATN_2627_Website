"""Vẽ bốn sơ đồ use case phân rã UC01–UC04 của Phụ lục, cùng khổ dọc 439 x 620 pt, chữ 11 pt, nhãn quan hệ 9,5 pt.

usage (chạy trong thư mục này): python ve_so_do_use_case.py <thư mục ra> && python chup_so_do.py <thư mục ra> UC01_... UC02_...
"""
import re
import sys

import khung_so_do_ngang as K

K.W, K.H = 439.0, 620.0
sys.stdout.reconfigure(encoding="utf-8")
from khung_so_do_ngang import CO, DONG, Ve, dai, html, rong, tach  # noqa: E402

TREN, DUOI = 45.0, K.H - 8  # vùng xếp use case theo chiều dọc
CAO = {1: 19.5, 2: 31.5, 3: 44.5, 4: 57.5, 5: 72}
NHAN = 9.5


def elip(chu, w):
    """Ngắt chữ theo dáng elip (dòng giữa dài, dòng trên và dưới ngắn), rộng tối đa w; trả về (dòng, rộng, cao)."""
    tu = [t for d in tach(chu) for t in d]
    for k, h in CAO.items():
        he = [(1 - min(.93, (abs(i - (k - 1) / 2) * DONG + 3.6) / (h / 2)) ** 2) ** .5 for i in range(k)]
        for r in range(30, int(w) + 1):
            ds, con = [], list(tu)
            for c in he:
                d = []
                while con and dai(d + [con[0]]) <= (r - 3) * c:
                    d.append(con.pop(0))
                ds.append(d)
            if not con and all(ds):
                return ds, max(r, 58), h
    raise SystemExit(f"không vừa elip: {chu}")


def xep(cao, muon, khe, nang, a=TREN, b=DUOI):
    """Xếp các khối cao[i] theo thứ tự, gần tâm muon[i] nhất theo trọng số nang[i], cách nhau ít nhất khe[i] (khe trước khối i)."""
    lech, s = [], 0.0
    for i, h in enumerate(cao):
        s += (khe[i] + cao[i - 1] / 2 + h / 2) if i else h / 2
        lech.append(s)
    nhom = []
    for i, m in enumerate(muon):
        nhom.append([m - lech[i], nang[i], 1])
        while len(nhom) > 1 and nhom[-2][0] > nhom[-1][0]:
            (z, n, m1), (z0, n0, m0) = nhom.pop(), nhom[-1]
            nhom[-1] = [(z0 * n0 + z * n) / (n0 + n), n0 + n, m0 + m1]
    z = [g for g, _, n in nhom for _ in range(n)]
    hi = b - lech[-1] - cao[-1] / 2
    if hi < a - .6:
        print(f"  THIẾU CHỖ {a - hi:.0f} pt")
    return [min(max(g, a), max(hi, a)) + d for g, d in zip(z, lech)]


class Uc(Ve):
    def __init__(self, tep, ten, rong_trai=126, rong_phai=126, phai=True):
        super().__init__(tep, ten)
        self.x0, self.x1 = 76, 385 if phai else 433  # khung hệ thống
        self.rt, self.rp = rong_trai, rong_phai
        self.vung(self.x0, 26, self.x1 - self.x0, K.H - 30, "", "trang")
        self.nen[-1] = self.nen[-1].replace("rounded=1;absoluteArcSize=1;arcSize=10;", "")
        self.chu((self.x0 + self.x1) / 2, 27.5, "<b>Hệ thống Góp Mầm</b>", "center", nen=False)

    def ve_elip(self, i, x, cy, hinh, can="left"):
        ds, w, h = hinh
        x = x if can == "left" else x - w
        self._v(self.c_khoi, i, x, cy - h / 2, w, h, "ellipse;" + K.MAU["xanh"] + "align=center;verticalAlign=middle;", html(ds))
        self.khoi[i] = (x, cy - h / 2, w, h)

    def tac_nhan(self, i, cx, cy, ten):
        """Hình người, tên đậm ở dưới; cy là độ cao vai, nơi đường nối đi ra."""
        w, h = 24, 36
        self._v(self.c_khoi, i, cx - w / 2, cy - h / 3, w, h, "shape=umlActor;fillColor=#FFFFFF;strokeColor=#000000;")
        self.khoi[i] = (cx - w / 2, cy - h / 3, w, h)
        self.chu(cx, cy + 25, "\n".join(f"<b>{d}</b>" for d in ten.split("\n")), "center", nen=False)

    def lien_ket(self, tn, uc, trai=True):
        """Đường thẳng từ tay tác nhân tới mép elip."""
        self.noi(f"{tn}:{'r' if trai else 'l'}{1 / 3}", f"{uc}:{'l' if trai else 'r'}", mui="none", nan=False)

    def quan_he(self, a, b, loai, ca="r", cb="l", gan="phai", lui=0):
        """Đường nét đứt từ a tới b; nhãn đặt sát đầu bên phải (hoặc bên trái) để các nhãn trong chùm không chồng nhau."""
        P = self.noi(f"{a}:{ca}", f"{b}:{cb}", net=True, mui="none", nan=False)
        self.c_duong[-1] = self.c_duong[-1].replace("endArrow=none;", "endArrow=open;endSize=5;")
        (xa, ya), (xb, yb) = P[0], P[-1]
        s, w = f"«{loai}»", rong(f"«{loai}»", NHAN) + 2
        cach = abs(xb - xa)
        t = .5 if cach < 1 else 1 - ((lui or (4 if cach < 70 else 14)) + w / 2) / cach if gan == "trai" else max(.5, 1 - (9 + w / 2) / cach)
        if (xb < xa) != (gan == "trai"):
            t = 1 - t
        x, y = xa + (xb - xa) * t - w / 2, ya + (yb - ya) * t - 5.5
        self._v(self.c_khoi, self.id("chu"), x, y, w, 11, f"fillColor=#FFFFFF;strokeColor=none;align=center;verticalAlign=middle;fontSize={NHAN};", s)
        self.duong[-1] = (self.duong[-1][0], a, b, P)
        self.nhan.append((f"{s} {a}-{b}", x, y, w, 11))

    def elip_cach(self, i, nhan):
        """Nhãn có nằm hẳn ngoài đường viền elip i không."""
        x, y, w, h = self.khoi[i]
        cx, cy = x + w / 2, y + h / 2
        for c, xn, yn, wn, hn in self.nhan:
            if c[:28] == nhan and c[0] == "«":
                gx, gy = min(max(cx, xn), xn + wn), min(max(cy, yn), yn + hn)
                return ((gx - cx) / (w / 2)) ** 2 + ((gy - cy) / (h / 2)) ** 2 > 1.05
        return False

    def xong(self):
        self.kiem()
        giu = []
        for d in self.loi:
            m = re.match(r"đường (trùng )?(\S+?)->(.*?) (?:/ (\S+?)->|cắt nhãn '«\w+» (\S+?)')", d)
            if d.startswith("đường trùng") and re.findall(r"(\w+):[lr][\d.]*->", d)[0] == re.findall(r"(\w+):[lr][\d.]*->", d)[1]:
                continue  # các liên kết của một tác nhân đi ra từ cùng một điểm
            if m and m[5]:
                a, b = re.findall(r"(\w+):", d.split(" cắt ")[0])[:2]
                if f"{a}-{b}"[:18] in d.split("cắt nhãn")[1]:
                    continue  # nhãn nằm trên chính đường của nó
            m = re.match(r"khối (\w+) đè nhãn '(.*)'", d)
            if m and self.elip_cach(m[1], m[2]):
                continue  # chỉ đè góc trống của khối bao, không chạm elip
            giu.append(d)
        self.loi = giu


def dung(tep, ten, trai, phai, tac_trai, tac_phai, rt=126, rp=126, gc=None, phu=(), co_phai=True, khe_nhom=9.0, them=None, rong_don=0, rieng=None, khe_phai=5.0, xa_nhan=None):
    """trai: [(id, chữ, nhóm)]; phai: [(id, chữ, id gốc hoặc None, quan hệ, căn)]; id bắt đầu bằng '-' là chỗ trống giữ cho đường đi qua."""
    v = Uc(tep, ten, rt, rp, co_phai)
    xt, xp = v.x0 + 6, v.x1 - 5
    co_phu = {g for q in phai if isinstance(q[2], str) for g in q[2].split("+")}
    H1 = {i: elip(c, (rieng or {}).get(i) or (rt if i in co_phu else max(rt, rong_don))) for i, c, _ in trai}
    them = them or {}  # khoảng trống thêm phía trên một use case
    # cột trái: chia đều khe
    cao = [H1[i][2] for i, *_ in trai]
    ngat_nhom = [k and trai[k][2] != trai[k - 1][2] for k in range(len(trai))]
    khe = (DUOI - TREN - sum(cao) - khe_nhom * sum(ngat_nhom) - sum(them.values())) / (len(trai) - 1)
    print(f"{tep}: khe trái {khe:.1f}")
    y, Y = TREN, {}
    for k, (i, *_) in enumerate(trai):
        y += (khe + khe_nhom * ngat_nhom[k]) if k else 0
        y += them.get(i, 0)
        Y[i] = y + cao[k] / 2
        v.ve_elip(i, xt, Y[i], H1[i])
        y += cao[k]
    # cột phải: gần use case gốc
    H2 = {}
    for i, c, *_ in phai:
        H2[i] = (None, 0, c) if isinstance(c, (int, float)) else elip(c, rp)
    muon, khe2 = [], []
    for k, (i, c, goc, *o) in enumerate(phai):
        cung = [q for q in phai if q[2] == goc]
        if isinstance(goc, (int, float)):
            muon.append(goc)
        else:
            tong = sum(H2[q[0]][2] for q in cung) + 6 * (len(cung) - 1)
            tr = sum(H2[q[0]][2] + 6 for q in cung[:cung.index(phai[k])])
            muon.append(sum(Y[g] for g in goc.split("+")) / (goc.count("+") + 1) - tong / 2 + tr + H2[i][2] / 2)
        khe2.append(o[2] if len(o) > 2 else khe_phai)
    for (i, c, goc, *o), y in zip(phai, xep([H2[q[0]][2] for q in phai], muon, khe2, [1e4 if q[0][0] == "-" else 1 for q in phai])):
        Y[i] = y
        if i == "gc":
            v.hop("gc", xp - rp, y - c / 2, rp, c, gc, "ghichu", "note", "left")
        elif i[0] != "-":
            v.ve_elip(i, xp - rp if o[1] == "left" else xp, y, H2[i], o[1])
    for i, c, goc, *o in phai:
        if o[0] and i[0] != "-":
            for g in goc.split("+"):
                v.quan_he(*((g, i, "include") if o[0] == "include" else (i, g, "extend", "l", "r")), gan="trai" if "+" in goc else "phai", lui=(xa_nhan or {}).get(g, 0))
    for ds, tr in ((tac_trai, True), (tac_phai, False)):
        for i, t, uc, *cy in ds:
            v.tac_nhan(i, 24 if tr else K.W - 25, cy[0] if cy and cy[0] else sum(Y[u] for u in uc) / len(uc), t)
            for u in uc:
                v.lien_ket(i, u, tr)
    for f in phu:
        f(v, Y)
    v.xong()
    return v


def UC01_KhachVaNguoiTaiTro():
    T = [("a1", "Xem danh sách dự án", 0), ("a2", "Xem chi tiết dự án", 0), ("a3", "Xem danh bạ và trang tổ chức", 0), ("a4", "Đăng ký tài khoản", 0), ("a5", "Đăng nhập", 0), ("a6", "Gửi liên hệ hỗ trợ", 0),
         ("b1", "Nhận gợi ý dự án", 1), ("b2", "Cam kết ủng hộ dự án", 1), ("b3", "Rút cam kết (dự án đang gây quỹ)", 1), ("b4", "Thanh toán cam kết qua QR SePay", 1), ("b5", "Xem lịch sử ủng hộ", 1), ("b6", "Yêu cầu hoàn tiền", 1),
         ("b7", "Quản lý tài khoản ngân hàng mặc định", 1), ("b8", "Xóa tài khoản", 1), ("b9", "Quản lý hồ sơ, đổi mật khẩu, đồng ý cá nhân hóa AI", 1), ("b10", "Bình luận, hỏi đáp, thích bài viết", 1), ("b11", "Theo dõi dự án", 1), ("b12", "Báo cáo vi phạm", 1), ("b13", "Xem thông báo", 1)]
    P = [("c1", "Tìm kiếm, lọc, sắp xếp", "a1", "extend", "left"), ("c2", "Xem sổ cái, tiến độ, chứng từ chi tiêu", "a2", "extend", "left"), ("c3", "Xem FAQ và bài viết của dự án", "a2", "extend", "left"), ("c4", "Gửi email xác minh", "a4", "include", "left"),
         ("c5", "Đăng nhập bằng Google", "a5", "extend", "left"), ("c6", "Quên / đặt lại mật khẩu", "a5", "extend", "left"), ("c7", "Kiểm tra điều kiện cam kết (email đã xác minh, giới hạn số dự án, lịch sử bỏ cam kết)", "b2", "include", "left"),
         ("c8", "Chọn mức quà, lời động viên, ẩn danh", "b2", "extend", "left"), ("-1", 4, "b4", None, "left"), ("c9", "Xem / in biên nhận", "b5", "extend", "left"), ("c10", "Xác minh OTP qua email", "b6+b7+b8", "include", "left"),
         ("gc", 113, 560.0, None, "left", 8)]
    return dung("UC01_KhachVaNguoiTaiTro", "Use case phân rã – Khách truy cập và Người ủng hộ", T, P,
                [("K", "Khách\ntruy cập", ["a1", "a2", "a3", "a4", "a5", "a6"], 62), ("N", "Người\nủng hộ", [f"b{i}" for i in range(1, 14)], 420)],
                [("G", "«system»\nGoogle\nOAuth", ["c5"]), ("S", "«system»\nCổng\nSePay", ["b4"])],
                gc="Cam kết chưa bị trừ tiền. Khi dự án đạt mục tiêu, người ủng hộ được mời thanh toán qua QR SePay trong 7 ngày; dự án không đạt hoặc bị hủy thì cam kết được giải phóng.",
                phu=[lambda v, Y: v.noi("N:t", (24, v.khoi["K"][1] + 36 + 29), mui="tamgiac")], them={"b3": 3, "b4": 5}, khe_phai=3.5, rp=122)


def UC02_ChuDuAn():
    T = [("a1", "Tạo chiến dịch (biểu mẫu 8 bước)", 0), ("a2", "Theo dõi dashboard chiến dịch", 0), ("a3", "Khai báo / đổi tài khoản nhận tiền (khóa khi dự án kết thúc)", 0), ("a4", "Chỉnh sửa hồ sơ chiến dịch", 0), ("a5", "Xóa hồ sơ chưa công khai", 0),
         ("a6", "Gửi xét duyệt", 0), ("a7", "Phát hành chiến dịch đã duyệt", 0), ("a8", "Hủy chiến dịch", 0), ("a9", "Quản lý mốc tiến độ", 0), ("a10", "Đăng bài cập nhật tiến độ, chi tiêu", 0), ("a11", "Quản lý FAQ của chiến dịch", 0),
         ("a12", "Quản lý mức quà tặng", 0), ("a13", "Trả lời bình luận, hỏi đáp", 0)]
    P = [("c1", "Lập kế hoạch theo mốc", "a1", "include", "left"), ("c2", "Tải ảnh / video lên", "a1", "include", "left"), ("c3", "Thiết lập mức quà tặng", "a1", "extend", "left"), ("c4", "Gây quỹ cho tổ chức đã xác minh", "a1", "extend", "left"),
         ("c5", "Ước tính khả năng thành công (AI)", "a1", "extend", "left"), ("c6", "Xem dự đoán khả năng thành công", "a2", "extend", "left"), ("c7", "Xác minh OTP qua email", "a3", "include", "left"),
         ("c8", "Kiểm tra hồ sơ, tài khoản nhận tiền, xác minh người tạo", "a6", "include", "left"), ("c9", "Sàng lọc rủi ro tự động", "a6", "include", "left"), ("c10", "Chọn ngày kết thúc (7–60 ngày)", "a7", "include", "left"), ("c11", "Nhập lý do hủy", "a8", "include", "left"),
         ("c12", "Đánh dấu hoàn thành mốc", "a9", "extend", "left"), ("c13", "Đổi hạn / ngân sách mốc kèm lý do", "a9", "extend", "left"), ("c14", "Đính kèm ảnh chứng từ chi tiêu", "a10", "include", "left"), ("c15", "Xem danh sách người nhận quà", "a12", "extend", "left")]
    return dung("UC02_ChuDuAn", "Use case phân rã – Chủ dự án", T, P, [("C", "Chủ\ndự án", [f"a{i}" for i in range(1, 14)], 300)],
                [("L", "«system»\nLưu trữ\ntệp", ["c2"]), ("A", "«system»\nDịch vụ\nAI", ["c5", "c6"])], them={"a1": 38, "a2": 34}, rong_don=150, rieng={"a1": 90})


def UC03_QuanTriVien():
    T = [("a1", "Xem dashboard tổng quan", 0), ("a2", "Xét duyệt hồ sơ chiến dịch", 0), ("a3", "Tạm dừng, tiếp tục, kết thúc, đình chỉ chiến dịch", 0), ("a4", "Xác minh, tạm ngưng, thu hồi tổ chức thụ hưởng", 0), ("a5", "Quản lý người dùng", 0),
         ("a6", "Xử lý báo cáo vi phạm, kiểm duyệt bình luận", 0), ("a7", "Hộp thư liên hệ hỗ trợ", 0), ("a8", "Giám sát giao dịch, đối soát, xuất CSV", 0), ("a9", "Xử lý yêu cầu hoàn tiền", 0), ("a10", "Giải ngân cho chủ dự án", 0),
         ("a11", "Quét và xử lý cảnh báo rủi ro", 0), ("a12", "Phát hiện và hủy cam kết ảo", 0), ("a13", "Xử lý cảnh báo an ninh mạng, chặn / gỡ chặn IP", 0), ("a14", "Cấu hình email thông báo, chế độ tự động duyệt", 0), ("a15", "Quản lý lĩnh vực, chọn dự án nổi bật", 0),
         ("a16", "Xem nhật ký kiểm toán, xuất thống kê", 0), ("a17", "Sao lưu và khôi phục dữ liệu (có OTP)", 0)]
    P = [("c1", "Xem kết quả sàng lọc tự động", "a2", "include", "left"), ("c2", "Từ chối, yêu cầu bổ sung, thu hồi duyệt kèm lý do, mã quy tắc", "a2", "extend", "left"), ("c3", "Gửi thông báo và email cho chủ dự án", "a2", "include", "left"),
         ("c4", "Khóa (tạm dừng dự án của người đó) / mở khóa, đổi vai trò", "a5", "extend", "left"), ("c5", "Gỡ hạn chế bỏ cam kết", "a5", "extend", "left"), ("c6", "Chuyển khoản hoàn tiền, ghi mã giao dịch", "a9", "extend", "left"), ("c7", "Xác minh OTP qua email", "a9+a10", "include", "left"),
         ("c8", "Chấm điểm rủi ro (luật + AI)", "a11", "include", "left")]
    P += [(f"j{k}", t, 450.0 + 34 * k, None, "right") for k, t in enumerate(["Chốt chiến dịch hết hạn", "Tất toán cam kết, nhắc / hết hạn thanh toán", "Hết hạn đơn treo, tự động hoàn tiền", "Quét cảnh báo rủi ro, cam kết dồn dập",
                                                                              "Phân tích nhật ký mạng, đồng bộ danh sách chặn", "Nhắc mốc quá hạn, dự án sắp kết thúc; dọn thông báo cũ"])]
    return dung("UC03_QuanTriVien", "Use case phân rã – Quản trị viên và Bộ lập lịch", T, P, [("Q", "Quản\ntrị viên", [f"a{i}" for i in range(1, 18)], 385)],
                [("A", "«system»\nDịch vụ\nAI", ["c8"]), ("B", "«system»\nBộ lập\nlịch", [f"j{k}" for k in range(6)], 535)], rt=132, rp=130, rong_don=165, rieng={"a2": 105, "a3": 126, "a6": 126, "a9": 105, "a10": 105}, xa_nhan={"a9": 26})


def UC04_ToChucThuHuong():
    T = [("a1", "Xem danh bạ tổ chức", 0), ("a2", "Xem trang công khai của tổ chức", 0), ("a3", "Xem hướng dẫn dành cho tổ chức", 0), ("b1", "Đăng ký hồ sơ tổ chức", 1), ("b2", "Xem tổ chức của tôi", 1),
         ("b3", "Cập nhật hồ sơ, bổ sung theo yêu cầu, xin đổi tài khoản ngân hàng", 1), ("b4", "Mời cộng tác viên, gán quyền (hồ sơ, bài viết, tiến độ, quà)", 1), ("d1", "Chấp nhận / từ chối lời mời cộng tác", 2), ("d2", "Cập nhật tiến độ, bài viết, quà theo quyền được cấp", 2),
         ("e1", "Xác minh tổ chức", 3), ("e2", "Tạm ngưng, khôi phục, thu hồi tổ chức; đổi người đại diện", 3)]
    P = [("c1", "Tìm theo tên, lọc theo loại hình", "a1", "extend", "left"), ("c2", "Xem số tiền đã huy động và chiến dịch thụ hưởng", "a2", "include", "left"), ("c3", "Tải ảnh giấy phép", "b1", "include", "left"), ("c4", "Kiểm tra giới hạn 3 tổ chức và trùng giấy phép", "b1", "include", "left"),
         ("c5", "Gửi lại hồ sơ (về pending)", "b3", "extend", "left"), ("g1", "Gây quỹ cho tổ chức đã xác minh", 380.0, None, "left", 14), ("g2", "Chọn tổ chức ở bước 1 tạo chiến dịch", 440.0, None, "left", 28), ("c6", "Yêu cầu bổ sung / từ chối kèm lý do", "e1", "extend", "left", 12),
         ("c7", "Gửi thông báo và email cho người đại diện", "e1", "include", "left")]
    return dung("UC04_ToChucThuHuong", "Use case phân rã – Tổ chức thụ hưởng", T, P,
                [("K", "Khách\ntruy cập", ["a1", "a2", "a3"]), ("D", "Người\nđại diện\ntổ chức", ["b1", "b2", "b3", "b4"]), ("T", "Cộng tác\nviên", ["d1", "d2"]), ("Q", "Quản trị\nviên", ["e1", "e2"])], [("C", "Chủ\ndự án", ["g1"])],
                phu=[lambda v, Y: v.quan_he("g1", "g2", "include", "b", f"t{(v.khoi['g1'][0] + v.khoi['g1'][2] / 2 - v.khoi['g2'][0]) / v.khoi['g2'][2]}")], khe_nhom=14)


if __name__ == "__main__":
    for f in (UC01_KhachVaNguoiTaiTro, UC02_ChuDuAn, UC03_QuanTriVien, UC04_ToChucThuHuong):
        v = f()
        v.xuat(sys.argv[1])
        print("  lỗi:", *(v.loi or ["không"]), sep="\n    ")
        print("  chéo:", getattr(v, "cheo", []))
