from app.services.fraud_detector import FraudDetectorService


def test_high_volume_rule_triggers_high_risk() -> None:
    service = FraudDetectorService()
    response = service.score("USER", "user-999", {"contribution_count_1h": 12.0})

    assert response.risk_score >= 0.7
    assert response.level == "HIGH"
    groups = {reason.group for reason in response.reasons}
    assert "RULE_HIGH_VOLUME" in groups


def test_many_failed_payments_rule_triggered() -> None:
    service = FraudDetectorService()
    response = service.score(
        "TRANSACTION",
        None,
        {"failed_payment_count": 9, "total_payment_count": 10},
    )

    groups = {reason.group for reason in response.reasons}
    assert "RULE_MANY_FAILED" in groups
    assert response.level == "HIGH"


def test_rules_with_zero_score_are_not_reasons() -> None:
    service = FraudDetectorService()
    response = service.score(
        "CAMPAIGN",
        "campaign-1",
        {"contribution_count_1h": 0, "device_shared_accounts": 0, "amount_z_score": 2.0},
    )

    groups = {reason.group for reason in response.reasons}
    assert groups == {"RULE_BIG_JUMP"}


def test_weak_signals_are_scored_but_not_reported_as_reasons() -> None:
    service = FraudDetectorService()
    # 1 lượt/giờ, 1/35 giao dịch lỗi: điểm luật nhỏ, không được gọi là "quá cao"
    response = service.score(
        "CAMPAIGN",
        "campaign-1",
        {"contribution_count_1h": 1, "failed_payment_count": 1, "total_payment_count": 35},
    )

    assert response.level == "LOW"
    assert not [reason for reason in response.reasons if reason.group.startswith("RULE_")]


def test_without_classifier_only_rules_score(tmp_path) -> None:
    service = FraudDetectorService(
        classifier_path=tmp_path / "missing.pkl", reference_path=tmp_path / "missing.json"
    )
    response = service.score("TRANSACTION", None, {"contribution_count_1h": 12.0})

    assert response.method == "RULE"
    assert response.fallback is True
    assert response.level == "HIGH"


def test_big_jump_ignores_near_identical_amounts() -> None:
    service = FraudDetectorService()
    # 11 khoản 4.208.000 ₫ + 1 khoản 4.212.000 ₫: z = √11 ≈ 3,32 nhưng khoản lớn nhất chỉ gấp
    # 1,001 lần trung vị, không phải biến động bất thường.
    flat = service.score(
        "CAMPAIGN",
        "c-flat",
        {"total_payment_count": 12, "amount_z_score": 3.316625, "amount_max_median_ratio": 1.001},
    )
    assert "RULE_BIG_JUMP" not in {reason.group for reason in flat.reasons}

    spike = service.score(
        "CAMPAIGN",
        "c-spike",
        {"total_payment_count": 12, "amount_z_score": 3.316625, "amount_max_median_ratio": 10.0},
    )
    assert "RULE_BIG_JUMP" in {reason.group for reason in spike.reasons}
    assert spike.level == "HIGH"


def test_account_created_today_stays_in_evidences() -> None:
    service = FraudDetectorService()
    features = {"new_account_days": 0, "failed_payment_count": 0}
    response = service.score("CAMPAIGN", "c-new", features)

    assert response.evidences.get("new_account_days") == 0
    assert "failed_payment_count" not in response.evidences


def test_unknown_entity_and_features_are_harmless() -> None:
    service = FraudDetectorService()
    response = service.score("BOGUS_ENTITY", None, {"made_up_feature": 99})

    assert response.level == "LOW"
    assert response.risk_score < 0.35
    assert not response.reasons

def _classifier_service(tmp_path):
    import json

    import joblib
    import numpy as np
    from sklearn.ensemble import HistGradientBoostingClassifier

    from app.services.catalog import FRAUD_FEATURES

    rng = np.random.default_rng(0)
    rows = np.column_stack(
        [
            rng.poisson(1, 2000),
            np.zeros(2000),
            rng.poisson(5, 2000),
            rng.normal(0, 1, 2000),
            rng.uniform(0, 400, 2000),
        ]
    )
    # Tài khoản rất mới là gian lận (giống tín hiệu chính trên IEEE-CIS)
    labels = (rows[:, FRAUD_FEATURES.index("new_account_days")] < 20).astype(int)
    model = HistGradientBoostingClassifier(max_iter=50, random_state=0).fit(rows, labels)
    joblib.dump(model, tmp_path / "fraud_classifier.pkl")
    quantiles = np.quantile(model.predict_proba(rows)[:, 1], np.linspace(0, 1, 1001))
    (tmp_path / "reference.json").write_text(
        json.dumps({"quantiles": quantiles.tolist()}), encoding="utf-8"
    )
    return FraudDetectorService(
        classifier_path=tmp_path / "fraud_classifier.pkl",
        reference_path=tmp_path / "reference.json",
    )


