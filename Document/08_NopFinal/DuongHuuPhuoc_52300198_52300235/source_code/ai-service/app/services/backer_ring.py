"""Mô hình nhóm tài khoản ảo: cách cam kết của cả chiến dịch giống nhóm tài khoản ảo đến mức nào.

Không có bộ dữ liệu gian lận gây quỹ công khai nào có hành vi người ủng hộ, nên mô hình học trên
dữ liệu **mô phỏng** có nhãn của ``scripts/simulate_pledge_fraud.py`` (huấn luyện bằng
``scripts/train_backer_ring_model.py``): ba kiểu bình thường và ba kiểu gian lận mà luật đã bắt
được. Mục đích là bắt các nhóm cố tình né từng ngưỡng luật (mỗi tài khoản một IP, quá 7 ngày tuổi,
cam kết rải rác) bằng cách nhìn nhiều dấu hiệu nhỏ cùng lúc.

Vì học trên giả định của nhóm, mô hình **không bao giờ tự đẩy lên mức Cao**: chiến dịch bị gắn cờ
chỉ được nâng lên tối thiểu mức Vừa để quản trị viên xem lại. Xác suất được đổi thành phân vị so
với các chiến dịch bình thường của tập kiểm định; ngưỡng gắn cờ ghi trong file tham chiếu. Thiếu
file mô hình thì trả ``None`` và hệ thống chạy như cũ.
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

# Thứ tự đặc trưng đưa vào mô hình. Tên khớp đặc trưng backend gửi (pledge-integrity.service.ts);
# các tên ``ring_*`` chỉ dùng cho mô hình này.
RING_FEATURES = (
    "integrity_backer_count",
    "backers_shared_ip_owner",
    "backers_shared_ip_max_group",
    "backers_device_switch_max",
    "backers_shared_ip_dormant_max",
    "single_campaign_backer_ratio",
    "ring_one_other_ratio",
    "ring_single_amount_share",
    "ring_one_other_amount_share",
    "pledge_burst_ratio",
    "ring_burst_24h_ratio",
    "ring_burst_7d_ratio",
    "ring_top_amount_share",
    "ring_log_mean_median_gap",
    "backers_shared_ip_owner_amount_share",
    "backers_shared_ip_group_amount_share",
    "new_account_amount_share",
    "new_account_backer_ratio",
    "unpaid_pledge_ratio",
)
# Không dùng tuổi tài khoản tuyệt đối (dưới 45 ngày, trung vị tuổi): trên nền tảng mới mở mọi
# tài khoản đều trẻ; trên kịch bản đó báo nhầm 10,5% so với 6,7% khi bỏ (mô phỏng 18/12/2026).
# Chỉ có khi đã yêu cầu thanh toán; thiếu thì để mô hình cây tự xử lý (NaN).
OPTIONAL_FEATURES = frozenset({"unpaid_pledge_ratio"})
# Cần đủ người cam kết thì các tỷ lệ mới có nghĩa (như INTEGRITY_MIN_BACKERS).
MIN_BACKERS = 5
# Ngưỡng phân vị mặc định khi file tham chiếu không ghi; không cho thấp hơn mức sàn.
DEFAULT_ALERT_PERCENTILE = 0.97
MIN_ALERT_PERCENTILE = 0.9


@lru_cache(maxsize=4)
def load_backer_ring_artifacts(
    model_path: str, reference_path: str
) -> tuple[Any | None, list[str], np.ndarray | None, dict]:
    """(mô hình, thứ tự đặc trưng, phân vị tham chiếu, thông tin); hỏng thì mô hình là None."""
    try:
        model = joblib.load(Path(model_path))
        reference = json.loads(Path(reference_path).read_text(encoding="utf-8"))
        names = [str(name) for name in reference["features"]]
        quantiles = np.sort(np.asarray(reference["quantiles"], dtype=float))
    except Exception:
        return None, [], None, {}
    if (
        not hasattr(model, "predict_proba")
        or names != list(RING_FEATURES)
        or quantiles.size < 2
        or not np.all(np.isfinite(quantiles))
    ):
        return None, [], None, {}
    return model, names, quantiles, reference if isinstance(reference, dict) else {}


def _as_finite(value: object) -> float | None:
    try:
        result = float(value) if value is not None else None
    except (TypeError, ValueError):
        return None
    if result is None or not math.isfinite(result):
        return None
    return result


class BackerRingService:
    def __init__(
        self, model_path: Path | str | None = None, reference_path: Path | str | None = None
    ) -> None:
        self._model_path = Path(model_path) if model_path else settings.backer_ring_model_path
        self._reference_path = (
            Path(reference_path) if reference_path else settings.backer_ring_reference_path
        )

    def _artifacts(self) -> tuple[Any | None, list[str], np.ndarray | None, dict]:
        return load_backer_ring_artifacts(str(self._model_path), str(self._reference_path))

    def percentile(self, features: dict[str, float]) -> float | None:
        """Phân vị so với chiến dịch bình thường (0–1); None khi thiếu mô hình hay đặc trưng."""
        model, names, quantiles, _ = self._artifacts()
        if model is None or quantiles is None:
            return None
        backers = _as_finite(features.get("integrity_backer_count"))
        if backers is None or backers < MIN_BACKERS:
            return None
        vector: list[float] = []
        for name in names:
            value = _as_finite(features.get(name))
            if value is None and name not in OPTIONAL_FEATURES:
                return None
            vector.append(np.nan if value is None else value)
        try:
            probability = float(model.predict_proba(np.asarray([vector], dtype=float))[0, 1])
        except Exception:
            return None
        if not math.isfinite(probability):
            return None
        rank = np.searchsorted(quantiles, probability, side="right") / quantiles.size
        return max(0.0, min(1.0, float(rank)))

    def alert_percentile(self) -> float | None:
        model, _, _, reference = self._artifacts()
        if model is None:
            return None
        value = _as_finite(reference.get("alert_percentile"))
        if value is None:
            return DEFAULT_ALERT_PERCENTILE
        return max(MIN_ALERT_PERCENTILE, min(0.999, value))

    def version(self) -> str | None:
        model, _, _, reference = self._artifacts()
        if model is None:
            return None
        version = reference.get("version")
        return str(version) if version else None
