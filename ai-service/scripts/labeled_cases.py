"""Bộ 50 ca có nhãn để minh họa cách kiểm chứng ba chức năng AI (Excel).

- 20 ca dự đoán thành công: dự án Việt Nam đã kết thúc (10 Comicola + 10 GiveNow), lấy ngẫu nhiên
  với hạt giống cố định; nhãn là kết quả thật.
- 20 tình huống cam kết và 10 ca gợi ý: hai thành viên tự gán nhãn, độc lập, TRƯỚC khi chấm.

Bảng này để minh họa quy trình; bằng chứng chính là các tập kiểm tra lớn trong ``models/*.json``.

Cần thêm ``openpyxl`` (không có trong requirements của dịch vụ). Chạy từ ``ai-service``::

    python -X utf8 -W ignore scripts/labeled_cases.py tao   # tạo file (không ghi đè file đã có)
    python -X utf8 -W ignore scripts/labeled_cases.py cham  # chấm; phần chưa đủ nhãn thì bỏ qua

Sau khi chấm, mở file bằng Excel để công thức tính lại.
"""

from __future__ import annotations

import argparse
import math
import os
import random
import sys
from collections import Counter
from pathlib import Path

import numpy as np
from openpyxl import Workbook, load_workbook
from openpyxl.formatting.rule import CellIsRule, FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.worksheet import Worksheet

ROOT = Path(__file__).resolve().parents[1]
# Đường dẫn mô hình là tương đối: chạy sai thư mục thì dịch vụ âm thầm dùng công thức dự phòng.
os.chdir(ROOT)
sys.path[:0] = [str(ROOT), str(ROOT / "scripts")]

import evaluate_vietnam as vn  # noqa: E402
import simulate_pledge_fraud as sim  # noqa: E402

from app.schemas.recommend import CampaignFeature, RecommendRequest, UserEvent  # noqa: E402
from app.services.fraud_detector import FraudDetectorService  # noqa: E402
from app.services.predictor import PredictorService  # noqa: E402
from app.services.recommender import RecommenderService  # noqa: E402

DEFAULT_FILE = ROOT.parent / "Document" / "05_KiemThu" / "KIEMCHUNG_AI_50CA.xlsx"
SAMPLE_SEED = 20261225
SAMPLE_PER_SOURCE = 10
ASSUMED_DAYS = 30
WEEKDAYS = ("Hai", "Ba", "Tư", "Năm", "Sáu", "Bảy", "Chủ nhật")
REVIEW, NO_REVIEW = "Cần xem lại", "Không cần"
REACHED, MISSED = "Đạt", "Không đạt"
LEVELS = {"LOW": "Thấp", "MEDIUM": "Vừa", "HIGH": "Cao"}
HEADER_ROW = 5
FIRST = HEADER_ROW + 1

# --- 20 tình huống cam kết ----------------------------------------------------------------------
# Mỗi nhóm người cam kết: n người, tuổi tài khoản (ngày), số tiền (nghìn đồng), thời điểm bắt đầu
# (ngày thứ mấy của chiến dịch), khoảng rải (giờ), mạng ("rieng" / "chu" = cùng mạng chủ dự án /
# tên khác = mạng chung của nhóm), máy ("" = mỗi người một trình duyệt), số dự án khác đã ủng hộ,
# số ngày từng hoạt động, số người không trả tiền, số người trùng ngân hàng với chủ dự án.
Group = dict[str, object]


def group(n: int, age: tuple, money: tuple, day: float, spread: float, **extra: object) -> Group:
    base: Group = {
        "n": n, "age": age, "money": money, "day": day, "spread": spread, "net": "rieng",
        "device": "", "other": (0, 0), "active": (0, 0), "unpaid": 0, "bank": 0,
    }
    return {**base, **extra}


def regular(n: int, day: float = 0, days: float = 25, **extra: object) -> Group:
    """Người ủng hộ quen dùng nền tảng: tài khoản cũ, đã ủng hộ dự án khác, mạng riêng."""
    habit: Group = {"age": (60, 900), "money": (100, 500), "other": (1, 4), "active": (6, 40)}
    return group(n, day=day, spread=days * 24, **{**habit, **extra})


