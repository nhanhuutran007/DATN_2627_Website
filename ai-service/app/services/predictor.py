"""Success-prediction service with model explainability and heuristic fallback."""

from __future__ import annotations

import json
import math
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Any

import joblib
import numpy as np

from app.core.config import settings
from app.schemas.predict import Factor, PlatformOutcome, PredictFeatures, PredictResponse
from app.services.catalog import (
    CATEGORIES,
    CATEGORY_IDS,
    KICKSTARTER_CATEGORIES,
    SUCCESS_FEATURES,
    kickstarter_categories,
)

TOP_FACTORS = 6

# Cột lĩnh vực của mô hình: ``ks_category_id`` (15 nhóm Kickstarter, từ 2026.12) hoặc
# ``category_id`` (6 nhóm của nền tảng, các mô hình trước).
CATEGORY_FEATURES: tuple[str, ...] = ("ks_category_id", "category_id")

FEATURE_LABELS: dict[str, str] = {
    "category_id": "Lĩnh vực dự án",
    "ks_category_id": "Lĩnh vực dự án",
    "goal_amount": "Mục tiêu gây quỹ",
    "duration_days": "Thời gian kêu gọi",
    "profile_score": "Mức độ hoàn thiện hồ sơ",
    "content_length": "Độ dài nội dung mô tả",
    "image_count": "Số lượng hình ảnh",
    "has_video": "Có video giới thiệu",
    "story_word_count": "Số từ câu chuyện",
    "owner_campaign_count": "Số dự án từng tạo",
    "owner_credential_approved": "Xác thực danh tính chủ dự án",
    "has_budget_report": "Có báo cáo ngân sách",
    "early_views": "Lượt xem ban đầu",
    "early_backers": "Ủng hộ viên ban đầu",
    "name_words": "Độ dài tên chiến dịch",
    "launch_month": "Tháng bắt đầu gây quỹ",
    "launch_weekday": "Ngày trong tuần bắt đầu",
}

# Giải thích theo từng chiến dịch ("what-if"): với mỗi đặc trưng, so xác suất ở giá trị của chiến
# dịch với xác suất trung bình khi thay giá trị đó bằng các mức thường gặp dưới đây (phần còn lại
# giữ nguyên). Chênh lệch dương = giá trị hiện tại đang giúp, âm = đang kéo xuống. Cách này đúng
# cả với đặc trưng không đơn điệu (lĩnh vực, tháng, độ dài tên) — hướng "tương quan chung" trước
# đây báo y hệt cho mọi chiến dịch, kể cả khi mục tiêu rất nhỏ hay tên chỉ có 2 từ.
REFERENCE_GRIDS: dict[str, tuple[float, ...]] = {
    "category_id": tuple(float(index) for index in range(len(CATEGORIES))),
    "goal_amount": (5e6, 1e7, 2e7, 5e7, 1e8, 2e8, 5e8, 1e9),
    # Góp Mầm cho tối đa 60 ngày nên chỉ so với các thời hạn hợp lệ.
    "duration_days": (7.0, 14.0, 21.0, 30.0, 45.0, 60.0),
    "profile_score": (20.0, 40.0, 60.0, 80.0, 100.0),
    "content_length": (500.0, 2000.0, 5000.0, 10000.0),
    "image_count": (0.0, 1.0, 2.0, 4.0, 8.0),
    "has_video": (0.0, 1.0),
    "story_word_count": (100.0, 400.0, 1000.0, 2000.0),
    "owner_campaign_count": (1.0, 2.0, 3.0, 5.0),
    "owner_credential_approved": (0.0, 1.0),
    "has_budget_report": (0.0, 1.0),
    "early_views": (0.0, 100.0, 500.0, 2000.0),
    "early_backers": (0.0, 5.0, 20.0, 50.0),
    "name_words": tuple(float(count) for count in range(1, 13)),
    "launch_month": tuple(float(month) for month in range(1, 13)),
    "launch_weekday": tuple(float(day) for day in range(7)),
}

