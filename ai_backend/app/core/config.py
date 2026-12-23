"""Application configuration loaded from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from dotenv import load_dotenv

load_dotenv()


@dataclass(frozen=True)
class Settings:
    project_id: str = os.getenv("FIREBASE_PROJECT_ID", "supplysyncai-fb81d")
    credentials_path: str | None = os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
    service_account_json: str | None = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON")
    allow_local_dev_auth: bool = (
        os.getenv("AI_ALLOW_LOCAL_DEV_AUTH", "false").lower() == "true"
    )
    llm_provider: str = os.getenv("LLM_PROVIDER", "groq").strip().lower()
    groq_api_key: str | None = os.getenv("GROQ_API_KEY") or None
    groq_model: str = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b").strip()
    gemini_api_key: str | None = os.getenv("GEMINI_API_KEY") or None
    gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
    auto_execute_cost_limit_inr: float = float(
        os.getenv("AI_AUTO_EXECUTE_COST_LIMIT_INR", "25000")
    )
    max_negotiation_rounds: int = int(os.getenv("AI_MAX_NEGOTIATION_ROUNDS", "2"))
    max_critic_retries: int = int(os.getenv("AI_MAX_CRITIC_RETRIES", "3"))
    cors_origins: list[str] = field(
        default_factory=lambda: [
            origin.strip()
            for origin in os.getenv(
                "CORS_ALLOW_ORIGINS",
                "*",
            ).split(",")
            if origin.strip()
        ]
    )


settings = Settings()
