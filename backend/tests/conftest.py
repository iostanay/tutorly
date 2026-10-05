"""Test fixtures.

Two app flavours:
  * `client`      — PROVIDER_MODE=fixture (no network), SQLite in a temp dir.
  * `live_client` — PROVIDER_MODE=live with dummy keys; outbound HTTP is intercepted by respx
                    so provider contracts and failure handling are tested without real keys.
Both use HS256 Supabase JWTs signed with a test secret so auth paths are exercised.
"""

from __future__ import annotations

import os
import time
import uuid
from collections.abc import Iterator

import jwt
import pytest
from fastapi.testclient import TestClient

TEST_JWT_SECRET = "test-supabase-secret-test-supabase-secret-0000"
TEST_GUEST_SECRET = "test-guest-secret-test-guest-secret-00000000"


def _configure(tmp_path, mode: str) -> None:
    os.environ.update(
        {
            "APP_ENV": "test",
            "PROVIDER_MODE": mode,
            "DATABASE_URL": f"sqlite:///{tmp_path}/test.db",
            "SUPABASE_JWT_SECRET": TEST_JWT_SECRET,
            "SUPABASE_URL": "",
            "GUEST_TOKEN_SECRET": TEST_GUEST_SECRET,
            "GOOGLE_TRANSLATE_API_KEY": "test-translate-key" if mode == "live" else "",
            "GEMINI_API_KEY": "test-gemini-key" if mode == "live" else "",
            "GEMINI_MODEL": "gemini-test-model",
            "QUOTA_GUEST_TRANSLATE_CHARS": "100",
            "QUOTA_GUEST_AI_REQUESTS": "2",
            "QUOTA_FREE_TRANSLATE_CHARS": "1000",
            "QUOTA_FREE_AI_REQUESTS": "5",
            "PROVIDER_MAX_RETRIES": "1",
            "CORS_ALLOWED_ORIGINS": "chrome-extension://abcdefghijklmnopabcdefghijklmnop",
        }
    )
    from app import db
    from app.config import get_settings

    get_settings.cache_clear()
    db.reset_engine_for_tests()


def _make_client(tmp_path, mode: str) -> Iterator[TestClient]:
    _configure(tmp_path, mode)
    from app.main import create_app

    app = create_app()
    with TestClient(app) as c:
        yield c
    from app import db

    db.reset_engine_for_tests()


@pytest.fixture
def client(tmp_path) -> Iterator[TestClient]:
    yield from _make_client(tmp_path, "fixture")


@pytest.fixture
def live_client(tmp_path) -> Iterator[TestClient]:
    yield from _make_client(tmp_path, "live")


def user_token(user_id: str = "user-a", email: str = "a@example.com", exp_delta: int = 3600, alg: str = "HS256") -> str:
    now = int(time.time())
    claims = {"sub": user_id, "email": email, "aud": "authenticated", "role": "authenticated", "iat": now, "exp": now + exp_delta}
    return jwt.encode(claims, TEST_JWT_SECRET, algorithm=alg)


def auth(user_id: str = "user-a", **kw) -> dict[str, str]:
    return {"Authorization": f"Bearer {user_token(user_id, **kw)}"}


def guest_auth(client: TestClient) -> dict[str, str]:
    r = client.post("/v1/auth/guest")
    assert r.status_code == 200
    return {"Authorization": f"Bearer {r.json()['token']}"}


def rid() -> str:
    return f"req-{uuid.uuid4()}"


def cue(i: int, text: str, start: int | None = None) -> dict:
    return {"id": f"c{i}", "startMs": start, "endMs": None if start is None else start + 1000, "text": text}