def test_supervised_classifier_is_preferred_and_ranks_risk(tmp_path) -> None:
    service = _classifier_service(tmp_path)

    young = service._classifier_risk({"new_account_days": 2, "total_payment_count": 5})
    old = service._classifier_risk({"new_account_days": 300, "total_payment_count": 5})

    assert young is not None and old is not None
    assert young > old
    response = service.score("TRANSACTION", None, {"new_account_days": 2})
    assert response.method == "ENSEMBLE"
    assert response.fallback is False
    # Mô hình chỉ là tín hiệu phụ (25%): một mình nó không đẩy được lên mức trung bình
    assert response.level == "LOW"


def test_missing_features_are_passed_as_nan_to_classifier(tmp_path) -> None:
    service = _classifier_service(tmp_path)

    risk = service._classifier_risk({})

    assert risk is not None
    assert 0.0 <= risk <= 1.0


def test_classifier_is_named_as_reason_when_it_ranks_risk_top(tmp_path) -> None:
    service = _classifier_service(tmp_path)

    response = service.score("TRANSACTION", None, {"new_account_days": 2, "total_payment_count": 5})

    groups = {reason.group for reason in response.reasons}
    assert "ML_CLASSIFIER" in groups


def test_classifier_reason_comes_with_the_features_it_relied_on(tmp_path) -> None:
    service = _classifier_service(tmp_path)

    response = service.score("TRANSACTION", None, {"new_account_days": 2, "total_payment_count": 5})

    drivers = {
        key: value for key, value in response.evidences.items() if key.startswith("ml_driver_")
    }
    # Mô hình huấn luyện chỉ dựa vào tuổi tài khoản nên đó phải là dấu hiệu nặng nhất được nêu
    assert max(drivers, key=drivers.__getitem__) == "ml_driver_new_account_days"
    assert all(value >= 0.02 for value in drivers.values())
    assert len(drivers) <= 3


def test_campaign_pledges_are_scored_one_by_one(tmp_path) -> None:
    service = _classifier_service(tmp_path)
    normal = {"new_account_days": 300, "total_payment_count": 5}
    suspicious = {"new_account_days": 1, "total_payment_count": 1}

    response = service.score(
        "CAMPAIGN",
        "c-tx",
        {},
        transactions=[("donor-a", normal), ("donor-b", suspicious), ("donor-c", normal)],
    )

    reason = next(r for r in response.reasons if r.group == "ML_CLASSIFIER")
    assert reason.label.startswith("Cam kết bất thường nhất thuộc nhóm")
    assert response.top_transaction_ref == "donor-b"
    assert response.evidences["ml_transactions_scored"] == 3
    assert response.evidences["ml_transactions_flagged"] == 1
    # Bằng chứng là số liệu của chính cam kết đáng ngờ, không phải của chiến dịch
    assert response.evidences["ml_tx_new_account_days"] == 1


def test_many_pledges_lower_the_campaign_model_risk(tmp_path) -> None:
    service = _classifier_service(tmp_path)
    worst = {"new_account_days": 15, "total_payment_count": 5}
    normal = {"new_account_days": 300, "total_payment_count": 5}

    few = service._assess_transactions([("a", worst)])
    many = service._assess_transactions([("a", worst)] + [(f"n{i}", normal) for i in range(30)])

    assert few is not None and many is not None
    assert few.top_percentile == many.top_percentile
    # Cùng một cam kết, nhưng trong 31 cam kết thì việc có một cam kết như vậy ít bất thường hơn
    assert many.risk < few.risk
    assert abs(many.risk - many.top_percentile**31) < 1e-9


def _total_contribution(response) -> float:
    listed = sum(reason.contribution or 0.0 for reason in response.reasons)
    unlisted = response.evidences.get("rule_unlisted_contribution", 0.0) + response.evidences.get(
        "ml_unlisted_contribution", 0.0
    )
    return listed + unlisted