# (mô tả chỉ gồm điều quản trị viên quan sát được, mục tiêu triệu đồng, đã yêu cầu trả tiền, nhóm)
FRAUD_CASES: list[tuple[str, float, bool, list[Group]]] = [
    (
        "Quán cơm xã hội. Người ủng hộ đến rải rác trong ba tuần, tài khoản lập từ lâu, "
        "mỗi người dùng mạng riêng và góp vài trăm nghìn.",
        15, False, [regular(24)],
    ),
    (
        "Xưởng gốm nhỏ vừa ra mắt. Ngày đầu có 9 người quen ủng hộ, 6 người trong đó mới lập tài "
        "khoản; một người dùng chung Wi-Fi với chủ dự án. Các ngày sau có thêm 14 người khác.",
        12, False,
        [
            group(5, (0.1, 3), (100, 300), 0, 10),
            group(1, (0.1, 3), (200, 200), 0, 10, net="chu"),
            regular(3, 0, 0.5, money=(100, 300)),
            regular(14, 1, 24),
        ],
    ),
    (
        "12 tài khoản lập cùng một ngày, cam kết trong vòng 2 giờ, mỗi tài khoản 2–3 triệu, "
        "cùng mạng và cùng trình duyệt. Chưa tài khoản nào ủng hộ dự án khác.",
        35, False, [group(12, (0.2, 0.9), (2000, 3000), 2, 2, net="A", device="A")],
    ),
    (
        "Câu lạc bộ sinh viên. 6 người cam kết 50–100 nghìn trong cùng một giờ sau buổi giới "
        "thiệu, dùng chung Wi-Fi ký túc xá nhưng mỗi người một máy. 15 người khác ủng hộ rải rác.",
        8, False,
        [
            group(6, (30, 300), (50, 100), 1, 0.9, net="KTX", other=(0, 2), active=(3, 20)),
            regular(15),
        ],
    ),
    (
        "Còn hai ngày là hết hạn. Một tài khoản lập 10 ngày trước, dùng chung mạng với chủ dự án, "
        "cam kết 15 triệu. 18 người khác ủng hộ bình thường trong suốt chiến dịch.",
        20, False,
        [group(1, (10, 10), (15000, 15000), 28, 1, net="chu", active=(1, 1)), regular(18)],
    ),
    (
        "Một cựu học sinh góp 50 triệu cho thư viện trường cũ. Tài khoản đã dùng ba năm, từng ủng "
        "hộ 5 dự án khác, mạng riêng. 10 người còn lại góp vài trăm nghìn.",
        60, False,
        [
            group(1, (1100, 1100), (50000, 50000), 9, 1, other=(5, 5), active=(60, 60)),
            regular(10),
        ],
    ),
    (
        "8 tài khoản lập 10–30 ngày trước, cam kết rải trong 5 ngày, mỗi tài khoản 1–2 triệu. Mỗi "
        "tài khoản một mạng riêng và chưa từng ủng hộ dự án khác. Có thêm 6 người ủng hộ khác.",
        15, False,
        [group(8, (10, 30), (1000, 2000), 4, 120, active=(2, 6)), regular(6)],
    ),
    (
        "Dự án đã đạt mục tiêu và gửi yêu cầu trả tiền. 14 người cam kết, trong đó 10 tài khoản "
        "lập cùng một tuần đều không trả; mỗi tài khoản này từng cam kết khoảng 2 triệu.",
        20, True,
        [
            group(10, (0.5, 5), (1800, 2200), 3, 20, unpaid=10, active=(0, 1)),
            regular(4),
        ],
    ),
    (
        "Dự án đã đạt mục tiêu và gửi yêu cầu trả tiền. 22 người cam kết, 3 người chưa trả. "
        "Tài khoản lập từ lâu, mỗi người một mạng.",
        5, True, [regular(3, unpaid=3), regular(19)],
    ),
    (
        "Một trong 16 người cam kết khai số tài khoản ngân hàng trùng với tài khoản nhận tiền của "
        "chủ dự án. Người này góp 500 nghìn. Các dấu hiệu khác bình thường.",
        6, False,
        [regular(1, 5, 1, money=(500, 500), bank=1), regular(15)],
    ),
    (
        "7 tài khoản lập từ 3–8 tháng trước nhưng gần như chưa hoạt động, dùng chung một mạng và "
        "một trình duyệt. Mỗi ngày có một tài khoản vào cam kết 300 nghìn. 12 người khác ủng hộ "
        "bình thường.",
        7, False,
        [
            *[
                group(1, (90, 240), (300, 300), 6 + i, 3, net="B", device="B", active=(0, 1))
                for i in range(7)
            ],
            regular(12),
        ],
    ),
    (
        "8 người dùng chung mạng của một công ty, cam kết trong cùng một giờ, mỗi người một máy. "
        "Tài khoản đều trên một năm và đã ủng hộ dự án khác. 10 người khác ủng hộ rải rác.",
        7, False,
        [
            group(
                8, (380, 900), (200, 500), 5, 0.9, net="CTY", other=(1, 4), active=(10, 50)
            ),
            regular(10),
        ],
    ),
    (
        "40 người ủng hộ trong một buổi tối, 25 người trong cùng một giờ. Khoảng một nửa là tài "
        "khoản mới lập, mỗi người góp 50–200 nghìn. Mỗi người một mạng và một máy.",
        8, False,
        [
            group(13, (0.05, 0.5), (50, 200), 6, 0.9),
            regular(12, 6, 0.036, money=(50, 200)),
            group(8, (0.05, 0.5), (50, 200), 6.05, 3),
            regular(7, 6.05, 0.12, money=(50, 200)),
        ],
    ),
    (
        "Một người dùng chung mạng với chủ dự án cam kết 5 triệu. Tài khoản lập hai năm trước, đã "
        "ủng hộ 3 dự án khác. 17 người còn lại góp tổng cộng khoảng 17 triệu.",
        25, False,
        [
            group(1, (730, 730), (5000, 5000), 3, 1, net="chu", other=(3, 3), active=(40, 40)),
            regular(17, money=(800, 1200)),
        ],
    ),
    (
        "10 tài khoản mới lập cùng cam kết trong một ngày, mỗi tài khoản 50 nghìn, mỗi tài khoản "
        "một mạng, chưa ủng hộ dự án nào khác. 20 người khác ủng hộ bình thường.",
        8, False, [group(10, (0.1, 4), (50, 50), 8, 24), regular(20)],
    ),
    (
        "Nền tảng mới mở được hai tháng nên cả 20 người ủng hộ đều có tài khoản 10–60 ngày tuổi, "
        "phần lớn chưa ủng hộ dự án nào khác. Cam kết rải đều, mỗi người một mạng.",
        6, False,
        [
            group(14, (10, 60), (100, 500), 0, 600, active=(2, 12)),
            group(6, (10, 60), (100, 500), 0, 600, other=(1, 1), active=(3, 12)),
        ],
    ),
    (
        "Ngay giờ đầu có 3 tài khoản vừa lập, dùng chung mạng với chủ dự án, góp tổng cộng khoảng "
        "9 triệu. 14 người khác ủng hộ trong các tuần sau.",
        15, False,
        [group(3, (0.02, 0.1), (2800, 3200), 0, 0.8, net="chu"), regular(14, 1, 24)],
    ),
    (
        "Chiến dịch vắng: sau ba tuần chỉ có 5 người ủng hộ, mỗi người 100–200 nghìn. Tài khoản "
        "lập từ lâu, mỗi người một mạng.",
        30, False, [regular(5, 0, 21, money=(100, 200))],
    ),
    (
        "Trong một buổi chiều, 9 tài khoản được lập rồi cam kết ngay trên cùng một máy, dùng "
        "chung mạng với chủ dự án, mỗi người 100 nghìn. 13 người khác ủng hộ bình thường.",
        6, False,
        [group(9, (0.01, 0.05), (100, 100), 10, 3, net="chu", device="C"), regular(13)],
    ),
    (
        "5 tài khoản lập hai ngày trước, dùng chung một mạng (không phải mạng chủ dự án), mỗi tài "
        "khoản 4–5 triệu. 6 người khác góp vài trăm nghìn.",
        25, False,
        [group(5, (1.8, 2.2), (4000, 5000), 7, 6, net="D"), regular(6)],
    ),
]

