"""Cập nhật các sơ đồ draw.io gốc theo hệ thống ngày 13/12/2026.

Nội dung: xác minh người tạo (bỏ vai trò chủ dự án riêng), trình tạo 8 bước, đình chỉ và thu hồi duyệt,
thu hồi tổ chức, khóa tài khoản nhận tiền khi dự án kết thúc, khoản trả muộn sau giải ngân, bỏ Stripe.
Chạy một lần; mỗi chuỗi cũ phải xuất hiện đúng một lần (chạy lại sẽ báo đã cập nhật).

    python cap_nhat_so_do_1312.py
"""
import html
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
UML = os.path.join(ROOT, "03_SoDoUML")
TK = os.path.join(ROOT, "02_TaiLieuThietKe")


def esc(text: str) -> str:
    """Chuỗi nhãn draw.io (thẻ <br> viết sẵn) -> dạng thoát trong thuộc tính value."""
    return html.escape(text, quote=True).replace("&#x27;", "'")


def patch(path: str, pairs: list[tuple[str, str]], raw: bool = False, add: str = "") -> None:
    s = open(path, encoding="utf-8", newline="").read()
    if add and add.split('"')[1] in s:
        print("đã cập nhật:", os.path.basename(path))
        return
    o0, n0 = (pairs[0] if raw else (esc(pairs[0][0]), esc(pairs[0][1])))
    if n0 in s:
        print("đã cập nhật:", os.path.basename(path))
        return
    for old, new in pairs:
        o, n = (old, new) if raw else (esc(old), esc(new))
        cnt = s.count(o)
        if cnt != 1:
            sys.exit(f"{os.path.basename(path)}: '{old[:60]}' xuất hiện {cnt} lần")
        s = s.replace(o, n)
    if add:
        s = s.replace("</root>", add + "</root>", 1)
    open(path, "w", encoding="utf-8", newline="").write(s)
    print("ok:", os.path.basename(path))


EDGE = ('fontFamily=Times New Roman;fontSize=13;html=1;edgeStyle=orthogonalEdgeStyle;rounded=0;'
        'endArrow=open;endSize=10;labelBackgroundColor=#ffffff;')


def edge(cid, label, src, dst, exit_, entry, points):
    pts = "".join(f'<mxPoint x="{x}" y="{y}"/>' for x, y in points)
    return (f'<mxCell id="{cid}" value="{esc(label)}" style="{EDGE}exitX={exit_[0]};exitY={exit_[1]};exitDx=0;exitDy=0;'
            f'entryX={entry[0]};entryY={entry[1]};entryDx=0;entryDy=0;" edge="1" parent="1" source="{src}" target="{dst}">'
            f'<mxGeometry relative="1" as="geometry"><Array as="points">{pts}</Array></mxGeometry></mxCell>')


# ST01 – vòng đời chiến dịch: thu hồi duyệt, đình chỉ từ active / paused / success
st01 = os.path.join(UML, "05_StateDiagram", "ST01_VongDoiChienDich.drawio")
patch(st01, [
    ("cancelled<br>(chủ dự án hủy)", "cancelled<br>(đã hủy / bị đình chỉ)"),
    ("từ chối<br>(admin, có lý do)", "từ chối<br>(admin, lý do, mã quy tắc)"),
    ("Hủy khi active chỉ được phép nếu chưa có khoản completed / awaiting_payment / charge_failed và không rơi vào "
     "[còn ≤ 3 ngày ∧ đạt ≥ 80%]. Không hủy được khi paused.<br>Lưu cancelled_from, cancelled_at, lý do; "
     "đếm số lần tự hủy trong 180 ngày.",
     "Chủ dự án chỉ hủy được khi chưa có khoản completed / awaiting_payment / charge_failed và không rơi vào "
     "[còn ≤ 3 ngày ∧ đạt ≥ 80%]; không tự hủy khi paused.<br>Admin đình chỉ (cancelled_by = admin, mã quy tắc) "
     "từ active, paused hoặc success chưa giải ngân: cam kết được giải phóng, khoản đã thu mở hồ sơ hoàn.<br>"
     "Tiếp tục sau tạm dừng cộng số ngày đã dừng vào hạn kết thúc."),
], add=edge("c40", "thu hồi duyệt (admin)", "c8", "c5", (0.5, 0), (1, 0.5), [(865, 135)])
    + edge("c41", "thu hồi duyệt<br>(admin, mã quy tắc)", "c8", "c7", (0.25, 1), (1, 0.5), [(822, 485)])
    + edge("c42", "đình chỉ (admin)", "c9", "c14", (1, 0.5), (1, 0.2), [(1268, 135), (1268, 650)])
    + edge("c43", "đình chỉ (admin)<br>[chưa giải ngân]", "c11", "c14", (1, 0.75), (1, 0.8), [(1585, 212), (1585, 680)]))
