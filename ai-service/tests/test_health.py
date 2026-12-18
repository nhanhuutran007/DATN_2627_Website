from fastapi.testclient import TestClient

import app.services.model_status as model_status
from app.core.config import settings
from app.main import app
from app.services.model_status import OPTIONAL_MODELS


def test_health_reports_models_actually_used() -> None:
    with TestClient(app) as client:
        response = client.get("/api/v1/health")

    assert response.status_code == 200
    body = response.json()
    assert body["service"] == "ai-service"
    assert body["status"] == "ok"
    assert set(body["models"]) == {
        "success_prediction",
        "education_prediction",
        "fraud_detection",
        "suspension_risk",
        "backer_ring",
        "recommendation",
    }
    # Các mô hình thật được commit trong models/, nên mọi tính năng đều chạy bằng mô hình
    assert body["model_status"] == "ready"
    required = {k: v for k, v in body["models"].items() if k not in OPTIONAL_MODELS}
    assert all(state["loaded"] and state["version"] for state in required.values())
    assert body["model_version"] == body["models"]["success_prediction"]["version"]


def test_health_is_degraded_when_a_model_is_missing(monkeypatch) -> None:
    monkeypatch.setattr(
        model_status,
        "settings",
        settings.__class__(
            **{**settings.__dict__, "model_path": settings.model_path.with_name("missing.pkl")}
        ),
    )

    with TestClient(app) as client:
        body = client.get("/api/v1/health").json()

    assert body["model_status"] == "degraded"
    assert body["model_version"] is None
    assert body["models"]["success_prediction"]["loaded"] is False
    assert body["models"]["success_prediction"]["fallback"]


def test_missing_education_model_does_not_degrade_health(monkeypatch) -> None:
    monkeypatch.setattr(
        model_status.PredictorService, "education_model", lambda self: None
    )

    with TestClient(app) as client:
        body = client.get("/api/v1/health").json()

    assert body["models"]["education_prediction"]["loaded"] is False
    assert body["models"]["education_prediction"]["fallback"]
    assert body["model_status"] == "ready"
