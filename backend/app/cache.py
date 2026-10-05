"""Translation cache.

Key = sha256(normalized_text | source | target | provider | model | format). The cache holds
only provider output for a given input; it never stores who asked. Explanations, quizzes and
notes are user-scoped and are *not* cached globally.
"""

from __future__ import annotations

import hashlib
import unicodedata

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .db import TranslationCache


def normalize_text(text: str) -> str:
    return " ".join(unicodedata.normalize("NFC", text).split()).strip()


def cache_key(text: str, source: str | None, target: str, provider: str, model: str | None, fmt: str = "text") -> str:
    raw = "\x1f".join([normalize_text(text), source or "auto", target, provider, model or "", fmt])
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def lookup(session: Session, keys: list[str]) -> dict[str, TranslationCache]:
    if not keys:
        return {}
    rows = session.execute(select(TranslationCache).where(TranslationCache.cache_key.in_(keys))).scalars().all()
    return {r.cache_key: r for r in rows}


def store(session: Session, entries: list[tuple[str, str | None, str, str, str | None, str]]) -> None:
    """entries: (key, source, target, provider, model, translated_text). Ignores duplicates."""
    for key, source, target, provider, model, text in entries:
        session.add(TranslationCache(cache_key=key, source_language=source, target_language=target, provider=provider, model=model, translated_text=text))
        try:
            session.commit()
        except IntegrityError:
            session.rollback()


def bump_hits(session: Session, rows: list[TranslationCache]) -> None:
    for r in rows:
        r.hits = (r.hits or 0) + 1
    if rows:
        session.commit()
