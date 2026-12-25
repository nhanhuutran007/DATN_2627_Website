from app.schemas.predict import PredictFeatures
from app.services.predictor import PredictorService


def _sample_features() -> PredictFeatures:
    return PredictFeatures(
        category_id=2,
        goal_amount=120_000_000,
        duration_days=45,
        profile_score=85,
        content_length=6000,
        image_count=8,
        has_video=True,
        story_word_count=1800,
        owner_campaign_count=2,
        owner_credential_approved=True,
        has_budget_report=True,
        early_views=1200,
        early_backers=18,
    )


def test_predict_returns_valid_range() -> None:
    service = PredictorService()
    response = service.predict(_sample_features())

    assert 0.0 <= response.probability <= 1.0
    assert response.prediction in {"LIKELY", "UNLIKELY"}
    assert 0.0 <= response.confidence <= 1.0
    assert response.factors


def test_predict_fallback_when_model_path_invalid() -> None:
    service = PredictorService(
        model_path="definitely/missing/success_model.pkl",
        features_path="definitely/missing/success_features.json",
        metrics_path="definitely/missing/success_metrics.json",
    )
    response = service.predict(_sample_features())

    assert response.fallback is True
    assert response.model is None
    assert 0.0 <= response.probability <= 1.0
    assert response.prediction in {"LIKELY", "UNLIKELY"}

def test_predict_uses_trained_feature_subset(tmp_path) -> None:
    # Mô hình huấn luyện trên tập đặc trưng nhỏ hơn (vd. notebook Kickstarter) phải được dùng thật,
    # không rơi về heuristic vì lệch số cột.
    import json

    import joblib
    import numpy as np
    from sklearn.ensemble import RandomForestClassifier

    names = ["category_id", "goal_amount", "duration_days"]
    rng = np.random.default_rng(0)
    x = np.column_stack(
        [rng.integers(0, 6, 200), rng.uniform(1e6, 5e8, 200), rng.integers(7, 90, 200)]
    )
    y = (x[:, 1] < 2e8).astype(int)
    model = RandomForestClassifier(n_estimators=10, random_state=0).fit(x, y)
    joblib.dump(model, tmp_path / "success_model.pkl")
    (tmp_path / "success_features.json").write_text(json.dumps(names), encoding="utf-8")

    service = PredictorService(
        model_path=tmp_path / "success_model.pkl",
        features_path=tmp_path / "success_features.json",
        metrics_path=tmp_path / "missing_metrics.json",
    )
    response = service.predict(_sample_features())

    assert response.fallback is False
    assert {factor.feature for factor in response.factors} <= set(names)


CALENDAR_FEATURES = [
    "category_id",
    "goal_amount",
    "duration_days",
    "name_words",
    "launch_month",
    "launch_weekday",
]


def _calendar_model_service(tmp_path) -> PredictorService:
    """Mô hình 6 đặc trưng (như notebook 2026.11): thành công khi bắt đầu tháng 11–12."""
    import json

    import joblib
    import numpy as np
    from sklearn.ensemble import RandomForestClassifier

    rng = np.random.default_rng(1)
    n = 600
    x = np.column_stack(
        [
            rng.integers(0, 6, n),
            rng.uniform(1e6, 5e8, n),
            rng.integers(7, 90, n),
            rng.integers(1, 15, n),
            rng.integers(1, 13, n),
            rng.integers(0, 7, n),
        ]
    )
    y = (x[:, 4] >= 11).astype(int)
    model = RandomForestClassifier(n_estimators=20, random_state=0).fit(x, y)
    joblib.dump(model, tmp_path / "success_model.pkl")
    (tmp_path / "success_features.json").write_text(json.dumps(CALENDAR_FEATURES), encoding="utf-8")
    return PredictorService(
        model_path=tmp_path / "success_model.pkl",
        features_path=tmp_path / "success_features.json",
        metrics_path=tmp_path / "missing_metrics.json",
    )


def test_vector_follows_trained_order_with_calendar_features() -> None:
    service = PredictorService()
    features = PredictFeatures(
        category_id=4, goal_amount=10_000_000, duration_days=20,
        name_words=7, launch_month=11, launch_weekday=1,
    )

    vector = service._feature_vector(features, CALENDAR_FEATURES)

    assert vector == [4.0, 10_000_000.0, 20.0, 7.0, 11.0, 1.0]


