"""Hybrid Neuro-Symbolic LLM Reasoning Helper.

Uses Groq (`openai/gpt-oss-120b` primary with automatic failover to
`openai/gpt-oss-20b` and `qwen/qwen3.8-27b`) or Google Gemini (optional
fallback) when API keys are configured to synthesize executive explanations,
negotiation arguments, and supplier communication drafts grounded strictly in
OR-Tools solver outputs.

Always falls back deterministically when offline or unconfigured so demos and
automated benchmarks are 100% reliable and never hallucinate numbers.
"""

from __future__ import annotations

import json
import re
from typing import Any

import httpx

from app.core.config import settings

_GROQ_FALLBACK_MODELS = [
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "qwen/qwen3.8-27b",
]


def _groq_engine_label(model: str | None = None) -> str:
    m = (model or settings.groq_model or "openai/gpt-oss-120b").strip()
    short = m.split("/", 1)[-1]
    return f"groq-{short}"


def _clean_llm_text(text: str) -> str:
    cleaned = re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL).strip()
    cleaned = cleaned.replace("\u202f", " ").replace("\u00a0", " ").replace("\u2011", "-")
    return cleaned


def _gemini_engine_label() -> str:
    return settings.gemini_model or "gemini-2.5-flash"


def _provider_order() -> list[str]:
    if settings.llm_provider == "gemini":
        return ["gemini", "groq"]
    return ["groq", "gemini"]


def get_llm_mode() -> str:
    for provider in _provider_order():
        if provider == "groq" and settings.groq_api_key:
            return _groq_engine_label()
        if provider == "gemini" and settings.gemini_api_key:
            return _gemini_engine_label()
    return "deterministic-symbolic"


def _call_groq(role_prompt: str, user_content: str, timeout_s: float) -> tuple[str, str] | None:
    if not settings.groq_api_key:
        return None
    primary = (settings.groq_model or "openai/gpt-oss-120b").strip()
    candidates = list(dict.fromkeys([primary, *_GROQ_FALLBACK_MODELS]))
    url = "https://api.groq.com/openai/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {settings.groq_api_key}",
        "Content-Type": "application/json",
    }
    with httpx.Client(timeout=timeout_s) as client:
        for candidate_model in candidates:
            try:
                payload = {
                    "model": candidate_model,
                    "temperature": 0.2,
                    "max_tokens": 700,
                    "messages": [
                        {"role": "system", "content": role_prompt},
                        {"role": "user", "content": user_content},
                    ],
                }
                resp = client.post(url, headers=headers, json=payload)
                if resp.status_code != 200:
                    continue
                data = resp.json()
                raw_text = (
                    data.get("choices", [{}])[0]
                    .get("message", {})
                    .get("content")
                    or ""
                )
                text = _clean_llm_text(str(raw_text))
                if text:
                    return text, _groq_engine_label(candidate_model)
            except Exception:
                continue
    return None


def _call_gemini(role_prompt: str, user_content: str, timeout_s: float) -> tuple[str, str] | None:
    if not settings.gemini_api_key:
        return None
    try:
        model = settings.gemini_model or "gemini-2.5-flash"
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model}:generateContent?key={settings.gemini_api_key}"
        )
        payload = {
            "contents": [
                {
                    "role": "user",
                    "parts": [{"text": f"{role_prompt}\n\n{user_content}"}],
                }
            ],
            "generationConfig": {"temperature": 0.2, "maxOutputTokens": 240},
        }
        with httpx.Client(timeout=timeout_s) as client:
            resp = client.post(url, json=payload)
            resp.raise_for_status()
            data = resp.json()
            text = (
                data.get("candidates", [{}])[0]
                .get("content", {})
                .get("parts", [{}])[0]
                .get("text", "")
                .strip()
            )
            if text:
                return text, _gemini_engine_label()
    except Exception:
        return None
    return None


def synthesize_grounded_narrative(
    role_prompt: str,
    structured_facts: dict[str, Any],
    fallback_text: str,
    timeout_s: float = 10.0,
) -> tuple[str, str]:
    """Returns `(text, engine_used)` strictly grounded in `structured_facts`."""
    user_content = (
        "Strictly use ONLY the numeric facts provided in JSON below. "
        "Do NOT invent prices, quantities, dates, or percentages. "
        "Respond in 2-3 concise operational sentences.\n\n"
        f"FACTS:\n{json.dumps(structured_facts, default=str)}"
    )

    for provider in _provider_order():
        result = (
            _call_groq(role_prompt, user_content, timeout_s)
            if provider == "groq"
            else _call_gemini(role_prompt, user_content, timeout_s)
        )
        if result:
            return result

    return fallback_text, "deterministic-symbolic"