def test_contributions_add_up_to_the_final_score(tmp_path) -> None:
    service = _classifier_service(tmp_path)
    features = {
        "integrity_backer_count": 8,
        "new_account_backer_ratio": 1.0,
        "amount_z_score": 1.6,
        "amount_max_median_ratio": 6.0,
    }
    response = service.score(
        "CAMPAIGN",
        "c-sum",
        features,
        transactions=[("donor-b", {"new_account_days": 1, "total_payment_count": 1})],
    )

    by_group = {reason.group: reason.contribution for reason in response.reasons}
    # Luật nặng nhất góp 75% điểm của nó, luật số tiền không cộng vào điểm
    assert abs(by_group["RULE_NEW_ACCOUNT_BACKERS"] - 0.75 * 0.6) < 1e-6
    assert by_group["RULE_BIG_JUMP"] == 0
    assert by_group["ML_CLASSIFIER"] > 0
    assert abs(_total_contribution(response) - response.risk_score) < 1e-5


def test_score_inputs_are_stored_for_the_admin_formula(tmp_path) -> None:
    service = _classifier_service(tmp_path)
    response = service.score(
        "CAMPAIGN",
        "c-formula",
        {"integrity_backer_count": 8, "new_account_backer_ratio": 1.0},
        transactions=[
            ("donor-a", {"new_account_days": 300, "total_payment_count": 5}),
            ("donor-b", {"new_account_days": 1, "total_payment_count": 1}),
        ],
    )

    e = response.evidences
    # L, m và pₘₐₓ thay vào công thức thì ra đúng điểm cuối
    assert abs(e["score_rule"] - 0.6) < 1e-6
    assert abs(e["score_model_transactions"] - e["score_model_top_percentile"] ** 2) < 1e-5
    expected = max(0.75 * e["score_rule"] + 0.25 * e["score_model"], e["score_rule"])
    assert abs(expected - response.risk_score) < 1e-5


def test_rule_only_score_goes_entirely_to_the_strongest_rule() -> None:
    service = FraudDetectorService(classifier_path="missing.pkl", reference_path="missing.json")
    response = service.score("USER", "u-1", {"contribution_count_1h": 12.0, "amount_z_score": 2.0})

    by_group = {reason.group: reason.contribution for reason in response.reasons}
    assert by_group["RULE_HIGH_VOLUME"] == response.risk_score
    assert by_group["RULE_BIG_JUMP"] == 0


def test_campaign_without_pledges_has_no_transaction_model(tmp_path) -> None:
    service = _classifier_service(tmp_path)

    response = service.score("CAMPAIGN", "c-empty", {}, transactions=[])

    assert "ML_CLASSIFIER" not in {reason.group for reason in response.reasons}
    assert response.top_transaction_ref is None


def test_no_model_drivers_when_classifier_is_not_a_reason(tmp_path) -> None:
    service = _classifier_service(tmp_path)

    features = {"new_account_days": 300, "total_payment_count": 5}
    response = service.score("TRANSACTION", None, features)

    assert "ML_CLASSIFIER" not in {reason.group for reason in response.reasons}
    assert not [key for key in response.evidences if key.startswith("ml_driver_")]


def test_clone_pledges_sharing_owner_ip_or_bank_are_high_risk() -> None:
    service = FraudDetectorService()
    response = service.score(
        "CAMPAIGN", "c-1", {"integrity_backer_count": 6, "backers_shared_ip_owner": 2, "backers_same_bank_owner": 1}
    )
    groups = {reason.group for reason in response.reasons}
    assert {"RULE_SHARED_IP_WITH_OWNER", "RULE_SAME_BANK_AS_OWNER"} <= groups
    assert response.level == "HIGH"


def test_new_single_campaign_backers_form_clone_pattern() -> None:
    service = FraudDetectorService()
    response = service.score(
        "CAMPAIGN",
        "c-2",
        {"integrity_backer_count": 8, "new_account_backer_ratio": 0.75, "single_campaign_backer_ratio": 1.0},
    )
    groups = {reason.group for reason in response.reasons}
    assert "RULE_CLONE_PATTERN" in groups
    # Mẫu hành vi, không phải liên kết cứng: tối đa mức Vừa.
    assert response.level == "MEDIUM"


