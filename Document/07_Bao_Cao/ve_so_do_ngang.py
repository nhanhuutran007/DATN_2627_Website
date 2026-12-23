"""Vẽ các sơ đồ xoay ngang của báo cáo trên cùng khổ và cỡ chữ (xem khung_so_do_ngang.py).

python ve_so_do_ngang.py <thư mục ra> [KT01 SD05 ...]
Chép PNG vào image/, chép .drawio và PNG về Document/02_TaiLieuThietKe và Document/03_SoDoUML.
Dựng PNG: python chup_so_do.py <thư mục ra>.
"""
import os
import sys

from khung_so_do_ngang import TuanTu, Ve, rong

SD = {}


def so_do(f):
    SD[f.__name__] = f
    return f


# ---------------------------------------------------------------- tuần tự
@so_do
def SD05_TaiTroDuAn():
    U, FE, C, S, DB, AU, NO = range(7)
    return TuanTu("SD05_TaiTroDuAn", "SD05 – Cam kết ủng hộ dự án (chưa thu tiền)",
                  ["@Người ủng hộ", "Frontend\n(trang ủng hộ)", ":Donations\nController", ":Donations\nService", "CSDL\n(MySQL)", ":Audit\nService", ":Notifications\nService"],
                  [108, 108, 84, 176, 62, 66], [
        ("m", U, FE, "Nhập số tiền, chọn quà, lời động viên"),
        ("m", FE, C, "POST /donations + idempotencyKey"),
        ("m", C, S, "create(dto)"),
        ("m", S, DB, "Tìm theo idempotency_key"),
        ("khung", "alt", "đã tồn tại", (FE, -40), (NO, 34)),
        ("m", C, FE, "201 donation cũ", 1),
        ("nhanh", "chưa có"),
        ("m", S, DB, "Đọc dự án, mức quà còn hiệu lực"),
        ("tu", S, "assertCanPledge(user): kiểm tra điều kiện cam kết, GET_LOCK theo người dùng", 230),
        ("khung", "alt", "vi phạm điều kiện", (FE, -35), (NO, 29)),
        ("m", C, FE, "400 / 409, lý do", 1),
        ("nhanh", "hợp lệ"),
        ("m", S, DB, "INSERT donations (pending), reward_recipients nếu có quà"),
        ("m", S, DB, "UPDATE → pledged, cộng tiến độ, số người ủng hộ, suất quà"),
        ("m", S, AU, "record(donation.pledge)"),
        ("m", S, NO, "notify(chủ dự án: có cam kết mới)"),
        ("m", C, FE, "201 (pledged)", 1),
        ("het",), ("het",),
        ("m", FE, U, "Xác nhận, chưa trừ tiền", 1),
    ])


@so_do
def SD06_TatToanCamKet():
    CR, EX, PS, DS, DB, NO, EM = range(7)
    return TuanTu("SD06_TatToanCamKet", "SD06 – Tất toán cam kết khi chiến dịch khép lại (2 phút/lần)",
                  ["Bộ lập lịch\n(@Cron)", ":ExclusiveJob\n(khóa lượt chạy)", ":PledgeSettle-\nmentService", ":Donations\nService", "CSDL\n(MySQL)", ":Notifications\nService", "Dịch vụ email\n(SMTP)"],
                  [92, 92, 100, 120, 78, 88], [
        ("m", CR, EX, "pledge.settlement"),
        ("m", EX, DB, "Giành khóa: UPDATE scheduler_locks WHERE hết hạn"),
        ("khung", "alt", "máy khác đang giữ khóa", (CR, -34), (EM, 36)),
        ("m", EX, CR, "bỏ qua lượt", 1),
        ("nhanh", "giành được khóa"),
        ("m", EX, PS, "settle(now)"),
        ("m", PS, DB, "SELECT cam kết pledged của chiến dịch đã khép"),
        ("khung", "loop", "mỗi cam kết", (PS, -26), (EM, 31)),
        ("khung", "alt", "chiến dịch đạt mục tiêu", (PS, -21), (EM, 26)),
        ("m", PS, DS, "requestPayment()"),
        ("m", DS, DB, "→ awaiting_payment"),
        ("m", DS, NO, "notify(mời thanh toán, link QR)"),
        ("m", NO, EM, "Email, hạn 7 ngày"),
        ("nhanh", "không đạt hoặc bị hủy"),
        ("m", PS, DS, "releasePledge()"),
        ("m", DS, DB, "→ released, trừ tiến độ"),
        ("m", DS, NO, "notify(không trừ tiền)"),
        ("het",), ("het",),
        ("m", PS, DB, "Nhắc khi còn 2 ngày; quá 7 ngày → expired; bị đình chỉ → hủy khoản chờ trả"),
        ("m", PS, DB, "Mở hồ sơ hoàn cho khoản đã thu"),
        ("m", PS, EX, "SettlementResult", 1),
        ("m", EX, DB, "Nhả khóa"),
        ("het",),
    ])