s = open(st01, encoding="utf-8").read()
s = s.replace('value="" style="fontFamily=Times New Roman;fontSize=13;html=1;edgeStyle=orthogonalEdgeStyle;rounded=0;'
              'endArrow=open;endSize=10;labelBackgroundColor=#ffffff;exitX=0.5;exitY=1;exitDx=0;exitDy=0;entryX=1;'
              'entryY=0.5;entryDx=0;entryDy=0;" edge="1" parent="1" source="c10" target="c14"',
              'value="' + esc("hủy (chủ dự án)<br>/ đình chỉ (admin)") + '" style="fontFamily=Times New Roman;fontSize=13;'
              'html=1;edgeStyle=orthogonalEdgeStyle;rounded=0;endArrow=open;endSize=10;labelBackgroundColor=#ffffff;exitX=0.5;'
              'exitY=1;exitDx=0;exitDy=0;entryX=1;entryY=0.5;entryDx=0;entryDy=0;" edge="1" parent="1" source="c10" target="c14"')
# ghi chú bên phải xuống dưới để không đè đường đình chỉ của success
s = s.replace('<mxGeometry x="1200" y="560" width="420" height="110" as="geometry"/>',
              '<mxGeometry x="1120" y="720" width="560" height="110" as="geometry"/>')
open(st01, "w", encoding="utf-8").write(s)

# ST02 – trạng thái cam kết
patch(os.path.join(UML, "05_StateDiagram", "ST02_TrangThaiGiaoDich.drawio"), [
    ("rút cam kết<br>[chiến dịch active]", "rút cam kết [chiến dịch active / paused,<br>ngoài khóa 24 giờ cuối]"),
    ("failed, charge_failed và ví demo / Stripe chỉ còn ở dữ liệu cũ", "failed, charge_failed và ví demo chỉ còn ở dữ liệu cũ"),
    ("Yêu cầu hoàn tiền: trong 7 ngày, hoặc bất kỳ lúc nào nếu chiến dịch failed / cancelled. "
     "Khoản SePay được admin chuyển khoản hoàn thủ công.",
     "Hồ sơ hoàn chỉ mở khi chiến dịch bị dừng sau khi đã thu tiền mà chưa giải ngân; admin chuyển khoản trả lại "
     "và ghi mã giao dịch thật.<br>Chiến dịch bị đình chỉ: job tất toán hủy khoản awaiting_payment (cancelled)."),
])

# Use case
patch(os.path.join(UML, "01_UseCaseDiagram", "UC00_TongQuat.drawio"), [
    ("Tạo chiến dịch 9 bước, khai báo TK nhận tiền, gửi xét duyệt",
     "Tạo chiến dịch 8 bước, xác minh người tạo, gửi xét duyệt"),
])
patch(os.path.join(UML, "01_UseCaseDiagram", "UC02_ChuDuAn.drawio"), [
    ("Tạo chiến dịch (biểu mẫu 9 bước)", "Tạo chiến dịch (biểu mẫu 8 bước)"),
    ("Kiểm tra hồ sơ và tài khoản nhận tiền", "Kiểm tra hồ sơ, tài khoản nhận tiền, xác minh người tạo"),
    ("Khai báo / đổi tài khoản nhận tiền", "Khai báo / đổi tài khoản nhận tiền (khóa khi dự án kết thúc)"),
])
patch(os.path.join(UML, "01_UseCaseDiagram", "UC03_QuanTriVien.drawio"), [
    ("Tạm dừng, tiếp tục, kết thúc chiến dịch", "Tạm dừng, tiếp tục, kết thúc, đình chỉ chiến dịch"),
    ("Từ chối / yêu cầu bổ sung kèm lý do", "Từ chối, yêu cầu bổ sung, thu hồi duyệt kèm lý do, mã quy tắc"),
    ("Khóa / mở khóa, đổi vai trò", "Khóa (tạm dừng dự án của người đó) / mở khóa, đổi vai trò"),
    ("Xác minh tổ chức thụ hưởng", "Xác minh, tạm ngưng, thu hồi tổ chức thụ hưởng"),
    ("Quét cảnh báo rủi ro (6 giờ)", "Quét cảnh báo rủi ro (6 giờ; cam kết dồn dập 10 phút)"),
])
patch(os.path.join(UML, "01_UseCaseDiagram", "UC04_ToChucThuHuong.drawio"), [
    ("Tạm ngưng / khôi phục tổ chức", "Tạm ngưng, khôi phục, thu hồi tổ chức; đổi người đại diện"),
    ("Cập nhật hồ sơ, bổ sung theo yêu cầu", "Cập nhật hồ sơ, bổ sung theo yêu cầu, xin đổi tài khoản ngân hàng"),
])

