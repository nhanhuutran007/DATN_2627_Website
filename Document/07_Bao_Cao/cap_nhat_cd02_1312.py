"""Cập nhật CD02_TangDichVuVaTichHop.drawio theo code ngày 13/12/2026.
Thêm service mới, sửa danh sách phương thức, bỏ AutoRefundService và CardPledgeGateway/Stripe (đã gỡ).
Chạy một lần trên bản gốc (git checkout trước nếu cần chạy lại).
"""
import html, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
CD = os.path.join(os.path.dirname(HERE), "03_SoDoUML", "04_ClassDiagram", "CD02_TangDichVuVaTichHop.drawio")
s = open(CD, encoding="utf-8", newline="").read()
assert "CreatorVerificationService" not in s, "đã cập nhật"

STYLE = ("fontFamily=Times New Roman;fontSize=13;html=1;verticalAlign=top;align=left;overflow=fill;whiteSpace=wrap;"
         "rounded=0;spacing=0;fillColor=#ffffff;strokeColor=#6c8ebf;")


def value(stereo, name, methods, note=None):
    hr = '<hr style="margin:0;border:none;border-top:1px solid #6c8ebf">'
    v = (f'<div style="text-align:center;padding:3px 4px;background:#dae8fc"><i style="font-size:10px">«{stereo}»</i>'
         f'<br><b>{name}</b></div>{hr}<div style="height:6px"></div>{hr}'
         f'<div style="padding:2px 6px;font-size:11px;line-height:14px">'
         + "<br>".join(f"+ {m}()" for m in methods) + "</div>")
    if note:
        v += f'<div style="padding:0 6px 2px;font-size:10px;color:#555;line-height:12px"><i>{note}</i></div>'
    return v


def height(methods, note_lines):
    return 58 + 14 * len(methods) + 28 * note_lines


cell_re = re.compile(r"<mxCell id=\"(c\d+)\" value='(.*?)' style=\"([^\"]*)\" vertex=\"1\" parent=\"1\">"
                     r"<mxGeometry x=\"([-\d.]+)\" y=\"([-\d.]+)\" width=\"([-\d.]+)\" height=\"([-\d.]+)\" as=\"geometry\"/></mxCell>")
cells = {m.group(1): dict(raw=m.group(0), val=m.group(2), style=m.group(3), x=float(m.group(4)), y=float(m.group(5)),
                          w=float(m.group(6)), h=float(m.group(7))) for m in cell_re.finditer(s)}
by_name = {re.search(r"&lt;b&gt;(\w+)&lt;/b&gt;", c["val"]).group(1): k for k, c in cells.items()
           if re.search(r"&lt;b&gt;(\w+)&lt;/b&gt;", c["val"])}


def set_cls(name, stereo, methods, note=None, note_lines=0):
    c = cells[by_name[name]]
    c["val"] = html.escape(value(stereo, name, methods, note), quote=False)
    c["h"] = height(methods, note_lines)


set_cls("CampaignsService", "service", ["findAll", "findVisible", "create", "update", "submitForReview", "rescreen",
                                        "autoReviewPending", "moderate", "publish", "setPrelaunch", "cancelByOwner",
                                        "pauseCampaignsOfBannedOwner", "pauseCampaignsOfOrganization",
                                        "closeCampaignsOfOrganization"])
set_cls("DonationsService", "service", ["create", "updatePledge", "cancel", "createSepayCheckout", "handleSepayIpn",
                                        "syncSepayDonation", "chargePledge", "remindPayment", "expireUnpaid",
                                        "releasePledge", "voidUnpaidPledge", "pledgeStanding"],
        "Khoản mới thanh toán qua SePay; ví demo chỉ dùng khi chạy thử.", 1)
set_cls("FinanceService", "service", ["listMine", "adminList", "updateBankInfo", "approve", "reject", "refundDonation",
                                      "autoRefundSummary", "reconcile", "recalculateCampaign", "exportCsv"])