@so_do
def SD08_GoiYDuAnAI():
    U, FE, C, S, DB, G, AI = range(7)
    return TuanTu("SD08_GoiYDuAnAI", "SD08 – Gợi ý dự án (AI có phương án dự phòng)",
                  ["@Người dùng", "Frontend\n(Next.js)", ":AiController", ":AiService", "CSDL\n(MySQL)", ":HttpAiGateway", "AI service\n(FastAPI)"],
                  [86, 114, 98, 130, 88, 112], [
        ("m", U, FE, "Mở trang chủ"),
        ("m", FE, C, "POST /ai/recommend (JWT tùy chọn)"),
        ("m", C, S, "recommend(dto)"),
        ("m", S, DB, "loadCandidates(): chiến dịch đang gây quỹ"),
        ("khung", "opt", "đã đồng ý theo dõi", (S, -32), (DB, 30)),
        ("m", S, DB, "buildHistory(): hành vi, khoản đã ủng hộ"),
        ("het",),
        ("m", S, G, "recommend({preferences, candidates, history})"),
        ("m", G, AI, "POST /api/v1/recommend"),
        ("khung", "alt", "AI phản hồi thành công", (S, -32), (AI, 34)),
        ("m", AI, G, "items, reason, version", 1),
        ("m", G, S, "kết quả xếp hạng", 1),
        ("tu", S, "attachRecommendItems()", 200),
        ("nhanh", "lỗi hoặc quá thời gian"),
        ("m", G, S, "AiServiceUnavailableError", 1),
        ("tu", S, "Xếp theo backerCount × 1,5 + viewCount × 0,7", 260),
        ("het",),
        ("m", S, FE, "{source: AI | POPULAR_FALLBACK, items}", 1),
        ("m", FE, U, "Gợi ý kèm lý do", 1),
    ])


@so_do
def SD09_DuDoanThanhCong():
    U, FE, C, S, DB, G, AI = range(7)
    return TuanTu("SD09_DuDoanThanhCong", "SD09 – Dự đoán khả năng thành công của chiến dịch",
                  ["@Chủ dự án,\nquản trị viên", "Frontend\n(thẻ dự đoán)", ":CampaignPre-\ndictionController", ":AiService", "CSDL\n(MySQL)", ":HttpAiGateway", "AI service\n(FastAPI)"],
                  [96, 122, 102, 92, 78, 98], [
        ("m", U, FE, "Xem dự đoán"),
        ("m", FE, C, "GET /campaigns/:id/ prediction"),
        ("m", C, S, "predictForViewer()"),
        ("m", S, DB, "Đọc quyền xem"),
        ("khung", "alt", "không có quyền", (FE, -40), (AI, 34)),
        ("m", C, FE, "403 (không công khai)", 1),
        ("nhanh", "có quyền"),
        ("tu", S, "Trích đặc trưng: lĩnh vực, mục tiêu, thời hạn, nội dung", 300),
        ("m", S, DB, "Lịch sử nền tảng"),
        ("m", S, G, "predict({features, history})"),
        ("m", G, AI, "POST /predict"),
        ("khung", "alt", "AI phản hồi", (C, -32), (AI, 23)),
        ("m", AI, G, "xác suất, yếu tố", 1),
        ("m", G, S, "kết quả dự đoán", 1),
        ("m", S, C, "{available: true}", 1),
        ("nhanh", "AI lỗi hoặc quá thời gian"),
        ("m", S, C, "{available: false}", 1),
        ("het",),
        ("m", C, FE, "200 kết quả", 1),
        ("het",),
        ("m", FE, U, "Hiện thẻ dự đoán", 1),
    ])


@so_do
def SD12_TaiTroQuaSePay_P1():
    U, FE, C, S, G, SP, DB = range(7)
    return TuanTu("SD12_TaiTroQuaSePay_P1", "SD12 – Thanh toán cam kết qua cổng SePay và xử lý IPN (phần 1/2)",
                  ["@Người ủng hộ", "Frontend\n(Next.js)", ":Donations /\nSepayIpn\nController", ":Donations\nService", ":Sepay\nGateway", "Cổng SePay\n(bên ngoài)", "CSDL\n(MySQL)"],
                  [90, 104, 126, 106, 90, 70], [
        ("m", U, FE, "Mở liên kết trong email"),
        ("m", FE, C, "POST /donations/:id/ sepay-checkout"),
        ("m", C, S, "createSepayCheckout()"),
        ("m", S, DB, "Kiểm tra: đúng chủ khoản, awaiting_payment, còn hạn 7 ngày"),
        ("m", S, G, "buildCheckout(mã chuyển khoản, số tiền)"),
        ("m", G, S, "form + chữ ký HMAC", 1),
        ("m", C, FE, "200 form thanh toán", 1),
        ("m", FE, SP, "Gửi form, chuyển tới trang thanh toán SePay"),
        ("m", SP, U, "Trang QR chuyển khoản", 1),
        ("m", U, SP, "Chuyển khoản qua ứng dụng ngân hàng"),
        ("m", SP, C, "POST /payments/sepay/ipn + X-Secret-Key"),
        ("m", C, S, "handleSepayIpn()"),
        ("m", S, G, "verifyIpnSecret()"),
    ])


