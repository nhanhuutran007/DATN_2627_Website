"""Chấm riêng các dự án Kickstarter đặt tại Việt Nam bằng mô hình dự đoán thành công đang dùng.

Câu hỏi: mô hình học từ Kickstarter (chủ yếu dự án ở Mỹ) có xếp hạng và ước lượng đúng dự án do
người ở Việt Nam làm không? Đây là phép thử công bằng nhất có thể làm được: cùng nền tảng, cùng
kiểu "tất cả hoặc không", cùng cách đo đặc trưng, chỉ khác nơi thực hiện dự án.

Cách làm (dựng lại đúng mục 2b của ``notebooks/train_real_data_colab.ipynb``):

1. Đọc mọi đợt Web Robots trong ``data/datasets/kickstarter_webrobots/``, mỗi dự án giữ bản ghi ở
   đợt mới nhất, đếm thứ tự dự án của người tạo trên MỌI dự án đã ra mắt, chỉ giữ dự án
   thành công/thất bại thuộc 15 nhóm Kickstarter.
2. Sắp theo ngày ra mắt; mô hình xuất ra (``models/success_model.pkl``) học trên 80% đầu, nên chỉ
   dự án nằm trong **20% cuối** là mô hình chưa từng thấy → đó là tập chấm chính. Dự án Việt Nam ở
   80% đầu vẫn được chấm để tham khảo (kết quả sẽ lạc quan vì mô hình đã học chúng).
3. "Dự án Việt Nam" = ``location.country == "VN"`` (nơi thực hiện dự án). Kickstarter không nhận
   người tạo đăng ký ở Việt Nam, nên tài khoản nhận tiền thường ở nước khác — ghi lại để biết.
4. So với toàn bộ tập test cùng giai đoạn (kiểm tra dựng lại đúng: ROC-AUC phải ≈ số trong
   ``success_metrics.json``) và với dự án ngoài Việt Nam cùng lĩnh vực.

Lần chạy đầu đọc ~2 GB JSON nén (10–25 phút), lưu bản rút gọn vào ``_cache/``; các lần sau vài
giây. Kết quả ở ``data/datasets/kickstarter_vietnam/`` (bị Git bỏ qua). Chạy từ ``ai-service``::

    ..\\scripts\\python-ai.cmd -X utf8 -W ignore scripts/evaluate_kickstarter_vietnam.py
    ..\\scripts\\python-ai.cmd -X utf8 -W ignore scripts/evaluate_kickstarter_vietnam.py --rebuild
"""

from __future__ import annotations

import argparse
import gzip
import json
import sys
import time
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.schemas.predict import PredictFeatures  # noqa: E402
from app.services.catalog import CATEGORY_IDS  # noqa: E402
from app.services.predictor import PredictorService  # noqa: E402

WR_DIR = ROOT / "data" / "datasets" / "kickstarter_webrobots"
CACHE = WR_DIR / "_cache" / "webrobots_slim.csv.gz"
OUT_DIR = ROOT / "data" / "datasets" / "kickstarter_vietnam"
MODELS_DIR = ROOT / "models"

# Giống notebook mục 2b.
TRAIN_FRACTION = 0.8
OWNER_COUNT_CAP = 20
VIETNAM = "VN"
CALIBRATION_BINS = (0.0, 0.2, 0.4, 0.6, 0.8, 1.01)
BOOTSTRAP_ROUNDS = 2000
SEED = 42

SLIM_COLUMNS = [
    "id",
    "name",
    "goal",
    "pledged",
    "static_usd_rate",
    "state",
    "launched_at",
    "deadline",
    "creator_id",
    "main_category",
    "has_video",
    "country",
    "location_country",
    "location_name",
    "snapshot",
]


# --- Đọc dữ liệu -----------------------------------------------------------------------------