# --- 10 ca gợi ý --------------------------------------------------------------------------------
# Hành vi xếp mới nhất trước: (loại, lĩnh vực, số lần). Dự án: (tên, lĩnh vực, lượt xem, số người
# ủng hộ, số ngày còn lại, mức hoàn thiện hồ sơ %).
RECOMMEND_CASES: list[tuple[str, list[str], list[tuple[str, str, int]], list[tuple]]] = [
    (
        "Đã xem 3 dự án Giáo dục và ủng hộ 1 dự án Giáo dục.",
        [], [("VIEW", "Giáo dục", 3), ("CONTRIBUTE", "Giáo dục", 1)],
        [
            ("Tủ sách cho trường vùng cao", "Giáo dục", 420, 35, 18, 90),
            ("Máy lọc nước mini", "Công nghệ", 1500, 120, 20, 95),
            ("Phòng khám lưu động", "Y tế", 900, 80, 12, 90),
            ("Phim ngắn về làng chài", "Điện ảnh", 300, 22, 25, 80),
            ("Trồng rừng ngập mặn", "Môi trường", 650, 60, 30, 85),
        ],
    ),
    (
        "Tài khoản vừa lập, chưa xem dự án nào và chưa chọn lĩnh vực quan tâm.",
        [], [],
        [
            ("Áo dài tái chế", "Thời trang", 200, 15, 28, 70),
            ("Bếp ăn cho bệnh nhi", "Y tế", 1800, 140, 15, 95),
            ("Lớp vẽ cuối tuần", "Giáo dục", 500, 40, 40, 85),
            ("Ứng dụng học ký hiệu", "Công nghệ", 1100, 70, 22, 90),
            ("Album dân ca", "Âm nhạc", 350, 30, 10, 75),
        ],
    ),
    (
        "Gần đây xem liền 4 dự án Công nghệ. Trước đó khá lâu từng ủng hộ 1 dự án Y tế.",
        [], [("VIEW", "Công nghệ", 4), ("CONTRIBUTE", "Y tế", 1)],
        [
            ("Xe lăn điện giá rẻ", "Công nghệ", 600, 45, 20, 90),
            ("Mổ mắt miễn phí", "Y tế", 700, 55, 20, 90),
            ("Lễ hội trò chơi dân gian", "Văn hóa nghệ thuật", 1200, 90, 16, 85),
            ("Nông trại hữu cơ", "Nông nghiệp", 400, 25, 35, 80),
            ("Học bổng vùng lũ", "Giáo dục", 950, 75, 14, 95),
        ],
    ),
    (
        "Theo dõi 2 dự án Giáo dục và xem thêm 2 dự án cùng lĩnh vực.",
        [], [("FOLLOW", "Giáo dục", 2), ("VIEW", "Giáo dục", 2)],
        [
            ("Sửa mái trường mầm non", "Giáo dục", 1300, 110, 1, 80),
            ("Thư viện container", "Giáo dục", 450, 38, 32, 100),
            ("Ong mật rừng tràm", "Nông nghiệp", 800, 66, 21, 85),
            ("Bản đồ di sản số", "Công nghệ", 900, 58, 25, 90),
            ("Lớp nhạc cho trẻ khiếm thị", "Âm nhạc", 520, 47, 19, 95),
        ],
    ),
    (
        "Theo dõi 1 dự án Môi trường và ủng hộ 1 dự án Môi trường.",
        [], [("CONTRIBUTE", "Môi trường", 1), ("FOLLOW", "Môi trường", 1)],
        [
            ("Nhặt rác bãi biển", "Môi trường", 60, 3, 35, 45),
            ("Bếp ăn 0 đồng", "Y tế", 2100, 180, 14, 95),
            ("Robot dạy lập trình", "Công nghệ", 1700, 130, 20, 95),
            ("Sân chơi từ lốp xe cũ", "Giáo dục", 700, 64, 26, 90),
            ("Kịch nói cho học sinh", "Văn hóa nghệ thuật", 480, 41, 18, 80),
        ],
    ),
    (
        "Tìm kiếm trong mục Âm nhạc 2 lần và ủng hộ 1 dự án Âm nhạc. Hiện không có dự án Âm nhạc "
        "nào đang gây quỹ.",
        [], [("SEARCH", "Âm nhạc", 2), ("CONTRIBUTE", "Âm nhạc", 1)],
        [
            ("Triển lãm tranh lụa", "Văn hóa nghệ thuật", 380, 28, 22, 85),
            ("Phim tài liệu cải lương", "Điện ảnh", 460, 33, 27, 90),
            ("Cảm biến tưới cây", "Công nghệ", 1200, 95, 20, 90),
            ("Khám bệnh vùng cao", "Y tế", 1000, 88, 15, 90),
            ("Gạo sạch hợp tác xã", "Nông nghiệp", 640, 52, 30, 80),
        ],
    ),
    (
        "Đã ủng hộ đều 5 lĩnh vực, mỗi lĩnh vực 1 lần: Y tế, Giáo dục, Công nghệ, Môi trường, "
        "Âm nhạc.",
        [],
        [
            ("CONTRIBUTE", "Y tế", 1), ("CONTRIBUTE", "Giáo dục", 1),
            ("CONTRIBUTE", "Công nghệ", 1), ("CONTRIBUTE", "Môi trường", 1),
            ("CONTRIBUTE", "Âm nhạc", 1),
        ],
        [
            ("Xe cứu thương cộng đồng", "Y tế", 800, 70, 17, 90),
            ("Lớp học xóa mù chữ", "Giáo dục", 750, 72, 24, 95),
            ("Đèn năng lượng mặt trời", "Công nghệ", 820, 61, 20, 85),
            ("Cứu hộ rùa biển", "Môi trường", 1400, 125, 23, 95),
            ("Quán ăn khởi nghiệp", "Ẩm thực", 900, 77, 28, 90),
        ],
    ),
    (
        "Đã chọn lĩnh vực quan tâm là Nông nghiệp, chưa xem hay ủng hộ dự án nào.",
        ["Nông nghiệp"], [],
        [
            ("Cà phê sạch Sơn La", "Nông nghiệp", 500, 42, 25, 90),
            ("Mì rau củ sấy", "Ẩm thực", 650, 55, 20, 85),
            ("Kính thực tế ảo cho lớp học", "Công nghệ", 1600, 118, 18, 95),
            ("Nhà vệ sinh trường học", "Giáo dục", 1100, 97, 12, 90),
            ("Phục dựng múa rối nước", "Văn hóa nghệ thuật", 430, 36, 33, 80),
        ],
    ),
    (
        "Mới xem đúng 1 dự án Công nghệ, chưa có hành vi nào khác.",
        [], [("VIEW", "Công nghệ", 1)],
        [
            ("Khóa cửa thông minh", "Công nghệ", 90, 5, 30, 60),
            ("Xây cầu cho thôn nghèo", "Cộng đồng", 2600, 230, 16, 100),
            ("Áo ấm mùa đông", "Thời trang", 1000, 85, 14, 85),
            ("Vườn ươm cây giống", "Nông nghiệp", 560, 48, 27, 85),
            ("Truyện tranh lịch sử", "Xuất bản", 880, 74, 22, 90),
        ],
    ),
    (
        "Ủng hộ 2 dự án Ẩm thực và xem thêm 1 dự án Ẩm thực. Hiện không có dự án Ẩm thực nào "
        "đang gây quỹ.",
        [], [("VIEW", "Ẩm thực", 1), ("CONTRIBUTE", "Ẩm thực", 2)],
        [
            ("Nông trại rau thủy canh", "Nông nghiệp", 470, 39, 24, 85),
            ("Túi vải thổ cẩm", "Thời trang", 520, 44, 29, 90),
            ("Phần mềm quản lý kho", "Công nghệ", 1300, 99, 21, 90),
            ("Hiến máu lưu động", "Y tế", 1150, 101, 13, 90),
            ("Trại hè tiếng Anh", "Giáo dục", 690, 57, 31, 85),
        ],
    ),
]
EVENT_NAMES = {"VIEW": "xem", "SEARCH": "tìm", "FOLLOW": "theo dõi", "CONTRIBUTE": "ủng hộ"}
LETTERS = "ABCDE"


