"""Persist explainable AI recommendations into the `aiRecommendations` collection."""

from __future__ import annotations

from datetime import datetime, timezone
from google.cloud import firestore

from app.core.firebase import get_firestore_client
from app.schemas.recommendation import AIRecommendationRecord


def save_recommendations(records: list[AIRecommendationRecord]) -> int:
    if not records:
        return 0
    db = get_firestore_client()
    batch = db.batch()
    for rec in records:
        ref = db.collection("aiRecommendations").document(rec.recommendationId)
        payload = rec.model_dump()
        payload["createdAt"] = firestore.SERVER_TIMESTAMP
        payload["updatedAt"] = firestore.SERVER_TIMESTAMP
        batch.set(ref, payload, merge=True)
    batch.commit()
    return len(records)


def make_rec_id(agent_prefix: str, business_id: str, suffix: str) -> str:
    day = datetime.now(timezone.utc).strftime("%Y%m%d")
    clean = lambda s: "".join(ch if ch.isalnum() or ch in "-_" else "_" for ch in s)
    return f"ai_{clean(agent_prefix)}_{clean(business_id)}_{clean(suffix)}_{day}"[:120]
