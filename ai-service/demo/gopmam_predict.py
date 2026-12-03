"""Chấm khả năng thành công cho demo — cùng cách làm với ai-service/app/services/predictor.py.

Bản rút gọn, không phụ thuộc mã nguồn dự án (Colab không có repo): nạp 4 file success_* trong
thư mục mô hình, chạy được với cả mô hình 6 nhóm (`category_id`, 2026.11) lẫn 15 nhóm Kickstarter
(`ks_category_id`, 2026.12). Không có phần "tự học từ dự án Góp Mầm đã kết thúc" (cần dữ liệu thật
của nền tảng) nên con số có thể khác chút ít so với web khi nền tảng đã có dự án kết thúc.
"""

from __future__ import annotations

import json
import unicodedata
from datetime import date
from pathlib import Path

import joblib
import numpy as np

CATEGORIES = ["Môi trường", "Khởi nghiệp", "Giáo dục", "Y tế", "Văn hóa", "Công nghệ"]
CATEGORY_IDS = {name: idx for idx, name in enumerate(CATEGORIES)}

# 25 lĩnh vực của nền tảng (6 mặc định + 19 thêm ở migration 1790000000025).
PLATFORM_CATEGORIES = [
    "Giáo dục", "Môi trường", "Nông nghiệp", "Y tế", "Khởi nghiệp", "Công nghệ",
    "Cứu trợ thiên tai", "Trẻ em", "Người cao tuổi", "Người khuyết tật",
    "Nhà ở & hạ tầng nông thôn", "Nước sạch & vệ sinh", "Bảo vệ động vật",
    "Thể thao cộng đồng", "Tình nguyện", "Tưởng niệm", "Văn hóa nghệ thuật", "Âm nhạc",
    "Điện ảnh & truyền thông", "Xuất bản & sách", "Thiết kế & thời trang", "Ẩm thực",
    "Thủ công & làng nghề", "Du lịch cộng đồng", "Năng lượng sạch",
]

KICKSTARTER_CATEGORIES = [
    "Art", "Comics", "Crafts", "Dance", "Design", "Fashion", "Film & Video", "Food", "Games",
    "Journalism", "Music", "Photography", "Publishing", "Technology", "Theater",
]

# Giống _CATEGORY_KEYWORDS (catalog.py) và AI_CATEGORY_RULES (backend ai.service.ts).
_CATEGORY_KEYWORDS = (
    ("Y tế", ("y te", "suc khoe", "benh")),
    ("Giáo dục", ("giao duc", "hoc bong", "truong hoc")),
    ("Công nghệ", ("cong nghe", "ky thuat so", "phan mem")),
    ("Văn hóa", ("van hoa", "nghe thuat", "am nhac", "dien anh", "truyen thong", "xuat ban")),
    ("Khởi nghiệp", ("khoi nghiep", "nong nghiep", "kinh doanh", "thu cong", "thuc pham",
                     "am thuc", "thoi trang", "lang nghe", "du lich")),
    ("Môi trường", ("moi truong", "nang luong", "dong vat")),
)
# Giống _KICKSTARTER_KEYWORDS (catalog.py).
_KICKSTARTER_KEYWORDS = (
    (("Music",), ("am nhac", "ca nhac")),
    (("Film & Video", "Journalism"), ("dien anh", "phim", "bao chi")),
    (("Publishing",), ("xuat ban", "van hoc")),
    (("Photography",), ("nhiep anh",)),
    (("Comics",), ("truyen tranh",)),
    (("Dance",), ("vu dao", "khieu vu")),
    (("Theater",), ("san khau", "bieu dien")),
    (("Games",), ("tro choi", "game")),
    (("Design", "Fashion"), ("thiet ke",)),
    (("Fashion",), ("thoi trang",)),
    (("Food",), ("am thuc", "thuc pham", "nong nghiep", "nong san")),
    (("Crafts",), ("thu cong", "lang nghe")),
    (("Technology",), ("cong nghe", "phan mem", "ky thuat so")),
    (("Art",), ("nghe thuat", "my thuat", "hoi hoa")),
)