# Hoạt động
patch(os.path.join(UML, "02_ActivityDiagram", "AD03_TaoVaGuiDuyetChienDich.drawio"), [
    ("<b>AD03 – Tạo chiến dịch (9 bước) và gửi xét duyệt</b>", "<b>AD03 – Tạo chiến dịch (8 bước) và gửi xét duyệt</b>"),
    ("Bước 1: chọn gây quỹ cho dự án của mình hoặc cho một tổ chức đã xác minh",
     "Bước 1: lĩnh vực, địa điểm; gây quỹ cho dự án của mình hoặc cho một tổ chức đã xác minh"),
    ("Bước 2: tên, lĩnh vực, mục tiêu, ngày kết thúc (7–60 ngày tính từ hôm nay), địa điểm",
     "Bước 2–4: tên, mô tả ngắn, câu chuyện; mục tiêu và thời hạn gây quỹ (7–60 ngày)"),
    ("Bước 3: ảnh đại diện, video giới thiệu (tùy chọn)", "Bước 2: ảnh đại diện, video giới thiệu (tùy chọn)"),
    ("Bước 4–5: câu chuyện (trình soạn thảo định dạng); minh bạch ngân sách và rủi ro (bắt buộc)",
     "Bước 5: kế hoạch sử dụng vốn: dự toán và các mốc kiểm chứng được (bắt buộc)"),
    ("Bước 6–7: kế hoạch theo mốc; quà tri ân (tùy chọn, hạn chọn quà trong thời gian gây quỹ)",
     "Bước 6: quà tri ân (tùy chọn, hạn chọn quà trong thời gian gây quỹ)"),
    ("Bước 8: tài khoản ngân hàng nhận tiền", "Bước 7: tài khoản ngân hàng nhận tiền"),
    ("Bước 9: xem trước trang dự án, kiểm tra hồ sơ và bấm Gửi duyệt",
     "Bước 8: xem trước trang dự án, xác minh người tạo (một lần) và bấm Gửi duyệt"),
    ("Đủ thông tin, trạng thái draft / rejected / needs_info, đã có tài khoản nhận tiền?",
     "Đủ thông tin, trạng thái draft / rejected / needs_info, có tài khoản nhận tiền, người tạo đã xác minh?"),
])
patch(os.path.join(UML, "02_ActivityDiagram", "AD04_XetDuyetChienDich.drawio"), [
    ("Nhập lý do (bắt buộc; có lý do gợi ý từ sàng lọc)",
     "Nhập lý do ≥ 10 ký tự; từ chối cần mã quy tắc (có gợi ý từ sàng lọc)"),
    ("Đúng ma trận: pending → approved / rejected / needs_info?",
     "Đúng ma trận, người tạo không bị khóa: pending → approved / rejected / needs_info?"),
    ("Là chủ dự án, trạng thái approved, thời hạn hợp lệ?",
     "Là chủ dự án (dự án tổ chức: người đại diện), approved, thời hạn hợp lệ?"),
])
patch(os.path.join(UML, "02_ActivityDiagram", "AD13_XacMinhToChucVaGayQuyChoToChuc.drawio"), [
    ("Tổ chức verified: hiện trang công khai /to-chuc/[slug], khóa thông tin pháp lý",
     "Tổ chức verified: hiện trang công khai /to-chuc/[slug], khóa thông tin pháp lý; về sau có thể bị tạm ngưng "
     "(tạm dừng dự án) hoặc thu hồi (đình chỉ dự án)"),
])
patch(os.path.join(UML, "02_ActivityDiagram", "AD14_GiaiNganChoChuDuAn.drawio"), [
    ("Khai báo tài khoản nhận tiền ở bước 8 khi tạo chiến dịch (đổi được trước khi giải ngân, cần OTP)",
     "Khai báo tài khoản nhận tiền ở bước 7 khi tạo chiến dịch (đổi được khi dự án chưa kết thúc, cần OTP)"),
    ("ready: hết cam kết chưa thu, đã thu &gt; 0, có tài khoản nhận?",
     "ready: hết cam kết chưa thu, đã thu &gt; 0, có tài khoản nhận, không còn cảnh báo rủi ro Cao, tổ chức không bị khóa?"),
    ("Từ đây khoản ủng hộ của chiến dịch không còn yêu cầu hoàn tiền được",
     "Từ đây khoản ủng hộ không còn hoàn được; khoản trả muộn sau giải ngân hiện nhãn “Cần chuyển bổ sung”"),
])

