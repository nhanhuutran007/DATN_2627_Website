import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    environment: str
    model_path: Path
    success_metrics_path: Path
    success_features_path: Path
    # Mô hình riêng cho lĩnh vực Giáo dục (DonorsChoose) — không bắt buộc; chỉ dùng khi metrics
    # ghi ``recommended: true``.
    education_model_path: Path
    education_metrics_path: Path
    education_features_path: Path
    category_similarity_path: Path
    fraud_classifier_path: Path
    fraud_reference_path: Path
    # Rủi ro lúc duyệt: giống các dự án từng bị Kickstarter đình chỉ (mục 3b notebook tới real.8,
    # chưa đạt điều kiện xuất nên đã gỡ ở real.9); không bắt buộc.
    campaign_risk_model_path: Path
    campaign_risk_features_path: Path
    campaign_risk_reference_path: Path
    campaign_risk_metrics_path: Path
    # Nhóm tài khoản ảo (học trên dữ liệu mô phỏng, chỉ nâng tối đa mức Vừa); không bắt buộc.
    backer_ring_model_path: Path
    backer_ring_reference_path: Path
    api_key: str | None


settings = Settings(
    environment=os.getenv("APP_ENV", "development"),
    model_path=Path(os.getenv("AI_MODEL_PATH", "models/success_model.pkl")),
    success_metrics_path=Path(
        os.getenv("AI_SUCCESS_METRICS_PATH", "models/success_metrics.json")
    ),
    success_features_path=Path(
        os.getenv("AI_SUCCESS_FEATURES_PATH", "models/success_features.json")
    ),
    education_model_path=Path(
        os.getenv("AI_EDUCATION_MODEL_PATH", "models/education_success_model.pkl")
    ),
    education_metrics_path=Path(
        os.getenv("AI_EDUCATION_METRICS_PATH", "models/education_success_metrics.json")
    ),
    education_features_path=Path(
        os.getenv("AI_EDUCATION_FEATURES_PATH", "models/education_success_features.json")
    ),
    category_similarity_path=Path(
        os.getenv("AI_CATEGORY_SIMILARITY_PATH", "models/category_similarity.json")
    ),
    fraud_classifier_path=Path(
        os.getenv("AI_FRAUD_CLASSIFIER_PATH", "models/fraud_classifier.pkl")
    ),
    fraud_reference_path=Path(
        os.getenv("AI_FRAUD_REFERENCE_PATH", "models/fraud_score_reference.json")
    ),
    campaign_risk_model_path=Path(
        os.getenv("AI_CAMPAIGN_RISK_MODEL_PATH", "models/campaign_risk_model.pkl")
    ),
    campaign_risk_features_path=Path(
        os.getenv("AI_CAMPAIGN_RISK_FEATURES_PATH", "models/campaign_risk_features.json")
    ),
    campaign_risk_reference_path=Path(
        os.getenv("AI_CAMPAIGN_RISK_REFERENCE_PATH", "models/campaign_risk_reference.json")
    ),
    campaign_risk_metrics_path=Path(
        os.getenv("AI_CAMPAIGN_RISK_METRICS_PATH", "models/campaign_risk_metrics.json")
    ),
    backer_ring_model_path=Path(
        os.getenv("AI_BACKER_RING_MODEL_PATH", "models/backer_ring_classifier.pkl")
    ),
    backer_ring_reference_path=Path(
        os.getenv("AI_BACKER_RING_REFERENCE_PATH", "models/backer_ring_reference.json")
    ),
    api_key=os.getenv("AI_API_KEY") or None,
)