@so_do
def SD12_TaiTroQuaSePay_P2():
    U, FE, C, S, G, SP, DB, NO = range(8)
    return TuanTu("SD12_TaiTroQuaSePay_P2", "SD12 – Thanh toán cam kết qua cổng SePay và xử lý IPN (phần 2/2)",
                  ["@Người ủng hộ", "Frontend\n(Next.js)", ":Donations /\nSepayIpn\nController", ":Donations\nService", ":Sepay\nGateway", "Cổng SePay\n(bên ngoài)", "CSDL\n(MySQL)", ":Notifica-\ntionsService"],
                  [70, 100, 116, 74, 84, 73, 71], [
        ("khung", "alt", "khóa sai hoặc chưa cấu hình SePay", (C, -32), (NO, 34)),
        ("m", S, DB, "audit donation.sepay.rejected"),
        ("m", C, SP, "401 Unauthorized", 1),
        ("nhanh", "khóa hợp lệ"),
        ("m", S, DB, "Tìm donation theo transfer_code"),
        ("khung", "alt", "ORDER_PAID, CAPTURED, đúng số tiền VND", (S, -32), (NO, 29)),
        ("m", S, DB, "UPDATE awaiting_payment → completed"),
        ("m", S, NO, "notify + email xác nhận (người ủng hộ, chủ dự án)"),
        ("nhanh", "không khớp đơn, sai số tiền hoặc chưa trả"),
        ("m", S, DB, "audit unmatched | amount-mismatch"),
        ("het",),
        ("m", C, SP, "200 {success: true}", 1),
        ("het",),
        ("khung", "opt", "IPN bị lỡ: người ủng hộ bấm kiểm tra lại", (FE, -30), (NO, 34)),
        ("m", FE, C, "POST …/sepay-sync"),
        ("m", C, S, "syncSepayDonation()"),
        ("m", S, G, "fetchOrder()"),
        ("m", G, SP, "API tra đơn"),
        ("m", SP, G, "trạng thái", 1),
        ("m", S, DB, "Đã thu, đúng số tiền: ghi nhận như IPN"),
        ("m", C, FE, "200 {applied}", 1),
        ("het",),
        ("m", FE, U, "Kết quả", 1),
    ])


# ---------------------------------------------------------------- use case tổng quát
@so_do
def UC00_TongQuat():
    v = Ve("UC00_TongQuat", "Sơ đồ use case tổng quát – Hệ thống Góp Mầm")
    x0, x1, y0, buoc, cach, e = 92, 567, 54.0, 20.4, 4.0, 18.4  # biên hai cột, bước dòng, khe giữa hai nhóm, chiều cao elip
    v.vung(84, 27, 491, 380, "<b>Hệ thống Góp Mầm</b>", "trang")

    def cot(nhom, trai):
        y = y0
        for k, (ten, uc) in enumerate(nhom):
            cx = 43 if trai else 616
            t = f"{'L' if trai else 'R'}{k}"
            n = ten.count("\n") + 1
            v.nguoi(t, cx, y - 11, 32)
            v.chu(cx, y - 13 - n * 13.2, "\n".join(f"<b>{d}</b>" for d in ten.split("\n")), "center")
            for j, c in enumerate(uc):
                w = rong(c) / 0.86 + 11
                v.hop(f"{t}u{j}", x0 if trai else x1 - w, y - e / 2, w, e, c, "xanh", "elip", dem=2)
                v.noi((cx + 9, y0k(y, j)) if trai else (cx - 9, y0k(y, j)), f"{t}u{j}:{'l' if trai else 'r'}", mui="none")
                y += buoc
            y += cach
        return y

    def y0k(y, j):
        return y - j * buoc

    cot([("Khách truy cập", ["Xem, tìm kiếm và lọc dự án", "Xem chi tiết, sổ cái, tiến độ và chứng từ", "Xem danh bạ, trang tổ chức thụ hưởng",
                             "Đăng ký, đăng nhập, khôi phục mật khẩu", "Gửi liên hệ hỗ trợ"]),
         ("Người ủng hộ", ["Nhận gợi ý dự án (AI)", "Cam kết ủng hộ (trả sau khi đạt mục tiêu)", "Thanh toán cam kết qua QR SePay",
                           "Xem lịch sử, biên nhận, hồ sơ hoàn tiền", "Quản lý, xóa tài khoản; tài khoản ngân hàng", "Bình luận, hỏi đáp, thích, theo dõi dự án", "Báo cáo vi phạm, xem thông báo"]),
         ("Người đại diện\ntổ chức", ["Đăng ký tổ chức, quản lý thành viên", "Mời cộng tác viên, đổi tài khoản nhận tiền"])], True)
    cot([("Chủ dự án", ["Xác minh người tạo; tạo, gửi duyệt dự án", "Phát hành hoặc hủy chiến dịch", "Quản lý mốc, cập nhật, chứng từ, FAQ",
                        "Quản lý mức quà và người nhận quà", "Xem số liệu, dự đoán khả năng thành công"]),
         ("Quản trị viên", ["Xét duyệt chiến dịch (có sàng lọc tự động)", "Tạm dừng, kết thúc, chọn dự án nổi bật", "Giải ngân cho chủ dự án (OTP)",
                            "Giám sát giao dịch, hoàn tiền, đối soát", "Quản lý người dùng, xác minh tổ chức", "Xử lý báo cáo, bình luận, hộp thư hỗ trợ",
                            "Cảnh báo rủi ro, cam kết ảo, an ninh mạng", "Cấu hình email, tự duyệt, lĩnh vực; sao lưu", "Dashboard, nhật ký kiểm toán, thống kê"]),
         ("«system»\nBộ lập lịch", ["Chốt chiến dịch hết hạn, tất toán cam kết", "Nhắc, hủy khoản quá hạn; tự mở hồ sơ hoàn", "Quét rủi ro, nhật ký mạng; nhắc mốc quá hạn"])], False)
    for a, b, n in (("L1", "L0", 1), ("L2", "L1", 2)):  # kế thừa: từ tên tác nhân dưới lên chân tác nhân trên
        v.noi((43, v.khoi[a][1] - 3 - n * 13.2), f"{b}:b", mui="tamgiac")
    v.hop("gc", 92, 356, 190, None, "Tài khoản chỉ có hai vai trò user và admin. Liên kết với hệ thống ngoài: xem các sơ đồ phân rã UC01–UC04.", "ghichu", "note", "left")
    return v