# Tuần tự
patch(os.path.join(UML, "03_SequenceDiagram", "SD07_HoanTien.drawio"), [
    ("[khoản qua cổng có API hoàn (dữ liệu cũ: Stripe / ví demo)]", "[khoản qua cổng có API hoàn (dữ liệu cũ: ví demo)]"),
])

# Kiến trúc
patch(os.path.join(TK, "02_KienTrucHeThong", "KT01_KienTrucTongThe.drawio"), [
    ("<b>MySQL 8.4</b><br>36 bảng nghiệp vụ<br>(Amazon RDS)", "<b>MySQL 8.4</b><br>38 bảng nghiệp vụ<br>(Amazon RDS)"),
    ("<b>Google Identity</b><br>đăng nhập bằng Google (ID token)",
     "<b>Google Identity, Gemini</b><br>đăng nhập Google (ID token);<br>trợ lý hỏi đáp (Gemini API)"),
])
patch(os.path.join(TK, "02_KienTrucHeThong", "KT02_PhanLopBackend.drawio"), [
    ("<br>«interface» CardPledgeGateway → StripeGateway (tắt với khoản mới)", ""),
    ("«interface» GoogleIdentityGateway → GoogleOAuthIdentityGateway",
     "«interface» GoogleIdentityGateway → GoogleOAuthIdentityGateway<br>ChatbotService → Gemini API (trợ lý hỏi đáp)"),
])

# Tuần tự cam kết và tất toán: quy tắc cam kết mới, hủy khoản chờ trả của chiến dịch bị đình chỉ
patch(os.path.join(UML, "03_SequenceDiagram", "SD05_TaiTroDuAn.drawio"), [
    ("assertCanPledge(user): email đã xác minh, 1 cam kết mở / dự án, ≤ 5 dự án (≤ 2 nếu &lt; 30 ngày), số lần bỏ cam kết",
     "assertCanPledge(user): không phải chủ dự án / người đại diện, email đã xác minh, 20.000–100.000.000 đ, "
     "1 cam kết mở / dự án, ≤ 5 dự án (≤ 2 nếu &lt; 30 ngày), số lần bỏ cam kết; GET_LOCK theo người dùng"),
])
patch(os.path.join(UML, "03_SequenceDiagram", "SD06_TatToanCamKet.drawio"), [
    ("followUpUnpaid: awaiting_payment còn 2 ngày → remindPayment; quá 7 ngày → expireUnpaid (expired, trừ tiến độ, đếm bỏ cam kết)",
     "followUpUnpaid: awaiting_payment còn 2 ngày → remindPayment; quá 7 ngày → expireUnpaid (expired, trừ tiến độ, "
     "đếm bỏ cam kết); chiến dịch bị đình chỉ → hủy khoản chờ trả (voidUnpaidOfStoppedCampaigns)"),
])

# Wireframe W07: trình tạo 8 bước (đổi nhãn danh sách bước theo thứ tự mới, bỏ dòng bước 9)
w07 = os.path.join(TK, "03_UI-UX", "01_Wireframe", "W07_TaoChienDich.drawio")
patch(w07, [
    ("W07 – Tạo chiến dịch (/tao-chien-dich) – biểu mẫu 9 bước", "W07 – Tạo chiến dịch (/tao-chien-dich) – biểu mẫu 8 bước"),
    ("Bước 1–2/9 · Bắt đầu và mục tiêu", "Bước 1–4/8 · Bắt đầu, giới thiệu và mục tiêu"),
    ("Ngày kết thúc * (7–60 ngày tính từ hôm nay)", "Thời hạn * (7–60 ngày, tính từ lúc phát hành)"),
    ("Bước 3: ảnh đại diện *, video (MP4 ≤ 2 phút, ≤ 200 MB) · Bước 4–5: câu chuyện *, dự toán và rủi ro * · "
     "Bước 6: mốc (tên, hạn, ngân sách, đầu ra) · Bước 7: quà tri ân · Bước 8: tài khoản nhận tiền + OTP · "
     "Bước 9: xem trước → “Gửi duyệt” (sau khi được duyệt, chủ dự án tự bấm Phát hành)",
     "Bước 2: ảnh đại diện *, video (MP4 ≤ 2 phút, ≤ 200 MB) · Bước 3: câu chuyện * · Bước 5: dự toán, rủi ro, "
     "mốc (tên, hạn, ngân sách, đầu ra) * · Bước 6: quà tri ân · Bước 7: tài khoản nhận tiền + OTP · "
     "Bước 8: xem trước, xác minh người tạo → “Gửi duyệt” (sau khi được duyệt, chủ dự án tự bấm Phát hành)"),
])
s = open(w07, encoding="utf-8", newline="").read()
steps = [("Bắt đầu: dự án của mình / tổ chức", "Bắt đầu: lĩnh vực, dự án của mình / tổ chức"),
         ("Mục tiêu và thời hạn", "Giới thiệu: tên, mô tả, ảnh, video"),
         ("Ảnh đại diện, video", "Câu chuyện"),
         ("Câu chuyện", "Mục tiêu và thời hạn"),
         ("Ngân sách và rủi ro", "Kế hoạch sử dụng vốn, mốc"),
         ("Kế hoạch theo mốc", "Quà tri ân (tùy chọn)"),
         ("Quà tri ân (tùy chọn)", "Tài khoản nhận tiền (OTP)"),
         ("Tài khoản nhận tiền (OTP)", "Kiểm tra và gửi duyệt")]