def test_weak_signals_need_the_suspect_group_to_hold_most_money() -> None:
    # Người nhà chung Wi-Fi góp ít, bạn cùng phòng góp ít, bạn bè mới đăng ký góp ít: không cảnh báo.
    service = FraudDetectorService()
    weak = (
        {"backers_shared_ip_owner": 1, "backers_shared_ip_owner_amount_share": 0.05},
        {"backers_shared_ip_max_group": 5, "backers_shared_ip_group_amount_share": 0.3},
        {
            "new_account_backer_ratio": 0.8,
            "single_campaign_backer_ratio": 1.0,
            "new_account_amount_share": 0.4,
        },
    )
    for features in weak:
        response = service.score("CAMPAIGN", "c-w", {"integrity_backer_count": 10, **features})
        assert response.level == "LOW", features
        assert response.evidences["score_rule"] == 0.2
    # Cùng dấu hiệu nhưng nhóm nghi vấn nắm phần lớn tiền: giữ điểm như trước.
    strong = (
        ({"backers_shared_ip_owner": 1, "backers_shared_ip_owner_amount_share": 0.4}, 0.5),
        ({"backers_shared_ip_max_group": 5, "backers_shared_ip_group_amount_share": 0.7}, 0.6),
        (
            {
                "new_account_backer_ratio": 0.8,
                "single_campaign_backer_ratio": 1.0,
                "new_account_amount_share": 0.9,
            },
            0.6,
        ),
    )
    for features, rule in strong:
        response = service.score("CAMPAIGN", "c-s", {"integrity_backer_count": 10, **features})
        assert response.level == "MEDIUM", features
        assert response.evidences["score_rule"] == rule


def test_two_backers_on_owner_ip_stay_high_even_with_little_money() -> None:
    service = FraudDetectorService()
    response = service.score(
        "CAMPAIGN",
        "c-o",
        {
            "integrity_backer_count": 10,
            "backers_shared_ip_owner": 2,
            "backers_shared_ip_owner_amount_share": 0.05,
        },
    )
    assert response.level == "HIGH"


def test_network_rules_flag_medium_at_most_on_their_own() -> None:
    service = FraudDetectorService()
    for feature, group in (
        ("backers_same_subnet_max_group", "RULE_SAME_SUBNET_BACKERS"),
        ("backers_hosting_ip", "RULE_HOSTING_IP_BACKERS"),
    ):
        response = service.score("CAMPAIGN", "c-net", {"integrity_backer_count": 6, feature: 6})
        reason = next(item for item in response.reasons if item.group == group)
        assert reason.weight == 0.6
        assert response.level == "MEDIUM"


def test_network_rules_ignore_small_groups() -> None:
    service = FraudDetectorService()
    groups = {
        reason.group
        for features in (
            {"integrity_backer_count": 5, "backers_same_subnet_max_group": 3},
            {"integrity_backer_count": 20, "backers_same_subnet_max_group": 6, "backers_hosting_ip": 6},
            {"integrity_backer_count": 3, "backers_hosting_ip": 3},
            # IP dùng chung (CGNAT) chỉ là bối cảnh, không có luật nào tính điểm
            {"integrity_backer_count": 6, "backers_shared_nat_owner": 6},
        )
        for reason in service.score("CAMPAIGN", "c-net", features).reasons
    }
    assert groups.isdisjoint({"RULE_SAME_SUBNET_BACKERS", "RULE_HOSTING_IP_BACKERS", "RULE_SHARED_IP_WITH_OWNER"})


def test_ratio_rules_need_enough_backers() -> None:
    service = FraudDetectorService()
    response = service.score(
        "CAMPAIGN",
        "c-3",
        {"integrity_backer_count": 2, "new_account_backer_ratio": 1.0, "single_campaign_backer_ratio": 1.0, "pledge_burst_ratio": 1.0},
    )
    assert response.level == "LOW"
    assert response.reasons == []


def test_new_accounts_alone_are_not_high_risk() -> None:
    service = FraudDetectorService()
    response = service.score("CAMPAIGN", "c-4", {"integrity_backer_count": 8, "new_account_backer_ratio": 1.0})
    assert response.level == "MEDIUM"


def test_shared_ip_alone_stays_medium() -> None:
    # Ký túc xá: nhiều người thật chung IP, khác máy, có hoạt động riêng.
    service = FraudDetectorService()
    response = service.score(
        "CAMPAIGN", "c-5", {"integrity_backer_count": 8, "backers_shared_ip_max_group": 8}
    )
    assert response.level == "MEDIUM"