# ---------------------------------------------------------------- trạng thái
@so_do
def ST01_VongDoiChienDich():
    v = Ve("ST01_VongDoiChienDich", "ST01 – Vòng đời trạng thái chiến dịch")

    def tt(i, cx, cy, w, chu, mau="xanh"):
        v.hop(i, cx - w / 2, cy - 16, w, 32, f"<b>{i}</b>\n{chu}", mau, "tt", dem=2)
    v.cham("bd", 12, 155)
    tt("draft", 58, 155, 60, "(bản nháp)")
    tt("pending", 190, 155, 66, "(chờ duyệt)")
    tt("needs_info", 190, 68, 78, "(cần bổ sung)")
    tt("rejected", 190, 252, 66, "(bị từ chối)")
    tt("approved", 328, 155, 66, "(đã duyệt)")
    tt("active", 478, 155, 96, "(đang gây quỹ)")
    tt("paused", 505, 252, 64, "(tạm dừng)")
    tt("success", 478, 68, 80, "(đạt mục tiêu)", "luc")
    tt("failed", 607, 155, 64, "(không đạt)", "do")
    tt("ended", 598, 68, 50, "(đã đóng)")
    tt("cancelled", 394, 344, 148, "(đã hủy hoặc bị đình chỉ)", "do")
    v.cham("kt1", 640, 68, True)
    v.cham("kt2", 394, 393, True)
    v.noi("bd:r", "draft:l")
    v.noi("draft:r", "pending:l", nhan=(122, 126, "gửi duyệt\n[đủ hồ sơ]", "center"))
    v.noi("pending:t.27", "needs_info:b.32", nhan=(171, 97, "yêu cầu bổ sung\n(admin, lý do)", "right"))
    v.noi("needs_info:b.68", "pending:t.7", nhan=(208, 105, "gửi duyệt lại"))
    v.noi("pending:b.27", "rejected:t.27", nhan=(171, 182, "từ chối\n(admin, lý do,\nmã quy tắc)", "right"))
    v.noi("rejected:t.7", "pending:b.7", nhan=(208, 197, "sửa và gửi lại"))
    v.noi("pending:r", "approved:l", nhan=(259, 126, "phê duyệt\n(admin)", "center"))
    v.chu(259, 158, "hoặc tự duyệt\n[rủi ro thấp]", "center")
    v.noi("approved:t", "needs_info:r", [(None, 68)], nhan=(279, 53, "thu hồi duyệt (admin)", "center"))
    v.noi("approved:b.3", "rejected:r", [(None, 252)], nhan=(269, 254, "thu hồi duyệt\n(mã quy tắc)", "center"))
    v.noi("approved:b.72", "cancelled:t.152", nhan=(339, 293, "chủ dự án hủy\n(có lý do)", "right"))
    v.noi("pending:l.8", "cancelled:l", [(92, None), (92, None)], nhan=(206, 329, "chủ dự án hủy (có lý do)", "center"))
    v.noi("approved:r", "active:l", nhan=(394, 126, "chủ dự án\nphát hành", "center"))
    v.chu(394, 158, "[7–60 ngày]", "center")
    v.noi("active:t", "success:b", nhan=(474, 98, "hết hạn\n[đạt mục tiêu]", "right"))
    v.noi("active:b.594", "paused:t.22", nhan=(484.5, 190, "tạm dừng\n(admin)", "right"))
    v.noi("paused:t.735", "active:b.94", nhan=(523, 196, "tiếp tục"))
    v.noi("active:b.05", "cancelled:t.77", nhan=(431, 270, "hủy (chủ dự án),\nđình chỉ (admin)", "right"))
    v.noi("paused:b", "cancelled:r.25", [(None, None)], nhan=(509, 296, "đình chỉ\n(admin)"))
    v.noi("active:r", "failed:l", nhan=(555, 140.5, "hết hạn", "center"))
    v.chu(552, 158, "[không\nđạt]", "center")
    v.noi("active:r.2", "ended:l.8", [(531, None), (531, None)], nhan=(533.5, 91, "kết thúc\nsớm\n(admin)"))
    v.noi("success:r.3", "ended:l.3", nhan=(545, 34.5, "đóng\n(admin)", "center"))
    v.noi("failed:t.64", "ended:b.86", nhan=(613.5, 97, "đóng\n(admin)", "right"))
    v.noi("ended:r", "kt1:l")
    v.noi("success:t", "cancelled:r.75", [(None, 31), (652, 31), (652, None)], nhan=(578, 354, "đình chỉ (admin) [chưa giải ngân]", "center"))
    v.noi("cancelled:b", "kt2:t")
    v.hop("gc1", 6, 200, 80, None, "Mọi bước chuyển là UPDATE có điều kiện theo trạng thái cũ và ghi vào audit_logs.", "ghichu", "note", "left")
    v.hop("gc2", 548, 215, 99, None, "Chủ dự án không tự hủy khi tạm dừng, khi có khoản đã hoặc chờ trả, hoặc còn dưới 3 ngày mà đạt từ 80%.", "ghichu", "note", "left")
    return v