def read_snapshots() -> pd.DataFrame:
    """Mọi đợt Web Robots → bảng rút gọn, mỗi dự án một dòng (đợt mới nhất)."""
    paths = sorted(WR_DIR.glob("Kickstarter_*.json.gz"))
    if not paths:
        sys.exit(f"Không thấy Kickstarter_*.json.gz trong {WR_DIR} (scripts/download_datasets.py).")
    frames = []
    for path in paths:
        started = time.time()
        snapshot = path.name[len("Kickstarter_") : len("Kickstarter_") + 10]
        rows = []
        with gzip.open(path, "rt", encoding="utf-8") as handle:
            for line in handle:
                d = json.loads(line).get("data") or {}
                category = d.get("category") or {}
                location = d.get("location") or {}
                rows.append(
                    (
                        d.get("id"),
                        d.get("name"),
                        d.get("goal"),
                        d.get("pledged"),
                        d.get("static_usd_rate"),
                        d.get("state"),
                        d.get("launched_at"),
                        d.get("deadline"),
                        (d.get("creator") or {}).get("id"),
                        category.get("parent_name") or category.get("name"),
                        d.get("video") is not None,
                        d.get("country"),
                        location.get("country"),
                        location.get("displayable_name"),
                        snapshot,
                    )
                )
        frames.append(pd.DataFrame(rows, columns=SLIM_COLUMNS))
        print(f"{path.name}: {len(rows):,} dòng ({time.time() - started:.0f}s)", flush=True)
    raw = pd.concat(frames, ignore_index=True)
    video = raw.groupby("id")["has_video"].max()
    latest = raw.sort_values("snapshot").drop_duplicates("id", keep="last").set_index("id")
    latest["has_video"] = video
    return latest.reset_index()


def load_slim(rebuild: bool) -> pd.DataFrame:
    """Bảng rút gọn, đọc từ bộ nhớ đệm nếu đã có."""
    if CACHE.exists() and not rebuild:
        print(f"Dùng bộ nhớ đệm {CACHE.relative_to(ROOT)}")
        return pd.read_csv(CACHE, low_memory=False)
    slim = read_snapshots()
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    slim.to_csv(CACHE, index=False, compression="gzip")
    print(f"Đã lưu {CACHE.relative_to(ROOT)} ({len(slim):,} dự án)")
    return slim


def prepare(raw: pd.DataFrame, ks_ids: dict[str, int], usd_to_vnd: float) -> pd.DataFrame:
    """Dựng đặc trưng y như ``prepare_webrobots`` trong notebook."""
    df = raw.copy()
    df["launched"] = pd.to_datetime(df["launched_at"], unit="s", errors="coerce")
    df["deadline"] = pd.to_datetime(df["deadline"], unit="s", errors="coerce")
    df = df.dropna(subset=["launched", "deadline"])
    df = df[df["launched"].dt.year >= 2009]
    df = df.sort_values("launched")
    df["owner_campaign_count"] = (
        (df.groupby("creator_id").cumcount() + 1).clip(upper=OWNER_COUNT_CAP).astype(float)
    )
    df["state"] = df["state"].astype(str).str.strip().str.lower()
    df = df[df["state"].isin(["successful", "failed"])]
    rate = pd.to_numeric(df["static_usd_rate"], errors="coerce")
    df["usd_goal"] = pd.to_numeric(df["goal"], errors="coerce") * rate
    df["usd_pledged"] = pd.to_numeric(df["pledged"], errors="coerce") * rate
    df = df[(df["usd_goal"] > 0) & df["main_category"].isin(ks_ids)]
    df["ks_category_id"] = df["main_category"].map(ks_ids).astype(int)
    df["goal_amount"] = df["usd_goal"].astype(float) * usd_to_vnd
    df["duration_days"] = (
        ((df["deadline"] - df["launched"]).dt.total_seconds() / 86_400).round().clip(1, 92)
    )
    df["name_words"] = df["name"].fillna("").astype(str).str.split().str.len()
    df["launch_month"] = df["launched"].dt.month
    df["launch_weekday"] = df["launched"].dt.weekday
    df["has_video"] = df["has_video"].astype(str).str.lower().isin(["true", "1", "1.0"])
    df["has_video"] = df["has_video"].astype(float)
    df["success"] = (df["state"] == "successful").astype(int)
    return df.sort_values("launched").reset_index(drop=True)


# --- Đo lường --------------------------------------------------------------------------------