def test_missing_launch_date_defaults_to_today() -> None:
    service = PredictorService()

    vector = service._feature_vector(PredictFeatures(), ["launch_month", "launch_weekday"])

    assert 1 <= vector[0] <= 12
    assert 0 <= vector[1] <= 6


def test_cyclic_feature_direction_compares_with_average(tmp_path) -> None:
    service = _calendar_model_service(tmp_path)
    base = {"category_id": 2, "goal_amount": 50_000_000, "duration_days": 30, "name_words": 6}

    good = service.predict(PredictFeatures(launch_month=12, launch_weekday=2, **base))
    bad = service.predict(PredictFeatures(launch_month=3, launch_weekday=2, **base))

    assert good.fallback is False
    assert good.probability > bad.probability
    month_good = next(f for f in good.factors if f.feature == "launch_month")
    month_bad = next(f for f in bad.factors if f.feature == "launch_month")
    assert month_good.direction == "UP"
    assert month_bad.direction == "DOWN"
    assert "thuận lợi" in month_good.note


def _fallback_service() -> PredictorService:
    return PredictorService(
        model_path="definitely/missing/success_model.pkl",
        features_path="definitely/missing/success_features.json",
    )


def test_fallback_directions_match_trained_model() -> None:
    service = _fallback_service()
    base = {"category_id": 2, "profile_score": 50, "image_count": 2}

    small = service.predict(PredictFeatures(goal_amount=20_000_000, duration_days=30, **base))
    large = service.predict(PredictFeatures(goal_amount=2_000_000_000, duration_days=30, **base))
    short = service.predict(PredictFeatures(goal_amount=100_000_000, duration_days=30, **base))
    long = service.predict(PredictFeatures(goal_amount=100_000_000, duration_days=90, **base))

    # Mục tiêu lớn hơn và kêu gọi dài hơn đều làm giảm khả năng, như mô hình thật
    assert small.probability > large.probability
    assert short.probability > long.probability
    goal_factor = next(f for f in small.factors if f.feature == "goal_amount")
    assert goal_factor.direction == "UP"


def test_fallback_starts_from_base_success_rate() -> None:
    service = _fallback_service()
    neutral = PredictFeatures(
        category_id=2, goal_amount=100_000_000, duration_days=30, profile_score=50, image_count=1
    )

    response = service.predict(neutral)

    # Không có tín hiệu nào lệch khỏi mốc: xác suất gần tỷ lệ thành công nền của bộ huấn luyện
    base_rate = PredictorService._base_rate(response.metrics)
    assert abs(response.probability - base_rate) < 0.05
    assert response.fallback is True


def test_factors_describe_this_campaign_not_a_global_trend() -> None:
    # Cùng mô hình thật: mục tiêu nhỏ phải được ghi là đang giúp, mục tiêu rất lớn là đang kéo xuống
    # (trước đây "Mục tiêu gây quỹ" luôn báo giảm khả năng cho mọi chiến dịch).
    service = PredictorService()
    base = {"category_id": 4, "duration_days": 30, "name_words": 7, "launch_month": 11,
            "launch_weekday": 0}

    small = service.predict(PredictFeatures(goal_amount=5_000_000, **base))
    huge = service.predict(PredictFeatures(goal_amount=2_000_000_000, **base))

    assert small.fallback is False
    goal_small = next(f for f in small.factors if f.feature == "goal_amount")
    goal_huge = next(f for f in huge.factors if f.feature == "goal_amount")
    assert goal_small.direction == "UP" and goal_small.weight > 0
    assert goal_huge.direction == "DOWN" and goal_huge.weight < 0
    # Trọng số là chênh lệch xác suất nên luôn nằm trong [-1, 1] và xếp theo độ lớn
    weights = [abs(f.weight) for f in small.factors]
    assert weights == sorted(weights, reverse=True)
    assert all(abs(f.weight) <= 1.0 for f in small.factors)