@so_do
def ST02_TrangThaiGiaoDich():
    v = Ve("ST02_TrangThaiGiaoDich", "ST02 – Trạng thái khoản cam kết và giao dịch ủng hộ")

    def tt(i, cx, cy, w, chu, mau="xanh"):
        v.hop(i, cx - w / 2, cy - 23, w, 46, f"<b>{i}</b>\n{chu}", mau, "tt", dem=3)
    y = 172
    v.cham("bd", 13, y)
    tt("pending", 62, y, 60, "(khởi tạo)")
    tt("pledged", 205, y, 84, "(đã cam kết, chưa thu tiền)")
    tt("awaiting_payment", 364, y, 100, "(chờ thanh toán tối đa 7 ngày)")
    tt("completed", 531, y, 70, "(đã thu tiền)", "luc")
    v.cham("kt", 645, y, True)
    tt("cancelled", 205, 53, 84, "(người ủng hộ rút cam kết)", "do")
    tt("released", 205, 298, 84, "(giải phóng, không thu)", "do")
    tt("expired", 364, 298, 100, "(quá hạn, bỏ cam kết)", "do")
    tt("refunded", 531, 298, 76, "(đã hoàn tiền)", "do")
    v.noi("bd:r", "pending:l")
    v.noi("pending:r", "pledged:l", nhan=(126, y - 30, "POST\n/donations", "center"))
    v.chu(126, y + 3, "[hợp lệ,\nSePay]", "center")
    v.noi("pledged:t", "cancelled:b", nhan=(210, 98, "rút cam kết [còn gây quỹ hoặc tạm dừng,\nngoài khóa 24 giờ cuối]"))
    v.noi("pledged:r", "awaiting_payment:l", nhan=(279, y - 30, "chiến dịch\nsuccess", "center"))
    v.chu(279, y + 3, "mời thanh\ntoán", "center")
    v.noi("awaiting_payment:r", "completed:l", nhan=(453, y - 30, "IPN hoặc\nsepay-sync", "center"))
    v.chu(453, y + 3, "[đúng mã, đúng\nsố tiền]", "center")
    v.noi("completed:r", "kt:l", nhan=(601, y - 16.5, "đã giải ngân", "center"))
    v.chu(601, y + 3, "(không hoàn\nđược nữa)", "center")
    v.noi("pledged:b", "released:t", nhan=(210, 222, "chiến dịch failed\nhoặc cancelled\n(tác vụ tất toán)"))
    v.noi("awaiting_payment:b", "expired:t", nhan=(369, 222, "quá 7 ngày\n(nhắc khi còn\n2 ngày)"))
    v.noi("completed:b", "refunded:t", nhan=(536, 222, "admin duyệt hoàn\n[OTP, chưa\ngiải ngân]"))
    v.noi("pending:b", "expired:b", [(None, 340), (364, 340)], nhan=(150, 325.5, "kẹt quá 30 phút", "right"))
    v.hop("gc1", 6, 353, 340, None, "Tính vào tiến độ: pledged, awaiting_payment, completed. Ra khỏi tiến độ: released, expired, cancelled, refunded (trừ số tiền, số người ủng hộ, trả suất quà). Khoản mới chỉ đi qua SePay.", "ghichu", "note", "left")
    v.hop("gc2", 354, 353, 297, None, "Hồ sơ hoàn chỉ mở khi chiến dịch bị dừng sau khi đã thu tiền mà chưa giải ngân. Chiến dịch bị đình chỉ: khoản awaiting_payment chuyển sang cancelled.", "ghichu", "note", "left")
    return v