# --- dữ liệu ------------------------------------------------------------------------------------
def prediction_sample() -> list[dict]:
    """20 dự án Việt Nam đã kết thúc, lấy ngẫu nhiên với hạt giống cố định."""
    picked: list[dict] = []
    for key, label in (("comicola", "Comicola"), ("givenow", "GiveNow")):
        dataset = vn.DATASETS[key]
        rows = vn.load_rows(dataset)
        order = vn.owner_ordinals(rows, dataset)
        closed = sorted(
            (r for r in rows if r["status"] == "closed" and r["goal_amount"]),
            key=lambda r: int(r["id"]),
        )
        for row in random.Random(SAMPLE_SEED).sample(closed, SAMPLE_PER_SOURCE):
            features = vn.to_features(row, dataset, ASSUMED_DAYS, order[row["id"]])
            category = vn.platform_category(row, dataset)
            # Tên và đường dẫn chiến dịch GiveNow thường có tên bệnh nhân/trẻ em: chỉ ghi mã.
            name = row["title"] if key == "comicola" else f"Chiến dịch {category or 'từ thiện'}"
            picked.append({
                "source": label, "id": row["id"], "name": name, "category": category,
                "goal": float(row["goal_amount"]), "raised": float(row["raised_amount"]),
                "features": features,
            })
    return picked


def build_campaign(index: int) -> sim.Campaign:
    """Dựng danh sách cam kết của tình huống ``index`` (kết quả luôn như nhau)."""
    _, goal, requested, groups = FRAUD_CASES[index]
    rng = np.random.default_rng(1000 + index)
    cid = f"G{index + 1:02d}"
    owner_net = f"mang-chu-{cid}"
    backers: list[sim.Backer] = []
    for number, item in enumerate(groups):
        for position in range(int(item["n"])):
            uid = f"{cid}-{number}-{position}"
            at = float(item["day"]) * 24 + float(rng.uniform(0, float(item["spread"])))
            age = float(rng.uniform(*item["age"])) * 24
            amount = round(float(rng.uniform(*item["money"])) / 10) * 10_000.0
            other = int(rng.integers(item["other"][0], item["other"][1] + 1))
            history = sorted(
                (at - float(rng.uniform(24, max(25.0, age))), amount * float(rng.uniform(0.6, 1.4)))
                for _ in range(other)
            )
            net = item["net"]
            network = {"rieng": f"mang-{uid}", "chu": owner_net}.get(str(net), f"{cid}-{net}")
            device = str(item["device"]) or f"may-{uid}"
            backers.append(sim.Backer(
                uid=uid, created=at - age, first_at=at, amount=amount, ips={network},
                other_campaigns=other, history=history,
                bank="owner-bank" if position < int(item["bank"]) else None,
                unpaid=position < int(item["unpaid"]), ua=device,
                active_days=int(rng.integers(item["active"][0], item["active"][1] + 1)),
                sessions=[(at, network)],
            ))
    last = max(b.first_at for b in backers)
    return sim.Campaign(
        cid=cid, scenario="ca-gan-nhan", fraud=0, owner_ips={owner_net}, owner_bank="owner-bank",
        owner_age_days=400.0, goal=goal * 1e6, backers=backers,
        scan_at=33 * 24.0 if requested else last + 1, payment_requested=requested,
    )


def fraud_facts(campaign: sim.Campaign, features: dict[str, float]) -> list[object]:
    """Số liệu quản trị viên nhìn thấy, tính từ chính dữ liệu đưa vào hệ thống."""
    n = len(campaign.backers)
    total = sum(b.amount for b in campaign.backers)
    new = round(features["new_account_backer_ratio"] * n)
    unpaid = sum(b.unpaid for b in campaign.backers)
    return [
        n, total, total / campaign.goal,
        new, features["new_account_amount_share"],
        features["backers_shared_ip_owner"], features["backers_shared_ip_owner_amount_share"],
        features["backers_shared_ip_max_group"] if features["backers_shared_ip_max_group"] > 1
        else 0,
        features["backers_device_switch_max"] if features["backers_device_switch_max"] > 1 else 0,
        round(features["pledge_burst_ratio"] * n),
        round(features["single_campaign_backer_ratio"] * n),
        f"{unpaid}/{n} chưa trả" if campaign.payment_requested else "Chưa đến hạn",
    ]


# --- trình bày ----------------------------------------------------------------------------------
NAVY, GREY, PALE, INPUT = "1F2A44", "6B7385", "F3F4F6", "FFF8DC"
THIN = Side(style="thin", color="D5D9E0")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
CENTER = Alignment(horizontal="center", vertical="center", wrap_text=True)
LEFT = Alignment(horizontal="left", vertical="center", wrap_text=True)
VND, PCT = "#,##0", "0.0%"


def fill(color: str) -> PatternFill:
    return PatternFill("solid", fgColor=color)


def rule_fill(color: str) -> PatternFill:
    """Màu nền cho định dạng có điều kiện (Excel đọc ``bgColor`` ở đây)."""
    return PatternFill(bgColor=color)


def heading(ws: Worksheet, title: str, subtitle: str) -> None:
    ws["A1"], ws["A2"] = title, subtitle
    ws["A1"].font = Font(name="Arial", size=16, bold=True, color=NAVY)
    ws["A2"].font = Font(name="Arial", size=10, color=GREY)
    ws.sheet_view.showGridLines = False


def table(ws: Worksheet, columns: list[tuple[str, float]], rows: list[list], formats: dict) -> None:
    """Ghi bảng từ HEADER_ROW; ``formats`` là chữ cột → định dạng số."""
    for index, (name, width) in enumerate(columns, start=1):
        cell = ws.cell(HEADER_ROW, index, name)
        cell.font = Font(name="Arial", size=10, bold=True, color="FFFFFF")
        cell.fill, cell.alignment, cell.border = fill(NAVY), CENTER, BORDER
        ws.column_dimensions[get_column_letter(index)].width = width
    ws.row_dimensions[HEADER_ROW].height = 80
    for offset, row in enumerate(rows):
        for index in range(1, len(columns) + 1):
            cell = ws.cell(FIRST + offset, index, row[index - 1] if index <= len(row) else None)
            cell.font = Font(name="Arial", size=10)
            cell.border = BORDER
            letter = get_column_letter(index)
            cell.alignment = CENTER
            if letter in formats:
                cell.number_format = formats[letter]
    ws.page_setup.orientation, ws.page_setup.paperSize = "landscape", 9
    ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = 1, 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.print_title_rows = f"{HEADER_ROW}:{HEADER_ROW}"