def test_one_laptop_many_aged_accounts_is_high_risk() -> None:
    # Một laptop, nhiều Gmail tạo sẵn từ lâu: luân phiên đăng nhập, trước đó không hoạt động.
    service = FraudDetectorService()
    for features in (
        {"backers_shared_ip_max_group": 4, "backers_device_switch_max": 4},
        {"backers_shared_ip_max_group": 4, "backers_shared_ip_dormant_max": 3},
    ):
        response = service.score("CAMPAIGN", "c-6", {"integrity_backer_count": 6, **features})
        assert response.level == "HIGH", features


def _ring_case(scenario: str, seed: int = 7) -> dict[str, float]:
    """Đặc trưng một chiến dịch mô phỏng (như backend gửi), dùng chính script mô phỏng."""
    import sys
    from pathlib import Path

    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
    from simulate_pledge_fraud import Simulator, integrity_features

    return integrity_features(Simulator(seed).campaign(scenario))


def test_backer_ring_model_lifts_evasive_clones_to_medium_only() -> None:
    from app.services.backer_ring import BackerRingService

    ring = BackerRingService()
    assert ring.version() is not None
    service = FraudDetectorService()
    lifted = 0
    for seed in range(60):
        features = _ring_case("evasive_clone", seed)
        response = service.score("CAMPAIGN", f"ring-{seed}", features)
        assert response.level != "HIGH"
        if "ML_BACKER_RING" in {reason.group for reason in response.reasons}:
            lifted += 1
            assert response.level == "MEDIUM"
            assert response.evidences["backer_ring_percentile"] >= ring.alert_percentile()
            # Đặc trưng riêng của mô hình không hiện trong bằng chứng.
            assert not [key for key in response.evidences if key.startswith("ring_")]
    # Mô phỏng: mô hình bắt khoảng 14% clone né luật (luật bắt 0%).
    assert lifted >= 5


def test_backer_ring_model_needs_enough_backers_and_features() -> None:
    from app.services.backer_ring import BackerRingService

    ring = BackerRingService()
    features = _ring_case("evasive_clone")
    assert ring.percentile(features) is not None
    assert ring.percentile({**features, "integrity_backer_count": 3}) is None
    missing = {key: value for key, value in features.items() if key != "ring_top_amount_share"}
    assert ring.percentile(missing) is None
    # Thiếu file mô hình: không chấm, hệ thống chạy như cũ.
    assert BackerRingService(model_path="models/missing.pkl").percentile(features) is None


def test_backer_ring_model_ignores_how_much_each_pledge_is() -> None:
    """Dữ liệu mẫu Góp Mầm: 8 người cũ, mỗi người góp vài triệu, không chung IP — không gắn cờ.

    Bản đầu của mô hình dùng mức tiền tuyệt đối (trung vị cam kết); trong mô phỏng clone góp
    nhiều hơn người thật nên mô hình gắn cờ 66/68 dự án mẫu chỉ vì mỗi cam kết vài triệu.
    """
    from app.services.backer_ring import BackerRingService

    ring = BackerRingService()
    seed_campaign = {
        "integrity_backer_count": 8,
        "backers_shared_ip_owner": 0,
        "backers_shared_ip_max_group": 0,
        "backers_device_switch_max": 0,
        "backers_shared_ip_dormant_max": 0,
        "single_campaign_backer_ratio": 0,
        "ring_one_other_ratio": 0,
        "ring_single_amount_share": 0,
        "ring_one_other_amount_share": 0,
        "pledge_burst_ratio": 0.125,
        "ring_burst_24h_ratio": 0.5,
        "ring_burst_7d_ratio": 1,
        "ring_top_amount_share": 0.2053,
        "ring_log_mean_median_gap": -0.0335,
        "backers_shared_ip_owner_amount_share": 0,
        "backers_shared_ip_group_amount_share": 0,
        "new_account_amount_share": 0,
        "new_account_backer_ratio": 0,
        # Mức tiền không còn là đặc trưng: có thêm cũng bị bỏ qua.
        "ring_log_median_amount": 16.3,
    }
    percentile = ring.percentile(seed_campaign)
    assert percentile is not None
    assert percentile < ring.alert_percentile()