def test_category_without_training_samples_is_averaged_over_trained_ones() -> None:
    # Kickstarter không có Môi trường (0) / Y tế (3): không được chấm như lĩnh vực có mã số kề bên,
    # mà lấy trung bình mọi lĩnh vực mô hình đã học (đúng cho cả mô hình 6 lẫn 15 nhóm đã commit).
    from app.core.config import settings
    from app.services.predictor import _load_metrics, _load_model_artifacts

    service = PredictorService()
    base = {"goal_amount": 50_000_000, "duration_days": 30, "name_words": 7, "launch_month": 11,
            "launch_weekday": 0}
    model, names, _ = _load_model_artifacts(
        str(settings.model_path), str(settings.success_features_path)
    )
    grid = service._category_grid(names, _load_metrics(str(settings.success_metrics_path)))
    vector = service._feature_vector(PredictFeatures(**base), names)
    learned = service._probabilities(model, [vector], service._category_column(names), [grid])[0]

    for untrained in (0, 3):
        response = service.predict(PredictFeatures(category_id=untrained, **base))
        assert abs(response.probability - learned) < 1e-4
        assert response.caveats
        assert all(f.feature not in ("category_id", "ks_category_id") for f in response.factors)
    assert service.predict(PredictFeatures(category_id=4, **base)).caveats == []


# --- Mô hình theo 15 nhóm Kickstarter (2026.12 trở đi) -----------------------------------------
KS_FEATURES = [
    "ks_category_id",
    "goal_amount",
    "duration_days",
    "name_words",
    "launch_month",
    "launch_weekday",
]
KS_GROUPS = {
    "Art": "Văn hóa", "Comics": "Văn hóa", "Crafts": "Khởi nghiệp", "Dance": "Văn hóa",
    "Design": "Công nghệ", "Fashion": "Khởi nghiệp", "Film & Video": "Văn hóa",
    "Food": "Khởi nghiệp", "Games": "Công nghệ", "Journalism": "Giáo dục", "Music": "Văn hóa",
    "Photography": "Văn hóa", "Publishing": "Giáo dục", "Technology": "Công nghệ",
    "Theater": "Văn hóa",
}
KS_ORDER = sorted(KS_GROUPS)
KS_BASE = {"goal_amount": 50_000_000, "duration_days": 30, "name_words": 7, "launch_month": 11,
           "launch_weekday": 0}


def _ks_model_service(tmp_path):
    """Mô hình 15 nhóm: tỷ lệ thành công khác hẳn nhau theo nhóm Kickstarter."""
    import json

    import joblib
    import numpy as np
    from sklearn.ensemble import RandomForestClassifier

    rng = np.random.default_rng(3)
    n = 3000
    x = np.column_stack(
        [
            rng.integers(0, 15, n),
            rng.uniform(1e6, 5e8, n),
            rng.integers(7, 60, n),
            rng.integers(1, 15, n),
            rng.integers(1, 13, n),
            rng.integers(0, 7, n),
        ]
    )
    rate = (x[:, 0] + 1) / 16  # nhóm mã càng lớn càng dễ đạt
    y = (rng.random(n) < rate).astype(int)
    model = RandomForestClassifier(n_estimators=30, min_samples_leaf=20, random_state=0).fit(x, y)
    joblib.dump(model, tmp_path / "success_model.pkl")
    (tmp_path / "success_features.json").write_text(json.dumps(KS_FEATURES), encoding="utf-8")
    metrics = {"dataset": {"success_rate": 0.4, "ks_categories": KS_ORDER,
                           "category_mapping": KS_GROUPS}}
    (tmp_path / "success_metrics.json").write_text(json.dumps(metrics), encoding="utf-8")
    service = PredictorService(
        model_path=tmp_path / "success_model.pkl",
        features_path=tmp_path / "success_features.json",
        metrics_path=tmp_path / "success_metrics.json",
    )
    return service, model


def _ks_direct(model, *codes: int) -> float:
    import numpy as np

    rows = [[code, *[KS_BASE[name] for name in KS_FEATURES[1:]]] for code in codes]
    return float(np.mean(model.predict_proba(np.asarray(rows, dtype=float))[:, 1]))


def test_category_name_selects_its_kickstarter_group(tmp_path) -> None:
    service, model = _ks_model_service(tmp_path)

    response = service.predict(
        PredictFeatures(category_id=4, category_name="Âm nhạc", **KS_BASE)
    )

    assert response.fallback is False
    assert abs(response.probability - _ks_direct(model, KS_ORDER.index("Music"))) < 1e-6
    assert response.caveats == []


