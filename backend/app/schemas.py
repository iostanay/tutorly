"""Typed request/response contracts. Mirrors extension/src/lib/api.ts."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Provenance = Literal["transcript_panel", "live_captions", "srt_import", "vtt_import", "pasted_text"]
Scope = Literal["full", "partial", "untimed"]

VIDEO_ID_PATTERN = r"^[A-Za-z0-9_-]{11}$"


class CamelModel(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")


class PassageCue(CamelModel):
    id: str = Field(max_length=32)
    start_ms: int | None = Field(default=None, alias="startMs", ge=0)
    end_ms: int | None = Field(default=None, alias="endMs", ge=0)
    text: str = Field(min_length=1, max_length=4000)


class ErrorBody(BaseModel):
    code: str
    message: str


class ErrorResponse(BaseModel):
    error: ErrorBody


# ---------- health ----------


class HealthFeatures(BaseModel):
    translation: bool
    explanation: bool
    auth: bool
    database: bool


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    version: str
    provider_mode: Literal["live", "fixture"] = Field(alias="providerMode")
    features: HealthFeatures
    model_config = ConfigDict(populate_by_name=True)


# ---------- translate ----------


class TranslateRequest(CamelModel):
    cues: list[PassageCue] = Field(min_length=1, max_length=128)
    target_language: str = Field(alias="targetLanguage", max_length=16)
    source_language: str | None = Field(default=None, alias="sourceLanguage", max_length=16)
    request_id: str = Field(alias="requestId", min_length=8, max_length=64)


class TranslatedCue(CamelModel):
    id: str
    text: str
    cached: bool


class UsageInfo(CamelModel):
    characters_charged: int = Field(default=0, alias="charactersCharged")
    requests_charged: int = Field(default=0, alias="requestsCharged")
    remaining: dict[str, int] | None = None


class TranslateResponse(CamelModel):
    provider: str
    model: str | None
    source_language: str | None = Field(alias="sourceLanguage")
    target_language: str = Field(alias="targetLanguage")
    cues: list[TranslatedCue]
    usage: UsageInfo | None = None


# ---------- explain ----------


ExplainMode = Literal["simple", "detailed"]


class ExplainRequest(CamelModel):
    passage: list[PassageCue] = Field(min_length=1, max_length=128)
    mode: ExplainMode = "simple"
    context_before: list[PassageCue] = Field(default_factory=list, alias="contextBefore", max_length=16)
    context_after: list[PassageCue] = Field(default_factory=list, alias="contextAfter", max_length=16)
    target_language: str = Field(alias="targetLanguage", max_length=16)
    source_language: str | None = Field(default=None, alias="sourceLanguage", max_length=16)
    video_title: str | None = Field(default=None, alias="videoTitle", max_length=300)
    provenance: Provenance
    scope: Scope
    request_id: str = Field(alias="requestId", min_length=8, max_length=64)


class KeyTerm(CamelModel):
    term: str = Field(max_length=200)
    meaning: str = Field(max_length=1000)


class ExplainResponse(CamelModel):
    provider: str
    model: str | None
    target_language: str = Field(alias="targetLanguage")
    mode: ExplainMode = "simple"
    translation: str
    explanation: str
    # One simple example grounded in the passage (may be empty when the passage has none).
    example: str = ""
    # Teaching material that goes BEYOND the passage — always shown separately.
    extra_examples: list[str] = Field(default_factory=list, alias="extraExamples")
    assumptions: list[str] = Field(default_factory=list)
    key_terms: list[KeyTerm] = Field(alias="keyTerms")
    context_sufficient: bool = Field(alias="contextSufficient")
    caveat: str | None
    usage: UsageInfo | None = None


# ---------- quiz ----------


class QuizRequest(CamelModel):
    passage: list[PassageCue] = Field(min_length=1, max_length=128)
    target_language: str = Field(alias="targetLanguage", max_length=16)
    source_language: str | None = Field(default=None, alias="sourceLanguage", max_length=16)
    video_title: str | None = Field(default=None, alias="videoTitle", max_length=300)
    scope: Scope
    request_id: str = Field(alias="requestId", min_length=8, max_length=64)


class QuizQuestion(CamelModel):
    question: str = Field(min_length=1, max_length=1000)
    choices: list[str] = Field(min_length=4, max_length=4)
    correct_index: int = Field(alias="correctIndex", ge=0, le=3)
    explanation: str = Field(min_length=1, max_length=2000)

    @field_validator("choices")
    @classmethod
    def _choices_nonempty_unique(cls, v: list[str]) -> list[str]:
        cleaned = [c.strip() for c in v]
        if any(not c for c in cleaned):
            raise ValueError("empty choice")
        if len({c.lower() for c in cleaned}) != 4:
            raise ValueError("duplicate choices")
        return cleaned


class QuizResponse(CamelModel):
    provider: str
    model: str | None
    target_language: str = Field(alias="targetLanguage")
    questions: list[QuizQuestion] = Field(min_length=5, max_length=5)
    coverage: str
    usage: UsageInfo | None = None


class PracticeRequest(CamelModel):
    """One short question from the same passage (reuses the quiz validator)."""

    passage: list[PassageCue] = Field(min_length=1, max_length=128)
    target_language: str = Field(alias="targetLanguage", max_length=16)
    source_language: str | None = Field(default=None, alias="sourceLanguage", max_length=16)
    video_title: str | None = Field(default=None, alias="videoTitle", max_length=300)
    scope: Scope
    request_id: str = Field(alias="requestId", min_length=8, max_length=64)


class PracticeResponse(CamelModel):
    provider: str
    model: str | None
    target_language: str = Field(alias="targetLanguage")
    question: QuizQuestion
    coverage: str
    usage: UsageInfo | None = None


class RevisionCardBase(CamelModel):
    video_id: str | None = Field(default=None, alias="videoId", pattern=VIDEO_ID_PATTERN)
    video_url: str | None = Field(default=None, alias="videoUrl", max_length=2000)
    video_title: str | None = Field(default=None, alias="videoTitle", max_length=300)
    timestamp_ms: int | None = Field(default=None, alias="timestampMs", ge=0)
    passage: str = Field(min_length=1, max_length=6000)
    question: QuizQuestion
    chosen_index: int = Field(alias="chosenIndex", ge=0, le=3)
    feedback: str = Field(default="", max_length=4000)
    language: str = Field(max_length=16)
    client_id: str | None = Field(default=None, alias="clientId", max_length=64)

    @field_validator("video_url")
    @classmethod
    def _youtube_only(cls, v: str | None) -> str | None:
        if v is None:
            return None
        if not (v.startswith("https://www.youtube.com/") or v.startswith("https://m.youtube.com/")):
            raise ValueError("videoUrl must be a youtube.com URL")
        return v


class RevisionCardCreate(RevisionCardBase):
    pass


class RevisionCardUpdate(CamelModel):
    status: Literal["due", "mastered"] | None = None
    attempts: int | None = Field(default=None, ge=0, le=10_000)


class RevisionCardOut(RevisionCardBase):
    id: str
    status: Literal["due", "mastered"]
    attempts: int
    created_at: str = Field(alias="createdAt")
    updated_at: str = Field(alias="updatedAt")


class RevisionList(CamelModel):
    cards: list[RevisionCardOut]


class QuizAttemptCreate(CamelModel):
    video_id: str | None = Field(default=None, alias="videoId", pattern=VIDEO_ID_PATTERN)
    language: str = Field(max_length=16)
    score: int = Field(ge=0, le=100)
    total: int = Field(ge=1, le=100)
    answers: list[int] = Field(max_length=100)
    questions: list[QuizQuestion] = Field(max_length=100)


class QuizAttemptOut(CamelModel):
    id: str
    video_id: str | None = Field(alias="videoId")
    language: str
    score: int
    total: int
    created_at: str = Field(alias="createdAt")


# ---------- notes ----------


class NoteBase(CamelModel):
    video_id: str | None = Field(default=None, alias="videoId", pattern=VIDEO_ID_PATTERN)
    video_url: str | None = Field(default=None, alias="videoUrl", max_length=2000)
    video_title: str | None = Field(default=None, alias="videoTitle", max_length=300)
    timestamp_ms: int | None = Field(default=None, alias="timestampMs", ge=0)
    original_text: str = Field(alias="originalText", min_length=1, max_length=20_000)
    translated_text: str | None = Field(default=None, alias="translatedText", max_length=20_000)
    explanation: str | None = Field(default=None, max_length=20_000)
    language: str = Field(max_length=16)
    client_id: str | None = Field(default=None, alias="clientId", max_length=64)

    @field_validator("video_url")
    @classmethod
    def _youtube_only(cls, v: str | None) -> str | None:
        if v is None:
            return None
        if not (v.startswith("https://www.youtube.com/") or v.startswith("https://m.youtube.com/")):
            raise ValueError("videoUrl must be a youtube.com URL")
        return v


class NoteCreate(NoteBase):
    pass


class NoteUpdate(CamelModel):
    original_text: str | None = Field(default=None, alias="originalText", min_length=1, max_length=20_000)
    translated_text: str | None = Field(default=None, alias="translatedText", max_length=20_000)
    explanation: str | None = Field(default=None, max_length=20_000)
    timestamp_ms: int | None = Field(default=None, alias="timestampMs", ge=0)


class NoteOut(NoteBase):
    id: str
    created_at: str = Field(alias="createdAt")
    updated_at: str = Field(alias="updatedAt")


class NotesList(CamelModel):
    notes: list[NoteOut]


class NoteMigrateItem(NoteBase):
    client_id: str = Field(alias="clientId", min_length=8, max_length=64)


class NotesMigrateRequest(CamelModel):
    notes: list[NoteMigrateItem] = Field(max_length=500)


class NotesMigrateResponse(CamelModel):
    created: int
    skipped: int
    mapping: dict[str, str]


class NotesExport(CamelModel):
    format: str
    content: str


# ---------- usage / auth ----------


class CreditsInfo(CamelModel):
    enabled: bool
    balance: int
    trial_credits: int = Field(alias="trialCredits")
    trial_granted: bool = Field(alias="trialGranted")
    costs: dict[str, int]


class UsageResponse(CamelModel):
    tier: str
    subject: str
    period: str
    limits: dict[str, int]
    used: dict[str, int]
    remaining: dict[str, int]
    credits: CreditsInfo | None = None


class GuestTokenResponse(CamelModel):
    token: str
    expires_at: int = Field(alias="expiresAt")  # epoch ms