set_cls("OrganizationsService", "service", ["listPublic", "findPublic", "listMine", "create", "update", "adminList",
                                            "review", "transferRepresentative", "assertCanReceiveCampaigns",
                                            "listFundable"])
set_cls("RiskAlertService", "job", ["scheduledScan", "scheduledBurstScan", "pledgeSuspects", "generateWarnings", "list",
                                    "updateStatus"],
        "@Cron 6 giờ (risk-alert.scan) và 10 phút (risk-alert.burst-scan)", 1)
set_cls("UsersService", "service", ["findById", "findByEmail", "create", "createFromGoogle", "update", "updateRole",
                                    "updateAiConsent", "recordLoginFailure", "revokeAllSessions"])

nid = max(int(m) for m in re.findall(r'id="c(\d+)"', s)) + 1
ADD = [("UsersService", "CreatorVerificationService", "service", ["status", "verify"],
        "xác minh người tạo: email, họ tên pháp lý, số điện thoại, điều khoản", 2),
       ("CampaignStatsService", "CreatorProfileService", "service", ["get"], "hồ sơ công khai /nguoi-tao/[id]", 1),
       ("OrganizationsService", "OrganizationModerationService", "service",
        ["review", "suspendOrganizationsOfBannedRepresentative", "cascadeUserBan"], None, 0),
       ("OrganizationMembersService", "OrganizationBankChangesService", "service",
        ["latest", "request", "cancel", "adminList", "review"], None, 0),
       ("SupportService", "ChatbotService", "service", ["status", "chat"],
        "gọi Gemini API, có mô hình dự phòng", 1)]
for after, name, stereo, methods, note, nl in ADD:
    a = cells[by_name[after]]
    cid = f"c{nid}"; nid += 1
    cells[cid] = dict(raw=None, val=html.escape(value(stereo, name, methods, note), quote=False), style=STYLE,
                      x=a["x"], y=a["y"] + 0.5, w=a["w"], h=height(methods, nl))
    by_name[name] = cid

# bỏ lớp đã gỡ khỏi code
for name in ("AutoRefundService", "CardPledgeGateway", "StripeGateway"):
    cid = by_name.pop(name)
    s = s.replace(cells.pop(cid)["raw"], "")
    s = re.sub(r'<mxCell id="c\d+" value="[^"]*" style="[^"]*" edge="1" parent="1" source="' + cid + r'" target="c\d+">.*?</mxCell>', "", s, flags=re.S)
    s = re.sub(r'<mxCell id="c\d+" value="[^"]*" style="[^"]*" edge="1" parent="1" source="c\d+" target="' + cid + r'">.*?</mxCell>', "", s, flags=re.S)

# xếp lại các cột service; cột gateway: kéo các ô dưới Stripe lên
for x in sorted({c["x"] for c in cells.values() if c["x"] < 1900 and c["h"] > 40}):
    y = 90
    for cid in sorted((k for k, c in cells.items() if c["x"] == x and c["h"] > 40), key=lambda k: cells[k]["y"]):
        cells[cid]["y"] = y
        y += cells[cid]["h"] + 26
for c in cells.values():
    if c["x"] >= 1900 and c["y"] >= 482:
        c["y"] -= 144
s = re.sub(r'(<mxGeometry x="1920" y=")1186(")', r"\g<1>1042\2", s)  # ghi chú

for cid, c in cells.items():
    xml = (f"<mxCell id=\"{cid}\" value='{c['val']}' style=\"{c['style']}\" vertex=\"1\" parent=\"1\">"
           f"<mxGeometry x=\"{c['x']:g}\" y=\"{c['y']:g}\" width=\"{c['w']:g}\" height=\"{c['h']:g}\" as=\"geometry\"/></mxCell>")
    s = s.replace(c["raw"], xml) if c["raw"] else s.replace("</root>", xml + "</root>")
s = s.replace("ví demo, ký HMAC-SHA256 (dữ liệu cũ)", "ví demo khi chạy thử, ký HMAC-SHA256")
open(CD, "w", encoding="utf-8", newline="").write(s)
print("xong", len(cells), "ô")
