"""Firebase Admin SDK & Firestore client initialization.

Supports both local `GOOGLE_APPLICATION_CREDENTIALS` file path and cloud
`FIREBASE_SERVICE_ACCOUNT_JSON` environment variable. Never logs credentials.
"""

from __future__ import annotations

import json
import os
from typing import Any

import firebase_admin
from firebase_admin import auth as fb_auth
from firebase_admin import credentials, firestore
from fastapi import Header, HTTPException, status

from app.core.config import settings

_db_client: Any | None = None


def is_firebase_admin_ready() -> bool:
    if firebase_admin._apps:
        return True
    if settings.service_account_json:
        return True
    cred_path = settings.credentials_path
    return bool(cred_path and os.path.isfile(cred_path))


def get_firestore_client():
    """Returns a singleton Firestore client authenticated via Admin SDK."""
    global _db_client
    if _db_client is not None:
        return _db_client

    if not firebase_admin._apps:
        if settings.service_account_json:
            info = json.loads(settings.service_account_json)
            cred = credentials.Certificate(info)
            firebase_admin.initialize_app(cred, {"projectId": settings.project_id})
        elif settings.credentials_path and os.path.isfile(settings.credentials_path):
            cred = credentials.Certificate(settings.credentials_path)
            firebase_admin.initialize_app(cred, {"projectId": settings.project_id})
        else:
            firebase_admin.initialize_app(options={"projectId": settings.project_id})

    _db_client = firestore.client()
    return _db_client


def verify_request_user(
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    """Verifies the caller's Firebase ID token from the Authorization header."""
    if not authorization or not authorization.startswith("Bearer "):
        if settings.allow_local_dev_auth:
            return {"uid": "local-dev-user", "email": "dev@local"}
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Bearer Firebase ID token.",
        )

    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Empty Bearer token.",
        )

    try:
        get_firestore_client()
        decoded = fb_auth.verify_id_token(token)
        return decoded
    except Exception as exc:
        if settings.allow_local_dev_auth:
            return {"uid": "local-dev-user", "email": "dev@local"}
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Firebase ID token verification failed: {exc}",
        ) from exc


def verify_business_access(user_uid: str, business_id: str) -> dict[str, Any]:
    """Verifies real active membership in `businessMemberships` — never trusts client claims."""
    if settings.allow_local_dev_auth and user_uid == "local-dev-user":
        return {
            "userId": user_uid,
            "businessId": business_id,
            "roles": ["buyer", "manufacturer", "supplier", "warehouse_operator"],
            "membershipStatus": "active",
        }

    db = get_firestore_client()
    safe_uid = user_uid.replace("/", "_")
    safe_biz = business_id.replace("/", "_")
    doc_ref = db.collection("businessMemberships").document(f"{safe_uid}__{safe_biz}")
    snap = doc_ref.get()
    if not snap.exists:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"User is not a member of business {business_id}.",
        )
    data = snap.to_dict() or {}
    if data.get("membershipStatus") != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Business membership is not active.",
        )
    return data