def test_category_without_specific_group_averages_its_canonical_groups(tmp_path) -> None:
    service, model = _ks_model_service(tmp_path)

    # Không gửi tên: Giáo dục (mã 2) = trung bình Publishing + Journalism.
    response = service.predict(PredictFeatures(category_id=2, **KS_BASE))

    expected = _ks_direct(model, KS_ORDER.index("Journalism"), KS_ORDER.index("Publishing"))
    assert abs(response.probability - expected) < 1e-6
    assert response.caveats == []


def test_unlearned_category_averages_every_group_and_warns(tmp_path) -> None:
    service, model = _ks_model_service(tmp_path)

    for features in (
        PredictFeatures(category_id=3, category_name="Y tế", **KS_BASE),
        PredictFeatures(category_id=0, category_name="Trẻ em", **KS_BASE),
    ):
        response = service.predict(features)
        assert abs(response.probability - _ks_direct(model, *range(15))) < 1e-6
        assert response.caveats
        assert all(f.feature != "ks_category_id" for f in response.factors)


def test_kickstarter_category_factor_compares_with_every_group(tmp_path) -> None:
    service, _ = _ks_model_service(tmp_path)

    hard = service.predict(PredictFeatures(category_id=4, category_name="Nghệ thuật", **KS_BASE))
    easy = service.predict(PredictFeatures(category_id=4, category_name="Sân khấu", **KS_BASE))

    def category_factor(response):
        return next(f for f in response.factors if f.feature == "ks_category_id")

    assert category_factor(hard).direction == "DOWN"  # Art = mã 0, dễ trượt nhất
    assert category_factor(easy).direction == "UP"  # Theater = mã 14
    assert category_factor(easy).label == "Lĩnh vực dự án"


def test_batch_scoring_matches_single_predictions(tmp_path) -> None:
    service, _ = _ks_model_service(tmp_path)
    rows = [
        PredictFeatures(category_id=4, category_name="Âm nhạc", **KS_BASE),
        PredictFeatures(category_id=2, **KS_BASE),
        PredictFeatures(category_id=3, category_name="Y tế", **KS_BASE),
    ]

    batch = service.score_many(rows)

    for row, score in zip(rows, batch, strict=True):
        assert abs(service.predict(row).probability - score) < 1e-6


# --- Mô hình riêng cho Giáo dục (DonorsChoose) ---------------------------------------------------
EDU_FEATURES = ["goal_amount", "name_words", "launch_month", "launch_weekday",
                "owner_campaign_count"]


def _with_education_model(tmp_path, recommended: bool = True):
    """Thêm mô hình Giáo dục cạnh mô hình 15 nhóm: mục tiêu càng nhỏ càng dễ đủ tiền."""
    import json

    import joblib
    import numpy as np
    from sklearn.ensemble import RandomForestClassifier

    service, ks_model = _ks_model_service(tmp_path)
    rng = np.random.default_rng(5)
    n = 3000
    x = np.column_stack(
        [
            rng.uniform(1e6, 1e8, n),
            rng.integers(1, 15, n),
            rng.integers(1, 13, n),
            rng.integers(0, 7, n),
            rng.integers(1, 20, n),
        ]
    )
    y = (rng.random(n) < 0.95 - x[:, 0] / 1.2e8).astype(int)
    model = RandomForestClassifier(n_estimators=30, min_samples_leaf=20, random_state=0).fit(x, y)
    joblib.dump(model, tmp_path / "education_success_model.pkl")
    (tmp_path / "education_success_model.metadata.json").write_text(
        json.dumps({"model_version": "test-edu"}), encoding="utf-8"
    )
    (tmp_path / "education_success_features.json").write_text(
        json.dumps(EDU_FEATURES), encoding="utf-8"
    )
    metrics = {"recommended": recommended, "category": "Giáo dục",
               "dataset": {"success_rate": 0.75}, "features": EDU_FEATURES}
    (tmp_path / "education_success_metrics.json").write_text(
        json.dumps(metrics, ensure_ascii=False), encoding="utf-8"
    )
    return service, ks_model, model


