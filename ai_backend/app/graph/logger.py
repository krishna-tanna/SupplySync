"""Real-time Firestore `agentRuns` persistence & incremental telemetry writer."""

from __future__ import annotations

from typing import Any

from google.cloud import firestore

from app.core.firebase import get_firestore_client, is_firebase_admin_ready
from app.schemas.run_schemas import AgentRunRecord, ExecutionLogEntry, utc_now_iso


def persist_run_snapshot(
    run_id: str,
    payload: dict[str, Any],
    persist: bool = True,
) -> None:
    """Upserts live run telemetry into Firestore `agentRuns/{runId}` for real-time Android onSnapshot."""
    if not persist or not is_firebase_admin_ready():
        return
    try:
        db = get_firestore_client()
        data = {
            **payload,
            "runId": run_id,
            "updatedAt": firestore.SERVER_TIMESTAMP,
        }
        if "createdAt" not in data:
            data["createdAt"] = firestore.SERVER_TIMESTAMP
        db.collection("agentRuns").document(run_id).set(data, merge=True)
    except Exception:
        # Never crash optimization pipeline if incremental telemetry write fails
        pass


def persist_final_run(run: AgentRunRecord, persist: bool = True) -> None:
    if not persist or not is_firebase_admin_ready():
        return
    db = get_firestore_client()
    data = run.model_dump()
    data["createdAt"] = firestore.SERVER_TIMESTAMP
    data["updatedAt"] = firestore.SERVER_TIMESTAMP
    db.collection("agentRuns").document(run.runId).set(data, merge=True)


def append_log(
    logs: list[ExecutionLogEntry],
    *,
    agent: str,
    phase: ExecutionLogEntry.__annotations__["phase"],  # type: ignore[index]
    summary: str,
    tool_name: str | None = None,
    duration_ms: int = 0,
    status: str = "ok",
    details: dict[str, Any] | None = None,
) -> list[ExecutionLogEntry]:
    entry = ExecutionLogEntry(
        step=len(logs) + 1,
        agent=agent,
        phase=phase,  # type: ignore[arg-type]
        status=status,  # type: ignore[arg-type]
        summary=summary,
        toolName=tool_name,
        durationMs=duration_ms,
        details=details or {},
        timestamp=utc_now_iso(),
    )
    return [*logs, entry]
