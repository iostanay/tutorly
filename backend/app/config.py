"""Environment configuration. See ../.env.example for every variable."""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_env: Literal["development", "test", "production"] = "development"
    app_version: str = "0.1.0"
    log_level: str = "INFO"

    # live: real providers (keys required). fixture: clearly labelled canned responses for dev/tests.
    provider_mode: Literal["live", "fixture"] = "fixture"

    # Google Cloud Translation v2 (API key, restricted to the Translation API in GCP console)
    google_translate_api_key: str | None = None
    google_translate_endpoint: str = "https://translation.googleapis.com/language/translate/v2"

    # Gemini API
    gemini_api_key: str | None = None
    gemini_model: str = "gemini-3.8-flash"
    gemini_endpoint: str = "https://generativelanguage.googleapis.com/v1beta"

    # Provider client behaviour
    provider_timeout_seconds: float = 30.0
    provider_max_retries: int = 2

    # Supabase
    supabase_url: str | None = None  # https://<project>.supabase.co
    supabase_jwt_secret: str | None = None  # legacy HS256 secret (dev only); JWKS preferred
    supabase_jwks_cache_seconds: int = 3600
    supabase_service_role_key: str | None = None  # server-only; never shipped to the extension

    # Database: Postgres URL (Supabase) or sqlite for local/test
    database_url: str = "sqlite:///./tutorly.db"

    # Guest tokens are signed by the backend itself
    guest_token_secret: str = Field(default="dev-only-change-me-dev-only-change-me-0000")
    guest_token_ttl_seconds: int = 7 * 24 * 3600

    # CORS: extension origins (chrome-extension://<id>) and any dev origins, comma separated
    cors_allowed_origins: str = ""

    # Quotas (per UTC day). Provisional development defaults — not published commercial terms.
    quota_free_translate_chars: int = 20_000
    quota_free_ai_requests: int = 20
    quota_premium_translate_chars: int = 150_000
    quota_premium_ai_requests: int = 150
    quota_guest_translate_chars: int = 3_000
    quota_guest_ai_requests: int = 5

    # Request bounds
    max_request_chars: int = 6_000
    max_cues_per_request: int = 128  # Google Translate v2 accepts at most 128 strings
    max_context_chars: int = 3_000

    # Billing model: "credits" = one-time free trial, then prepaid credit packs (default);
    # "subscription" = the older monthly/yearly plans (kept, off by default).
    billing_model: Literal["credits", "subscription"] = "credits"
    # Credits: one explanation / practice question / quiz = 1 credit; translation = 1 credit per
    # TRANSLATE_CHARS_PER_CREDIT characters (rounded up). The trial is granted ONCE per account/guest.
    free_trial_credits: int = 15
    translate_chars_per_credit: int = 1_000
    # Credit packs as JSON: [{"id","name","credits","amount_minor"}]. Prices are whatever the operator sets.
    credit_packs_json: str = '[{"id":"starter","name":"Starter","credits":50,"amount_minor":199},{"id":"plus","name":"Plus","credits":200,"amount_minor":499},{"id":"pro","name":"Pro","credits":600,"amount_minor":999}]'

    # Plans (prices in minor units, e.g. cents/paise). None = not configured → not displayed.
    plan_currency: str = "USD"
    plan_monthly_amount_minor: int | None = None
    plan_yearly_amount_minor: int | None = None

    # Billing: Razorpay Subscriptions. Disabled until merchant credentials exist (docs/BILLING.md).
    billing_provider: Literal["none", "razorpay"] = "none"
    razorpay_key_id: str | None = None
    razorpay_key_secret: str | None = None
    razorpay_webhook_secret: str | None = None
    razorpay_plan_id_monthly: str | None = None
    razorpay_plan_id_yearly: str | None = None

    # First-party sponsorship slot (free tier only). Off until real content is configured.
    sponsor_slot_enabled: bool = False
    sponsor_slot_title: str | None = None
    sponsor_slot_body: str | None = None
    sponsor_slot_url: str | None = None

    log_content: bool = False  # never log transcript/notes text unless explicitly enabled in dev

    @field_validator(
        "plan_monthly_amount_minor",
        "plan_yearly_amount_minor",
        "supabase_url",
        "supabase_jwt_secret",
        "google_translate_api_key",
        "gemini_api_key",
        "razorpay_key_id",
        "razorpay_key_secret",
        "razorpay_webhook_secret",
        "razorpay_plan_id_monthly",
        "razorpay_plan_id_yearly",
        "sponsor_slot_title",
        "sponsor_slot_body",
        "sponsor_slot_url",
        mode="before",
    )
    @classmethod
    def _blank_is_none(cls, v: object) -> object:
        # `.env` files commonly leave optional values blank (`KEY=`); treat that as unset.
        if isinstance(v, str) and v.strip() == "":
            return None
        return v

    @field_validator("cors_allowed_origins")
    @classmethod
    def _strip(cls, v: str) -> str:
        return ",".join(o.strip() for o in v.split(",") if o.strip())

    @property
    def cors_origins(self) -> list[str]:
        return [o for o in self.cors_allowed_origins.split(",") if o]

    @property
    def auth_configured(self) -> bool:
        return bool(self.supabase_url or self.supabase_jwt_secret)

    @property
    def translation_configured(self) -> bool:
        return self.provider_mode == "fixture" or bool(self.google_translate_api_key or self.gemini_api_key)

    @property
    def explanation_configured(self) -> bool:
        return self.provider_mode == "fixture" or bool(self.gemini_api_key)

    def validate_for_startup(self) -> list[str]:
        """Return fatal problems. Live mode must never silently fall back to fixtures."""
        problems: list[str] = []
        if self.provider_mode == "live":
            # Gemini is required; Cloud Translation is optional (Gemini translates when it is absent).
            if not self.gemini_api_key:
                problems.append("PROVIDER_MODE=live but GEMINI_API_KEY is missing")
        if self.app_env == "production":
            if self.provider_mode != "live":
                problems.append("APP_ENV=production requires PROVIDER_MODE=live")
            if self.guest_token_secret.startswith("dev-only-change-me"):
                problems.append("GUEST_TOKEN_SECRET must be set in production")
            if not self.auth_configured:
                problems.append("SUPABASE_URL must be set in production")
            if self.database_url.startswith("sqlite"):
                problems.append("DATABASE_URL must point at Postgres in production")
            if not self.cors_origins:
                problems.append("CORS_ALLOWED_ORIGINS must list the extension origin in production")
        return problems


@lru_cache
def get_settings() -> Settings:
    return Settings()