def metrics(labels: np.ndarray, scores: np.ndarray, fail_weight: float) -> dict[str, object]:
    """ROC-AUC (kèm khoảng tin cậy 95% bootstrap), PR-AUC, Brier, dự đoán TB so với thực tế."""
    weights = np.where(labels == 1, 1.0, fail_weight)
    rate = float(labels.mean())
    corrected = float(np.average(labels, weights=weights))
    result: dict[str, object] = {
        "projects": int(len(labels)),
        "successful": int(labels.sum()),
        "observed_rate": round(rate, 4),
        "observed_rate_corrected": round(corrected, 4),
        "mean_predicted": round(float(scores.mean()), 4),
        "mean_predicted_corrected": round(float(np.average(scores, weights=weights)), 4),
        "brier": round(float(brier_score_loss(labels, scores)), 4),
        "brier_constant_baseline": round(rate * (1 - rate), 4),
        "brier_corrected": round(float(brier_score_loss(labels, scores, sample_weight=weights)), 4),
    }
    if labels.min() == labels.max():
        result["roc_auc"] = None
        return result
    result["roc_auc"] = round(float(roc_auc_score(labels, scores)), 4)
    result["roc_auc_ci95"] = bootstrap_auc(labels, scores)
    result["pr_auc"] = round(float(average_precision_score(labels, scores)), 4)
    result["pr_auc_random_baseline"] = round(rate, 4)
    return result


def bootstrap_auc(labels: np.ndarray, scores: np.ndarray) -> list[float] | None:
    """Khoảng tin cậy 95% của ROC-AUC (lấy mẫu lại có hoàn lại)."""
    rng = np.random.default_rng(SEED)
    values = []
    for _ in range(BOOTSTRAP_ROUNDS):
        index = rng.integers(0, len(labels), len(labels))
        if labels[index].min() != labels[index].max():
            values.append(roc_auc_score(labels[index], scores[index]))
    if len(values) < BOOTSTRAP_ROUNDS // 2:
        return None
    low, high = np.percentile(values, [2.5, 97.5])
    return [round(float(low), 4), round(float(high), 4)]


def calibration(labels: np.ndarray, scores: np.ndarray) -> list[dict[str, object]]:
    """Theo khoảng xác suất dự đoán: số dự án, dự đoán TB, tỷ lệ thành công thật."""
    table = []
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


def single_feature_auc(frame: pd.DataFrame) -> dict[str, float | None]:
    """ROC-AUC khi chỉ dùng một đặc trưng (mục tiêu nhỏ hơn tốt hơn, còn lại lớn hơn tốt hơn)."""
    labels = frame["success"].to_numpy()
    if labels.min() == labels.max():
        return {}
    return {
        "goal_smaller_is_better": round(float(roc_auc_score(labels, -frame["usd_goal"])), 4),
        "owner_campaign_count": round(
            float(roc_auc_score(labels, frame["owner_campaign_count"])), 4
        ),
        "shorter_duration": round(float(roc_auc_score(labels, -frame["duration_days"])), 4),
    }


def platform_scores(frame: pd.DataFrame, mapping: dict[str, str]) -> np.ndarray:
    """Xác suất như Góp Mầm sẽ hiện: chỉ biết lĩnh vực Góp Mầm, không biết nhóm Kickstarter."""
    predictor = PredictorService()
    rows = [
        PredictFeatures(
            category_id=CATEGORY_IDS.get(mapping[row.main_category], 0),
            category_name=mapping[row.main_category],
            goal_amount=float(row.goal_amount),
            duration_days=int(row.duration_days),
            owner_campaign_count=int(row.owner_campaign_count),
            name_words=int(row.name_words),
            launch_month=int(row.launch_month),
            launch_weekday=int(row.launch_weekday),
            has_video=bool(row.has_video),
        )
        for row in frame.itertuples()
    ]
    return predictor.score_many(rows)


# --- Chạy ------------------------------------------------------------------------------------


