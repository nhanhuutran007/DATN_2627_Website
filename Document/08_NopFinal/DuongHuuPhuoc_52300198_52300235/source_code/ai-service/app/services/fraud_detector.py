"""Fraud-detection service: business rules + optional machine-learning layer.

The ML layer is a supervised classifier trained on labelled real transactions
(``models/fraud_classifier.pkl``, see ``notebooks/train_real_data_colab.ipynb``); its
probability is turned into a risk percentile against the training score distribution
(``models/fraud_score_reference.json``) because fraud is rare and raw probabilities stay
small. Without those files only the business rules score (``method="RULE"``): the old
IsolationForest fallback was dropped because on real data it ranked no better than chance.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

import joblib
import numpy as np

from app.core.config import settings
from app.schemas.fraud import FraudReason, FraudResponse
from app.services.backer_ring import BackerRingService
from app.services.campaign_risk import CampaignRiskService
from app.services.catalog import FRAUD_FEATURES

# Rules keep a graded score for every signal, but only a clearly elevated signal is
# reported as a reason; otherwise "1 donation in the last hour" would read as
# "donation frequency too high".
REASON_MIN_SCORE = 0.3
# The classifier is named as a reason when it ranks the entity in the riskiest 10%.
MODEL_REASON_MIN_RISK = 0.9
# Ngưỡng mức rủi ro (khớp scoreToLevel trong backend/src/modules/admin/risk-alert.service.ts).
MEDIUM_MIN_SCORE = 0.35
HIGH_MIN_SCORE = 0.7
# Đặc trưng lúc ra mắt chỉ dùng cho mô hình rủi ro lúc duyệt; không đưa vào bằng chứng hiển thị.
CAMPAIGN_PROFILE_FEATURES = frozenset(
    {"goal_amount", "duration_days", "name_words", "launch_month", "launch_weekday", "category_id"}
)
# Khoản lớn nhất phải gấp ít nhất chừng này lần trung vị thì luật số tiền bất thường mới tính
# (khớp MIN_AMOUNT_OUTLIER_RATIO trong backend/src/modules/ai/ai.service.ts).
MIN_AMOUNT_OUTLIER_RATIO = 2.0
# Bằng chứng giữ lại cả khi bằng 0: tài khoản tạo trong ngày (0 ngày) là tín hiệu đáng xem nhất.
KEEP_ZERO_EVIDENCE = frozenset({"new_account_days"})
# Giải thích mô hình giao dịch: đặc trưng nào bị coi là "không biết" (NaN, mô hình cây xử lý được)
# thì phân vị rủi ro tụt ít nhất chừng này mới được nêu là dấu hiệu mô hình dựa vào (tối đa 3).
# Lưu vào bằng chứng dưới khóa ``ml_driver_<đặc trưng>`` = số phân vị tụt đi.
MODEL_DRIVER_PREFIX = "ml_driver_"
MODEL_DRIVER_MIN_DROP = 0.02
MODEL_DRIVER_LIMIT = 3
# Bằng chứng khi chấm từng cam kết: số cam kết đã chấm, số cam kết thuộc nhóm 10% rủi ro cao nhất
# và đặc trưng của cam kết đáng ngờ nhất (``ml_tx_<đặc trưng>``).
TX_SCORED_KEY = "ml_transactions_scored"
TX_FLAGGED_KEY = "ml_transactions_flagged"
TX_FEATURE_PREFIX = "ml_tx_"
# Phần điểm không gắn được vào nguyên nhân nào đã nêu (xem ``_attach_contributions``).
RULE_UNLISTED_KEY = "rule_unlisted_contribution"
MODEL_UNLISTED_KEY = "ml_unlisted_contribution"
# Các số đi vào công thức điểm cuối, để trang admin thay số vào công thức cho người xem:
# L = điểm luật nặng nhất, m = điểm mô hình (lớn hơn giữa mô hình giao dịch và mô hình lúc duyệt),
# m_giao_dịch = p_max ** n, và cờ "đã nâng lên mức Vừa" do mô hình lúc duyệt gắn cờ.
SCORE_RULE_KEY = "score_rule"
SCORE_MODEL_KEY = "score_model"
SCORE_TX_MODEL_KEY = "score_model_transactions"
SCORE_TX_TOP_KEY = "score_model_top_percentile"
SCORE_FLOOR_KEY = "score_medium_floor"
# Mô hình nhóm tài khoản ảo (học trên dữ liệu mô phỏng): phân vị của chiến dịch, và cờ "đã nâng lên
# mức Vừa" do mô hình này gắn cờ (khi mô hình lúc duyệt không gắn cờ).
RING_PERCENTILE_KEY = "backer_ring_percentile"
SCORE_RING_FLOOR_KEY = "score_ring_floor"
RING_GROUP = "ML_BACKER_RING"
# Đặc trưng riêng của mô hình này: không đưa vào bằng chứng hiển thị.
RING_FEATURE_PREFIX = "ring_"


@dataclass(frozen=True)
class _ModelAssessment:
    """Kết quả mô hình giao dịch: ``risk`` là phân vị dùng để tính điểm."""

    risk: float
    top_percentile: float
    top_features: dict[str, float]
    top_ref: str | None
    # Chỉ có khi chấm từng cam kết.
    scored: int | None = None
    flagged: int = 0


def _attach_contributions(
    reasons: list[FraudReason],
    rule_group: str | None,
    rule_part: float,
    model_group: str,
    model_part: float,
) -> tuple[list[FraudReason], dict[str, float]]:
    """Gắn phần điểm đóng góp vào từng nguyên nhân; phần không gắn được trả riêng làm bằng chứng.

    Điểm luật chỉ lấy luật nặng nhất nên các luật khác góp 0. Luật nặng nhất có thể chưa đủ ngưỡng
    để được nêu, mô hình có thể chưa vào nhóm 10% rủi ro nhất: khi đó phần của chúng nằm trong
    ``RULE_UNLISTED_KEY`` / ``MODEL_UNLISTED_KEY`` để tổng các phần vẫn bằng điểm cuối.
    """
    groups = {reason.group for reason in reasons}
    updated = [
        reason.model_copy(
            update={
                "contribution": round(
                    rule_part
                    if reason.group == rule_group
                    else model_part
                    if reason.group == model_group
                    else 0.0,
                    6,
                )
            }
        )
        for reason in reasons
    ]
    unattributed = {
        RULE_UNLISTED_KEY: rule_part if rule_group not in groups else 0.0,
        MODEL_UNLISTED_KEY: model_part if model_group not in groups else 0.0,
    }
    return updated, unattributed


def _top_percent_text(percentile: float) -> str:
    """"Nhóm X% cao nhất" theo kiểu Việt Nam: số nguyên từ 1% trở lên, dưới 1% lấy một chữ số lẻ."""
    share = max(0.0, 1.0 - percentile) * 100
    if share >= 1:
        return str(round(share))
    return f"{max(share, 0.1):.1f}".replace(".", ",")


@dataclass(frozen=True)
class RuleResult:
    group: str
    label: str
    score: float


def _as_finite(value: object) -> float | None:
    try:
        result = float(value) if value is not None else None
    except (TypeError, ValueError):
        return None
    if result is None or not math.isfinite(result):
        return None
    return result


@lru_cache(maxsize=8)
def _load_classifier_artifacts(
    model_path_str: str, reference_path_str: str
) -> tuple[Any | None, np.ndarray | None]:
    try:
        model = joblib.load(Path(model_path_str))
        payload = json.loads(Path(reference_path_str).read_text(encoding="utf-8"))
        reference = np.sort(np.asarray(payload["quantiles"], dtype=float))
        if not hasattr(model, "predict_proba") or reference.size < 2:
            return None, None
        if not np.all(np.isfinite(reference)):
            return None, None
        return model, reference
    except Exception:
        return None, None


def _apply_rules(features: dict[str, float]) -> list[RuleResult]:
    results: list[RuleResult] = []

    high_volume = _as_finite(features.get("contribution_count_1h"))
    if high_volume is not None:
        score = 1.0 if high_volume > 5 else max(0.0, high_volume / 10.0)
        results.append(
            RuleResult(
                group="RULE_HIGH_VOLUME",
                label="Tần suất ủng hộ quá cao trong 1 giờ",
                score=min(score, 1.0),
            )
        )

    failed = _as_finite(features.get("failed_payment_count"))
    total = _as_finite(features.get("total_payment_count"))
    if failed is not None and total is not None and total >= 0:
        ratio = failed / max(1.0, total)
        score = 1.0 if ratio > 0.5 else max(0.0, min(ratio, 0.5) * 2.0)
        results.append(
            RuleResult(
                group="RULE_MANY_FAILED",
                label="Tỷ lệ thanh toán thất bại cao",
                score=min(score, 1.0),
            )
        )

    shared_device = _as_finite(features.get("device_shared_accounts"))
    if shared_device is not None:
        score = 1.0 if shared_device > 3 else max(0.0, shared_device / 5.0)
        results.append(
            RuleResult(
                group="RULE_SHARED_DEVICE",
                label="Thiết bị dùng chung nhiều tài khoản",
                score=min(score, 1.0),
            )
        )

    big_jump = _as_finite(features.get("amount_z_score"))
    if big_jump is not None:
        score = 1.0 if big_jump > 3 else max(0.0, big_jump / 5.0)
        # z-score chỉ đo độ lệch tương đối: các khoản gần như bằng nhau (11 khoản 4.208.000 ₫ +
        # 1 khoản 4.212.000 ₫) vẫn cho z = √11 ≈ 3,32. Khi biết khoản lớn nhất chưa gấp
        # MIN_AMOUNT_OUTLIER_RATIO lần trung vị thì chênh lệch không đáng gọi là bất thường.
        ratio = _as_finite(features.get("amount_max_median_ratio"))
        if ratio is not None and ratio < MIN_AMOUNT_OUTLIER_RATIO:
            score = 0.0
        results.append(
            RuleResult(
                group="RULE_BIG_JUMP",
                label="Số tiền biến động bất thường",
                score=min(score, 1.0),
            )
        )

    ip_changes = _as_finite(features.get("ip_country_changes"))
    if ip_changes is not None:
        score = 1.0 if ip_changes > 2 else max(0.0, ip_changes / 3.0)
        results.append(
            RuleResult(
                group="RULE_IP_CHANGES",
                label="Thay đổi quốc gia IP bất thường",
                score=min(score, 1.0),
            )
        )

    new_account = _as_finite(features.get("new_account_days"))
    if new_account is not None and new_account < 1:
        results.append(
            RuleResult(
                group="RULE_NEW_ACCOUNT",
                label="Tài khoản mới được tạo gần đây",
                score=0.5,
            )
        )

    profile_change = _as_finite(features.get("profile_change_frequency"))
    if profile_change is not None:
        score = 1.0 if profile_change > 2 else max(0.0, profile_change / 3.0)
        results.append(
            RuleResult(
                group="RULE_SUDDEN_PROFILE_CHANGE",
                label="Thay đổi hồ sơ đột ngột",
                score=min(score, 1.0),
            )
        )

    results.extend(_apply_pledge_integrity_rules(features))
    return results


# Chiến dịch cần đủ chừng này người cam kết thì các tỷ lệ mới có ý nghĩa.
INTEGRITY_MIN_BACKERS = 5
# Chung IP mà không có dấu hiệu nào khác thì dừng dưới mức Cao (0,7).
SHARED_IP_ONLY_MAX = 0.6
# Nhóm nhỏ nhất để dấu hiệu "cùng dải mạng" có nghĩa (khớp SUBNET_MIN_GROUP ở backend).
SUBNET_MIN_GROUP = 4
# Dấu hiệu chưa được củng cố bằng tiền: tài khoản ảo dựng ra để đẩy tiến độ nên phải nắm phần
# lớn số tiền cam kết; người nhà chung Wi-Fi, bạn cùng phòng ký túc xá, bạn bè mới đăng ký lúc
# ra mắt thường chỉ góp một phần nhỏ. Khi nhóm nghi vấn nắm ít tiền, điểm luật hạ về mức này:
# dưới REASON_MIN_SCORE nên không tự nêu là nguyên nhân, và chỉ lên mức Vừa khi mô hình giao dịch
# rất đáng ngờ (0,75 × 0,2 + 0,25 × m ≥ 0,35 ⇔ m ≥ 0,8). Thiếu đặc trưng tiền thì giữ điểm cũ.
UNCORROBORATED_MAX = 0.2
# Một người chung IP với chủ dự án: phải nắm từ chừng này tổng tiền cam kết mới đáng ngờ.
OWNER_AMOUNT_SHARE_MIN = 0.25
# Nhóm chung IP / tài khoản mới: phải nắm từ chừng này tổng tiền cam kết.
GROUP_AMOUNT_SHARE_MIN = 0.5
# Mẫu "nhiều tài khoản mới chỉ ủng hộ dự án này" chỉ là hành vi, không phải liên kết cứng (cùng
# thiết bị, IP / ngân hàng chủ dự án): như chung IP đơn thuần, tối đa mức Vừa.
CLONE_PATTERN_MAX = 0.6


def _uncorroborated(share: float | None, minimum: float) -> bool:
    """Có đặc trưng tỷ trọng tiền và nhóm nghi vấn nắm ít hơn ``minimum`` tổng tiền."""
    return share is not None and share < minimum


def _apply_pledge_integrity_rules(features: dict[str, float]) -> list[RuleResult]:
    """Dấu hiệu chủ dự án dùng tài khoản clone cam kết để thổi phồng tiến độ (cấp chiến dịch).

    Đặc trưng do backend tính (``pledge-integrity.ts``, luật giống hệt bản dự phòng ở đó).
    """
    results: list[RuleResult] = []
    backers = _as_finite(features.get("integrity_backer_count")) or 0.0
    owner_share = _as_finite(features.get("backers_shared_ip_owner_amount_share"))
    group_share = _as_finite(features.get("backers_shared_ip_group_amount_share"))
    new_share = _as_finite(features.get("new_account_amount_share"))

    owner_ip = _as_finite(features.get("backers_shared_ip_owner"))
    if owner_ip is not None and owner_ip >= 1:
        owner_score = min(1.0, 0.5 + 0.25 * (owner_ip - 1))
        # Một người nhà góp ít tiền: chưa đủ để nghi chủ dự án tự cam kết.
        if owner_ip < 2 and _uncorroborated(owner_share, OWNER_AMOUNT_SHARE_MIN):
            owner_score = UNCORROBORATED_MAX
        results.append(
            RuleResult(
                group="RULE_SHARED_IP_WITH_OWNER",
                label="Người cam kết dùng chung địa chỉ IP với chủ dự án",
                score=owner_score,
            )
        )

    same_bank = _as_finite(features.get("backers_same_bank_owner"))
    if same_bank is not None and same_bank >= 1:
        results.append(
            RuleResult(
                group="RULE_SAME_BANK_AS_OWNER",
                label="Người cam kết trùng tài khoản ngân hàng với chủ dự án",
                score=1.0,
            )
        )

    ip_group = _as_finite(features.get("backers_shared_ip_max_group"))
    if ip_group is not None and ip_group >= 3:
        results.append(
            RuleResult(
                group="RULE_SHARED_IP_BACKERS",
                label="Nhiều người cam kết dùng chung một địa chỉ IP",
                # Chung IP đơn thuần (ký túc xá, mạng công ty, nhà mạng) chỉ tới mức Vừa, và chỉ
                # khi nhóm đó nắm phần lớn số tiền cam kết.
                score=UNCORROBORATED_MAX
                if _uncorroborated(group_share, GROUP_AMOUNT_SHARE_MIN)
                else min(SHARED_IP_ONLY_MAX, 0.2 * ip_group),
            )
        )

    device_switch = _as_finite(features.get("backers_device_switch_max"))
    if device_switch is not None and device_switch >= 3:
        results.append(
            RuleResult(
                group="RULE_SHARED_DEVICE_BACKERS",
                label="Nhiều tài khoản cam kết đăng nhập luân phiên trên cùng một thiết bị",
                score=min(1.0, 0.25 * device_switch),
            )
        )

    dormant = _as_finite(features.get("backers_shared_ip_dormant_max"))
    if dormant is not None and dormant >= 3:
        results.append(
            RuleResult(
                group="RULE_DORMANT_SHARED_IP",
                label=(
                    "Nhiều tài khoản tạo sẵn không hoạt động dùng chung IP, "
                    "chỉ cam kết cho dự án này"
                ),
                score=min(1.0, 0.25 * dormant),
            )
        )

    new_ratio = _as_finite(features.get("new_account_backer_ratio"))
    single_ratio = _as_finite(features.get("single_campaign_backer_ratio"))
    burst_ratio = _as_finite(features.get("pledge_burst_ratio"))
    if backers >= INTEGRITY_MIN_BACKERS:
        # Hai dấu hiệu tầng mạng: tối đa 0,6 nên đứng một mình chỉ tới mức Vừa (hàng xóm cùng nhà
        # mạng có thể trùng dải /24, người thật cũng có thể dùng VPN).
        subnet_group = _as_finite(features.get("backers_same_subnet_max_group")) or 0.0
        if subnet_group >= SUBNET_MIN_GROUP and subnet_group / backers >= 0.5:
            results.append(
                RuleResult(
                    group="RULE_SAME_SUBNET_BACKERS",
                    label="Nhiều người cam kết dùng các IP khác nhau trong cùng một dải mạng",
                    score=min(1.0, 0.6 * subnet_group / backers),
                )
            )
        hosting = _as_finite(features.get("backers_hosting_ip")) or 0.0
        if hosting / backers >= 0.5:
            results.append(
                RuleResult(
                    group="RULE_HOSTING_IP_BACKERS",
                    label="Nhiều người cam kết truy cập từ trung tâm dữ liệu hoặc VPN",
                    score=min(1.0, 0.6 * hosting / backers),
                )
            )
        # Dự án mới hay kéo người quen mới đăng ký: hai dấu hiệu này chỉ đáng xem khi tài khoản mới
        # nắm phần lớn số tiền (người mới đăng ký hầu như chưa ủng hộ dự án nào khác).
        new_money_low = _uncorroborated(new_share, GROUP_AMOUNT_SHARE_MIN)
        if new_ratio is not None and new_ratio >= 0.5:
            results.append(
                RuleResult(
                    group="RULE_NEW_ACCOUNT_BACKERS",
                    label="Phần lớn người cam kết là tài khoản mới tạo",
                    # Riêng dấu hiệu này không đủ mức cao.
                    score=UNCORROBORATED_MAX if new_money_low else min(1.0, new_ratio * 0.6),
                )
            )
        if single_ratio is not None and single_ratio >= 0.8:
            results.append(
                RuleResult(
                    group="RULE_SINGLE_CAMPAIGN_BACKERS",
                    label="Phần lớn người cam kết chưa từng ủng hộ dự án nào khác",
                    score=UNCORROBORATED_MAX if new_money_low else min(1.0, single_ratio * 0.5),
                )
            )
        if burst_ratio is not None and burst_ratio >= 0.6:
            results.append(
                RuleResult(
                    group="RULE_PLEDGE_BURST",
                    label="Cam kết dồn dập trong một khoảng thời gian ngắn",
                    score=min(1.0, burst_ratio * 0.7),
                )
            )
        if (
            new_ratio is not None
            and single_ratio is not None
            and new_ratio >= 0.5
            and single_ratio >= 0.8
        ):
            results.append(
                RuleResult(
                    group="RULE_CLONE_PATTERN",
                    label="Nhiều tài khoản mới chỉ cam kết cho riêng dự án này",
                    score=UNCORROBORATED_MAX if new_money_low else CLONE_PATTERN_MAX,
                )
            )

    unpaid = _as_finite(features.get("unpaid_pledge_ratio"))
    requested = _as_finite(features.get("payment_requested_count")) or 0.0
    if unpaid is not None and requested >= 3 and unpaid >= 0.5:
        results.append(
            RuleResult(
                group="RULE_UNPAID_PLEDGES",
                label="Phần lớn cam kết không được thanh toán sau khi dự án đạt mục tiêu",
                score=min(1.0, unpaid),
            )
        )
    return results


class FraudDetectorService:
    """Combines trusted business rules with an optional supervised classifier."""

    def __init__(
        self,
        classifier_path: Path | str | None = None,
        reference_path: Path | str | None = None,
        campaign_risk: CampaignRiskService | None = None,
        backer_ring: BackerRingService | None = None,
    ) -> None:
        self._campaign_risk = campaign_risk or CampaignRiskService()
        self._backer_ring = backer_ring or BackerRingService()
        self._classifier_path = (
            Path(classifier_path) if classifier_path else settings.fraud_classifier_path
        )
        self._reference_path = (
            Path(reference_path) if reference_path else settings.fraud_reference_path
        )

    def score(
        self,
        entity_type: str,
        entity_id: str | None,
        features: dict[str, float],
        category_name: str | None = None,
        transactions: list[tuple[str, dict[str, float]]] | None = None,
    ) -> FraudResponse:
        rule_results = _apply_rules(features)
        rule_score = max((result.score for result in rule_results), default=0.0)
        assessment = (
            self._assess_transactions(transactions)
            if transactions is not None
            else self._assess_single(features)
        )
        transaction_risk = assessment.risk if assessment is not None else None
        # Mô hình lúc duyệt chỉ chấm chiến dịch (cần mục tiêu, thời hạn…); yêu cầu khác trả None.
        suspension_risk = (
            self._campaign_risk.percentile(features, category_name)
            if entity_type == "CAMPAIGN"
            else None
        )
        # Hai mô hình nhìn hai khía cạnh khác nhau (hành vi giao dịch / bản thân chiến dịch): lấy
        # mô hình đáng ngờ hơn, cùng trọng số 25% như trước.
        model_risks = [risk for risk in (transaction_risk, suspension_risk) if risk is not None]
        ml_risk = max(model_risks) if model_risks else None

        if ml_risk is not None:
            ensembled = 0.75 * rule_score + 0.25 * ml_risk
            risk_score = max(ensembled, rule_score)
            method = "ENSEMBLE"
            fallback = False
        else:
            risk_score = rule_score
            method = "RULE"
            fallback = True

        # Lúc duyệt chưa có giao dịch nên luật gần như luôn bằng 0 và phần 25% của mô hình không bao
        # giờ chạm mức Vừa. Chiến dịch nằm trong nhóm mô hình gắn cờ (ngưỡng chọn trên dữ liệu, nhóm
        # này có tỷ lệ bị đình chỉ cao hơn rõ mặt bằng) được nâng lên mức Vừa để quản trị viên xem
        # lại — không bao giờ tự lên Cao, không tự xử lý gì.
        alert_percentile = (
            self._campaign_risk.alert_percentile() if suspension_risk is not None else None
        )
        suspension_flagged = (
            alert_percentile is not None
            and suspension_risk is not None
            and suspension_risk >= alert_percentile
        )
        # Nhóm tài khoản ảo: mô hình học trên dữ liệu mô phỏng, cũng chỉ nâng lên mức Vừa.
        ring_risk = self._backer_ring.percentile(features) if entity_type == "CAMPAIGN" else None
        ring_alert = self._backer_ring.alert_percentile() if ring_risk is not None else None
        ring_flagged = ring_alert is not None and ring_risk is not None and ring_risk >= ring_alert
        before_floor = risk_score
        if suspension_flagged or ring_flagged:
            risk_score = max(risk_score, MEDIUM_MIN_SCORE)
        floor_lifted = risk_score > before_floor

        risk_score = max(0.0, min(1.0, float(risk_score)))
        # Chia điểm cuối cho luật và mô hình, đúng theo cách điểm vừa được tính.
        if ml_risk is None or 0.75 * rule_score + 0.25 * ml_risk < rule_score:
            rule_part = rule_score
        else:
            rule_part = 0.75 * rule_score
        rule_part = min(rule_part, risk_score)
        model_part = max(0.0, risk_score - rule_part)
        if suspension_flagged and floor_lifted:
            model_group = "ML_SUSPENSION_PATTERN"
        elif ring_flagged and floor_lifted:
            model_group = RING_GROUP
        elif transaction_risk is not None and transaction_risk == ml_risk:
            model_group = "ML_CLASSIFIER"
        else:
            model_group = "ML_SUSPENSION_PATTERN"
        top_rule = max(rule_results, key=lambda result: result.score, default=None)
        if risk_score >= HIGH_MIN_SCORE:
            level = "HIGH"
        elif risk_score >= MEDIUM_MIN_SCORE:
            level = "MEDIUM"
        else:
            level = "LOW"

        # Chỉ luật có tín hiệu rõ (điểm >= REASON_MIN_SCORE) mới được nêu là nguyên nhân
        reasons = [
            FraudReason(group=result.group, label=result.label, weight=round(result.score, 6))
            for result in rule_results
            if result.score >= REASON_MIN_SCORE
        ]
        model_is_reason = (
            assessment is not None and assessment.risk >= MODEL_REASON_MIN_RISK
        )
        if assessment is not None and model_is_reason:
            if assessment.scored is None:
                top_percent = max(1, round((1.0 - assessment.risk) * 100))
                label = f"Mô hình học máy xếp vào nhóm {top_percent}% rủi ro cao nhất"
            else:
                label = (
                    "Cam kết bất thường nhất thuộc nhóm "
                    f"{_top_percent_text(assessment.top_percentile)}% giao dịch rủi ro cao nhất"
                )
            reasons.append(
                FraudReason(
                    group="ML_CLASSIFIER",
                    label=label,
                    weight=round(assessment.risk, 6),
                )
            )
        if suspension_flagged and suspension_risk is not None:
            top_percent = max(1, round((1.0 - suspension_risk) * 100))
            reasons.append(
                FraudReason(
                    group="ML_SUSPENSION_PATTERN",
                    label=(
                        "Đặc điểm chiến dịch giống các dự án từng bị Kickstarter đình chỉ "
                        f"(nhóm {top_percent}% rủi ro cao nhất)"
                    ),
                    weight=round(suspension_risk, 6),
                )
            )
        if ring_flagged and ring_risk is not None:
            reasons.append(
                FraudReason(
                    group=RING_GROUP,
                    label=(
                        "Cách cam kết giống nhóm tài khoản ảo trong dữ liệu mô phỏng "
                        f"(nhóm {_top_percent_text(ring_risk)}% đáng ngờ nhất)"
                    ),
                    weight=round(ring_risk, 6),
                )
            )
        reasons.sort(key=lambda reason: reason.weight, reverse=True)
        reasons, unattributed = _attach_contributions(
            reasons,
            top_rule.group if top_rule is not None and rule_part > 0 else None,
            rule_part,
            model_group,
            model_part,
        )
        evidences = {
            name: value
            for name, value in features.items()
            if name not in CAMPAIGN_PROFILE_FEATURES
            and not name.startswith(RING_FEATURE_PREFIX)
            and self._nonzero(name, value)
        }
        if ring_risk is not None:
            evidences[RING_PERCENTILE_KEY] = round(ring_risk, 4)
        if suspension_risk is not None:
            evidences["suspension_risk_percentile"] = round(suspension_risk, 4)
        for key, value in unattributed.items():
            if value > 0:
                evidences[key] = round(value, 6)
        evidences[SCORE_RULE_KEY] = round(rule_score, 6)
        if ml_risk is not None:
            evidences[SCORE_MODEL_KEY] = round(ml_risk, 6)
        if transaction_risk is not None:
            evidences[SCORE_TX_MODEL_KEY] = round(transaction_risk, 6)
        if assessment is not None and assessment.scored is not None:
            evidences[SCORE_TX_TOP_KEY] = round(assessment.top_percentile, 6)
        if suspension_flagged and floor_lifted:
            evidences[SCORE_FLOOR_KEY] = 1.0
        elif ring_flagged and floor_lifted:
            evidences[SCORE_RING_FLOOR_KEY] = 1.0
        top_ref: str | None = None
        if assessment is not None and assessment.scored is not None:
            evidences[TX_SCORED_KEY] = float(assessment.scored)
            evidences[TX_FLAGGED_KEY] = float(assessment.flagged)
        # Mô hình được nêu là nguyên nhân thì kèm dấu hiệu nó dựa vào, để admin biết cần xem gì.
        if assessment is not None and model_is_reason:
            drivers = self._classifier_drivers(assessment.top_features, assessment.top_percentile)
            for name, drop in drivers:
                evidences[f"{MODEL_DRIVER_PREFIX}{name}"] = round(drop, 4)
            if assessment.scored is not None:
                top_ref = assessment.top_ref
                # Số liệu của chính cam kết đó (khác số liệu gộp của chiến dịch ở trên).
                for name in FRAUD_FEATURES:
                    value = _as_finite(assessment.top_features.get(name))
                    if value is not None:
                        evidences[f"{TX_FEATURE_PREFIX}{name}"] = round(value, 4)

        return FraudResponse(
            risk_score=round(risk_score, 6),
            level=level,
            method=method,
            reasons=reasons,
            evidences=evidences,
            fallback=fallback,
            top_transaction_ref=top_ref,
        )

    def _assess_single(self, features: dict[str, float]) -> _ModelAssessment | None:
        """Chấm một bộ đặc trưng (yêu cầu cấp người dùng / giao dịch đơn lẻ)."""
        risk = self._classifier_risk(features)
        if risk is None:
            return None
        return _ModelAssessment(
            risk=risk, top_percentile=risk, top_features=features, top_ref=None
        )

    def _assess_transactions(
        self, transactions: list[tuple[str, dict[str, float]]]
    ) -> _ModelAssessment | None:
        """Chấm từng cam kết như một giao dịch rồi lấy cam kết đáng ngờ nhất.

        Chiến dịch càng nhiều cam kết thì cam kết đáng ngờ nhất càng dễ rơi vào nhóm rủi ro cao chỉ
        do ngẫu nhiên (23 cam kết bình thường đã có khoảng 90% khả năng có một cam kết lọt nhóm 10%
        cao nhất). Vì vậy điểm của chiến dịch là xác suất để ``n`` giao dịch bình thường đều thấp
        hơn cam kết đó: ``phân_vị_cao_nhất ** n``.
        """
        if not transactions:
            return None
        percentiles = self._percentiles([self._vector(tx) for _, tx in transactions])
        if percentiles is None:
            return None
        scored = [
            (percentile, ref, tx_features)
            for percentile, (ref, tx_features) in zip(percentiles, transactions, strict=True)
        ]
        top_percentile, top_ref, top_features = max(scored, key=lambda item: item[0])
        count = len(scored)
        return _ModelAssessment(
            risk=float(top_percentile**count),
            top_percentile=top_percentile,
            top_features=top_features,
            top_ref=top_ref,
            scored=count,
            flagged=sum(1 for item in scored if item[0] >= MODEL_REASON_MIN_RISK),
        )

    @staticmethod
    def _vector(features: dict[str, float]) -> list[float]:
        # Mô hình cây xử lý được giá trị thiếu (NaN) nên không cần điền trung bình
        return [
            value if (value := _as_finite(features.get(name))) is not None else np.nan
            for name in FRAUD_FEATURES
        ]

    def _classifier_risk(self, features: dict[str, float]) -> float | None:
        return self._percentile(self._vector(features))

    def _percentile(self, vector: list[float]) -> float | None:
        result = self._percentiles([vector])
        return result[0] if result is not None else None

    def _percentiles(self, vectors: list[list[float]]) -> list[float] | None:
        model, reference = _load_classifier_artifacts(
            str(self._classifier_path), str(self._reference_path)
        )
        if model is None or reference is None:
            return None
        try:
            probabilities = np.asarray(
                model.predict_proba(np.asarray(vectors, dtype=float)), dtype=float
            )[:, 1]
            if not np.all(np.isfinite(probabilities)):
                return None
            # Phân vị rủi ro: giao dịch này rủi ro hơn bao nhiêu phần giao dịch lúc huấn luyện
            ranks = np.searchsorted(reference, probabilities, side="right") / reference.size
            return [max(0.0, min(1.0, float(rank))) for rank in ranks]
        except Exception:
            return None

    def _classifier_drivers(
        self, features: dict[str, float], base_risk: float
    ) -> list[tuple[str, float]]:
        """Đặc trưng nào đẩy phân vị rủi ro lên nhiều nhất (giải thích cục bộ, không cần SHAP).

        Lần lượt coi từng đặc trưng là "không biết" (NaN) rồi chấm lại: phân vị tụt càng nhiều thì
        mô hình càng dựa vào đặc trưng đó. Chỉ 5 đặc trưng nên chỉ tốn thêm 5 lần dự đoán.
        """
        values = [_as_finite(features.get(name)) for name in FRAUD_FEATURES]
        drivers: list[tuple[str, float]] = []
        for index, name in enumerate(FRAUD_FEATURES):
            if values[index] is None:
                continue
            vector = [np.nan if value is None else value for value in values]
            vector[index] = np.nan
            without = self._percentile(vector)
            if without is None:
                continue
            drop = base_risk - without
            if drop >= MODEL_DRIVER_MIN_DROP:
                drivers.append((name, drop))
        drivers.sort(key=lambda item: item[1], reverse=True)
        return drivers[:MODEL_DRIVER_LIMIT]

    def _nonzero(self, name: str, value: object) -> bool:
        finite = _as_finite(value)
        return finite is not None and (finite != 0.0 or name in KEEP_ZERO_EVIDENCE)