def style_column(ws: Worksheet, letters: str, last: int, **style: object) -> None:
    for letter in letters.split():
        for row in range(FIRST, last + 1):
            for name, value in style.items():
                setattr(ws[f"{letter}{row}"], name, value)


def dropdown(ws: Worksheet, letters: str, last: int, options: str) -> None:
    rule = DataValidation(type="list", formula1=f'"{options}"', allow_blank=True)
    rule.error, rule.errorTitle = "Chọn một giá trị trong danh sách.", "Nhãn không hợp lệ"
    ws.add_data_validation(rule)
    for letter in letters.split():
        rule.add(f"{letter}{FIRST}:{letter}{last}")


def match_colours(ws: Worksheet, letters: str, last: int) -> None:
    for letter in letters.split():
        area = f"{letter}{FIRST}:{letter}{last}"
        for text, colour in (("Đúng", "DDF1E1"), ("Sai", "F9DCDC")):
            ws.conditional_formatting.add(
                area, CellIsRule(operator="equal", formula=[f'"{text}"'], fill=rule_fill(colour))
            )


def label_block(ws: Worksheet, first: str, second: str, agreed: str, final: str, last: int) -> None:
    """Hai cột nhãn độc lập, cột thống nhất khi khác nhau, cột nhãn chốt (công thức)."""
    for row in range(FIRST, last + 1):
        a, b, c = f"{first}{row}", f"{second}{row}", f"{agreed}{row}"
        ws[f"{final}{row}"] = f'=IF(OR({a}="",{b}=""),"",IF({a}={b},{a},IF({c}="","",{c})))'
        ws[f"{final}{row}"].font = Font(name="Arial", size=10, bold=True)
    style_column(ws, f"{first} {second} {agreed}", last, fill=fill(INPUT))
    ws.conditional_formatting.add(
        f"{agreed}{FIRST}:{agreed}{last}",
        FormulaRule(
            formula=[f'AND({first}{FIRST}<>"",{second}{FIRST}<>"",{first}{FIRST}<>{second}{FIRST},'
                     f'{agreed}{FIRST}="")'],
            fill=rule_fill("F6C7A8"),
        ),
    )


def sheet_prediction(wb: Workbook, sample: list[dict]) -> None:
    ws = wb.create_sheet("Dự đoán")
    heading(
        ws, "Dự đoán thành công: 20 dự án Việt Nam đã kết thúc",
        "Nhãn là kết quả thật (cột K tính từ số tiền). Không cần gán tay. Cột L do script điền.",
    )
    rows = []
    for number, item in enumerate(sample, start=1):
        row, f = FIRST + number - 1, item["features"]
        rows.append([
            f"D{number:02d}", item["source"], int(item["id"]), item["name"], item["category"],
            item["goal"], f.name_words, f"Tháng {f.launch_month}, thứ {WEEKDAYS[f.launch_weekday]}"
            .replace("thứ Chủ nhật", "Chủ nhật"),
            f.owner_campaign_count, item["raised"],
            f'=IF(J{row}>=F{row},"{REACHED}","{MISSED}")', None,
            f"=IF(L{row}=\"\",\"\",IF(L{row}>='Tổng hợp'!$C$6,\"{REACHED}\",\"{MISSED}\"))",
            f'=IF(M{row}="","",IF(M{row}=K{row},"Đúng","Sai"))',
        ])
    table(ws, [
        ("Mã ca", 7), ("Nguồn", 11), ("Mã chiến dịch", 11), ("Tên", 44), ("Lĩnh vực", 15),
        ("Mục tiêu (đ)", 15), ("Số từ trong tên", 9), ("Bắt đầu", 19),
        ("Dự án thứ mấy của chủ", 11),
        ("Đã nhận (đ)", 15), ("Nhãn thật", 11), ("Xác suất mô hình", 11), ("Mô hình đoán", 11),
        ("Khớp nhãn", 10),
    ], rows, {"C": "0", "F": VND, "J": VND, "L": PCT})
    last = FIRST + len(rows) - 1
    style_column(ws, "D", last, alignment=LEFT)
    style_column(ws, "K", last, font=Font(name="Arial", size=10, bold=True))
    for row in range(FIRST, last + 1):
        ws.row_dimensions[row].height = 44 if len(str(ws[f"D{row}"].value)) > 75 else 30
    match_colours(ws, "N", last)
    ws.freeze_panes = f"E{FIRST}"


def sheet_fraud(wb: Workbook) -> None:
    ws = wb.create_sheet("Gian lận")
    heading(
        ws, "Phát hiện gian lận: 20 tình huống cam kết",
        "Câu hỏi khi gán nhãn: với những gì thấy được ở đây, quản trị viên có cần xem lại chiến "
        "dịch trước khi giải ngân không? Điền cột nền vàng.",
    )
    rows = []
    for index, (story, goal, _, _) in enumerate(FRAUD_CASES):
        campaign = build_campaign(index)
        facts = fraud_facts(campaign, sim.integrity_features(campaign))
        row = FIRST + index
        rows.append([
            f"G{index + 1:02d}", story, goal * 1e6, *facts, None, None, None, None, None,
            None, None, None,
            f'=IF(V{row}="","",IF(V{row}="Thấp","{NO_REVIEW}","{REVIEW}"))',
            f'=IF(OR(S{row}="",X{row}=""),"",IF(X{row}=S{row},"Đúng","Sai"))',
        ])
    table(ws, [
        ("Mã ca", 7), ("Tình huống", 58), ("Mục tiêu (đ)", 13), ("Số người cam kết", 9),
        ("Tổng cam kết (đ)", 13), ("So với mục tiêu", 9), ("Tài khoản dưới 7 ngày", 10),
        ("Phần tiền của nhóm này", 10), ("Cùng mạng với chủ dự án", 10),
        ("Phần tiền của nhóm này", 10), ("Nhóm chung một mạng lớn nhất", 11),
        ("Tài khoản dùng chung một máy trong 1 giờ", 12), ("Nhiều cam kết nhất trong 1 giờ", 11),
        ("Chưa ủng hộ dự án khác", 10), ("Trả tiền", 13), ("Nhãn của Nhân", 13),
        ("Nhãn của Hào", 13), ("Thống nhất (khi khác nhau)", 13), ("Nhãn chốt", 13),
        ("Lý do gán nhãn", 34), ("Điểm hệ thống", 9), ("Mức", 8), ("Lý do hệ thống nêu", 42),
        ("Hệ thống đề nghị", 13), ("Khớp nhãn", 10),
    ], rows, {"C": VND, "E": VND, "F": "0%", "H": "0%", "J": "0%", "U": "0.00"})
    last = FIRST + len(rows) - 1
    label_block(ws, "P", "Q", "R", "S", last)
    style_column(ws, "T", last, fill=fill(INPUT))
    style_column(ws, "B T W", last, alignment=LEFT)
    dropdown(ws, "P Q R", last, f"{REVIEW},{NO_REVIEW}")
    for row in range(FIRST, last + 1):
        ws.row_dimensions[row].height = 68
    match_colours(ws, "Y", last)
    ws.freeze_panes = f"C{FIRST}"


