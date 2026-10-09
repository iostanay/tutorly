"""Auth + notes: ownership, expired sessions, guest restrictions, migration idempotency, export, deletion."""

from __future__ import annotations

import time

import jwt
import pytest

from .conftest import TEST_JWT_SECRET, auth, guest_auth, user_token

NOTE = {
    "videoId": "rfscVS0vtbw",
    "videoUrl": "https://www.youtube.com/watch?v=rfscVS0vtbw",
    "videoTitle": "Learn Python",
    "timestampMs": 28000,
    "originalText": "A for loop repeats a block of code.",
    "translatedText": "একটি ফর লুপ কোডের একটি ব্লক পুনরাবৃত্তি করে।",
    "explanation": None,
    "language": "bn",
}


def test_guest_cannot_use_notes(client):
    h = guest_auth(client)
    assert client.get("/v1/notes", headers=h).status_code == 403
    assert client.post("/v1/notes", json=NOTE, headers=h).status_code == 403


def test_note_crud_roundtrip(client):
    h = auth("user-a")
    r = client.post("/v1/notes", json=NOTE, headers=h)
    assert r.status_code == 201, r.text
    note = r.json()
    assert note["originalText"] == NOTE["originalText"] and note["translatedText"].startswith("একটি")
    nid = note["id"]
    assert client.get("/v1/notes", headers=h).json()["notes"][0]["id"] == nid
    r = client.patch(f"/v1/notes/{nid}", json={"explanation": "লুপ মানে পুনরাবৃত্তি"}, headers=h)
    assert r.status_code == 200 and r.json()["explanation"] == "লুপ মানে পুনরাবৃত্তি"
    assert client.get("/v1/notes?q=পুনরাবৃত্তি", headers=h).json()["notes"] != []
    assert client.get("/v1/notes?q=nothing-here", headers=h).json()["notes"] == []
    assert client.delete(f"/v1/notes/{nid}", headers=h).json() == {"deleted": True}
    assert client.get("/v1/notes", headers=h).json()["notes"] == []


def test_two_users_are_isolated(client):
    """One account cannot read, modify or delete another account's notes."""
    a, b = auth("user-a"), auth("user-b")
    nid = client.post("/v1/notes", json=NOTE, headers=a).json()["id"]
    assert client.get("/v1/notes", headers=b).json()["notes"] == []
    assert client.patch(f"/v1/notes/{nid}", json={"explanation": "hacked"}, headers=b).status_code == 404
    assert client.delete(f"/v1/notes/{nid}", headers=b).status_code == 404
    # Still intact for A
    mine = client.get("/v1/notes", headers=a).json()["notes"]
    assert mine[0]["id"] == nid and mine[0]["explanation"] is None
    # Search by B never leaks A's content
    assert client.get("/v1/notes?q=loop", headers=b).json()["notes"] == []
    # Export by B is empty
    assert "A for loop" not in client.get("/v1/notes/export?format=json", headers=b).json()["content"]


def test_client_cannot_supply_owner(client):
    h = auth("user-a")
    body = dict(NOTE, ownerId="user-b")
    assert client.post("/v1/notes", json=body, headers=h).status_code == 422
    body = dict(NOTE, owner_id="user-b")
    assert client.post("/v1/notes", json=body, headers=h).status_code == 422


def test_video_url_must_be_youtube(client):
    body = dict(NOTE, videoUrl="https://evil.example/watch?v=rfscVS0vtbw")
    assert client.post("/v1/notes", json=body, headers=auth()).status_code == 422
    body = dict(NOTE, videoId="not-an-id")
    assert client.post("/v1/notes", json=body, headers=auth()).status_code == 422


def test_expired_and_tampered_tokens(client):
    expired = {"Authorization": f"Bearer {user_token('user-a', exp_delta=-10)}"}
    r = client.get("/v1/notes", headers=expired)
    assert r.status_code == 401 and r.json()["error"]["code"] == "token_expired"
    bad_sig = jwt.encode({"sub": "user-a", "aud": "authenticated", "exp": int(time.time()) + 100}, "wrong-secret-wrong-secret-wrong-secret-00", algorithm="HS256")
    assert client.get("/v1/notes", headers={"Authorization": f"Bearer {bad_sig}"}).status_code == 401
    no_aud = jwt.encode({"sub": "user-a", "exp": int(time.time()) + 100}, TEST_JWT_SECRET, algorithm="HS256")
    assert client.get("/v1/notes", headers={"Authorization": f"Bearer {no_aud}"}).status_code == 401
    alg_none = jwt.encode({"sub": "user-a", "aud": "authenticated", "exp": int(time.time()) + 100}, "", algorithm="none")
    assert client.get("/v1/notes", headers={"Authorization": f"Bearer {alg_none}"}).status_code == 401


def test_guest_migration_is_idempotent_and_deduplicated(client):
    h = auth("user-m")
    items = [dict(NOTE, clientId=f"local-uuid-{i}", originalText=f"note {i}") for i in range(3)]
    r = client.post("/v1/notes/migrate", json={"notes": items}, headers=h)
    assert r.status_code == 200
    assert r.json()["created"] == 3 and r.json()["skipped"] == 0
    mapping = r.json()["mapping"]
    assert set(mapping) == {"local-uuid-0", "local-uuid-1", "local-uuid-2"}
    # Retry the same batch (e.g. the first response was lost): nothing duplicated.
    r = client.post("/v1/notes/migrate", json={"notes": items}, headers=h)
    assert r.json()["created"] == 0 and r.json()["skipped"] == 3
    assert r.json()["mapping"] == mapping
    assert len(client.get("/v1/notes", headers=h).json()["notes"]) == 3
    # Another user migrating the same client ids gets their own rows.
    r = client.post("/v1/notes/migrate", json={"notes": items[:1]}, headers=auth("user-n"))
    assert r.json()["created"] == 1