# Mức so sánh "what-if" cho từng đặc trưng (giống REFERENCE_GRIDS của ai-service).
REFERENCE_GRIDS = {
    "goal_amount": (5e6, 1e7, 2e7, 5e7, 1e8, 2e8, 5e8, 1e9),
    "duration_days": (7.0, 14.0, 21.0, 30.0, 45.0, 60.0),
    "name_words": tuple(float(n) for n in range(1, 13)),
    "launch_month": tuple(float(m) for m in range(1, 13)),
    "launch_weekday": tuple(float(d) for d in range(7)),
    "has_video": (0.0, 1.0),
    "owner_campaign_count": (1.0, 2.0, 3.0, 5.0),
}
FEATURE_LABELS = {
    "has_video": "Có video giới thiệu",
    "owner_campaign_count": "Số dự án từng tạo",
    "category_id": "Lĩnh vực dự án",
    "ks_category_id": "Lĩnh vực dự án",
    "goal_amount": "Mục tiêu gây quỹ",
    "duration_days": "Thời gian kêu gọi",
    "name_words": "Độ dài tên chiến dịch",
    "launch_month": "Tháng bắt đầu gây quỹ",
    "launch_weekday": "Ngày trong tuần bắt đầu",
}
WEEKDAYS = ["Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ nhật"]
MIN_FACTOR_IMPACT = 0.005


def fold_vietnamese(value: str) -> str:
    decomposed = unicodedata.normalize("NFD", value)
    stripped = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return " ".join(stripped.replace("đ", "d").replace("Đ", "D").lower().split())


def canonical_category(name: str | None) -> str | None:
    if not name:
        return None
    if name in CATEGORY_IDS:
        return name
    folded = fold_vietnamese(name)
    for canonical, keywords in _CATEGORY_KEYWORDS:
        if any(keyword in folded for keyword in keywords):
            return canonical
    return None


def kickstarter_categories(name: str | None) -> tuple[str, ...]:
    if not name:
        return ()
    folded = fold_vietnamese(name)
    for groups, keywords in _KICKSTARTER_KEYWORDS:
        if any(keyword in folded for keyword in keywords):
            return groups
    return ()


def campaign_inputs(
    category: str,
    goal_amount: float,
    duration_days: int,
    title: str,
    start: date,
    has_video: bool = False,
    owner_campaign_count: int = 1,
) -> dict:
    """Dữ liệu một chiến dịch như backend gửi sang ai-service.

    ``owner_campaign_count``: chiến dịch này là dự án thứ mấy của chủ dự án (1 = dự án đầu tiên).
    Hai trường cuối chỉ được dùng khi mô hình có các đặc trưng đó (từ 2026.12-real.4).
    """
    canonical = canonical_category(category)
    return {
        "has_video": 1.0 if has_video else 0.0,
        "owner_campaign_count": float(max(owner_campaign_count, 1)),
        "category_name": category,
        # Không khớp nhóm nào: backend gửi mã 0 (Môi trường) như trước.
        "category_id": float(CATEGORY_IDS.get(canonical, 0)) if canonical else 0.0,
        "goal_amount": float(goal_amount),
        "duration_days": float(duration_days),
        "name_words": float(len(title.split())),
        "launch_month": float(start.month),
        "launch_weekday": float(start.weekday()),
    }