# ---------------------------------------------------------------- kiến trúc
@so_do
def KT01_KienTrucTongThe():
    v = Ve("KT01_KienTrucTongThe", "KT01 – Kiến trúc tổng thể hệ thống Góp Mầm")
    v.nguoi("nd", 34, 140, 34)
    v.chu(34, 176, "<b>Người dùng</b>\n(trình duyệt)", "center")
    v.nguoi("qt", 34, 268, 34)
    v.chu(34, 304, "<b>Quản trị</b>\n<b>viên</b>", "center")
    v.hop("lb", 88, 130, 92, 78, "<b>Nginx</b> (Docker) <b>ALB</b> (AWS)\nReverse proxy, HTTPS", "luc")
    v.vung(228, 28, 204, 377, "<b>Tầng ứng dụng</b>")
    v.hop("fe", 236, 46, 188, 48, "<b>Frontend</b>\nNext.js 16 · React 19 · TypeScript\nSSR, SEO, responsive; cổng 3000")
    v.hop("be", 236, 130, 188, 128, "<b>Backend API</b>\nNestJS 12 · TypeORM\nREST /api/v1; JWT, phân quyền, OTP\ncam kết, thanh toán SePay,\nhoàn tiền, giải ngân\nsàng lọc hồ sơ, kiểm toán\ntác vụ định kỳ (khóa scheduler_locks)\ncổng 4000")
    v.hop("ai", 236, 308, 188, 90, "<b>AI Service</b>\nFastAPI · scikit-learn · Python 3.12\ngợi ý dự án, dự đoán thành công,\nđiểm gian lận\ncổng 8000, chỉ gọi nội bộ (X-AI-Key)")
    v.vung(526, 28, 125, 226, "<b>Dịch vụ bên ngoài</b>")
    v.hop("sp", 532, 46, 113, 58, "<b>Cổng SePay</b>\nQR chuyển khoản, IPN, API tra cứu đơn", "xam")
    v.hop("em", 532, 110, 113, 32, "<b>Dịch vụ email</b>\n(SMTP)", "xam")
    v.hop("gg", 532, 148, 113, 46, "<b>Google, Gemini</b>\nđăng nhập Google, trợ lý hỏi đáp", "xam")
    v.hop("s3", 532, 200, 113, 46, "<b>Lưu trữ tệp</b>\nổ đĩa cục bộ hoặc Amazon S3", "xam")
    v.vung(526, 262, 125, 143, "<b>Tầng dữ liệu</b>")
    v.hop("my", 538, 280, 101, 64, "<b>MySQL 8.4</b>\n40 bảng nghiệp vụ\n(Amazon RDS)", "vang", "tru")
    v.hop("rd", 538, 350, 101, 50, "<b>Redis 7</b>\ngiới hạn tần suất", "vang", "tru")
    v.noi((44, 160), "lb:l.385", nhan=(65, 145, "HTTPS", "center"))
    v.noi((44, 288), "lb:b", [(134, 288)], nhan=(88, 273, "HTTPS", "center"))
    v.noi("lb:t", "fe:l", [(None, None)], nhan=(180, 55, "trang web", "center"))
    v.noi("lb:r", "be:l.305", nhan=(203, 154, "/api/v1/*", "center"))
    v.noi("fe:b", "be:t", nhan=(334, 105, "SSR gọi API"))
    v.noi("be:b", "ai:t", nhan=(334, 270, "REST nội bộ,\ndữ liệu tối thiểu"))
    v.noi("be:r.1", "sp:l.7", [(438, None), (438, None)], nhan=(481, 73, "tạo, tra cứu đơn", "center"))
    v.noi("sp:l.92", "be:r.2", [(446, None), (446, None)], net=True, nhan=(486, 101, "IPN thanh toán", "center"))
    v.noi("be:r.32", "em:l.7", [(454, None), (454, None)], nhan=(490, 118, "gửi email", "center"))
    v.noi("be:r.45", "gg:l.85", nhan=(478, 172, "gọi API", "center"))
    v.noi("be:r.8", "s3:l.72", nhan=(478, 217, "lưu ảnh, video", "center"))
    v.noi("be:r.88", "my:l", [(452, None), (452, None)], nhan=(490, 297, "TypeORM", "center"))
    v.noi("be:r.96", "rd:l", [(440, None), (440, None)], nhan=(485, 360, "ioredis", "center"))
    return v


@so_do
def KT02_PhanLopBackend():
    v = Ve("KT02_PhanLopBackend", "KT02 – Kiến trúc phân lớp của backend (NestJS)")
    v.hop("c", 6, 28, 420, 58, "<b>Lớp giao tiếp (Controller)</b>\nREST /api/v1~· DTO + ValidationPipe~· Guard: JwtAuthGuard, OptionalJwtAuthGuard, RolesGuard, RateLimitGuard, StepUpGuard (OTP)~· ẩn mật khẩu, thông tin cá nhân khi trả về~· SepayIpnController (X-Secret-Key)", "luc", "", "left", 6)
    v.hop("s", 6, 102, 420, 98, "<b>Lớp nghiệp vụ (Service)</b>\nQuy tắc nghiệp vụ, ma trận chuyển trạng thái, quyền sở hữu, giao dịch CSDL, cập nhật có điều kiện (idempotent)~· AuditService~· NotificationsService\n<b>Tác vụ định kỳ</b> (@Cron + @ExclusiveJob, khóa ở scheduler_locks): chốt chiến dịch, tất toán, quét an ninh mạng (2 phút); hết hạn đơn, quét dồn dập (10 phút); nhắc sắp kết thúc, mốc trễ (1 giờ); quét rủi ro (6 giờ); dọn thông báo cũ (hằng ngày)", "xanh", "", "left", 6)
    v.hop("r", 6, 216, 420, 45, "<b>Lớp truy cập dữ liệu (Repository)</b>\nTypeORM Repository<Entity>~· truy vấn tham số hóa~· migration có thứ tự và hoàn tác, không dùng synchronize".replace("<Entity>", "‹Entity›"), "vang", "", "left", 6)
    v.hop("my", 60, 281, 110, 42, "<b>MySQL 8.4</b>", "vang", "tru")
    v.hop("rd", 262, 281, 110, 42, "<b>Redis 7</b>\ngiới hạn tần suất", "vang", "tru")
    v.hop("t", 446, 28, 205, 295, "<b>Lớp tích hợp (integrations/)</b>\n<i>«interface» và lớp hiện thực</i>\n<b>PaymentGateway:</b> SepayGateway (QR, IPN, tra cứu đơn), DemoWalletGateway (dữ liệu cũ)\n<b>AiGateway:</b> HttpAiGateway\n<b>EmailGateway:</b> PolicyEmailGateway → SmtpEmailGateway hoặc LogEmailGateway\n<b>StorageGateway:</b> LocalStorageGateway hoặc S3StorageGateway\n<b>GoogleIdentityGateway:</b> GoogleOAuthIdentityGateway\n<b>NetworkTelemetryGateway:</b> AwsNetworkTelemetryGateway (WAF) hoặc LocalNetworkTelemetryGateway\n<b>ChatbotService:</b> Gemini API\nTiêm phụ thuộc qua token: đổi nhà cung cấp không ảnh hưởng nghiệp vụ, luôn có bản dự phòng.", "xam", "", "left", 6)
    v.noi("c:b", "s:t")
    v.noi("s:b", "r:t")
    v.noi("s:r", "t:l.417")
    v.noi("r:b.26", "my:t")
    v.noi("r:b.74", "rd:t", nhan=(321, 264, "ioredis"))
    v.hop("m", 6, 333, 645, 72, "<b>Module (src/modules):</b> auth~· users~· campaigns~· campaign-faqs~· categories~· donations~· payments (IPN, đối soát)~· rewards~· finance (hoàn tiền, giải ngân)~· progress~· posts~· comments~· follows~· organizations~· media~· moderation~· notifications~· support (liên hệ, cấu hình)~· admin (rủi ro, sao lưu, thống kê)~· ai~· network-security~· health\n<b>Dùng chung (src/common):</b> audit~· redis~· rate-limit~· scheduler", "vungnet", "", "left", 6)
    return v