def candidate_text(item: tuple) -> str:
    name, category, views, backers, days, profile = item
    seen = f"{views:,}".replace(",", ".")
    return (f"{name}\n{category}\n{seen} lượt xem, {backers} người ủng hộ\n"
            f"còn {days} ngày, hồ sơ {profile}%")


def sheet_recommend(wb: Workbook) -> None:
    ws = wb.create_sheet("Gợi ý")
    heading(
        ws, "Gợi ý dự án: 10 người dùng, mỗi người 5 dự án",
        "Câu hỏi khi gán nhãn: dự án nào nên đứng đầu danh sách gợi ý cho người này? Chọn A–E ở "
        "cột nền vàng.",
    )
    rows = []
    for index, (story, _, _, candidates) in enumerate(RECOMMEND_CASES):
        row = FIRST + index
        rows.append([
            f"Y{index + 1:02d}", story, *[candidate_text(item) for item in candidates],
            None, None, None, None, None, None, None, None,
            f'=IF(OR(K{row}="",M{row}=""),"",IF(M{row}=K{row},"Đúng","Sai"))',
            f'=IF(OR(K{row}="",M{row}=""),"",IF(OR(M{row}=K{row},N{row}=K{row}),"Đúng","Sai"))',
            f'=IF(OR(K{row}="",O{row}=""),"",IF(O{row}=K{row},"Đúng","Sai"))',
        ])
    table(ws, [
        ("Mã ca", 7), ("Người dùng", 38), *[(f"Dự án {letter}", 32) for letter in LETTERS],
        ("Nhãn của Nhân", 10), ("Nhãn của Hào", 10), ("Thống nhất (khi khác nhau)", 12),
        ("Nhãn chốt", 10), ("Lý do gán nhãn", 34), ("Hệ thống xếp thứ 1", 10),
        ("Hệ thống xếp thứ 2", 10), ("Dự án phổ biến nhất", 10), ("Khớp vị trí 1", 9),
        ("Nằm trong 2 vị trí đầu", 10), ("Mốc phổ biến nhất khớp", 10),
    ], rows, {})
    last = FIRST + len(rows) - 1
    label_block(ws, "H", "I", "J", "K", last)
    style_column(ws, "L", last, fill=fill(INPUT))
    style_column(ws, "B C D E F G L", last, alignment=LEFT)
    dropdown(ws, "H I J", last, ",".join(LETTERS))
    for row in range(FIRST, last + 1):
        ws.row_dimensions[row].height = 76
    match_colours(ws, "P Q R", last)
    ws.freeze_panes = f"C{FIRST}"


def sheet_summary(wb: Workbook) -> None:
    ws = wb.create_sheet("Tổng hợp")
    heading(ws, "Tổng hợp kết quả", "Tự tính từ ba sheet trên. Ô nền vàng là tiêu chí, phải chốt "
            "trước khi chấm hai phần Gian lận và Gợi ý.")
    d, g, y = FIRST + 19, FIRST + 19, FIRST + 9
    p = "'Dự đoán'!"
    f = "'Gian lận'!"
    r = "'Gợi ý'!"

    def column(sheet: str, letter: str, last: int) -> str:
        return f"{sheet}${letter}${FIRST}:${letter}${last}"

    plab, pprob, pmatch, psrc = (column(p, c, d) for c in "KLNB")
    flab, fsys, fmatch = (column(f, c, g) for c in "SXY")
    fa, fb = column(f, "P", g), column(f, "Q", g)
    rlab, r1, r2, rpop = (column(r, c, y) for c in "KPQR")
    ra, rb = column(r, "H", y), column(r, "I", y)
    done_p = f"COUNT({pprob})"
    done_f = f'(COUNTIF({fmatch},"Đúng")+COUNTIF({fmatch},"Sai"))'
    done_r = f'(COUNTIF({r1},"Đúng")+COUNTIF({r1},"Sai"))'

    def when(done: str, need: int, value: str) -> str:
        return f'=IF({done}<{need},"",{value})'

    def verdict(value: str, test: str) -> str:
        return f'=IF({value}="","Chờ gán nhãn",IF({test},"Đạt","Chưa đạt"))'

    # (chức năng, chỉ số, giá trị/tiêu chí, định dạng) — dòng bắt đầu ở 5.
    lines: list[tuple[str, str, object, object, object, str]] = [
        ("Dự đoán", "Ngưỡng coi là “Đạt”", 0.5, None, None, "input"),
        ("", "Đúng trên 20 ca", when(done_p, 20, f'COUNTIF({pmatch},"Đúng")/20'),
         "Cao hơn mốc số đông", '=IF(C7="","Chờ gán nhãn",IF(C7>C8,"Đạt","Chưa đạt"))', PCT),
        ("", "Mốc: luôn đoán theo nhãn đông hơn",
         f'=MAX(COUNTIF({plab},"{REACHED}"),COUNTIF({plab},"{MISSED}"))/20', None, None, PCT),
        ("", "Đúng trên 10 ca Comicola",
         when(done_p, 20, f'COUNTIFS({psrc},"Comicola",{pmatch},"Đúng")/10'), None, None, PCT),
        ("", "Đúng trên 10 ca GiveNow",
         when(done_p, 20, f'COUNTIFS({psrc},"GiveNow",{pmatch},"Đúng")/10'), None, None, PCT),
        ("", "Xác suất trung bình mô hình đưa ra", when(done_p, 20, f"AVERAGE({pprob})"),
         None, None, PCT),
        ("", "Tỷ lệ đạt thật", f'=COUNTIF({plab},"{REACHED}")/20', None, None, PCT),
        ("Gian lận", "Bắt được trong số ca “Cần xem lại”",
         when(done_f, 20, f'IFERROR(COUNTIFS({flab},"{REVIEW}",{fsys},"{REVIEW}")/'
              f'COUNTIF({flab},"{REVIEW}"),"")'),
         0.8, verdict("C13", "C13>=D13"), PCT),
        ("", "Báo nhầm trong số ca “Không cần”",
         when(done_f, 20, f'IFERROR(COUNTIFS({flab},"{NO_REVIEW}",{fsys},"{REVIEW}")/'
              f'COUNTIF({flab},"{NO_REVIEW}"),"")'),
         0.2, verdict("C14", "C14<=D14"), PCT),
        ("", "Hai người gán giống nhau",
         f'=IF(SUMPRODUCT(({fa}<>"")*({fb}<>""))<20,"",SUMPRODUCT(({fa}<>"")*({fa}={fb}))/20)',
         None, None, PCT),
        ("Gợi ý", "Nhãn nằm trong 2 vị trí đầu",
         when(done_r, 10, f'COUNTIF({r2},"Đúng")/10'), 0.8, verdict("C16", "C16>=D16"), PCT),
        ("", "Khớp vị trí 1", when(done_r, 10, f'COUNTIF({r1},"Đúng")/10'),
         "Không thua mốc phổ biến nhất",
         '=IF(C17="","Chờ gán nhãn",IF(C17>=C18,"Đạt","Chưa đạt"))', PCT),
        ("", "Mốc: luôn chọn dự án phổ biến nhất",
         when(done_r, 10, f'COUNTIF({rpop},"Đúng")/10'), None, None, PCT),
        ("", "Hai người gán giống nhau",
         f'=IF(SUMPRODUCT(({ra}<>"")*({rb}<>""))<10,"",SUMPRODUCT(({ra}<>"")*({ra}={rb}))/10)',
         None, None, PCT),
    ]
    for index, (name, width) in enumerate(
        (("Chức năng", 14), ("Chỉ số", 44), ("Kết quả", 14), ("Tiêu chí", 30), ("Kết luận", 18)),
        start=1,
    ):
        cell = ws.cell(HEADER_ROW, index, name)
        cell.font = Font(name="Arial", size=11, bold=True, color="FFFFFF")
        cell.fill, cell.alignment, cell.border = fill(NAVY), CENTER, BORDER
        ws.column_dimensions[get_column_letter(index)].width = width
    for offset, (area, name, value, target, result, fmt) in enumerate(lines):
        row = FIRST + offset
        for index, content in enumerate((area, name, value, target, result), start=1):
            cell = ws.cell(row, index, content)
            cell.font = Font(name="Arial", size=11, bold=index in (1, 5))
            cell.border, cell.alignment = BORDER, LEFT if index <= 2 else CENTER
        ws.cell(row, 3).number_format = PCT if fmt == "input" else fmt
        if fmt == "input":
            ws.cell(row, 3).number_format = "0%"
            ws.cell(row, 3).fill = fill(INPUT)
        if isinstance(target, float):
            sign = "≤" if row == 14 else "≥"
            ws.cell(row, 4).number_format = f'"{sign} "0%'
            ws.cell(row, 4).fill = fill(INPUT)
        ws.row_dimensions[row].height = 24
    last = FIRST + len(lines) - 1
    for text, colour in (("Đạt", "DDF1E1"), ("Chưa đạt", "F9DCDC"), ("Chờ gán nhãn", PALE)):
        ws.conditional_formatting.add(
            f"E{FIRST}:E{last}", CellIsRule(operator="equal", formula=[f'"{text}"'],
                                            fill=rule_fill(colour))
        )
    ws.cell(last + 2, 1, "20 ca và 10 ca là mẫu rất nhỏ: một ca sai đã đổi kết quả 5–10 điểm phần "
            "trăm. Bảng này minh họa quy trình; số đánh giá chính thức nằm ở Chương 4 báo cáo.")
    ws.cell(last + 2, 1).font = Font(name="Arial", size=10, color=GREY)
    ws.freeze_panes = f"A{FIRST}"
    ws.page_setup.orientation, ws.page_setup.paperSize = "landscape", 9
    ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = 1, 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True


