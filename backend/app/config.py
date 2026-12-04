"""Environment-based application configuration."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables or a local .env file."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "CloudVault API"
    app_version: str = "0.1.0"
    environment: Literal["development", "test", "production"] = "development"
    database_url: str = "sqlite:///./cloudvault.db"
    sql_echo: bool = False
    assessment_version: str = "1.0.0"

    # Optional LLM tone grading settings (disabled by default; strictly capped to 6 pts)
    llm_tone_enabled: bool = False
    llm_api_key: SecretStr = SecretStr("")
    llm_api_base_url: str = "https://api.openai.com/v1/chat/completions"
    llm_model: str = Field(default="gpt-4o-mini", min_length=1, max_length=128)
    llm_request_timeout_seconds: float = Field(default=3.5, gt=0.0, le=30.0)
    llm_submission_deadline_seconds: float = Field(default=5.0, gt=0.0, le=60.0)
    llm_max_concurrency: int = Field(default=8, ge=1, le=64)
    llm_admission_wait_seconds: float = Field(default=0.05, ge=0.0, le=10.0)

    @field_validator("llm_api_base_url")
    @classmethod
    def _validate_llm_api_base_url(cls, value: str) -> str:
        stripped = value.strip()
        if not (stripped.startswith("https://") or stripped.startswith("http://")):
            raise ValueError("llm_api_base_url must begin with 'https://' or 'http://'.")
        return stripped


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()