@so_do
def KT03_TrienKhai():
    v = Ve("KT03_TrienKhai", "KT03 – Mô hình triển khai (staging Docker Compose và production AWS)")
    v.vung(5, 28, 248, 377, "<b>Staging – Docker Compose</b> (kiểm thử trước khi phát hành)")
    v.vung(11, 60, 154, 160, "<i>Vùng biên (edge)</i>", "vungnet")
    v.vung(169, 132, 79, 88, "<i>Vùng ứng</i>\n<i>dụng (app)</i>", "vungnet")
    v.hop("ng", 45, 78, 112, 46, "<b>nginx</b> :8080\ncổng duy nhất\nmở ra ngoài", "luc")
    v.hop("fe", 16, 166, 66, 46, "<b>frontend</b>\nNext.js\n:3000")
    v.hop("be", 92, 166, 68, 46, "<b>backend</b>\nNestJS\n:4000")
    v.hop("ai", 175, 166, 67, 46, "<b>ai-service</b>\nFastAPI\n:8000")
    v.vung(83, 246, 165, 92)
    v.chu(165, 319, "<i>Vùng dữ liệu, không ra Internet</i>", "center", nen=False)
    v.hop("my", 90, 256, 70, 56, "<b>mysql</b>\n8.4", "vang", "tru")
    v.hop("rd", 172, 256, 70, 56, "<b>redis</b>\n7", "vang", "tru")
    v.hop("pa", 11, 362, 150, 32, "<b>phpmyadmin</b>\nvùng quản trị, chỉ 127.0.0.1", "xam")
    v.noi("ng:b.12", "fe:t.64", nhan=(55, 137, "/", "right"))
    v.noi("ng:b.7", "be:t.46", nhan=(127, 137, "/api/"))
    v.noi("be:r", "ai:l")
    v.noi("be:b.5", "my:t.51")
    v.noi("be:b.8", "rd:t", [(None, 232), (207, 232)])
    v.noi("pa:t.25", "my:l", [(None, None)], net=True)
    v.hop("cf", 329, 28, 190, 32, "<b>Cloudflare</b>\nDNS, TLS 1.2 trở lên, chống DDoS", "do")
    v.vung(259, 84, 393, 321, "<b>Production – AWS, VPC</b>\n<b>trên 2 vùng sẵn sàng</b>")
    v.vung(265, 114, 381, 60, "<b>Tầng</b>\n<b>công khai</b>", "vung")
    v.hop("lb", 329, 119, 190, 49, "<b>AWS WAF + Load Balancer</b>\nHTTPS (ACM); /api/v1/* → backend\n/* → frontend", "luc")
    v.hop("nat", 552, 124, 86, 38, "<b>NAT Gateway</b>\nchỉ chiều ra", "luc")
    v.vung(265, 190, 381, 108, "<b>Tầng ứng dụng: ECS Fargate,</b>\n<b>không có IP công khai</b>", "vung", "right")
    v.hop("f2", 271, 229, 72, 46, "<b>frontend</b>\n2–4 task")
    v.hop("b2", 363, 229, 86, 46, "<b>backend</b>\n2–4 task\ntác vụ định kỳ")
    v.hop("a2", 469, 229, 72, 46, "<b>ai-service</b>\n1 task")
    v.hop("r2", 566, 229, 72, 46, "<b>redis</b>\n1 task")
    v.chu(640, 280, "<i>frontend, backend tự co giãn theo tải</i>", "right")
    v.vung(265, 312, 188, 88, "<b>Tầng dữ</b>\n<b>liệu: không</b>\n<b>có tuyến ra</b>\n<b>Internet</b>", "vung")
    v.hop("rds", 342, 322, 104, 70, "<b>Amazon RDS</b>\nMySQL 8.4, TLS\ndb.t4g.micro", "vang", "tru")
    v.hop("s3", 466, 336, 76, 60, "<b>Amazon S3</b>\nảnh, video,\nchứng từ", "vang", "tru")
    v.hop("ecr", 550, 306, 96, 32, "<b>Amazon ECR</b>\nimage dịch vụ", "xam")
    v.hop("cw", 550, 344, 96, 52, "<b>CloudWatch</b>\nchỉ số, nhật ký,\ncảnh báo", "xam")
    v.noi("cf:b", "lb:t", nhan=(428, 65, "chỉ nhận dải IP của Cloudflare"))
    v.noi("lb:b.1", "f2:t", [(None, 182), (307, 182)])
    v.noi("lb:b.42", "b2:t")
    v.noi("f2:r", "b2:l")
    v.noi("b2:r", "a2:l")
    v.noi("b2:t.88", "r2:t", [(None, 222), (602, 222)])
    v.noi((595, 190), "nat:b")
    v.noi("b2:b.35", "rds:t")
    v.noi("b2:b.8", "s3:t", [(None, 305), (504, 305)], nhan=(501, 307, "S3\nendpoint", "right"))
    return v


