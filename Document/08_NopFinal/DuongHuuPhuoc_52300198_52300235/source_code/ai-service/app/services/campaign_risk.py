"""Rủi ro theo đặc điểm chiến dịch: giống các dự án từng bị Kickstarter đình chỉ đến mức nào.

Mô hình học trên bộ Kaggle ``ks-projects-201801`` với nhãn ``state = suspended`` (Kickstarter
đình chỉ vì vi phạm quy định, trong đó có lừa đảo), chỉ dùng thông tin có lúc tạo chiến dịch
(lĩnh vực, mục tiêu, thời hạn, độ dài tên, tháng/thứ bắt đầu) — mục 3b của
``notebooks/train_real_data_colab.ipynb`` tới bản ``real.8`` (chưa lần nào đạt điều kiện
xuất nên đã gỡ khỏi notebook ở ``real.9``; xem lịch sử Git). Vì nhãn rất hiếm, xác suất được
đổi thành **phân vị** so với phân phối điểm lúc huấn luyện ("rủi ro hơn X% dự án").

Đây là tín hiệu lúc duyệt, khác hẳn mô hình giao dịch IEEE-CIS: nó không nhìn hành vi ủng hộ mà
nhìn bản thân chiến dịch. Thiếu file mô hình (chưa chạy notebook) thì trả ``None`` và hệ thống
chạy như cũ.
"""

from __future__ import annotations

import json
import math
from functools import lru_cache
from pathlib import Path
from typing import Any

import joblib
import numpy as np

from app.core.config import settings
from app.services.catalog import (
    CATEGORIES,
    KICKSTARTER_CATEGORIES,
    canonical_category,
    kickstarter_categories,
)

# Đặc trưng bắt buộc phải có trong yêu cầu thì mới chấm (yêu cầu cấp người dùng không có).
REQUIRED_FEATURES = ("goal_amount", "duration_days")
CATEGORY_FEATURE = "ks_category_id"
# Ngưỡng phân vị để mô hình tự gắn cờ chiến dịch. Notebook chọn ngưỡng trên tập valid sao cho nhóm
# bị gắn cờ có tỷ lệ bị đình chỉ gấp ít nhất SUSPENSION_MIN_LIFT lần mặt bằng và ghi vào
# ``alert_percentile`` của metrics; thiếu thì chỉ gắn cờ 1% rủi ro cao nhất.
DEFAULT_ALERT_PERCENTILE = 0.99
MIN_ALERT_PERCENTILE = 0.9


def _read_json(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


@lru_cache(maxsize=4)
def load_campaign_risk_artifacts(
    model_path: str, features_path: str, reference_path: str, metrics_path: str
) -> tuple[Any | None, list[str], np.ndarray | None, dict]:
    """(mô hình, thứ tự đặc trưng, phân vị tham chiếu, metrics); thiếu/hỏng thì mô hình là None."""
    try:
        model = joblib.load(Path(model_path))
    except Exception:
        return None, [], None, {}
    features = _read_json(Path(features_path))
    reference = _read_json(Path(reference_path))
    metrics = _read_json(Path(metrics_path)) or {}
    if not isinstance(features, list) or not features or not hasattr(model, "predict_proba"):
        return None, [], None, {}
    try:
        quantiles = np.sort(np.asarray(reference["quantiles"], dtype=float))
    except Exception:
        return None, [], None, {}
    if quantiles.size < 2 or not np.all(np.isfinite(quantiles)):
        return None, [], None, {}
    names = [str(name) for name in features]
    return model, names, quantiles, metrics if isinstance(metrics, dict) else {}


class CampaignRiskService:
    def __init__(
        self,
        model_path: Path | str | None = None,
        features_path: Path | str | None = None,
        reference_path: Path | str | None = None,
        metrics_path: Path | str | None = None,
    ) -> None:
        self._paths = (
            str(model_path or settings.campaign_risk_model_path),
            str(features_path or settings.campaign_risk_features_path),
            str(reference_path or settings.campaign_risk_reference_path),
            str(metrics_path or settings.campaign_risk_metrics_path),
        )

    def artifacts(self) -> tuple[Any | None, list[str], np.ndarray | None, dict]:
        return load_campaign_risk_artifacts(*self._paths)

    def model_available(self) -> bool:
        return self.artifacts()[0] is not None

    def version(self) -> str | None:
        model, _, _, metrics = self.artifacts()
        version = metrics.get("model_version") if model is not None else None
        return str(version) if version else None

    def alert_percentile(self) -> float | None:
        """Phân vị từ đó mô hình tự gắn cờ chiến dịch; None khi chưa có mô hình."""
        model, _, _, metrics = self.artifacts()
        if model is None:
            return None
        try:
            value = float(metrics.get("alert_percentile"))
        except (TypeError, ValueError):
            return DEFAULT_ALERT_PERCENTILE
        if not math.isfinite(value) or not MIN_ALERT_PERCENTILE <= value < 1.0:
            return DEFAULT_ALERT_PERCENTILE
        return value

    def percentile(
        self, features: dict[str, float], category_name: str | None = None
    ) -> float | None:
        """Phân vị rủi ro 0–1; None khi chưa có mô hình hoặc thiếu thông tin chiến dịch."""
        model, names, quantiles, metrics = self.artifacts()
        if model is None or quantiles is None:
            return None
        values: dict[str, float] = {}
        for name, raw in features.items():
            try:
                value = float(raw)
            except (TypeError, ValueError):
                continue
            if math.isfinite(value):
                values[name] = value
        if any(name not in values for name in REQUIRED_FEATURES):
            return None
        options = self._category_options(category_name, values.get("category_id"), metrics)
        try:
            rows = []
            for option in options:
                row = [values.get(name, np.nan) for name in names]
                if CATEGORY_FEATURE in names:
                    row[names.index(CATEGORY_FEATURE)] = option
                rows.append(row)
            probabilities = np.asarray(model.predict_proba(np.asarray(rows, dtype=float)))[:, 1]
            probability = float(np.mean(probabilities))
        except Exception:
            return None
        if not math.isfinite(probability):
            return None
        rank = float(np.searchsorted(quantiles, probability, side="right"))
        return max(0.0, min(1.0, rank / quantiles.size))

    @staticmethod
    def _category_options(
        category_name: str | None, category_id: float | None, metrics: dict
    ) -> list[float]:
        """Mã nhóm Kickstarter để chấm; lĩnh vực nhiều nhóm (hoặc không rõ) lấy trung bình."""
        dataset = metrics.get("dataset") if isinstance(metrics.get("dataset"), dict) else {}
        order = dataset.get("ks_categories") or KICKSTARTER_CATEGORIES
        order = [str(item) for item in order]
        index = {name: float(i) for i, name in enumerate(order)}
        specific = [index[name] for name in kickstarter_categories(category_name) if name in index]
        if specific:
            return specific
        mapping = dataset.get("category_mapping")
        mapping = mapping if isinstance(mapping, dict) else {}
        group = canonical_category(category_name)
        if group is None and category_id is not None:
            position = int(category_id)
            group = CATEGORIES[position] if 0 <= position < len(CATEGORIES) else None
        in_group = [
            index[name] for name, value in mapping.items() if value == group and name in index
        ]
        return sorted(in_group) or list(index.values())