# Ghi chú (giúp, kéo xuống) cho từng đặc trưng; đặc trưng khác dùng DEFAULT_FACTOR_NOTES.
FACTOR_NOTES: dict[str, tuple[str, str]] = {
    "category_id": (
        "Lĩnh vực này có tỷ lệ đạt mục tiêu cao hơn các lĩnh vực khác",
        "Lĩnh vực này có tỷ lệ đạt mục tiêu thấp hơn các lĩnh vực khác",
    ),
    "ks_category_id": (
        "Lĩnh vực này có tỷ lệ đạt mục tiêu cao hơn các lĩnh vực khác",
        "Lĩnh vực này có tỷ lệ đạt mục tiêu thấp hơn các lĩnh vực khác",
    ),
    "goal_amount": (
        "Mức mục tiêu này dễ đạt hơn mặt bằng chung",
        "Mức mục tiêu này khó đạt hơn mặt bằng chung",
    ),
    "duration_days": (
        "Thời gian kêu gọi này thuận lợi hơn mặt bằng chung",
        "Thời gian kêu gọi này kém thuận lợi hơn mặt bằng chung",
    ),
    "name_words": (
        "Độ dài tên chiến dịch đang hợp lý",
        "Tên chiến dịch quá ngắn hoặc quá dài so với các dự án đạt mục tiêu",
    ),
    "launch_month": (
        "Thời điểm bắt đầu này thuận lợi hơn trung bình",
        "Thời điểm bắt đầu này kém thuận lợi hơn trung bình",
    ),
    "launch_weekday": (
        "Thời điểm bắt đầu này thuận lợi hơn trung bình",
        "Thời điểm bắt đầu này kém thuận lợi hơn trung bình",
    ),
    "has_video": (
        "Có video giới thiệu: dự án có video thường đạt mục tiêu nhiều hơn",
        "Chưa có video giới thiệu: dự án có video thường đạt mục tiêu nhiều hơn",
    ),
    "owner_campaign_count": (
        "Chủ dự án đã có kinh nghiệm gây quỹ trước đó",
        "Dự án đầu tiên của chủ dự án thường khó đạt mục tiêu hơn",
    ),
}
DEFAULT_FACTOR_NOTES = (
    "Giá trị hiện tại làm tăng khả năng đạt mục tiêu",
    "Giá trị hiện tại làm giảm khả năng đạt mục tiêu",
)
# Chênh lệch nhỏ hơn nửa điểm phần trăm coi như không ảnh hưởng, không nêu thành yếu tố.
MIN_FACTOR_IMPACT = 0.005

MAX_DURATION_DAYS = 60
LONG_DURATION_CAVEAT = (
    "Thời hạn trên 60 ngày vượt mức tối đa hiện nay và ít có trong dữ liệu huấn luyện nên "
    "ước lượng kém chắc chắn hơn."
)

UNTRAINED_CATEGORY_CAVEAT = (
    "Dữ liệu huấn luyện không có lĩnh vực này nên ước lượng lấy trung bình trên các lĩnh vực "
    "mô hình đã học."
)

# Lĩnh vực Giáo dục có mô hình riêng (DonorsChoose: giáo viên xin tài trợ cho lớp học) vì
# Kickstarter chỉ có Publishing/Journalism — nhóm bán sản phẩm, không phải dự án giáo dục.
EDUCATION_CATEGORY = "Giáo dục"

# Ngày bắt đầu mặc định khi không gửi kèm (chiến dịch chưa chọn ngày): hôm nay theo giờ Việt Nam.
VIETNAM_UTC_OFFSET = timedelta(hours=7)

# Rule-of-thumb fallback used only when the trained model cannot be loaded. It starts
# from the base success rate of the training data and shifts the log-odds by
# hand-set amounts whose directions agree with the trained model (higher goal and
# longer duration lower the odds) and with common crowdfunding guidance. These are
# assumptions, not learned weights, so responses are marked ``fallback=True``.
DEFAULT_BASE_RATE = 0.4
REFERENCE_GOAL_VND = 100_000_000.0
REFERENCE_DURATION_DAYS = 30.0
HEURISTIC_PROBABILITY_BOUNDS = (0.02, 0.98)


def _read_json_value(path: Path) -> object | None:
    if not path.is_file():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def _read_json(path: Path) -> dict | None:
    data = _read_json_value(path)
    return data if isinstance(data, dict) else None


