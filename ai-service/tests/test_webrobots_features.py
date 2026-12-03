"""Mô hình có thêm has_video, owner_campaign_count (từ 2026.12-real.4, dữ liệu Web Robots)."""

import json
from pathlib import Path

import joblib
import numpy as np
import pytest
from sklearn.ensemble import HistGradientBoostingClassifier

from app.schemas.predict import PlatformOutcome, PredictFeatures
from app.services.catalog import KICKSTARTER_CATEGORIES
from app.services.predictor import PredictorService

FEATURES = [
    "ks_category_id",
    "goal_amount",
    "duration_days",
    "name_words",
    "launch_month",
    "launch_weekday",
    "has_video",
    "owner_campaign_count",
]


@pytest.fixture(scope="module")
def service(tmp_path_factory: pytest.TempPathFactory) -> PredictorService:
    """Mô hình nhỏ học trên dữ liệu giả: có video và chủ dự án có kinh nghiệm thì dễ đạt hơn."""
    rng = np.random.default_rng(7)
    n = 6000
    X = np.column_stack(
        [
            rng.integers(0, len(KICKSTARTER_CATEGORIES), n),
            rng.choice([1e7, 5e7, 2e8, 1e9], n),
            rng.choice([15, 30, 45, 60], n),
            rng.integers(2, 12, n),
            rng.integers(1, 13, n),
            rng.integers(0, 7, n),
            rng.integers(0, 2, n),
            rng.choice([1, 1, 1, 2, 3, 6], n),
        ]
    ).astype(float)
    logit = -0.3 + 1.2 * X[:, 6] + 0.6 * np.log(X[:, 7]) - 0.4 * np.log(X[:, 1] / 5e7)
    y = (rng.random(n) < 1 / (1 + np.exp(-logit))).astype(int)
    model = HistGradientBoostingClassifier(max_iter=80, categorical_features=[0], random_state=0)
    model.fit(X, y)

    folder: Path = tmp_path_factory.mktemp("models")
    joblib.dump(model, folder / "success_model.pkl")
    (folder / "success_features.json").write_text(json.dumps(FEATURES), "utf-8")
    (folder / "success_model.metadata.json").write_text(
        json.dumps({"model_version": "test-real.4", "features": FEATURES}), "utf-8"
    )
    mapping = {name: "Văn hóa" for name in KICKSTARTER_CATEGORIES}
    (folder / "success_metrics.json").write_text(
        json.dumps(
            {
                "model_version": "test-real.4",
                "features": FEATURES,
                "dataset": {
                    "success_rate": float(y.mean()),
                    "ks_categories": KICKSTARTER_CATEGORIES,
                    "category_mapping": mapping,
                },
            },
            ensure_ascii=False,
        ),
        "utf-8",
    )
    return PredictorService(
        folder / "success_model.pkl",
        folder / "success_metrics.json",
        folder / "success_features.json",
    )


def _features(**changes: object) -> PredictFeatures:
    values: dict[str, object] = {
        "category_id": 4,
        "category_name": "Âm nhạc",
        "goal_amount": 50_000_000,
        "duration_days": 30,
        "name_words": 6,
        "launch_month": 6,
        "launch_weekday": 1,
        "owner_campaign_count": 1,
    }
    values.update(changes)
    return PredictFeatures(**values)


def test_video_and_experience_raise_probability(service: PredictorService) -> None:
    base = service.predict(_features()).probability
    assert service.predict(_features(has_video=True)).probability > base
    assert service.predict(_features(owner_campaign_count=5)).probability > base


def test_missing_owner_count_is_treated_as_first_project(service: PredictorService) -> None:
    first = service.predict(_features(owner_campaign_count=1))
    missing = service.predict(_features(owner_campaign_count=0))
    assert missing.probability == first.probability


def test_explains_new_features_with_their_own_notes(service: PredictorService) -> None:
    result = service.predict(_features(has_video=False, owner_campaign_count=1))
    notes = {factor.feature: factor.note for factor in result.factors}
    assert "has_video" in notes and notes["has_video"].startswith("Chưa có video")
    assert "owner_campaign_count" in notes
    assert notes["owner_campaign_count"].startswith("Dự án đầu tiên")


def test_platform_content_effect_is_merged_with_model_factor(service: PredictorService) -> None:
    """Lịch sử Góp Mầm học được ảnh hưởng của video: không được nêu "video" hai lần."""
    history = [
        PlatformOutcome(
            campaign_id=f"p{index}",
            title=f"Dự án {index}",
            features=_features(has_video=index % 2 == 0),
            reached=index % 2 == 0,
            raised=1.0,
        )
        for index in range(40)
    ]
    result = service.predict(_features(has_video=True), history=history)
    assert result.platform is not None
    features = [factor.feature for factor in result.factors]
    assert features.count("has_video") == 1
