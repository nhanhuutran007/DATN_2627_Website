"""Mô hình rủi ro lúc duyệt (dự án giống các dự án từng bị Kickstarter đình chỉ)."""

from __future__ import annotations

import json

import joblib
import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier

from app.services.campaign_risk import CampaignRiskService, load_campaign_risk_artifacts
from app.services.catalog import KICKSTARTER_CATEGORIES
from app.services.fraud_detector import FraudDetectorService

FEATURES = [
    "ks_category_id",
    "goal_amount",
    "duration_days",
    "name_words",
    "launch_month",
    "launch_weekday",
]


def _write_artifacts(tmp_path) -> CampaignRiskService:
    """Mô hình nhỏ: mục tiêu rất lớn + tên rất ngắn = "bị đình chỉ"."""
    rng = np.random.default_rng(0)
    n = 4000
    goal = rng.lognormal(mean=np.log(1e8), sigma=1.5, size=n)
    words = rng.integers(1, 12, size=n)
    X = np.column_stack(
        [
            rng.integers(0, len(KICKSTARTER_CATEGORIES), size=n),
            goal,
            rng.integers(10, 60, size=n),
            words,
            rng.integers(1, 13, size=n),
            rng.integers(0, 7, size=n),
        ]
    ).astype(float)
    y = ((goal > 1e9) & (words <= 3)).astype(int)
    model = HistGradientBoostingClassifier(max_iter=50, random_state=0).fit(X, y)
    joblib.dump(model, tmp_path / "model.pkl")
    (tmp_path / "features.json").write_text(json.dumps(FEATURES), encoding="utf-8")
    scores = model.predict_proba(X)[:, 1]
    (tmp_path / "reference.json").write_text(
        json.dumps({"quantiles": np.quantile(scores, np.linspace(0, 1, 101)).tolist()}),
        encoding="utf-8",
    )
    (tmp_path / "metrics.json").write_text(
        json.dumps(
            {"model_version": "test.1", "dataset": {"ks_categories": KICKSTARTER_CATEGORIES}}
        ),
        encoding="utf-8",
    )
    load_campaign_risk_artifacts.cache_clear()
    return CampaignRiskService(
        tmp_path / "model.pkl",
        tmp_path / "features.json",
        tmp_path / "reference.json",
        tmp_path / "metrics.json",
    )


def _campaign(goal: float, words: int) -> dict[str, float]:
    return {
        "goal_amount": goal,
        "duration_days": 30,
        "name_words": words,
        "launch_month": 6,
        "launch_weekday": 2,
    }


def test_percentile_ranks_suspicious_profile_higher(tmp_path) -> None:
    service = _write_artifacts(tmp_path)
    risky = service.percentile(_campaign(5e9, 2), "Công nghệ")
    normal = service.percentile(_campaign(5e7, 8), "Công nghệ")
    assert risky is not None and normal is not None
    assert risky >= 0.9
    assert normal < risky
    assert service.version() == "test.1"


def test_missing_campaign_fields_or_model_returns_none(tmp_path) -> None:
    service = _write_artifacts(tmp_path)
    assert service.percentile({"contribution_count_1h": 3}) is None
    missing = CampaignRiskService(
        tmp_path / "missing.pkl", tmp_path / "f.json", tmp_path / "r.json", tmp_path / "m.json"
    )
    assert missing.percentile(_campaign(5e9, 2)) is None
    assert missing.model_available() is False


def test_unknown_category_averages_over_all_groups(tmp_path) -> None:
    service = _write_artifacts(tmp_path)
    assert service.percentile(_campaign(5e9, 2), "Lĩnh vực lạ") is not None


def test_fraud_score_adds_suspension_reason_only_for_campaigns(tmp_path) -> None:
    detector = FraudDetectorService(
        classifier_path=tmp_path / "missing.pkl",
        reference_path=tmp_path / "missing.json",
        campaign_risk=_write_artifacts(tmp_path),
    )
    features = {**_campaign(5e9, 2), "amount_z_score": 1.6, "amount_max_median_ratio": 10}

    response = detector.score("CAMPAIGN", "c-1", features, category_name="Công nghệ")
    groups = {reason.group for reason in response.reasons}
    assert "ML_SUSPENSION_PATTERN" in groups
    assert response.method == "ENSEMBLE"
    # Mô hình chỉ cộng thêm 25%: luật 0,32 + mô hình ~1 → mức Vừa, không tự lên Cao.
    assert response.level == "MEDIUM"
    assert "suspension_risk_percentile" in response.evidences
    assert "goal_amount" not in response.evidences

    user = detector.score("USER", "u-1", features)
    assert "ML_SUSPENSION_PATTERN" not in {reason.group for reason in user.reasons}


def test_flagged_profile_alone_reaches_medium_but_never_high(tmp_path) -> None:
    # Lúc duyệt chưa có giao dịch: luật = 0. Trước đây phần 25% của mô hình không bao giờ chạm mức
    # Vừa (0,35) nên mô hình không đóng góp gì vào cảnh báo.
    detector = FraudDetectorService(
        classifier_path=tmp_path / "missing.pkl",
        reference_path=tmp_path / "missing.json",
        campaign_risk=_write_artifacts(tmp_path),
    )
    flagged = detector.score("CAMPAIGN", "c-1", _campaign(5e9, 2), category_name="Công nghệ")
    assert flagged.level == "MEDIUM"
    assert flagged.risk_score == 0.35
    assert [reason.group for reason in flagged.reasons] == ["ML_SUSPENSION_PATTERN"]

    normal = detector.score("CAMPAIGN", "c-2", _campaign(5e7, 8), category_name="Công nghệ")
    assert normal.level == "LOW"
    assert "ML_SUSPENSION_PATTERN" not in {reason.group for reason in normal.reasons}


def test_alert_percentile_comes_from_metrics(tmp_path) -> None:
    service = _write_artifacts(tmp_path)
    assert service.alert_percentile() == 0.99  # metrics không ghi → mặc định
    metrics = json.loads((tmp_path / "metrics.json").read_text(encoding="utf-8"))
    for value, expected in ((0.98, 0.98), (0.5, 0.99), ("x", 0.99)):
        metrics["alert_percentile"] = value
        (tmp_path / "metrics.json").write_text(json.dumps(metrics), encoding="utf-8")
        load_campaign_risk_artifacts.cache_clear()
        assert service.alert_percentile() == expected
    missing = CampaignRiskService(
        tmp_path / "missing.pkl", tmp_path / "f.json", tmp_path / "r.json", tmp_path / "m.json"
    )
    assert missing.alert_percentile() is None
