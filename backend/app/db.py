"""SQLAlchemy models and session management.

The authoritative schema for Supabase/Postgres lives in migrations/*.sql (with RLS). These
models mirror it so the backend can also run against SQLite for local development and tests.
`Base.metadata.create_all` runs on every start (idempotent); the SQL files additionally add Supabase RLS.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime

from sqlalchemy import JSON, Boolean, DateTime, Index, Integer, String, Text, UniqueConstraint, create_engine, event
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

from .config import get_settings


def now_utc() -> datetime:
    return datetime.now(UTC)


def new_id() -> str:
    return str(uuid.uuid4())


class Base(DeclarativeBase):
    pass


class Profile(Base):
    __tablename__ = "profiles"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)  # Supabase auth.users.id
    email: Mapped[str | None] = mapped_column(String(320))
    tier: Mapped[str] = mapped_column(String(32), default="free")  # free | premium
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc, onupdate=now_utc)


class Note(Base):
    __tablename__ = "notes"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_id)
    owner_id: Mapped[str] = mapped_column(String(64), index=True)
    client_id: Mapped[str | None] = mapped_column(String(64))
    video_id: Mapped[str | None] = mapped_column(String(16))
    video_url: Mapped[str | None] = mapped_column(String(2000))
    video_title: Mapped[str | None] = mapped_column(String(300))
    timestamp_ms: Mapped[int | None] = mapped_column(Integer)
    original_text: Mapped[str] = mapped_column(Text)
    translated_text: Mapped[str | None] = mapped_column(Text)
    explanation: Mapped[str | None] = mapped_column(Text)
    language: Mapped[str] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc, onupdate=now_utc)
    __table_args__ = (UniqueConstraint("owner_id", "client_id", name="uq_notes_owner_client"),)


class QuizAttempt(Base):
    __tablename__ = "quiz_attempts"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_id)
    owner_id: Mapped[str] = mapped_column(String(64), index=True)
    video_id: Mapped[str | None] = mapped_column(String(16))
    language: Mapped[str] = mapped_column(String(16))
    score: Mapped[int] = mapped_column(Integer)
    total: Mapped[int] = mapped_column(Integer)
    answers: Mapped[list] = mapped_column(JSON)
    questions: Mapped[list] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


class RevisionCard(Base):
    """Private mistake-to-mastery cards. Owner-scoped; never shared or exported by default."""

    __tablename__ = "revision_cards"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_id)
    owner_id: Mapped[str] = mapped_column(String(64), index=True)
    client_id: Mapped[str | None] = mapped_column(String(64))
    video_id: Mapped[str | None] = mapped_column(String(16))
    video_url: Mapped[str | None] = mapped_column(String(2000))
    video_title: Mapped[str | None] = mapped_column(String(300))
    timestamp_ms: Mapped[int | None] = mapped_column(Integer)
    passage: Mapped[str] = mapped_column(Text)
    question: Mapped[dict] = mapped_column(JSON)
    chosen_index: Mapped[int] = mapped_column(Integer)
    feedback: Mapped[str] = mapped_column(Text, default="")
    language: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(16), default="due")  # due | mastered
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc, onupdate=now_utc)
    __table_args__ = (UniqueConstraint("owner_id", "client_id", name="uq_revision_owner_client"),)


class TranslationCache(Base):
    """Global cache of provider translations. Keyed by content hash; stores no user identity."""

    __tablename__ = "translation_cache"
    cache_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    source_language: Mapped[str | None] = mapped_column(String(16))
    target_language: Mapped[str] = mapped_column(String(16))
    provider: Mapped[str] = mapped_column(String(32))
    model: Mapped[str | None] = mapped_column(String(64))
    translated_text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    hits: Mapped[int] = mapped_column(Integer, default=0)


class UsageEvent(Base):
    """Transaction-safe usage ledger. One row per (subject, request_id); retries are no-ops."""

    __tablename__ = "usage_events"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_id)
    subject: Mapped[str] = mapped_column(String(80), index=True)  # user:<id> | guest:<id>
    request_id: Mapped[str] = mapped_column(String(64))
    kind: Mapped[str] = mapped_column(String(32))  # translate | explain | quiz
    period: Mapped[str] = mapped_column(String(10), index=True)  # YYYY-MM-DD (UTC)
    translate_chars: Mapped[int] = mapped_column(Integer, default=0)
    ai_requests: Mapped[int] = mapped_column(Integer, default=0)
    provider_tokens: Mapped[int | None] = mapped_column(Integer)
    succeeded: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    __table_args__ = (
        UniqueConstraint("subject", "request_id", name="uq_usage_subject_request"),
        Index("ix_usage_subject_period", "subject", "period"),
    )


class Entitlement(Base):
    """Server-derived entitlements. Only the billing webhook handler or an admin writes here."""

    __tablename__ = "entitlements"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_id)
    owner_id: Mapped[str] = mapped_column(String(64), index=True)
    tier: Mapped[str] = mapped_column(String(32))
    source: Mapped[str] = mapped_column(String(32))  # stripe | manual | none
    external_ref: Mapped[str | None] = mapped_column(String(120))
    valid_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


class CreditLedger(Base):
    """Prepaid credits. Balance = SUM(delta) per subject. Rows are append-only and unique per
    (subject, reason, ref) so a retried charge or a re-delivered payment webhook never double-counts."""

    __tablename__ = "credit_ledger"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_id)
    subject: Mapped[str] = mapped_column(String(80), index=True)  # user:<id> | guest:<id>
    delta: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(String(32))  # trial | purchase | explain | practice | quiz | translate | admin
    ref: Mapped[str] = mapped_column(String(120))  # request_id, payment id, or "once"
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    __table_args__ = (UniqueConstraint("subject", "reason", "ref", name="uq_credit_subject_reason_ref"),)


class BillingEvent(Base):
    """Idempotency log for billing webhooks (event id unique)."""

    __tablename__ = "billing_events"
    event_id: Mapped[str] = mapped_column(String(120), primary_key=True)
    provider: Mapped[str] = mapped_column(String(32))
    event_type: Mapped[str] = mapped_column(String(80))
    payload: Mapped[dict] = mapped_column(JSON)
    processed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


_engine = None
_SessionLocal: sessionmaker[Session] | None = None


def get_engine():
    global _engine, _SessionLocal
    if _engine is None:
        url = get_settings().database_url
        connect_args = {"check_same_thread": False} if url.startswith("sqlite") else {}
        _engine = create_engine(url, connect_args=connect_args, pool_pre_ping=not url.startswith("sqlite"))
        if url.startswith("sqlite"):

            @event.listens_for(_engine, "connect")
            def _sqlite_pragmas(dbapi_conn, _):  # pragma: no cover - trivial
                dbapi_conn.execute("PRAGMA journal_mode=WAL")
                dbapi_conn.execute("PRAGMA foreign_keys=ON")

        # Tables are created on first start for every backend (idempotent). The SQL migrations in
        # backend/migrations add RLS policies/triggers for Supabase; a plain Postgres (e.g. Render)
        # relies on the API's own ownership checks, which every test exercises.
        Base.metadata.create_all(_engine)
        _SessionLocal = sessionmaker(bind=_engine, expire_on_commit=False)
    return _engine


def reset_engine_for_tests() -> None:
    global _engine, _SessionLocal
    if _engine is not None:
        _engine.dispose()
    _engine = None
    _SessionLocal = None


def get_session() -> Iterator[Session]:
    get_engine()
    assert _SessionLocal is not None
    with _SessionLocal() as session:
        yield session


def database_ok() -> bool:
    try:
        from sqlalchemy import text

        with get_engine().connect() as c:
            c.execute(text("SELECT 1"))
        return True
    except Exception:  # pragma: no cover
        return False