def main() -> int:
    """Dựng lại tập dữ liệu, chấm dự án Việt Nam, ghi kết quả."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--rebuild", action="store_true", help="đọc lại các đợt Web Robots")
    args = parser.parse_args()

    meta = json.loads((MODELS_DIR / "success_metrics.json").read_text(encoding="utf-8"))
    features = json.loads((MODELS_DIR / "success_features.json").read_text(encoding="utf-8"))
    dataset = meta["dataset"]
    ks_ids = {name: index for index, name in enumerate(dataset["ks_categories"])}
    mapping = dataset["category_mapping"]
    fail_weight = float(meta["selection_correction"]["fail_weight"])
    model = joblib.load(MODELS_DIR / "success_model.pkl")

    df = prepare(load_slim(args.rebuild), ks_ids, float(dataset["usd_to_vnd"]))
    expected_rows = int(dataset["rows"])
    if len(df) != expected_rows:
        print(
            f"Cảnh báo: dựng được {len(df):,} dự án, notebook có {expected_rows:,} "
            "(khác đợt dữ liệu?) — mốc chia tập có thể lệch chút ít."
        )
    cut = int(len(df) * TRAIN_FRACTION)
    cutoff = df["launched"].iloc[cut]
    df["unseen"] = np.arange(len(df)) >= cut
    df["proba"] = model.predict_proba(df[features].to_numpy(dtype=float))[:, 1]
    df["is_vietnam"] = df["location_country"] == VIETNAM

    test = df[df["unseen"]]
    vn = df[df["is_vietnam"]].copy()
    vn_test = vn[vn["unseen"]]
    vn_train = vn[~vn["unseen"]]
    same_categories = test[
        ~test["is_vietnam"] & test["main_category"].isin(vn_test["main_category"])
    ]
    print(
        f"\n{len(df):,} dự án, mốc chia {cutoff:%Y-%m-%d}: mô hình chưa thấy {len(test):,} dự án; "
        f"Việt Nam {len(vn)} dự án ({len(vn_test)} sau mốc, {len(vn_train)} trước mốc)"
    )
    if vn_test.empty:
        sys.exit("Không có dự án Việt Nam nào sau mốc chia tập.")
    vn_test = vn_test.copy()
    vn_test["proba_platform"] = platform_scores(vn_test, mapping)

    def score(frame: pd.DataFrame, column: str = "proba") -> dict[str, object]:
        return metrics(frame["success"].to_numpy(), frame[column].to_numpy(), fail_weight)

    result: dict[str, object] = {
        "dataset": "Kickstarter (Web Robots) — dự án đặt tại Việt Nam (location.country = VN)",
        "model_version": meta.get("model_version"),
        "model_test_roc_auc_reported": (meta.get("chosen") or {}).get("roc_auc"),
        "cutoff_launched": f"{cutoff:%Y-%m-%d}",
        "rows_rebuilt": int(len(df)),
        "rows_in_notebook": expected_rows,
        "fail_weight": fail_weight,
        "groups": {
            "all_test_unseen": score(test),
            "non_vietnam_test_same_categories": score(same_categories),
            "vietnam_test_unseen": score(vn_test),
            "vietnam_test_unseen_via_platform_category": score(vn_test, "proba_platform"),
            # Vài người tạo làm hàng chục dự án (gần như luôn thành công) chiếm phần lớn mẫu →
            # mỗi người tạo chỉ lấy dự án đầu tiên sau mốc.
            "vietnam_test_one_per_creator": score(
                vn_test.sort_values("launched").drop_duplicates("creator_id")
            ),
            "vietnam_test_first_project": score(vn_test[vn_test["owner_campaign_count"] == 1]),
            "vietnam_seen_in_training": score(vn_train) if len(vn_train) else None,
        },
        "vietnam_test_calibration": calibration(
            vn_test["success"].to_numpy(), vn_test["proba"].to_numpy()
        ),
        "vietnam_test_by_category": {
            name: {
                "projects": int(len(part)),
                "observed_rate": round(float(part["success"].mean()), 3),
                "mean_predicted": round(float(part["proba"].mean()), 3),
            }
            for name, part in vn_test.groupby("main_category")
        },
        "vietnam_test_single_feature_roc_auc": single_feature_auc(vn_test),
        "vietnam_profile": {
            "registered_country": vn["country"].value_counts().head(8).to_dict(),
            "median_goal_usd_vietnam_test": round(float(vn_test["usd_goal"].median()), 2),
            "median_goal_usd_all_test": round(float(test["usd_goal"].median()), 2),
            "first_project_share_vietnam_test": round(
                float((vn_test["owner_campaign_count"] == 1).mean()), 3
            ),
            "first_project_share_all_test": round(
                float((test["owner_campaign_count"] == 1).mean()), 3
            ),
            "creators_vietnam_test": int(vn_test["creator_id"].nunique()),
            "launched_range_test": f"{vn_test['launched'].min():%Y-%m} → "
            f"{vn_test['launched'].max():%Y-%m}",
        },
        "notes": [
            "Nhãn: state successful/failed ở đợt Web Robots mới nhất có dự án; bỏ dự án bị hủy, "
            "đang chạy, bị đình chỉ.",
            "Chỉ nhóm 'vietnam_test_unseen' là kiểm chứng thật; nhóm 'seen_in_training' mô hình "
            "đã học nên lạc quan.",
            "Web Robots thiếu dự án thất bại; số liệu '_corrected' dùng trọng số thất bại như "
            "notebook. ROC-AUC không đổi theo trọng số này.",
            "'via_platform_category': cùng dự án nhưng chấm qua ai-service với lĩnh vực Góp Mầm "
            "(trung bình các nhóm Kickstarter của lĩnh vực) — đúng như người dùng Góp Mầm thấy.",
        ],
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "evaluation.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2, default=str), encoding="utf-8"
    )
    columns = [
        "id",
        "name",
        "main_category",
        "location_name",
        "country",
        "launched",
        "duration_days",
        "usd_goal",
        "usd_pledged",
        "owner_campaign_count",
        "has_video",
        "unseen",
        "success",
        "proba",
    ]
    vn = vn.merge(vn_test[["id", "proba_platform"]], on="id", how="left")
    vn[[*columns, "proba_platform"]].round(4).to_csv(
        OUT_DIR / "vietnam_projects.csv", index=False, encoding="utf-8-sig"
    )
    print_summary(result)
    print(f"\nĐã ghi {OUT_DIR / 'evaluation.json'} và vietnam_projects.csv")
    return 0


def print_summary(result: dict) -> None:
    """In bảng tóm tắt."""
    labels = {
        "all_test_unseen": "Toàn bộ test (chưa thấy)",
        "non_vietnam_test_same_categories": "Ngoài VN, cùng lĩnh vực",
        "vietnam_test_unseen": "VIỆT NAM (chưa thấy)",
        "vietnam_test_unseen_via_platform_category": "VN qua lĩnh vực Góp Mầm",
        "vietnam_test_one_per_creator": "VN, 1 dự án/người tạo",
        "vietnam_test_first_project": "VN, dự án đầu tay",
        "vietnam_seen_in_training": "VN đã học (tham khảo)",
    }
    print(f"\n=== Mô hình {result['model_version']}, mốc chia {result['cutoff_launched']}")
    print(
        f"{'Nhóm':<28}{'Số DA':>8}{'ROC-AUC':>9}  {'KTC 95%':<16}{'Brier':>7}"
        f"{'Đoán TB':>9}{'Thật':>7}{'Thật*':>7}"
    )
    for key, label in labels.items():
        item = result["groups"].get(key)
        if not item:
            continue
        ci = item.get("roc_auc_ci95")
        ci_text = f"{ci[0]:.3f}–{ci[1]:.3f}" if ci else "-"
        print(
            f"{label:<28}{item['projects']:>8,}{item['roc_auc'] or '-':>9}  {ci_text:<16}"
            f"{item['brier']:>7.3f}{item['mean_predicted']:>9.3f}{item['observed_rate']:>7.3f}"
            f"{item['observed_rate_corrected']:>7.3f}"
        )
    print("(*) tỷ lệ thật sau bù dự án thất bại bị thiếu")
    print("\nHiệu chuẩn dự án VN chưa thấy: khoảng → số DA, đoán TB → thật")
    for item in result["vietnam_test_calibration"]:
        print(
            f"  {item['range']}: {item['count']:>3} DA, "
            f"{item['mean_predicted']:.3f} → {item['observed_rate']:.3f}"
        )
    print("\nTheo lĩnh vực (VN chưa thấy):")
    for name, item in result["vietnam_test_by_category"].items():
        print(
            f"  {name:<14}{item['projects']:>4} DA  đoán {item['mean_predicted']:.2f}"
            f"  thật {item['observed_rate']:.2f}"
        )
    print("ROC-AUC 1 đặc trưng:", result["vietnam_test_single_feature_roc_auc"])
    print("Hồ sơ:", result["vietnam_profile"])


if __name__ == "__main__":
    sys.exit(main())