@lru_cache(maxsize=8)
def _load_metrics(path_str: str) -> dict | None:
    return _read_json(Path(path_str))


@lru_cache(maxsize=8)
def _load_model_artifacts(
    model_path_str: str, features_path_str: str
) -> tuple[Any | None, list[str] | None, str | None]:
    model_path = Path(model_path_str)
    try:
        model = joblib.load(model_path)
    except Exception:
        return None, None, None

    features: list[str] | None = None
    # success_features.json là một mảng tên đặc trưng theo đúng thứ tự lúc huấn luyện
    features_raw = _read_json_value(Path(features_path_str))
    if isinstance(features_raw, list):
        features = [str(item) for item in features_raw if isinstance(item, str)]

    version: str | None = None
    metadata = _read_json(model_path.with_suffix(".metadata.json"))
    if metadata and metadata.get("model_version"):
        version = str(metadata["model_version"])
    return model, features, version


class _CalibratedModel:
    """Mô hình chung kèm bước hiệu chỉnh xác suất ghi trong ``success_metrics.json``.

    Notebook (mục 2, ``calibration``) chọn cách hiệu chỉnh trên tập valid từ dự đoán ngoài mẫu của
    kiểm định chéo theo thời gian: ``platt`` (p' = σ(a · logit p + b)) hoặc ``isotonic`` (nội suy
    tuyến tính qua các điểm ``x`` → ``y``). Bọc ở đây để dự đoán, giải thích từng yếu tố và
    ``score_many`` cùng một thang.
    """

    def __init__(self, base: Any, calibration: dict) -> None:
        self._base = base
        self._method = calibration["method"]
        self._params = calibration

    def __getattr__(self, name: str) -> Any:
        return getattr(self._base, name)

    def predict_proba(self, rows: Any) -> np.ndarray:
        raw = np.asarray(self._base.predict_proba(rows), dtype=float)[:, 1]
        calibrated = _apply_calibration(raw, self._method, self._params)
        return np.column_stack([1.0 - calibrated, calibrated])


def _apply_calibration(p: np.ndarray, method: str, params: dict) -> np.ndarray:
    if method == "platt":
        clipped = np.clip(p, 1e-6, 1 - 1e-6)
        logit = np.log(clipped / (1 - clipped))
        return 1.0 / (1.0 + np.exp(-(float(params["a"]) * logit + float(params["b"]))))
    x = np.asarray(params["x"], dtype=float)
    y = np.asarray(params["y"], dtype=float)
    return np.interp(p, x, y)


def _calibration_of(metrics: dict | None) -> dict | None:
    """Tham số hiệu chỉnh hợp lệ trong metrics, hoặc None (không hiệu chỉnh)."""
    calibration = (metrics or {}).get("calibration")
    if not isinstance(calibration, dict) or not calibration.get("used"):
        return None
    method = calibration.get("method")
    try:
        if method == "platt":
            a, b = float(calibration["a"]), float(calibration["b"])
            return calibration if math.isfinite(a) and math.isfinite(b) and a > 0 else None
        if method == "isotonic":
            x = np.asarray(calibration["x"], dtype=float)
            y = np.asarray(calibration["y"], dtype=float)
            valid = (
                x.size >= 2
                and x.size == y.size
                and np.all(np.isfinite(x))
                and np.all(np.isfinite(y))
                and np.all(np.diff(x) > 0)
                and np.all(np.diff(y) >= 0)
                and y.min() >= 0
                and y.max() <= 1
            )
            return calibration if valid else None
    except (KeyError, TypeError, ValueError):
        return None
    return None


