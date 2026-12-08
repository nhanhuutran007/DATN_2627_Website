from fastapi import APIRouter

from app.schemas.health import HealthResponse
from app.services.model_status import OPTIONAL_MODELS, collect_model_states

router = APIRouter()


@router.get("/health", response_model=HealthResponse)
def get_health() -> HealthResponse:
    models = collect_model_states()
    required = [state for name, state in models.items() if name not in OPTIONAL_MODELS]
    return HealthResponse(
        service="ai-service",
        status="ok",
        model_status="ready" if all(state.loaded for state in required) else "degraded",
        model_version=models["success_prediction"].version,
        models=models,
    )
