"""Đánh giá mô hình dự đoán thành công (huấn luyện trên Kickstarter) trên dữ liệu gây quỹ Việt Nam.

Đọc CSV do ``scripts/scrape_givenow.py`` / ``scripts/scrape_comicola.py`` tạo, chấm từng chiến
dịch đã đóng bằng đúng mô hình ai-service đang dùng (``models/success_*``), với đặc trưng dựng
giống backend gửi sang, rồi so với kết quả thật. Không huấn luyện lại gì.

Ghi ``data/datasets/<nguồn>/evaluation.json`` và in bảng tóm tắt. Chạy từ ``ai-service``::

    ..\\scripts\\python-ai.cmd -X utf8 -W ignore scripts/evaluate_vietnam.py            # cả hai
    ..\\scripts\\python-ai.cmd -X utf8 -W ignore scripts/evaluate_vietnam.py comicola   # một nguồn

Đặc trưng không có trong dữ liệu được xử lý như sau:

- ``duration_days``: API không trả ngày kết thúc của chiến dịch đã đóng → thử 30/45/60 ngày.
- ``owner_campaign_count``: thứ tự chiến dịch của cùng người/đơn vị tạo theo ngày đăng (như
  backend đếm chiến dịch đã phát hành trước đó + 1).
- Lĩnh vực: đổi danh mục của nguồn sang tên lĩnh vực tương ứng trên Góp Mầm (``CATEGORY_NAMES``),
  rồi ánh xạ như backend (``canonical_category``; không khớp → mã 0).
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

import numpy as np
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.schemas.predict import PlatformOutcome, PredictFeatures  # noqa: E402
from app.services.catalog import CATEGORY_IDS, canonical_category, fold_vietnamese  # noqa: E402
from app.services.platform_learning import PlatformLearner  # noqa: E402
from app.services.predictor import PredictorService  # noqa: E402

DATASETS_DIR = ROOT / "data" / "datasets"
DURATION_ASSUMPTIONS = (30, 45, 60)
MAIN_DURATION = 30
CALIBRATION_BINS = (0.0, 0.2, 0.4, 0.6, 0.8, 1.01)


@dataclass(frozen=True)
class Dataset:
    """Cách đọc một nguồn dữ liệu."""

    name: str
    csv_name: str
    owner_columns: tuple[str, ...]
    description: str
    # Danh mục của nguồn → tên lĩnh vực tương ứng trên Góp Mầm (giữ nguyên nếu không có).
    category_names: dict[str, str] = field(default_factory=dict)
    # Khi thiếu danh mục: từ khóa (không dấu) trong tên chiến dịch → lĩnh vực Góp Mầm.
    title_keywords: tuple[tuple[str, str], ...] = ()
    # Nhóm chiến dịch đặc biệt để thử bỏ ra (tên nhóm, slug danh mục).
    special_group: tuple[str, str] | None = None


DATASETS = {
    "givenow": Dataset(
        name="givenow",
        csv_name="givenow_campaigns.csv",
        owner_columns=("organizer_slug", "organizer"),
        description="GiveNow — từ thiện do quỹ tổ chức, không theo kiểu tất cả hoặc không",
    ),
    "comicola": Dataset(
        name="comicola",
        csv_name="comicola_campaigns.csv",
        owner_columns=("creator",),
        description="Comicola — gây quỹ sáng tạo (sách, truyện tranh, game, phim)",
        category_names={
            "Sách": "Xuất bản",
            "Truyện tranh": "Truyện tranh",
            "Boardgame": "Trò chơi",
            "Game": "Trò chơi",
            "Sáng tạo Liên Quân": "Trò chơi",
            "Tarot": "Trò chơi",
            "Hoạt hình": "Điện ảnh",
            "Phim": "Điện ảnh",
            "Âm nhạc": "Âm nhạc",
        },
        title_keywords=(("art toy", "Thiết kế"), ("game", "Trò chơi")),
        special_group=("cuộc thi Sáng tạo Liên Quân (9 dự án cùng ngày)", "sang-tao-lien-quan"),
    ),
}


def load_rows(dataset: Dataset) -> list[dict[str, str]]:
    """Các chiến dịch đã thu thập của một nguồn."""
    path = DATASETS_DIR / dataset.name / dataset.csv_name
    if not path.exists():
        sys.exit(f"Chưa có {path}. Chạy scripts/scrape_{dataset.name}.py trước.")
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def owner_ordinals(rows: list[dict[str, str]], dataset: Dataset) -> dict[str, int]:
    """id chiến dịch → đây là chiến dịch thứ mấy của người/đơn vị tạo (theo ngày đăng)."""
    by_owner: dict[str, list[tuple[str, str]]] = defaultdict(list)
    for row in rows:
        owner = next((row[col] for col in dataset.owner_columns if row.get(col)), row["id"])
        by_owner[owner.strip().lower()].append((row["published_at"], row["id"]))
    result: dict[str, int] = {}
    for campaigns in by_owner.values():
        for position, (_, campaign_id) in enumerate(sorted(campaigns), start=1):
            result[campaign_id] = position
    return result


def platform_category(row: dict[str, str], dataset: Dataset) -> str:
    """Tên lĩnh vực như trên Góp Mầm cho một chiến dịch của nguồn."""
    source = row.get("category", "")
    if source:
        return dataset.category_names.get(source, source)
    title = fold_vietnamese(row.get("title", ""))
    return next((name for keyword, name in dataset.title_keywords if keyword in title), "")


def to_features(
    row: dict[str, str], dataset: Dataset, duration: int, ordinal: int
) -> PredictFeatures:
    """Đặc trưng giống backend gửi sang ai-service khi chấm một chiến dịch."""
    published = datetime.fromisoformat(row["published_at"])
    category = platform_category(row, dataset)
    canonical = canonical_category(category)
    return PredictFeatures(
        category_id=CATEGORY_IDS.get(canonical, 0) if canonical else 0,
        category_name=category or None,
        goal_amount=float(row["goal_amount"]),
        duration_days=duration,
        owner_campaign_count=ordinal,
        name_words=int(row["name_words"]),
        launch_month=published.month,
        launch_weekday=published.weekday(),
        has_video=row["has_video"] == "1",
        image_count=int(row["image_count"]),
        story_word_count=int(row["story_words"]),
    )


def metrics(labels: np.ndarray, scores: np.ndarray) -> dict[str, float]:
    """ROC-AUC, PR-AUC, Brier và tỷ lệ dự đoán trung bình so với thực tế."""
    rate = float(labels.mean())
    return {
        "roc_auc": round(float(roc_auc_score(labels, scores)), 4),
        "pr_auc": round(float(average_precision_score(labels, scores)), 4),
        "pr_auc_random_baseline": round(rate, 4),
        "brier": round(float(brier_score_loss(labels, scores)), 4),
        "brier_constant_baseline": round(rate * (1 - rate), 4),
        "mean_predicted": round(float(scores.mean()), 4),
        "observed_rate": round(rate, 4),
    }


def calibration(labels: np.ndarray, scores: np.ndarray) -> list[dict[str, object]]:
    """Theo từng khoảng xác suất dự đoán: số chiến dịch, dự đoán trung bình, tỷ lệ đạt thật."""
    table: list[dict[str, object]] = []
    for low, high in zip(CALIBRATION_BINS[:-1], CALIBRATION_BINS[1:], strict=True):
        mask = (scores >= low) & (scores < high)
        if mask.any():
            table.append(
                {
                    "range": f"{low:.1f}–{min(high, 1.0):.1f}",
                    "count": int(mask.sum()),
                    "mean_predicted": round(float(scores[mask].mean()), 3),
                    "observed_rate": round(float(labels[mask].mean()), 3),
                }
            )
    return table


def safe_auc(labels: np.ndarray, values: np.ndarray) -> float | None:
    """ROC-AUC, hoặc None khi chỉ có một loại nhãn."""
    if labels.min() == labels.max():
        return None
    return round(float(roc_auc_score(labels, values)), 4)


def platform_calibration_loo(
    predictor: PredictorService,
    features: list[PredictFeatures],
    labels: np.ndarray,
    base: np.ndarray,
) -> tuple[np.ndarray, float]:
    """Thử lớp tự hiệu chỉnh của Góp Mầm theo kiểu bỏ-một-ra.

    Mỗi chiến dịch được dự đoán với lịch sử là mọi chiến dịch còn lại của nguồn (như thể nguồn đó
    là Góp Mầm và các chiến dịch kia đã kết thúc). Trả (xác suất đã hiệu chỉnh, mức tin trung bình).
    """
    history = [
        PlatformOutcome(features=item, reached=bool(label))
        for item, label in zip(features, labels, strict=True)
    ]
    calibrated, trust = [], []
    for index, item in enumerate(features):
        learner = PlatformLearner(predictor, history[:index] + history[index + 1 :], use_model=True)
        adjusted = learner.adjust(item, float(base[index]))
        calibrated.append(adjusted[1] if adjusted else float(base[index]))
        trust.append(adjusted[0].weight if adjusted else 0.0)
    return np.asarray(calibrated), float(np.mean(trust))


def evaluate(dataset: Dataset, predictor: PredictorService, model_meta: dict) -> dict[str, object]:
    """Chấm một nguồn, in tóm tắt và trả kết quả."""
    rows = load_rows(dataset)
    closed = [row for row in rows if row["status"] == "closed" and row["goal_amount"]]
    ordinals = owner_ordinals(rows, dataset)
    labels = np.asarray([int(row["reached_goal"]) for row in closed])
    labels_80 = np.asarray([int(float(row["raised_ratio"]) >= 0.8) for row in closed])
    if labels.min() == labels.max():
        sys.exit(f"{dataset.name}: chỉ có một loại nhãn, không tính được ROC-AUC.")

    def score(duration: int, ordinal_of: object = None) -> np.ndarray:
        features = [
            to_features(
                row,
                dataset,
                duration,
                ordinal_of(row) if callable(ordinal_of) else ordinals[row["id"]],
            )
            for row in closed
        ]
        return predictor.score_many(features)

    by_duration: dict[str, object] = {}
    for duration in DURATION_ASSUMPTIONS:
        scores = score(duration)
        by_duration[str(duration)] = {
            "reached_100pct": metrics(labels, scores),
            "reached_80pct": metrics(labels_80, scores),
        }
    main_scores = score(MAIN_DURATION)
    first_time_scores = score(MAIN_DURATION, lambda _row: 1)
    main_features = [
        to_features(row, dataset, MAIN_DURATION, ordinals[row["id"]]) for row in closed
    ]
    calibrated, mean_trust = platform_calibration_loo(predictor, main_features, labels, main_scores)

    goals = np.asarray([float(row["goal_amount"]) for row in closed])
    owner_rank = np.asarray([ordinals[row["id"]] for row in closed], dtype=float)
    special: dict[str, object] | None = None
    if dataset.special_group:
        label, slug = dataset.special_group
        keep = np.asarray([row.get("category_slug") != slug for row in closed])
        if keep.sum() < len(closed) and labels[keep].min() != labels[keep].max():
            special = {
                "excluded": label,
                "campaigns": int(keep.sum()),
                **metrics(labels[keep], main_scores[keep]),
            }

    result: dict[str, object] = {
        "dataset": dataset.description,
        "model_version": model_meta.get("model_version"),
        "model_test_roc_auc_kickstarter": (model_meta.get("chosen") or {}).get("roc_auc"),
        "model_base_rate_kickstarter": (model_meta.get("dataset") or {}).get("success_rate"),
        "campaigns_closed": len(closed),
        "reached_100pct": int(labels.sum()),
        "reached_80pct": int(labels_80.sum()),
        "main_duration_assumption_days": MAIN_DURATION,
        "by_duration_assumption": by_duration,
        "all_first_time_owner": metrics(labels, first_time_scores),
        "platform_calibration_loo": {
            "mean_trust": round(mean_trust, 4),
            **metrics(labels, calibrated),
        },
        "without_special_group": special,
        "calibration_reached_100pct": calibration(labels, main_scores),
        "single_feature_roc_auc": {
            "goal_smaller_is_better": safe_auc(labels, -goals),
            "owner_campaign_count": safe_auc(labels, owner_rank),
        },
        "notes": [
            "Nhãn chính: số đã nhận ≥ mục tiêu khi thu thập; nhãn phụ: ≥ 80% mục tiêu.",
            "Thời hạn gây quỹ của chiến dịch đã đóng không có trong API → thử 30/45/60 ngày.",
        ],
    }
    out = DATASETS_DIR / dataset.name / "evaluation.json"
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print_summary(dataset, result)
    print(f"Đã ghi {out}\n")
    return result


def print_summary(dataset: Dataset, result: dict) -> None:
    """In bảng tóm tắt dễ đọc."""
    print(f"=== {dataset.description}")
    print(
        f"Mô hình {result['model_version']} trên {result['campaigns_closed']} chiến dịch đã đóng — "
        f"đạt 100%: {result['reached_100pct']}, đạt ≥80%: {result['reached_80pct']}"
    )
    print("Giả định thời hạn | ROC-AUC (100%) | ROC-AUC (≥80%) | Brier  | Dự đoán TB | Thực tế")
    for duration in DURATION_ASSUMPTIONS:
        item = result["by_duration_assumption"][str(duration)]
        m100, m80 = item["reached_100pct"], item["reached_80pct"]
        print(
            f"{duration:>9} ngày     | {m100['roc_auc']:^14} | {m80['roc_auc']:^14} | "
            f"{m100['brier']:.4f} | {m100['mean_predicted']:^10.3f} | {m100['observed_rate']:.3f}"
        )
    base = result["by_duration_assumption"][str(MAIN_DURATION)]["reached_100pct"]
    first = result["all_first_time_owner"]
    print(f"Brier nếu đoán hằng số tỷ lệ thật: {base['brier_constant_baseline']}")
    print(
        f"Coi mọi chiến dịch là dự án đầu tay: ROC-AUC {first['roc_auc']}, "
        f"dự đoán TB {first['mean_predicted']:.3f}, Brier {first['brier']}"
    )
    loo = result["platform_calibration_loo"]
    print(
        f"Qua lớp tự hiệu chỉnh (bỏ-một-ra, mức tin TB {loo['mean_trust']:.2f}): dự đoán TB "
        f"{loo['mean_predicted']:.3f}, Brier {loo['brier']}, ROC-AUC {loo['roc_auc']}"
    )
    special = result["without_special_group"]
    if special:
        print(
            f"Bỏ {special['excluded']}: {special['campaigns']} CD, ROC-AUC {special['roc_auc']}, "
            f"dự đoán TB {special['mean_predicted']:.3f}, thực tế {special['observed_rate']:.3f}"
        )
    single = result["single_feature_roc_auc"]
    print(
        f"ROC-AUC chỉ 1 đặc trưng: mục tiêu nhỏ hơn → {single['goal_smaller_is_better']}, "
        f"thứ tự chiến dịch của người tạo → {single['owner_campaign_count']}"
    )
    print(f"Hiệu chuẩn ({MAIN_DURATION} ngày): khoảng dự đoán → số CD, dự đoán TB → thực tế")
    for item in result["calibration_reached_100pct"]:
        print(
            f"  {item['range']}: {item['count']:>3} CD, "
            f"{item['mean_predicted']:.3f} → {item['observed_rate']:.3f}"
        )


def main() -> int:
    """Đánh giá các nguồn được chọn (mặc định tất cả nguồn đã có CSV)."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("datasets", nargs="*", choices=list(DATASETS), help="nguồn cần đánh giá")
    args = parser.parse_args()
    names = args.datasets or [
        name for name, item in DATASETS.items() if (DATASETS_DIR / name / item.csv_name).exists()
    ]

    predictor = PredictorService()
    if not predictor.model_available():
        sys.exit("Không nạp được mô hình trong models/ — kết quả sẽ là công thức dự phòng.")
    model_meta = json.loads((ROOT / "models" / "success_metrics.json").read_text(encoding="utf-8"))
    for name in names:
        evaluate(DATASETS[name], predictor, model_meta)
    return 0


if __name__ == "__main__":
    sys.exit(main())