@so_do
def KT04_PhanVungMang():
    v = Ve("KT04_PhanVungMang", "KT04 – Phân vùng mạng và các lớp bảo vệ trên AWS")
    v.hop("cf", 8, 100, 98, 62, "<b>Cloudflare</b>\nTLS 1.2 trở lên\nchống DDoS", "do")
    v.hop("it", 8, 210, 98, 46, "<b>Internet</b>\nngười dùng,\nSePay", "xam")
    v.vung(122, 28, 432, 377, "<b>VPC 10.0.0.0/16, mỗi tầng có một subnet ở mỗi vùng sẵn sàng</b>")
    v.vung(130, 48, 122, 349, "<b>Tầng công khai</b>\n<b>10.0.101.0/24</b>\n<b>10.0.102.0/24</b>", "vung")
    v.hop("lb", 136, 98, 110, 96, "<b>AWS WAF + ALB</b>\ngiới hạn tần suất\nlọc SQLi, XSS\nchặn IP có thời hạn\n<i>alb-sg</i>", "luc")
    v.hop("nat", 136, 318, 110, 46, "<b>NAT Gateway</b>\nchỉ cho chiều ra", "luc")
    v.vung(296, 48, 250, 190, "<b>Tầng ứng dụng, không có IP công khai</b>\n<b>10.0.11.0/24, 10.0.12.0/24</b>", "vung")
    v.hop("fe", 302, 84, 98, 46, "<b>Frontend</b> :3000\n<i>frontend-sg</i>")
    v.hop("be", 302, 176, 98, 46, "<b>Backend</b> :4000\n<i>backend-sg</i>")
    v.hop("ai", 442, 84, 98, 46, "<b>Dịch vụ AI</b> :8000\n<i>ai-sg</i>")
    v.hop("rd", 442, 176, 98, 46, "<b>Redis</b> :6379\n<i>redis-sg</i>", "vang")
    v.vung(336, 262, 210, 135, "<b>Tầng dữ liệu, không có tuyến</b>\n<b>ra Internet: 10.0.1.0/24, 10.0.2.0/24</b>", "vung")
    v.hop("my", 424, 304, 110, 78, "<b>MySQL</b> :3306\n<i>rds-sg</i>\nnetwork ACL", "vang", "tru")
    v.hop("cw", 570, 176, 80, 72, "<b>CloudWatch</b>\nnhật ký WAF,\nVPC Flow\nLogs", "xam")
    v.noi("it:t", "cf:b")
    v.noi("cf:r", "lb:l.34")
    v.noi("lb:r.1", "fe:l", nhan=(274, 90, "/*", "center"))
    v.noi("lb:r.9", "be:l.18", nhan=(274, 168, "/api/v1/*", "center"))
    v.noi("fe:b", "be:t")
    v.noi("be:r.25", "ai:l", [(420, None), (420, None)])
    v.noi("be:r.7", "rd:l.7")
    v.noi("be:b.1", "nat:r", [(None, None)])
    v.noi("be:b.27", "my:l", [(None, None)])
    v.noi("nat:l", "it:b", [(57, None)], nhan=(61, 278, "SePay,\nemail,\nGemini"))
    v.noi((554, 212), "cw:l", net=True)
    return v


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    ra, chon = sys.argv[1], sys.argv[2:]
    os.makedirs(ra, exist_ok=True)
    for tep, f in SD.items():
        if chon and not any(tep.startswith(c) for c in chon):
            continue
        s = f()
        s.kiem()
        s.xuat(ra)
        print(tep, f"khe {s.khe:.1f} pt" if hasattr(s, "khe") else "", "đường cắt nhau: " + "; ".join(getattr(s, "cheo", [])) if not hasattr(s, "khe") and getattr(s, "cheo", 0) else "",
              "OK" if not s.loi else "\n   " + "\n   ".join(dict.fromkeys(s.loi)))
