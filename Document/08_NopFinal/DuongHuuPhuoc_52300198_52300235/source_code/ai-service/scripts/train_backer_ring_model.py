"""Huấn luyện mô hình nhóm tài khoản ảo trên dữ liệu mô phỏng (``simulate_pledge_fraud.py``).

Tập huấn luyện và tập kiểm định chỉ gồm ba kiểu bình thường và ba kiểu gian lận mà luật đã bắt được.
Ngưỡng gắn cờ chọn trên tập kiểm định: phân vị ``--alert-percentile`` của điểm các chiến dịch bình
thường (0,97 = gắn cờ nhầm khoảng 3% chiến dịch bình thường giống giả định). Tập kiểm tra có thêm
các kiểu chưa từng thấy: clone né luật, một laptop nhiều Gmail, clone góp tiền nhỏ và chiến dịch
bình thường trên nền tảng mới mở.

Ghi ``models/backer_ring_classifier.pkl``, ``models/backer_ring_reference.json`` (thứ tự đặc
trưng, phân vị tham chiếu, ngưỡng) và ``models/backer_ring_metrics.json``. Chạy từ ``ai-service``::

    ..\\scripts\\python-ai.cmd -X utf8 -W ignore scripts/train_backer_ring_model.py

Số liệu chỉ có ý nghĩa dưới giả định mô phỏng của nhóm; mô hình vì vậy chỉ được nâng tối đa mức Vừa.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import UTC, datetime
from pathlib import Path

import joblib
import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.inspection import permutation_importance
from sklearn.metrics import roc_auc_score

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "scripts")]

from simulate_pledge_fraud import (  # noqa: E402
    FRAUD_EVASIVE,
    FRAUD_SEEN,
    NORMAL,
    NORMAL_UNSEEN,
    SCENARIO_LABELS,
    Campaign,
    Simulator,
    integrity_features,
)

from app.services.backer_ring import RING_FEATURES  # noqa: E402

VERSION = "2026.12-sim.1"
REFERENCE_POINTS = 1001


def matrix(campaigns: list[Campaign]) -> np.ndarray:
    rows = []
    for c in campaigns:
        features = integrity_features(c)
        rows.append([features.get(name, np.nan) for name in RING_FEATURES])
    return np.asarray(rows, dtype=float)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--per-scenario", type=int, default=600)
    # Khác hạt giống của simulate_pledge_fraud.py (2026) để tập kiểm tra ở đó cũng chưa từng thấy.
    parser.add_argument("--seed", type=int, default=3031)
    parser.add_argument("--alert-percentile", type=float, default=0.97)
    args = parser.parse_args()

    def build(seed: int, scenarios: tuple[str, ...]) -> list[Campaign]:
        sim = Simulator(seed)
        return [sim.campaign(s) for s in scenarios for _ in range(args.per_scenario)]

    seen = NORMAL + FRAUD_SEEN
    train = build(args.seed, seen)
    valid = build(args.seed + 1, seen)
    test_scenarios = seen + FRAUD_EVASIVE + NORMAL_UNSEEN
    test = build(args.seed + 2, test_scenarios)
    labels = lambda cs: np.array([c.fraud for c in cs])  # noqa: E731

    model = HistGradientBoostingClassifier(
        max_iter=200,
        learning_rate=0.05,
        max_leaf_nodes=15,
        min_samples_leaf=40,
        l2_regularization=1.0,
        random_state=args.seed,
    )
    model.fit(matrix(train), labels(train))

    valid_x = matrix(valid)
    valid_p = model.predict_proba(valid_x)[:, 1]
    valid_normal = np.array([c.scenario in NORMAL for c in valid])
    # Phân vị tham chiếu: điểm của chiến dịch bình thường trong tập kiểm định.
    quantiles = np.quantile(valid_p[valid_normal], np.linspace(0, 1, REFERENCE_POINTS))
    threshold = float(np.quantile(valid_p[valid_normal], args.alert_percentile))

    test_p = model.predict_proba(matrix(test))[:, 1]
    names = np.array([c.scenario for c in test])
    flagged = test_p > threshold
    by_scenario = {}
    print(f"Ngưỡng phân vị {args.alert_percentile} (xác suất {threshold:.4g}); mỗi kịch bản")
    for s in test_scenarios:
        rate = float(flagged[names == s].mean())
        by_scenario[s] = {"label": SCENARIO_LABELS[s], "flagged": round(rate, 4)}
        print(f"  {SCENARIO_LABELS[s]:62s} {rate:6.1%}")

    def auc(fraud: str) -> float:
        mask = np.isin(names, (*NORMAL, fraud))
        return round(float(roc_auc_score(names[mask] == fraud, test_p[mask])), 4)

    aucs = {s: auc(s) for s in FRAUD_SEEN + FRAUD_EVASIVE}
    print("ROC-AUC tách từng kiểu gian lận khỏi chiến dịch bình thường:", aucs)

    importance = permutation_importance(
        model, valid_x, labels(valid), scoring="roc_auc", n_repeats=3, random_state=args.seed
    )
    ranked = sorted(
        zip(RING_FEATURES, importance.importances_mean, strict=True), key=lambda item: -item[1]
    )
    print("Đặc trưng quan trọng:", ", ".join(f"{n} {v:.3f}" for n, v in ranked[:6]))

    models = ROOT / "models"
    joblib.dump(model, models / "backer_ring_classifier.pkl")
    now = datetime.now(UTC).replace(microsecond=0).isoformat()
    (models / "backer_ring_reference.json").write_text(
        json.dumps(
            {
                "version": VERSION,
                "trained_at": now,
                "features": list(RING_FEATURES),
                "alert_percentile": args.alert_percentile,
                "quantiles": [round(float(q), 10) for q in quantiles],
            },
            ensure_ascii=False,
            indent=1,
        ),
        encoding="utf-8",
    )
    (models / "backer_ring_metrics.json").write_text(
        json.dumps(
            {
                "version": VERSION,
                "trained_at": now,
                "note": (
                    "Học và kiểm tra trên dữ liệu mô phỏng theo giả định của nhóm, không phải "
                    "bằng chứng hiệu quả ngoài thực tế; mô hình chỉ nâng tối đa lên mức Vừa."
                ),
                "per_scenario": args.per_scenario,
                "seed": args.seed,
                "trained_on": list(seen),
                "alert_percentile": args.alert_percentile,
                "flagged_by_scenario": by_scenario,
                "roc_auc_vs_normal": aucs,
                "top_features": {n: round(float(v), 4) for n, v in ranked[:8]},
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    print("Đã ghi models/backer_ring_{classifier.pkl,reference.json,metrics.json}")


if __name__ == "__main__":
    main()