if "Bắt đầu: lĩnh vực" not in s:
    for k, (old, _) in enumerate(steps):
        o = f'value="{esc(old)}"'
        assert s.count(o) == 1, old
        s = s.replace(o, f'value="@@{k}@@"')
    for k, (_, new) in enumerate(steps):
        s = s.replace(f'value="@@{k}@@"', f'value="{esc(new)}"')
    # bỏ dòng bước 9 (ô số "9" và ô "Kiểm tra và gửi duyệt" cũ đứng sau nó)
    import re
    for val in ("9", esc("Kiểm tra và gửi duyệt")):
        cells = list(re.finditer(r'<mxCell id="[^"]*" value="' + re.escape(val) + r'"[^>]*>.*?</mxCell>', s, flags=re.S))
        s = s.replace(cells[-1].group(0), "", 1)
    open(w07, "w", encoding="utf-8", newline="").write(s)

# SD07: người ủng hộ không tự gửi yêu cầu hoàn; hồ sơ do job tất toán tạo, người ủng hộ chỉ bổ sung tài khoản nhận
patch(os.path.join(UML, "03_SequenceDiagram", "SD07_HoanTien.drawio"), [
    ("requestRefund(donationId, input, user)", "updateBankInfo(id, input, user)"),
    ("<b>SD07 – Yêu cầu và duyệt hoàn tiền (có xác minh OTP)</b>",
     "<b>SD07 – Bổ sung tài khoản nhận và duyệt hoàn tiền (có xác minh OTP)</b>"),
        ("[không phải của mình / chưa completed / quá 7 ngày khi chiến dịch còn mở / đã có yêu cầu chờ / đã giải ngân]",
     "[hồ sơ không phải của mình / đã được xử lý]"),
    ("POST /donations/:id/refund-request {reason, tài khoản nhận} + X-Step-Up-Token",
     "PATCH /refund-requests/:id/bank {ngân hàng, số tài khoản, chủ tài khoản} + X-Step-Up-Token"),
    ("Đọc donation, campaign, yêu cầu đang chờ, giải ngân",
     "Đọc refund_request pending (job tất toán tạo khi chiến dịch thất bại / bị hủy trước giải ngân)"),
    ("404 / 409 / 400", "404 / 409"),
    ("INSERT refund_requests (pending); audit refund.request",
     "UPDATE refund_requests: tài khoản nhận; audit refund.bank-update"),
    ("201 yêu cầu hoàn tiền", "200 hồ sơ hoàn tiền"),
])
# AD11 và KT02: job quét đột biến 10 phút, bỏ finance.auto-refund
patch(os.path.join(UML, "02_ActivityDiagram", "AD11_CanhBaoRuiRo.drawio"), [
    ("Bấm “Quét cảnh báo rủi ro” (hoặc job tự chạy 6 giờ/lần)",
     "Bấm “Quét cảnh báo rủi ro” (hoặc job tự chạy: quét toàn bộ 6 giờ/lần, quét đột biến 10 phút/lần)"),
])
patch(os.path.join(TK, "02_KienTrucHeThong", "KT02_PhanLopBackend.drawio"), [
    ("donation.expiry, finance.auto-refund (10 phút)", "donation.expiry, risk-alert.burst-scan (10 phút)"),
], raw=True)
