"""Recommender service: content + collaborative + popularity ranking."""

from __future__ import annotations

import math

from app.schemas.recommend import (
    CampaignFeature,
    RecommendItem,
    RecommendRequest,
    RecommendResponse,
    UserEvent,
)
from app.services.rec_index import RecIndex, get_index

EVENT_WEIGHTS: dict[str, float] = {
    "VIEW": 1.0,
    "SEARCH": 2.0,
    "FOLLOW": 3.0,
    "CONTRIBUTE": 5.0,
}

_TOP_N = 10
# Tổng trọng số của mọi thành phần điểm trong `_score_candidate`
_MAX_SCORE = 0.95


def _to_float(value: object, default: float = 0.0) -> float:
    try:
        result = float(value) if value is not None else default
    except (TypeError, ValueError):
        return default
    return result if math.isfinite(result) else default


def _decay(index: int) -> float:
    return 1.0 / (1.0 + 0.05 * index)


def _match_percent(score: float) -> int:
    """Recommendation score as a share of the highest possible score."""
    return round(min(max(score / _MAX_SCORE, 0.0), 1.0) * 100)


class RecommenderService:
    """Ranks campaign candidates against a user interest vector.

    The service never raises: every candidate is guarded individually and any
    missing model/index falls back to popularity ranking.
    """

    def __init__(self, index: RecIndex | None = None) -> None:
        self._index = index if index is not None else get_index()

    def recommend(self, request: RecommendRequest) -> RecommendResponse:
        try:
            return self._recommend(request)
        except Exception as exc:  # pragma: no cover - defensive catch-all
            return self._popular_fallback(request, detail=f"Có lỗi xử lý: {type(exc).__name__}")

    def _recommend(self, request: RecommendRequest) -> RecommendResponse:
        candidates = list(request.candidates)
        exclude = set(request.exclude_ids or [])
        history = list(request.history or [])
        preferences = list(request.preferences or [])

        if not candidates:
            return self._popular_fallback(request, detail="Không có ứng viên để xếp hạng")

        interest = self._build_interest(preferences, history)
        history_categories = {ev.category for ev in history if ev.category}

        max_views = max((_to_float(c.views) for c in candidates), default=0.0)
        max_backers = max((_to_float(c.backers_count) for c in candidates), default=0.0)
        max_days = max((_to_float(c.days_left) for c in candidates), default=0.0)

        items: list[RecommendItem] = []
        collab_ids: set[str] = set()

        for candidate in candidates:
            if candidate.campaign_id in exclude:
                continue
            try:
                scored, used_collab = self._score_candidate(
                    candidate,
                    interest=interest,
                    history_categories=history_categories,
                    maxes=(max_views, max_backers, max_days),
                )
                items.append(scored)
                if used_collab:
                    collab_ids.add(candidate.campaign_id)
            except Exception:
                continue

        items.sort(key=lambda item: item.score, reverse=True)
        items = items[:_TOP_N]
        # Chỉ ghi nguồn "cộng đồng" khi độ tương đồng học được thật sự góp vào mục được trả về
        collab_used = any(item.campaign_id in collab_ids for item in items)

        if history and collab_used:
            source = "COLLABORATIVE"
            detail = "Kết hợp lựa chọn người dùng, lịch sử tương tác và độ tương đồng cộng đồng"
        elif preferences or history:
            source = "CONTENT"
            detail = "Dựa trên lĩnh vực bạn đã chọn hoặc đã tương tác"
        else:
            source = "COLD_START"
            detail = "Chưa có dữ liệu người dùng, xếp hạng theo mức độ phổ biến và chất lượng"

        if not items:
            return self._popular_fallback(request, detail="Không có ứng viên sau khi lọc")

        return RecommendResponse(
            source=source,
            fallback=False,
            items=[
                RecommendItem(
                    campaign_id=item.campaign_id,
                    score=item.score,
                    reason=item.reason,
                    match_percent=item.match_percent,
                )
                for item in items
            ],
            detail=detail,
        )

    def _build_interest(self, preferences: list[str], history: list[UserEvent]) -> dict[str, float]:
        vec: dict[str, float] = {}
        for category in preferences:
            vec[category] = vec.get(category, 0.0) + 1.0
        for position, event in enumerate(history):
            weight = EVENT_WEIGHTS.get(event.event_type, 1.0) * _decay(position)
            if event.category:
                vec[event.category] = vec.get(event.category, 0.0) + weight
        # Chuẩn hóa về 0–1 (lĩnh vực quan tâm nhất = 1): không chuẩn hóa thì người có lịch sử dài
        # nhận điểm lĩnh vực lớn gấp chục lần các thành phần khác và độ phổ biến mất tác dụng.
        peak = max(vec.values(), default=0.0)
        if peak <= 0.0 or not math.isfinite(peak):
            return {}
        return {category: weight / peak for category, weight in vec.items()}

    def _score_candidate(
        self,
        candidate: CampaignFeature,
        interest: dict[str, float],
        history_categories: set[str],
        maxes: tuple[float, float, float],
    ) -> tuple[RecommendItem, bool]:
        category = candidate.category or ""
        score = 0.0
        reason = ""

        content_term = interest.get(category, 0.0) * 0.2
        score += content_term

        max_views, max_backers, max_days = maxes
        if max_views > 0:
            score += 0.15 * min(_to_float(candidate.views) / max_views, 1.0)
        if max_backers > 0:
            score += 0.10 * min(_to_float(candidate.backers_count) / max_backers, 1.0)
        if max_days > 0:
            score += 0.05 * min(_to_float(candidate.days_left) / max_days, 1.0)
        score += 0.10 * min(_to_float(candidate.profile_score) / 100.0, 1.0)

        same_category = bool(category) and category in history_categories
        related_category, similarity = self._related_category(category, history_categories)
        history_term = 0.35 if same_category else 0.35 * similarity
        score += history_term

        if same_category:
            reason = "Cùng lĩnh vực với dự án bạn đã xem hoặc ủng hộ"
        elif similarity > 0.0:
            reason = (
                f"Người ủng hộ lĩnh vực {related_category} "
                f"cũng thường ủng hộ lĩnh vực {category}"
            )
        elif content_term > 0.0:
            reason = f"Phù hợp với lĩnh vực {category or 'chung'} bạn quan tâm"
        else:
            reason = "Được cộng đồng đánh giá cao"

        return (
            RecommendItem(
                campaign_id=candidate.campaign_id,
                score=round(float(score), 6),
                reason=reason,
                match_percent=(
                    _match_percent(score) if content_term + history_term > 0.0 else None
                ),
            ),
            # Chỉ tính là gợi ý cộng tác khi độ tương đồng học được thật sự góp điểm: dự án cùng
            # lĩnh vực lấy điểm từ lịch sử của chính người xem, 1,0 là hai tên cùng một nhóm chuẩn.
            not same_category and 0.0 < similarity < 1.0,
        )

    def _related_category(self, category: str, history_categories: set[str]) -> tuple[str, float]:
        """Most similar *other* category from the user's history (learned co-donation data)."""
        if not category:
            return "", 0.0
        best_category, best = "", 0.0
        for history_category in sorted(history_categories):
            if history_category == category:
                continue
            similarity = self._index.similarity(category, history_category)
            if similarity > best:
                best_category, best = history_category, similarity
        return best_category, best

    def _popular_fallback(self, request: RecommendRequest, detail: str) -> RecommendResponse:
        excluded = set(request.exclude_ids or [])
        candidates = [c for c in request.candidates if c.campaign_id not in excluded]
        scored: list[RecommendItem] = []
        for candidate in candidates:
            popularity = _to_float(candidate.views) * 0.7 + _to_float(candidate.backers_count) * 1.5
            scored.append(
                RecommendItem(
                    campaign_id=candidate.campaign_id,
                    score=round(popularity, 6),
                    reason="Được cộng đồng đánh giá cao",
                )
            )
        scored.sort(key=lambda item: item.score, reverse=True)
        return RecommendResponse(
            source="POPULAR_FALLBACK",
            fallback=True,
            items=scored[:_TOP_N],
            detail=detail,
        )