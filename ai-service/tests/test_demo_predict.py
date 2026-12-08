"""Giao diện demo (demo/) phải chấm giống hệt ai-service và khớp bản sao trong notebook Colab."""

import importlib.util
import json
from datetime import date
from pathlib import Path

import pytest

from app.schemas.predict import PredictFeatures
from app.services.predictor import PredictorService

ROOT = Path(__file__).resolve().parent.parent
DEMO = ROOT / "demo"
NOTEBOOK = ROOT / "notebooks" / "train_real_data_colab.ipynb"


def _load_demo():
    spec = importlib.util.spec_from_file_location("gopmam_predict", DEMO / "gopmam_predict.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize(
    "category",
    ["Âm nhạc", "Giáo dục", "Y tế", "Trẻ em", "Nông nghiệp", "Thiết kế & thời trang", "Công nghệ"],
)
def test_demo_scores_like_ai_service(category: str, tmp_path) -> None:
    gp = _load_demo()
    demo = gp.SuccessModel(ROOT / "models")
    inputs = gp.campaign_inputs(
        category, 80_000_000, 45, "Tủ sách thiếu nhi cho điểm trường", date(2026, 12, 15)
    )

    result = demo.predict(inputs)
    # Demo chỉ có mô hình chung: so với ai-service khi không có mô hình Giáo dục (thư mục rỗng).
    expected = PredictorService(education_dir=tmp_path).predict(
        PredictFeatures(
            category_id=int(inputs["category_id"]),
            category_name=category,
            goal_amount=inputs["goal_amount"],
            duration_days=int(inputs["duration_days"]),
            name_words=int(inputs["name_words"]),
            launch_month=int(inputs["launch_month"]),
            launch_weekday=int(inputs["launch_weekday"]),
        )
    )

    assert expected.fallback is False
    assert abs(result["probability"] - expected.probability) < 1e-6
    assert result["untrained_category"] == bool(expected.caveats)
    ours = result["factors"][: len(expected.factors)]
    assert [f["feature"] for f in ours] == [f.feature for f in expected.factors]
    for mine, theirs in zip(ours, expected.factors, strict=True):
        assert abs(mine["impact"] - theirs.weight) < 1e-5


def test_notebook_cells_match_demo_files() -> None:
    cells = ["".join(c["source"]) for c in json.loads(NOTEBOOK.read_text("utf-8"))["cells"]]
    for name in ("gopmam_predict.py", "app.py"):
        header = f"%%writefile /content/gopmam_demo/{name}\n"
        cell = next((c for c in cells if c.startswith(header)), None)
        assert cell is not None, f"notebook thiếu ô {header.strip()}"
        source = (DEMO / name).read_text("utf-8").replace("\r\n", "\n").strip("\n")
        assert cell[len(header):] == source, f"ô {name} trong notebook lệch với demo/{name}"
