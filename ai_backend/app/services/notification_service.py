"""Fan-out AI insight notifications to active members of a business."""

from __future__ import annotations

from google.cloud import firestore
from app.core.firebase import get_firestore_client


def notify_business_ai_insight(
    business_id: str,
    title: str,
    message: str,
    recommendation_id: str,
    severity: str = "info",
) -> int:
    db = get_firestore_client()
    members = list(
        db.collection("businessMemberships")
        .where("businessId", "==", business_id)
        .where("membershipStatus", "==", "active")
        .stream()
    )
    count = 0
    batch = db.batch()
    for m in members:
        data = m.to_dict() or {}
        uid = data.get("userId")
        if not uid:
            continue
        dedup_id = f"ntf_{uid}__ai_{recommendation_id}"[:140]
        ref = db.collection("notifications").document(dedup_id)
        batch.set(
            ref,
            {
                "notificationId": dedup_id,
                "recipientUserId": uid,
                "recipientBusinessId": business_id,
                "senderUserId": "supplysync-ai-backend",
                "senderBusinessId": business_id,
                "notificationType": "ai_risk_alert" if severity in ("warning", "error") else "ai_optimization",
                "title": title,
                "message": message,
                "relatedCollection": "aiRecommendations",
                "relatedDocumentId": recommendation_id,
                "isRead": False,
                "severity": severity,
                "dedupKey": f"ai_{recommendation_id}",
                "createdAt": firestore.SERVER_TIMESTAMP,
            },
            merge=True,
        )
        count += 1
    if count:
        batch.commit()
    return count