class PredictorService:
    """Predicts crowdfunding success probability with per-feature explanations."""

    def __init__(
        self,
        model_path: Path | str | None = None,
        metrics_path: Path | str | None = None,
        features_path: Path | str | None = None,
        education_dir: Path | str | None = None,
    ) -> None:
        self._model_path = Path(model_path) if model_path else settings.model_path
        self._metrics_path = Path(metrics_path) if metrics_path else settings.success_metrics_path
        self._features_path = (
            Path(features_path) if features_path else settings.success_features_path
        )
        # Mô hình Giáo dục nằm cạnh mô hình chung khi chỉ định thư mục/mô hình riêng (test, demo);
        # không thì theo cấu hình.
        folder = Path(education_dir) if education_dir else (
            Path(model_path).parent if model_path else None
        )
        if folder is not None:
            self._education_paths = (
                folder / "education_success_model.pkl",
                folder / "education_success_features.json",
                folder / "education_success_metrics.json",
            )
        else:
            self._education_paths = (
                settings.education_model_path,
                settings.education_features_path,
                settings.education_metrics_path,
            )

    def predict(
        self,
        features: PredictFeatures,
        campaign_id: str | None = None,
        history: list[PlatformOutcome] | None = None,
    ) -> PredictResponse:
        """Dự đoán của mô hình gốc, rồi hiệu chỉnh theo các dự án Góp Mầm đã kết thúc (nếu có)."""
        response = self._predict_base(features)
        if not history:
            return response
        # Import muộn: platform_learning dùng PredictorService để chấm các dự án trong lịch sử.
        from app.services.platform_learning import apply_platform_learning

        return apply_platform_learning(self, response, features, history)

    def score_many(self, rows: list[PredictFeatures], use_model: bool = True) -> np.ndarray:
        """Xác suất của mô hình gốc (không hiệu chỉnh) cho nhiều chiến dịch một lượt.

        ``use_model=False`` (hoặc không nạp được mô hình) thì dùng công thức kinh nghiệm, để
        các dự án lịch sử được chấm cùng thang với dự đoán đang hiệu chỉnh.
        """
        if not rows:
            return np.zeros(0, dtype=float)
        result = np.full(len(rows), np.nan)
        education = self.education_model() if use_model else None
        if education is not None:
            model, names, _, _ = education
            picked = [i for i, row in enumerate(rows) if self._is_education(row)]
            if picked:
                try:
                    matrix = [self._feature_vector(rows[i], names) for i in picked]
                    result[picked] = np.clip(
                        self._probabilities(model, matrix, None, None), 0.0, 1.0
                    )
                except Exception:
                    pass
        rest = [i for i in range(len(rows)) if not math.isfinite(result[i])]
        if rest:
            result[rest] = self._score_general([rows[i] for i in rest], use_model)
        return result

    def _general_model(
        self, metrics: dict | None
    ) -> tuple[Any | None, list[str] | None, str | None]:
        """Mô hình chung (đã bọc bước hiệu chỉnh nếu notebook chọn), đặc trưng, phiên bản."""
        model, trained_features, version = _load_model_artifacts(
            str(self._model_path), str(self._features_path)
        )
        calibration = _calibration_of(metrics)
        if model is not None and calibration is not None:
            model = _CalibratedModel(model, calibration)
        return model, trained_features, version

    def _score_general(self, rows: list[PredictFeatures], use_model: bool) -> np.ndarray:
        """Xác suất của mô hình chung (Kickstarter), hoặc công thức kinh nghiệm."""
        metrics = _load_metrics(str(self._metrics_path))
        if use_model:
            model, trained_features, _ = self._general_model(metrics)
            if model is not None:
                names = trained_features if trained_features else SUCCESS_FEATURES
                try:
                    matrix = [self._feature_vector(row, trained_features) for row in rows]
                    column = self._category_column(names)
                    options = [self._category_options(row, names, metrics)[0] for row in rows]
                    probabilities = self._probabilities(model, matrix, column, options)
                    if np.all(np.isfinite(probabilities)):
                        return np.clip(probabilities, 0.0, 1.0)
                except Exception:
                    pass
        return np.asarray([self._heuristic_probability(row, metrics) for row in rows])

    def model_available(self) -> bool:
        model, _, _ = _load_model_artifacts(str(self._model_path), str(self._features_path))
        return model is not None

    def base_rate(self) -> float:
        """Tỷ lệ dự án đạt mục tiêu trong dữ liệu huấn luyện (mặt bằng chung)."""
        return self._base_rate(_load_metrics(str(self._metrics_path)))

    def education_model(self) -> tuple[Any, list[str], str | None, dict] | None:
        """(mô hình, đặc trưng, phiên bản, metrics) của mô hình Giáo dục, hoặc None.

        Chỉ dùng khi file nạp được và notebook ghi ``recommended: true`` (mô hình Giáo dục chấm
        tập test DonorsChoose tốt hơn rõ so với mô hình Kickstarter); còn lại giữ mô hình chung.
        """
        model_path, features_path, metrics_path = self._education_paths
        if not model_path.is_file():
            return None
        model, names, version = _load_model_artifacts(str(model_path), str(features_path))
        metrics = _load_metrics(str(metrics_path))
        if model is None or not names or not isinstance(metrics, dict):
            return None
        if metrics.get("recommended") is not True:
            return None
        return model, names, version, metrics

    @staticmethod
    def _is_education(features: PredictFeatures) -> bool:
        """Lĩnh vực Giáo dục không gắn nhóm Kickstarter cụ thể (Xuất bản vẫn theo Publishing)."""
        if not 0 <= features.category_id < len(CATEGORIES):
            return False
        return CATEGORIES[features.category_id] == EDUCATION_CATEGORY and not (
            kickstarter_categories(features.category_name)
        )

    def _predict_education(
        self,
        features: PredictFeatures,
        model: Any,
        names: list[str],
        version: str | None,
        metrics: dict,
    ) -> PredictResponse:
        vector = self._feature_vector(features, names)
        probability = float(self._probabilities(model, [vector], None, None)[0])
        if not math.isfinite(probability):
            raise ValueError("non-finite probability")
        probability = max(0.0, min(1.0, probability))
        factors = self._explain(model, vector, names, (), (), probability)
        # Nguồn DonorsChoose và việc không xét thời hạn được trình bày ở metrics/tài liệu, không
        # ghi thành caveat trên thẻ dự đoán.
        caveats: list[str] = []
        if "duration_days" in names and features.duration_days > MAX_DURATION_DAYS:
            caveats.append(LONG_DURATION_CAVEAT)
        return self._build_response(
            probability=probability,
            model=version or type(model).__name__,
            fallback=False,
            metrics=metrics,
            factors=factors,
            caveats=caveats,
        )

    def _predict_base(self, features: PredictFeatures) -> PredictResponse:
        if self._is_education(features):
            education = self.education_model()
            if education is not None:
                try:
                    return self._predict_education(features, *education)
                except Exception:
                    pass
        metrics = _load_metrics(str(self._metrics_path))
        model, trained_features, version = self._general_model(metrics)

        names = trained_features if trained_features else SUCCESS_FEATURES
        vector = self._feature_vector(features, trained_features)

        if model is not None:
            try:
                column = self._category_column(names)
                options, untrained = self._category_options(features, names, metrics)
                probability = float(self._probabilities(model, [vector], column, [options])[0])
                if not math.isfinite(probability):
                    raise ValueError("non-finite probability")
                probability = max(0.0, min(1.0, probability))
                grid = self._category_grid(names, metrics)
                factors = self._explain(model, vector, names, options, grid, probability)
                caveats = [UNTRAINED_CATEGORY_CAVEAT] if untrained else []
                if features.duration_days > MAX_DURATION_DAYS:
                    caveats.append(LONG_DURATION_CAVEAT)
                return self._build_response(
                    probability=probability,
                    model=version or type(model).__name__,
                    fallback=False,
                    metrics=metrics,
                    factors=factors,
                    caveats=caveats,
                )
            except Exception:
                pass

        return self._heuristic_response(features, metrics)

    @staticmethod
    def _trained_category_ids(metrics: dict | None) -> tuple[float, ...]:
        """Category ids that had training samples (empty = unknown, treat every id as trained)."""
        dataset = metrics.get("dataset") if isinstance(metrics, dict) else None
        mapping = dataset.get("category_mapping") if isinstance(dataset, dict) else None
        if not isinstance(mapping, dict):
            return ()
        ids = {CATEGORY_IDS[name] for name in mapping.values() if name in CATEGORY_IDS}
        return tuple(float(index) for index in sorted(ids))

    @staticmethod
    def _category_column(names: list[str]) -> int | None:
        for name in CATEGORY_FEATURES:
            if name in names:
                return names.index(name)
        return None

    @staticmethod
    def _kickstarter_layout(metrics: dict | None) -> tuple[list[str], dict[str, str]]:
        """(15 nhóm Kickstarter theo thứ tự mã của mô hình, nhóm Kickstarter → nhóm chuẩn)."""
        dataset = metrics.get("dataset") if isinstance(metrics, dict) else None
        dataset = dataset if isinstance(dataset, dict) else {}
        listed = dataset.get("ks_categories")
        order = (
            [str(item) for item in listed]
            if isinstance(listed, list) and listed
            else list(KICKSTARTER_CATEGORIES)
        )
        mapping = dataset.get("category_mapping")
        groups = (
            {str(key): str(value) for key, value in mapping.items()}
            if isinstance(mapping, dict)
            else {}
        )
        return order, groups

    @classmethod
    def _category_grid(cls, names: list[str], metrics: dict | None) -> tuple[float, ...]:
        """Mọi mã lĩnh vực mô hình đã học (để so "what-if" và lấy trung bình khi chưa học)."""
        if "ks_category_id" in names:
            order, groups = cls._kickstarter_layout(metrics)
            learned = [i for i, name in enumerate(order) if not groups or name in groups]
            return tuple(float(index) for index in learned)
        if "category_id" in names:
            return cls._trained_category_ids(metrics) or tuple(
                float(index) for index in range(len(CATEGORIES))
            )
        return ()

    @classmethod
    def _category_options(
        cls, features: PredictFeatures, names: list[str], metrics: dict | None
    ) -> tuple[tuple[float, ...], bool]:
        """Các mã lĩnh vực để chấm một chiến dịch (lấy trung bình), và cờ "chưa học lĩnh vực này".

        Mô hình 15 nhóm: lĩnh vực có nhóm Kickstarter cụ thể (Âm nhạc → Music) dùng đúng nhóm đó;
        không thì lấy các nhóm thuộc nhóm chuẩn (Giáo dục → Publishing + Journalism); lĩnh vực
        không có nhóm tương ứng (Môi trường, Y tế, cộng đồng) lấy trung bình mọi nhóm đã học.
        Mô hình 6 nhóm: mã ``category_id`` chưa có mẫu cũng lấy trung bình các nhóm đã học — cây
        quyết định sẽ âm thầm chấm nó như mã liền kề nếu để nguyên.
        """
        grid = cls._category_grid(names, metrics)
        if "ks_category_id" in names:
            order, groups = cls._kickstarter_layout(metrics)
            index = {name: float(i) for i, name in enumerate(order)}
            specific = [index[name] for name in kickstarter_categories(features.category_name)]
            specific = [value for value in specific if value in grid]
            if specific:
                return tuple(specific), False
            canonical = (
                CATEGORIES[features.category_id]
                if 0 <= features.category_id < len(CATEGORIES)
                else None
            )
            in_group = [
                index[name]
                for name, group in groups.items()
                if group == canonical and name in index and index[name] in grid
            ]
            if in_group:
                return tuple(sorted(in_group)), False
            return grid, True
        if "category_id" in names:
            value = float(features.category_id)
            trained = cls._trained_category_ids(metrics)
            if trained and value not in trained:
                return trained, True
            return (value,), False
        return (), False

    @staticmethod
    def _probabilities(
        model: Any,
        rows: Any,
        column: int | None,
        options: list[tuple[float, ...]] | None,
    ) -> np.ndarray:
        """Xác suất thành công cho từng dòng.

        ``options[i]`` là các mã lĩnh vực để chấm dòng i: một mã thì chấm thẳng, nhiều mã thì lấy
        trung bình xác suất qua các mã đó (lĩnh vực ứng với nhiều nhóm, hoặc chưa có mẫu).
        """
        matrix = np.asarray(rows, dtype=float)

        def positive(batch: np.ndarray) -> np.ndarray:
            return np.asarray(model.predict_proba(batch), dtype=float)[:, 1]

        if column is None or not options or any(len(item) == 0 for item in options):
            return positive(matrix)
        sizes = np.asarray([len(item) for item in options])
        expanded = np.repeat(matrix, sizes, axis=0)
        expanded[:, column] = np.concatenate([np.asarray(item, dtype=float) for item in options])
        scores = positive(expanded)
        starts = np.concatenate(([0], np.cumsum(sizes)[:-1]))
        return np.add.reduceat(scores, starts) / sizes

    def _feature_vector(
        self, features: PredictFeatures, trained_features: list[str] | None
    ) -> list[float]:
        source = {
            "category_id": float(features.category_id),
            "goal_amount": max(float(features.goal_amount), 0.0),
            "duration_days": float(features.duration_days),
            "profile_score": float(features.profile_score),
            "content_length": float(features.content_length),
            "image_count": float(features.image_count),
            "has_video": float(features.has_video),
            "story_word_count": float(features.story_word_count),
            # Thứ tự dự án của chủ (1 = dự án đầu tiên); thiếu (0) coi như dự án đầu, như dữ liệu
            # huấn luyện Kickstarter không có giá trị 0.
            "owner_campaign_count": max(float(features.owner_campaign_count), 1.0),
            "owner_credential_approved": float(features.owner_credential_approved),
            "has_budget_report": float(features.has_budget_report),
            "early_views": float(features.early_views),
            "early_backers": float(features.early_backers),
            "name_words": float(features.name_words),
            **self._launch_calendar(features),
        }
        names = trained_features if trained_features else SUCCESS_FEATURES
        return [source.get(name, 0.0) for name in names]

    @staticmethod
    def _launch_calendar(features: PredictFeatures) -> dict[str, float]:
        """Tháng/thứ bắt đầu; thiếu thì lấy hôm nay theo giờ Việt Nam (0 = thứ Hai, như pandas)."""
        today = datetime.now(UTC) + VIETNAM_UTC_OFFSET
        month = features.launch_month if features.launch_month is not None else today.month
        weekday = (
            features.launch_weekday if features.launch_weekday is not None else today.weekday()
        )
        return {"launch_month": float(month), "launch_weekday": float(weekday)}

    def _explain(
        self,
        model: Any,
        vector: list[float],
        names: list[str],
        category_options: tuple[float, ...],
        category_grid: tuple[float, ...],
        probability: float,
    ) -> list[Factor]:
        """Per-campaign factors: how much each feature's *current value* moves the probability.

        ``weight`` is the change in probability (−1…1) against the average over the feature's
        reference values, everything else unchanged; the list is ordered by absolute impact.
        """
        actual = np.asarray(vector, dtype=float)
        column = self._category_column(names)
        factors: list[Factor] = []
        for index, name in enumerate(names):
            is_category = index == column
            grid = category_grid if is_category else REFERENCE_GRIDS.get(name)
            if not grid:
                continue
            try:
                rows = np.tile(actual, (len(grid), 1))
                rows[:, index] = grid
                # Đổi lĩnh vực: mỗi dòng chấm đúng một nhóm; đổi đặc trưng khác: giữ lĩnh vực.
                options = (
                    [(value,) for value in grid]
                    if is_category
                    else [category_options] * len(grid)
                )
                scores = self._probabilities(model, rows, column, options)
                reference = float(np.mean(scores))
            except Exception:
                continue
            impact = probability - reference
            if not math.isfinite(impact) or abs(impact) < MIN_FACTOR_IMPACT:
                continue
            helps, hurts = FACTOR_NOTES.get(name, DEFAULT_FACTOR_NOTES)
            factors.append(
                Factor(
                    feature=name,
                    label=FEATURE_LABELS.get(name, name),
                    direction="UP" if impact > 0 else "DOWN",
                    weight=round(impact, 6),
                    note=helps if impact > 0 else hurts,
                )
            )

        factors.sort(key=lambda factor: abs(factor.weight), reverse=True)
        return factors[:TOP_FACTORS]

    def _heuristic_probability(self, features: PredictFeatures, metrics: dict | None) -> float:
        base_rate = self._base_rate(metrics)
        terms = self._heuristic_terms(features)
        log_odds = math.log(base_rate / (1.0 - base_rate)) + sum(adj for _, adj, _ in terms)
        low, high = HEURISTIC_PROBABILITY_BOUNDS
        return max(low, min(high, 1.0 / (1.0 + math.exp(-log_odds))))

    def _heuristic_response(
        self, features: PredictFeatures, metrics: dict | None
    ) -> PredictResponse:
        terms = self._heuristic_terms(features)
        probability = self._heuristic_probability(features, metrics)

        factors = [
            Factor(
                feature=name,
                label=FEATURE_LABELS.get(name, name),
                direction="UP" if adj > 0 else "DOWN",
                weight=round(adj, 6),
                note=note,
            )
            for name, adj, note in terms
            if adj != 0.0
        ]
        factors.sort(key=lambda factor: abs(factor.weight), reverse=True)
        return self._build_response(
            probability=probability,
            model=None,
            fallback=True,
            metrics=metrics,
            factors=factors[:TOP_FACTORS],
        )

    @staticmethod
    def _base_rate(metrics: dict | None) -> float:
        dataset = metrics.get("dataset") if isinstance(metrics, dict) else None
        rate = dataset.get("success_rate") if isinstance(dataset, dict) else None
        try:
            value = float(rate) if rate is not None else DEFAULT_BASE_RATE
        except (TypeError, ValueError):
            value = DEFAULT_BASE_RATE
        return value if 0.05 <= value <= 0.95 else DEFAULT_BASE_RATE

    @staticmethod
    def _heuristic_terms(features: PredictFeatures) -> list[tuple[str, float, str]]:
        """Log-odds shifts per feature: (feature, shift, note for this campaign)."""

        def finite(value: object) -> float:
            try:
                result = float(value)
            except (TypeError, ValueError):
                return 0.0
            return result if math.isfinite(result) else 0.0

        def clip(value: float, low: float, high: float) -> float:
            return max(low, min(high, value))

        terms: list[tuple[str, float, str]] = []

        goal = finite(features.goal_amount)
        if goal > 0:
            adj = clip(-0.5 * math.log10(goal / REFERENCE_GOAL_VND), -1.0, 0.75)
            note = (
                "Mục tiêu vừa sức so với các dự án tương tự"
                if adj >= 0
                else "Mục tiêu lớn làm giảm khả năng đạt đủ"
            )
            terms.append(("goal_amount", adj, note))

        duration = finite(features.duration_days)
        if duration > 0:
            excess = (duration - REFERENCE_DURATION_DAYS) / REFERENCE_DURATION_DAYS
            adj = clip(-0.4 * excess, -0.8, 0.2)
            note = (
                "Thời gian kêu gọi gọn giúp giữ đà ủng hộ"
                if adj >= 0
                else "Kêu gọi quá dài thường làm giảm động lực ủng hộ"
            )
            terms.append(("duration_days", adj, note))

        profile = clip(finite(features.profile_score), 0.0, 100.0) / 100.0
        terms.append((
            "profile_score",
            0.6 * (profile - 0.5),
            "Hồ sơ đầy đủ giúp tăng uy tín" if profile >= 0.5 else "Hồ sơ còn thiếu thông tin",
        ))

        images = clip(finite(features.image_count), 0.0, 4.0)
        terms.append((
            "image_count",
            0.3 * images / 4.0 - 0.1,
            "Có ảnh thực tế minh họa dự án" if images >= 2 else "Còn ít hình ảnh minh họa",
        ))

        if features.has_video:
            terms.append(("has_video", 0.25, "Có video giới thiệu"))
        terms.append((
            "has_budget_report",
            0.2 if features.has_budget_report else -0.1,
            "Có kế hoạch ngân sách theo mốc"
            if features.has_budget_report
            else "Chưa có kế hoạch ngân sách theo mốc",
        ))
        if features.owner_credential_approved:
            terms.append(("owner_credential_approved", 0.1, "Chủ dự án đã xác minh tài khoản"))

        backers = clip(finite(features.early_backers), 0.0, 10.0)
        if backers > 0:
            terms.append(("early_backers", 0.4 * backers / 10.0, "Đã có người ủng hộ ngay từ đầu"))
        return terms

    def _build_response(
        self,
        probability: float,
        model: str | None,
        fallback: bool,
        metrics: dict | None,
        factors: list[Factor],
        caveats: list[str] | None = None,
    ) -> PredictResponse:
        prediction = "LIKELY" if probability >= 0.5 else "UNLIKELY"
        confidence = round(2.0 * abs(probability - 0.5), 6)
        return PredictResponse(
            caveats=caveats or [],
            probability=round(probability, 6),
            prediction=prediction,
            confidence=confidence,
            model=model,
            fallback=fallback,
            metrics=metrics,
            factors=factors,
        )