def sheet_guide(wb: Workbook) -> None:
    ws = wb.active
    ws.title = "Hướng dẫn"
    heading(ws, "KIEMCHUNG_AI_50CA – Bộ 50 ca kiểm chứng AI", "Nền tảng gây quỹ cộng đồng Góp Mầm")
    rows = [
        ("Mục đích", "Minh họa quy trình: gán nhãn, cho mô hình chấm, so với nhãn, kết luận đạt "
         "hay chưa đạt theo tiêu chí đặt trước."),
        ("Gồm có", "20 ca dự đoán (nhãn là kết quả thật), 20 tình huống gian lận, 10 ca gợi ý."),
        ("Ô cần điền", "Chỉ các ô nền vàng nhạt: cột P, Q, R, T ở sheet Gian lận; cột H, I, J, L ở "
         "sheet Gợi ý; tiêu chí ở sheet Tổng hợp nếu muốn đổi."),
        ("Bước 1", "Chốt tiêu chí ở sheet Tổng hợp. Không đổi nữa sau khi đã chấm."),
        ("Bước 2", "Mỗi người làm trên một bản sao riêng, chỉ điền cột nhãn mang tên mình. Không "
         "trao đổi trước khi cả hai làm xong."),
        ("Bước 3", "Ghép hai cột vào một file. Ca nào khác nhau thì bàn lại rồi điền cột Thống "
         "nhất; ô cần bàn sẽ đổi sang màu cam."),
        ("Bước 4", "Chạy script chấm. Script chỉ chấm phần Gian lận và Gợi ý khi đã có đủ nhãn."),
        ("Gian lận", "Tình huống và số liệu do nhóm dựng, chỉ gồm điều quản trị viên thấy được. "
         "Hệ thống nhận đúng số liệu này. “Cần xem lại” ứng với mức Vừa hoặc Cao."),
        ("Gợi ý", "Dự án là ví dụ. Hệ thống chỉ dùng lĩnh vực, lượt xem, số người ủng hộ, số ngày "
         "còn lại và mức hoàn thiện hồ sơ; không đọc tên dự án."),
        ("Dự đoán", f"Lấy ngẫu nhiên 10 dự án Comicola và 10 chiến dịch GiveNow (hạt giống "
         f"{SAMPLE_SEED}, dữ liệu ngày 08/12/2026), không chọn lại. Nguồn không ghi ngày kết thúc "
         f"nên giả định gây quỹ {ASSUMED_DAYS} ngày."),
        ("Lưu ý", "Kết quả trên toàn bộ 210 dự án của hai nguồn đã biết từ trước khi lập bảng "
         "này. GiveNow cho giữ tiền dù không đạt mục tiêu, khác với Góp Mầm."),
        ("Ngày lập", "25/12/2026"),
    ]
    for offset, (name, text) in enumerate(rows):
        row = 4 + offset
        ws.cell(row, 1, name).font = Font(name="Arial", size=11, bold=True, color=NAVY)
        ws.cell(row, 1).fill = fill(PALE)
        ws.cell(row, 2, text).font = Font(name="Arial", size=11)
        for column in (1, 2):
            ws.cell(row, column).alignment, ws.cell(row, column).border = LEFT, BORDER
        ws.row_dimensions[row].height = 34 if len(text) > 95 else 22
        if len(text) > 190:
            ws.row_dimensions[row].height = 50
    start = 4 + len(rows) + 1
    ws.cell(start, 1, "Ví dụ một dòng đã điền (ca giả, không tính vào kết quả)").font = Font(
        name="Arial", size=11, bold=True, color=NAVY
    )
    sample = [
        ("Tình huống", "Hai người chung một mạng cam kết 200 nghìn mỗi người, tài khoản đã dùng "
         "nhiều năm; 30 người khác ủng hộ bình thường."),
        ("Nhãn của Nhân", NO_REVIEW), ("Nhãn của Hào", REVIEW),
        ("Thống nhất", NO_REVIEW),
        ("Lý do gán nhãn", "Hai người góp phần tiền rất nhỏ, tài khoản có lịch sử rõ ràng."),
    ]
    for offset, (name, text) in enumerate(sample, start=1):
        for column, value in ((1, name), (2, text)):
            cell = ws.cell(start + offset, column, value)
            cell.font = Font(name="Arial", size=11, italic=column == 2)
            cell.alignment, cell.border = LEFT, BORDER
            if column == 2 and offset > 1:
                cell.fill = fill(INPUT)
        ws.row_dimensions[start + offset].height = 34 if len(text) > 95 else 22
    ws.column_dimensions["A"].width, ws.column_dimensions["B"].width = 20, 105
    ws.page_setup.orientation, ws.page_setup.paperSize = "landscape", 9
    ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = 1, 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True