class SuccessModel:
    """Mô hình dự đoán thành công nạp từ thư mục chứa 4 file success_*."""

    def __init__(self, models_dir: str | Path) -> None:
        folder = Path(models_dir)
        self.model = joblib.load(folder / "success_model.pkl")
        self.features: list[str] = json.loads((folder / "success_features.json").read_text("utf-8"))
        metrics_path = folder / "success_metrics.json"
        self.metrics: dict = (
            json.loads(metrics_path.read_text("utf-8")) if metrics_path.is_file() else {}
        )
        meta_path = folder / "success_model.metadata.json"
        self.metadata: dict = (
            json.loads(meta_path.read_text("utf-8")) if meta_path.is_file() else {}
        )
        dataset = self.metrics.get("dataset") or {}
        self.base_rate = float(dataset.get("success_rate") or 0.4)
        self.ks_order: list[str] = dataset.get("ks_categories") or list(KICKSTARTER_CATEGORIES)
        self.groups: dict[str, str] = dataset.get("category_mapping") or {}
        self.column = next(
            (
                self.features.index(n)
                for n in ("ks_category_id", "category_id")
                if n in self.features
            ),
            None,
        )
        self.category_feature = self.features[self.column] if self.column is not None else None
        self.grid = self._category_grid()

    @property
    def version(self) -> str:
        return str(self.metadata.get("model_version") or self.metrics.get("model_version") or "?")

    @property
    def notebook_updated(self) -> str | None:
        return self.metadata.get("notebook_updated") or self.metrics.get("notebook_updated")

    def _category_grid(self) -> tuple[float, ...]:
        if self.category_feature == "ks_category_id":
            return tuple(
                float(i) for i, n in enumerate(self.ks_order) if not self.groups or n in self.groups
            )
        if self.category_feature == "category_id":
            trained = sorted({CATEGORY_IDS[g] for g in self.groups.values() if g in CATEGORY_IDS})
            return tuple(float(i) for i in (trained or range(len(CATEGORIES))))
        return ()

    def category_options(self, inputs: dict) -> tuple[tuple[float, ...], bool]:
        """(các mã lĩnh vực để lấy trung bình, lĩnh vực chưa có dữ liệu huấn luyện?)."""
        if self.category_feature == "ks_category_id":
            index = {n: float(i) for i, n in enumerate(self.ks_order)}
            specific = [
                index[n]
                for n in kickstarter_categories(inputs.get("category_name"))
                if n in index and index[n] in self.grid
            ]
            if specific:
                return tuple(specific), False
            cid = int(inputs["category_id"])
            canonical = CATEGORIES[cid] if 0 <= cid < len(CATEGORIES) else None
            in_group = sorted(
                index[n] for n, g in self.groups.items()
                if g == canonical and n in index and index[n] in self.grid
            )
            return (tuple(in_group), False) if in_group else (self.grid, True)
        if self.category_feature == "category_id":
            value = float(inputs["category_id"])
            return ((self.grid, True) if value not in self.grid else ((value,), False))
        return (), False

    def _vector(self, inputs: dict) -> list[float]:
        return [float(inputs.get(name, 0.0)) for name in self.features]

    def _probabilities(
        self, rows: list[list[float]], options: list[tuple[float, ...]]
    ) -> np.ndarray:
        matrix = np.asarray(rows, dtype=float)
        if self.column is None:
            return self.model.predict_proba(matrix)[:, 1]
        sizes = np.asarray([len(o) for o in options])
        expanded = np.repeat(matrix, sizes, axis=0)
        expanded[:, self.column] = np.concatenate([np.asarray(o, dtype=float) for o in options])
        scores = self.model.predict_proba(expanded)[:, 1]
        starts = np.concatenate(([0], np.cumsum(sizes)[:-1]))
        return np.add.reduceat(scores, starts) / sizes

    def probability(self, inputs: dict) -> float:
        options, _ = self.category_options(inputs)
        return float(self._probabilities([self._vector(inputs)], [options])[0])

    def predict(self, inputs: dict) -> dict:
        """Xác suất + các yếu tố (chênh lệch so với mức thường gặp của từng đặc trưng)."""
        options, untrained = self.category_options(inputs)
        vector = self._vector(inputs)
        probability = float(self._probabilities([vector], [options])[0])
        factors = []
        for index, name in enumerate(self.features):
            is_category = index == self.column
            grid = self.grid if is_category else REFERENCE_GRIDS.get(name)
            if not grid:
                continue
            rows = [list(vector) for _ in grid]
            for row, value in zip(rows, grid, strict=True):
                row[index] = value
            row_options = [(v,) for v in grid] if is_category else [options] * len(grid)
            impact = probability - float(np.mean(self._probabilities(rows, row_options)))
            if abs(impact) >= MIN_FACTOR_IMPACT:
                factors.append({"feature": name, "label": FEATURE_LABELS.get(name, name),
                                "impact": impact})
        factors.sort(key=lambda f: abs(f["impact"]), reverse=True)
        return {"probability": probability, "untrained_category": untrained, "factors": factors}

    def curve(self, inputs: dict, feature: str, values: list[float]) -> list[float]:
        """Xác suất khi chỉ thay một đặc trưng (vd. mục tiêu, số ngày), phần còn lại giữ nguyên."""
        if feature not in self.features:
            return [self.probability(inputs)] * len(values)
        options, _ = self.category_options(inputs)
        index = self.features.index(feature)
        rows = []
        for value in values:
            row = self._vector(inputs)
            row[index] = float(value)
            rows.append(row)
        return [float(p) for p in self._probabilities(rows, [options] * len(rows))]

    def by_category(self, inputs: dict) -> list[dict]:
        """Cùng thông tin, đổi lần lượt sang từng lĩnh vực của nền tảng."""
        result = []
        for name in PLATFORM_CATEGORIES:
            canonical = canonical_category(name)
            row = {**inputs, "category_name": name,
                   "category_id": float(CATEGORY_IDS.get(canonical, 0)) if canonical else 0.0}
            options, untrained = self.category_options(row)
            prob = float(self._probabilities([self._vector(row)], [options])[0])
            result.append({"category": name, "probability": prob, "untrained": untrained})
        return sorted(result, key=lambda r: r["probability"], reverse=True)


def relative_level(probability: float, base_rate: float) -> str:
    """Nhãn so với tỷ lệ nền, giống thẻ dự đoán trên web."""
    diff = probability - base_rate
    if diff >= 0.15:
        return "Thuộc nhóm tốt"
    if diff >= 0.05:
        return "Cao hơn mặt bằng"
    if diff > -0.05:
        return "Ngang mặt bằng"
    return "Thấp hơn mặt bằng"
