from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class FraudTransaction(BaseModel):
    """Một cam kết của chiến dịch, tính đặc trưng theo người ủng hộ giống lúc huấn luyện."""

    # Mã để backend biết cam kết đáng ngờ nhất là của ai (vd. id người ủng hộ).
    ref: str = Field(max_length=64)
    features: dict[str, float] = Field(default_factory=dict)


class FraudRequest(BaseModel):
    entity_type: Literal["USER", "CAMPAIGN", "CONTRIBUTION", "TRANSACTION"] = "USER"
    entity_id: str | None = None
    features: dict[str, float] = Field(default_factory=dict)
    # Tên lĩnh vực của chiến dịch (chữ, không đưa được vào ``features`` số) cho mô hình rủi ro
    # lúc duyệt.
    category_name: str | None = Field(default=None, max_length=100)
    # Có thì mô hình giao dịch chấm từng cam kết thay vì ``features`` cấp chiến dịch (mô hình học
    # trên giao dịch của từng khách hàng, không phải số liệu gộp của cả chiến dịch).
    transactions: list[FraudTransaction] | None = Field(default=None, max_length=1000)


class FraudReason(BaseModel):
    group: str
    label: str
    weight: float
    # Phần điểm rủi ro cuối do nguyên nhân này đóng góp (0 = có tín hiệu nhưng không cộng vào điểm).
    contribution: float | None = None


class FraudResponse(BaseModel):
    risk_score: float
    level: Literal["HIGH", "MEDIUM", "LOW"]
    method: Literal["ENSEMBLE", "RULE"]
    reasons: list[FraudReason] = Field(default_factory=list)
    evidences: dict[str, float] = Field(default_factory=dict)
    fallback: bool
    # ``ref`` của cam kết bị mô hình chấm rủi ro nhất (chỉ có khi mô hình được nêu là nguyên nhân).
    top_transaction_ref: str | None = None