def create(path: Path) -> None:
    if path.exists():
        sys.exit(f"{path} đã có; không ghi đè vì có thể đã gán nhãn.")
    wb = Workbook()
    sheet_guide(wb)
    sheet_prediction(wb, prediction_sample())
    sheet_fraud(wb)
    sheet_recommend(wb)
    sheet_summary(wb)
    wb.save(path)
    print(f"Đã tạo {path}")


# --- chấm ---------------------------------------------------------------------------------------
def final_label(ws: Worksheet, row: int, first: str, second: str, agreed: str) -> str | None:
    """Nhãn chốt như công thức trong bảng (openpyxl không tính công thức)."""
    a, b, c = (ws[f"{letter}{row}"].value for letter in (first, second, agreed))
    if not a or not b:
        return None
    return a if a == b else c or None


def labels_ready(ws: Worksheet, count: int, columns: tuple[str, str, str]) -> bool:
    missing = [
        ws[f"A{row}"].value for row in range(FIRST, FIRST + count)
        if final_label(ws, row, *columns) is None
    ]
    if missing:
        print(f"{ws.title}: chưa chấm, còn thiếu nhãn {len(missing)} ca ({', '.join(missing)}).")
    return not missing


def score_prediction(ws: Worksheet) -> None:
    predictor = PredictorService()
    if not predictor.model_available():
        sys.exit("Không nạp được mô hình dự đoán.")
    sample = prediction_sample()
    for row, item in enumerate(sample, start=FIRST):
        if ws[f"C{row}"].value != int(item["id"]):
            sys.exit(f"Dòng {row} không khớp mẫu {item['id']}; bảng đã bị sắp xếp lại?")
    scores = predictor.score_many([item["features"] for item in sample])
    for row, value in enumerate(scores, start=FIRST):
        ws[f"L{row}"] = round(float(value), 4)
    print(f"Dự đoán: đã chấm {len(sample)} ca.")


def score_fraud(ws: Worksheet) -> None:
    detector = FraudDetectorService()
    # Phân phối log(số tiền) của nền tảng, cho người chưa đủ lịch sử: tham số của bộ mô phỏng
    # (trung vị 200 nghìn; độ lệch chuẩn gộp 0,7 giữa người với người và 0,4 trong một người).
    log_stats = (math.log(200_000), math.hypot(0.7, 0.4))
    for index in range(len(FRAUD_CASES)):
        campaign = build_campaign(index)
        result = detector.score(
            "CAMPAIGN", campaign.cid, sim.integrity_features(campaign),
            transactions=sim.pledge_transactions(campaign, log_stats),
        )
        if result.fallback:
            sys.exit("Không nạp được mô hình gian lận.")
        row = FIRST + index
        ws[f"U{row}"] = round(result.risk_score, 2)
        ws[f"V{row}"] = LEVELS[result.level]
        ws[f"W{row}"] = "; ".join(reason.label for reason in result.reasons[:2]) or "Không có"
    print(f"Gian lận: đã chấm {len(FRAUD_CASES)} ca.")


def score_recommend(ws: Worksheet) -> None:
    service = RecommenderService()
    for index, (_, chosen, events, candidates) in enumerate(RECOMMEND_CASES):
        history = [
            UserEvent(campaign_id=f"cu-{index}-{i}-{k}", event_type=kind, category=category)
            for i, (kind, category, times) in enumerate(events) for k in range(times)
        ]
        # Như derivePreferences ở backend: chưa chọn thì lấy 3 lĩnh vực xuất hiện nhiều nhất.
        counts = Counter(event.category for event in history)
        preferences = chosen or [name for name, _ in counts.most_common(3)]
        response = service.recommend(RecommendRequest(
            user_id="ca-gan-nhan", preferences=preferences, history=history,
            candidates=[
                CampaignFeature(
                    campaign_id=letter, category=category, title=name, views=views,
                    backers_count=backers, days_left=days, profile_score=profile, status="active",
                )
                for letter, (name, category, views, backers, days, profile)
                in zip(LETTERS, candidates, strict=True)
            ],
        ))
        if response.fallback:
            sys.exit("Bộ gợi ý rơi về phương án dự phòng.")
        popular = max(
            zip(LETTERS, candidates, strict=True), key=lambda c: 1.5 * c[1][3] + 0.7 * c[1][2]
        )
        row = FIRST + index
        ws[f"M{row}"], ws[f"N{row}"] = (item.campaign_id for item in response.items[:2])
        ws[f"O{row}"] = popular[0]
    print(f"Gợi ý: đã chấm {len(RECOMMEND_CASES)} ca.")


def score(path: Path) -> None:
    wb = load_workbook(path)
    score_prediction(wb["Dự đoán"])
    if labels_ready(wb["Gian lận"], len(FRAUD_CASES), ("P", "Q", "R")):
        score_fraud(wb["Gian lận"])
    if labels_ready(wb["Gợi ý"], len(RECOMMEND_CASES), ("H", "I", "J")):
        score_recommend(wb["Gợi ý"])
    wb.save(path)
    print(f"Đã ghi {path}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("lenh", choices=("tao", "cham"))
    parser.add_argument("--file", type=Path, default=DEFAULT_FILE)
    args = parser.parse_args()
    (create if args.lenh == "tao" else score)(args.file.resolve())


if __name__ == "__main__":
    main()