def test_education_category_uses_its_own_model(tmp_path) -> None:
    service, _, edu_model = _with_education_model(tmp_path)
    features = PredictFeatures(category_id=2, category_name="Giáo dục", owner_campaign_count=1,
                               **KS_BASE)

    response = service.predict(features)

    row = [[KS_BASE["goal_amount"], 7, 11, 0, 1]]
    assert response.model == "test-edu"
    assert abs(response.probability - float(edu_model.predict_proba(row)[0][1])) < 1e-6
    assert response.metrics["category"] == "Giáo dục"
    # Không có cột thời hạn: không nêu thành yếu tố; không thêm ghi chú nguồn dữ liệu.
    assert all(f.feature != "duration_days" for f in response.factors)
    assert response.caveats == []


def test_other_categories_keep_the_kickstarter_model(tmp_path) -> None:
    service, ks_model, _ = _with_education_model(tmp_path)

    music = service.predict(PredictFeatures(category_id=4, category_name="Âm nhạc", **KS_BASE))
    # "Xuất bản" thuộc nhóm Giáo dục cũ nhưng có nhóm Kickstarter riêng (Publishing).
    publishing = service.predict(
        PredictFeatures(category_id=2, category_name="Xuất bản", **KS_BASE)
    )

    assert abs(music.probability - _ks_direct(ks_model, KS_ORDER.index("Music"))) < 1e-6
    assert abs(publishing.probability - _ks_direct(ks_model, KS_ORDER.index("Publishing"))) < 1e-6
    assert music.model != "test-edu" and publishing.model != "test-edu"


def test_education_model_not_recommended_is_ignored(tmp_path) -> None:
    service, ks_model, _ = _with_education_model(tmp_path, recommended=False)

    response = service.predict(PredictFeatures(category_id=2, **KS_BASE))

    expected = _ks_direct(ks_model, KS_ORDER.index("Journalism"), KS_ORDER.index("Publishing"))
    assert service.education_model() is None
    assert abs(response.probability - expected) < 1e-6


def test_batch_scoring_routes_education_rows(tmp_path) -> None:
    service, _, _ = _with_education_model(tmp_path)
    rows = [
        PredictFeatures(category_id=2, category_name="Giáo dục", **KS_BASE),
        PredictFeatures(category_id=4, category_name="Âm nhạc", **KS_BASE),
        PredictFeatures(category_id=2, category_name="Giáo dục",
                        **{**KS_BASE, "goal_amount": 5_000_000}),
    ]

    batch = service.score_many(rows)

    for row, score in zip(rows, batch, strict=True):
        assert abs(service.predict(row).probability - score) < 1e-6
    assert batch[2] > batch[0]  # mục tiêu nhỏ hơn dễ đủ tiền hơn


def test_calibration_from_metrics_rescales_the_general_model(tmp_path) -> None:
    """Notebook chọn hiệu chỉnh: dự đoán đổi theo, thiếu/hỏng tham số thì giữ nguyên."""
    import json
    import shutil
    from pathlib import Path

    models = Path(__file__).resolve().parents[1] / "models"
    for name in ("success_model.pkl", "success_features.json", "success_model.metadata.json"):
        shutil.copy(models / name, tmp_path / name)
    metrics = json.loads((models / "success_metrics.json").read_text(encoding="utf-8"))
    features = PredictFeatures(goal_amount=50_000_000, duration_days=30, category_id=1)

    def predict(calibration: dict) -> float:
        path = tmp_path / f"metrics-{len(list(tmp_path.iterdir()))}.json"
        path.write_text(json.dumps({**metrics, "calibration": calibration}), encoding="utf-8")
        service = PredictorService(
            model_path=tmp_path / "success_model.pkl",
            metrics_path=path,
            features_path=tmp_path / "success_features.json",
        )
        return service.predict(features).probability

    raw = predict({"used": False})
    halved = predict({"used": True, "method": "isotonic", "x": [0.0, 1.0], "y": [0.0, 0.5]})
    assert abs(halved - raw / 2) < 1e-3
    shrunk = predict({"used": True, "method": "platt", "a": 0.5, "b": 0.0})
    assert abs(shrunk - 0.5) < abs(raw - 0.5)
    # Tham số hỏng (y giảm dần) thì bỏ qua.
    assert predict({"used": True, "method": "isotonic", "x": [0, 1], "y": [1, 0]}) == raw