def test_export_markdown(client):
    h = auth("user-e")
    client.post("/v1/notes", json=NOTE, headers=h)
    md = client.get("/v1/notes/export?format=markdown", headers=h).json()["content"]
    assert md.startswith("# Tutorly notes")
    assert "## Learn Python @ 28s" in md and "**Translation:**" in md
    assert client.get("/v1/notes/export?format=xml", headers=h).status_code == 422


def test_quiz_attempts_rescored_server_side(client):
    h = auth("user-q")
    q = {"question": "Q?", "choices": ["a", "b", "c", "d"], "correctIndex": 1, "explanation": "because"}
    body = {"videoId": "rfscVS0vtbw", "language": "en", "score": 5, "total": 2, "answers": [1, 0], "questions": [q, dict(q, question="Q2?")]}
    r = client.post("/v1/quiz/attempts", json=body, headers=h)
    assert r.status_code == 400  # score > total
    body["score"] = 2
    r = client.post("/v1/quiz/attempts", json=body, headers=h)
    assert r.status_code == 201
    attempts = client.get("/v1/quiz/attempts", headers=h).json()["attempts"]
    assert attempts[0]["score"] == 1 and attempts[0]["total"] == 2  # recomputed, client's 2 ignored
    assert client.get("/v1/quiz/attempts", headers=auth("user-other")).json()["attempts"] == []


def test_account_deletion_removes_everything(client):
    h = auth("user-d")
    client.post("/v1/notes", json=NOTE, headers=h)
    client.post("/v1/translate", json={"cues": [{"id": "c0", "text": "hi"}], "targetLanguage": "es", "requestId": "req-delete-0001"}, headers=h)
    assert client.get("/v1/usage", headers=h).json()["used"]["translate_chars"] == 2
    assert client.delete("/v1/account", headers=h).json() == {"deleted": True}
    assert client.get("/v1/notes", headers=h).json()["notes"] == []
    assert client.get("/v1/usage", headers=h).json()["used"]["translate_chars"] == 0
    assert client.delete("/v1/account", headers=guest_auth(client)).status_code == 403


def test_cors_restricted_to_configured_origins(client):
    ok = client.options("/v1/notes", headers={"Origin": "chrome-extension://abcdefghijklmnopabcdefghijklmnop", "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "authorization"})
    assert ok.headers.get("access-control-allow-origin") == "chrome-extension://abcdefghijklmnopabcdefghijklmnop"
    # Safari web extensions run from safari-web-extension://<UUID>
    saf = "safari-web-extension://4A3F2C10-9B8E-4D7A-A1C2-0F1E2D3C4B5A"
    assert client.options("/v1/notes", headers={"Origin": saf, "Access-Control-Request-Method": "GET"}).headers.get("access-control-allow-origin") == saf
    for origin in ("https://evil.example", "safari-web-extension://not-a-uuid", "chrome-extension://zzzz"):
        bad = client.options("/v1/notes", headers={"Origin": origin, "Access-Control-Request-Method": "GET"})
        assert "access-control-allow-origin" not in bad.headers, origin
    # CORS is not auth: a request with a permitted origin but no token is still rejected.
    assert client.get("/v1/notes", headers={"Origin": "chrome-extension://abcdefghijklmnopabcdefghijklmnop"}).status_code == 401


@pytest.mark.parametrize("path", ["/v1/notes", "/v1/usage", "/v1/quiz/attempts"])
def test_security_headers(client, path):
    r = client.get(path, headers=auth())
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["cache-control"] == "no-store"


def test_es256_jwks_path(client, monkeypatch):
    """Asymmetric (JWKS) verification: the production path for Supabase projects on signing keys."""
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from jwt import PyJWK

    from app import auth as auth_mod
    from app.config import get_settings

    priv = ec.generate_private_key(ec.SECP256R1())
    pub_pem = priv.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
    pub_jwk = PyJWK.from_json(jwt.algorithms.ECAlgorithm.to_jwk(priv.public_key()))

    class StubJwks:
        def get_signing_key_from_jwt(self, token):
            return pub_jwk

    monkeypatch.setattr(auth_mod._jwks, "get", lambda url, lifespan: StubJwks())
    settings = get_settings()
    monkeypatch.setattr(settings, "supabase_url", "https://proj.supabase.co")
    now = int(time.time())
    tok = jwt.encode({"sub": "es-user", "aud": "authenticated", "exp": now + 60, "email": "es@example.com"}, priv, algorithm="ES256", headers={"kid": "k1"})
    r = client.get("/v1/usage", headers={"Authorization": f"Bearer {tok}"})
    assert r.status_code == 200 and r.json()["subject"] == "user:es-user"
    # Wrong audience / wrong key are rejected
    other = ec.generate_private_key(ec.SECP256R1())
    bad = jwt.encode({"sub": "es-user", "aud": "authenticated", "exp": now + 60}, other, algorithm="ES256", headers={"kid": "k1"})
    assert client.get("/v1/usage", headers={"Authorization": f"Bearer {bad}"}).status_code == 401
    wrong_aud = jwt.encode({"sub": "es-user", "aud": "anon", "exp": now + 60}, priv, algorithm="ES256", headers={"kid": "k1"})
    assert client.get("/v1/usage", headers={"Authorization": f"Bearer {wrong_aud}"}).status_code == 401
    assert pub_pem  # key material generated per test, never stored


def test_privacy_page_is_public_html_without_scripts(client):
    r = client.get("/privacy")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/html")
    assert "<h1>Tutorly privacy" in r.text and "<table>" in r.text and "<script" not in r.text
    assert client.get("/privacy.md").text.startswith("# Tutorly privacy")
