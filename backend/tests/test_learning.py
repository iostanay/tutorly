"""Languages registry, explain modes, practice, revision ownership."""

from __future__ import annotations

import json

import httpx
import pytest
import respx

from .conftest import auth, cue, guest_auth, rid
from .test_learn import GEMINI_URL, explain_body, gemini_payload, translate_body

TWENTY = ["en", "bn", "hi", "ur", "ta", "te", "mr", "gu", "kn", "ml", "pa", "es", "pt", "fr", "de", "ar", "ja", "ko", "zh-CN", "id"]


def test_language_registry_endpoint(client):
    r = client.get("/v1/languages")
    assert r.status_code == 200
    body = r.json()
    codes = [l["code"] for l in body["languages"]]
    assert codes == TWENTY
    assert body["defaultLearningLanguage"] == "bn"
    assert body["uiLocales"] == ["en", "bn"]
    by = {l["code"]: l for l in body["languages"]}
    assert by["ar"]["direction"] == "rtl" and by["ur"]["direction"] == "rtl" and by["bn"]["direction"] == "ltr"
    assert by["zh-CN"]["providers"]["translate"] == "zh-CN" and by["pa"]["providers"]["translate"] == "pa"
    assert by["bn"]["nativeName"] == "বাংলা" and by["ur"]["nativeName"] == "اردو"
    assert all(l["capabilities"]["verifiedLive"] is False for l in body["languages"])  # no false claims
    assert "unverified" in body["verification"]


@pytest.mark.parametrize("code", TWENTY)
def test_every_registry_language_translates_in_fixture(client, code):
    r = client.post("/v1/translate", json=translate_body(["Hello"], target=code), headers=auth())
    assert r.status_code == 200 and r.json()["targetLanguage"] == code


def test_aliases_and_unknown(client):
    assert client.post("/v1/translate", json=translate_body(["x"], target="zh"), headers=auth()).json()["targetLanguage"] == "zh-CN"
    assert client.post("/v1/translate", json=translate_body(["x"], target="pt-BR"), headers=auth()).json()["targetLanguage"] == "pt"
    r = client.post("/v1/translate", json=translate_body(["x"], target="sw"), headers=auth())
    assert r.status_code == 400 and r.json()["error"]["code"] == "unsupported_language"
    r = client.post("/v1/explain", json=explain_body(target="xx"), headers=auth())
    assert r.status_code == 400 and r.json()["error"]["code"] == "unsupported_language"


def test_capability_flag_blocks_without_fallback(monkeypatch, client):
    """If a capability is switched off for a language, the API says so instead of answering in English."""
    from app import languages

    orig = languages.LANGUAGES["ur"]
    monkeypatch.setitem(languages.LANGUAGES, "ur", languages.Language(**{**orig.__dict__, "practice_supported": False}))
    body = {"passage": [cue(0, "A for loop repeats a block of code for each item in a sequence.", 0)], "targetLanguage": "ur", "scope": "full", "requestId": rid()}
    r = client.post("/v1/practice", json=body, headers=auth())
    assert r.status_code == 400 and r.json()["error"]["code"] == "capability_unavailable"
    assert "Practice" in r.json()["error"]["message"]
    # translation for the same language still works
    assert client.post("/v1/translate", json=translate_body(["x"], target="ur"), headers=auth()).status_code == 200


def test_explain_modes_fixture(client):
    r = client.post("/v1/explain", json=explain_body(target="bn"), headers=auth())
    assert r.status_code == 200
    b = r.json()
    assert b["mode"] == "simple" and b["example"].startswith("[FIXTURE]") and b["extraExamples"] == [] and b["assumptions"] == []
    r = client.post("/v1/explain", json=explain_body(target="bn", mode="detailed"), headers=auth())
    b = r.json()
    assert b["mode"] == "detailed" and "detailed" in b["explanation"].lower()
    assert b["extraExamples"] and b["assumptions"]  # extras separated from the grounded explanation
    assert client.post("/v1/explain", json=explain_body(mode="eli5"), headers=auth()).status_code == 422


@respx.mock
def test_explain_mode_and_code_rules_reach_prompt(live_client):
    data = {"translation": "t", "explanation": "e", "example": "`for i in range(3):`", "extraExamples": [], "assumptions": [], "keyTerms": [], "contextSufficient": True, "caveat": None}
    route = respx.post(GEMINI_URL).mock(return_value=httpx.Response(200, json=gemini_payload(data)))
    body = explain_body(target="bn", mode="detailed")
    body["passage"][0]["text"] = "for i in range(3):\n    print(i)"
    r = live_client.post("/v1/explain", json=body, headers=auth())
    assert r.status_code == 200 and r.json()["example"].startswith("`for")
    req = json.loads(route.calls.last.request.content)
    user = req["contents"][0]["parts"][0]["text"]
    assert "Mode: DETAILED" in user and "Bengali (Bangla)" in user
    assert "    print(i)" in user  # indentation preserved in the data block
    assert "never translate code" in req["systemInstruction"]["parts"][0]["text"]
    assert "example" in req["generationConfig"]["responseJsonSchema"]["properties"]


def test_practice_fixture_and_quota(client):
    h = guest_auth(client)
    body = {"passage": [cue(0, "A for loop repeats a block of code for each item in a sequence.", 28000)], "targetLanguage": "bn", "scope": "full", "requestId": rid()}
    r = client.post("/v1/practice", json=body, headers=h)
    assert r.status_code == 200, r.text
    q = r.json()["question"]
    assert len(q["choices"]) == 4 and 0 <= q["correctIndex"] <= 3 and q["explanation"]
    assert "not the whole video" in r.json()["coverage"]
    assert client.get("/v1/usage", headers=h).json()["used"]["ai_requests"] == 1
    short = dict(body, passage=[cue(0, "short", 0)], requestId=rid())
    assert client.post("/v1/practice", json=short, headers=h).json()["error"]["code"] == "too_short"


@respx.mock
def test_practice_rejects_malformed(live_client):
    respx.post(GEMINI_URL).mock(return_value=httpx.Response(200, json=gemini_payload({"question": "Q?", "choices": ["a", "a", "b", "c"], "correctIndex": 0, "explanation": "x"})))
    body = {"passage": [cue(0, "A for loop repeats a block of code for each item in a sequence.", 0)], "targetLanguage": "es", "scope": "full", "requestId": rid()}
    r = live_client.post("/v1/practice", json=body, headers=auth("pm"))
    assert r.status_code == 502 and r.json()["error"]["code"] == "provider_bad_response"
    assert live_client.get("/v1/usage", headers=auth("pm")).json()["used"]["ai_requests"] == 0


CARD = {
    "videoId": "rfscVS0vtbw",
    "videoUrl": "https://www.youtube.com/watch?v=rfscVS0vtbw",
    "videoTitle": "Learn Python",
    "timestampMs": 28000,
    "passage": "A for loop repeats a block of code.",
    "question": {"question": "What does a for loop do?", "choices": ["Repeats code", "Deletes files", "Draws", "Sleeps"], "correctIndex": 0, "explanation": "The passage says it repeats."},
    "chosenIndex": 2,
    "feedback": "ভুল — passage বলছে loop কোড পুনরাবৃত্তি করে।",
    "language": "bn",
    "clientId": "local-card-0001",
}


def test_revision_cards_private_and_idempotent(client):
    a, b = auth("rev-a"), auth("rev-b")
    assert client.post("/v1/revision", json=CARD, headers=guest_auth(client)).status_code == 403
    r = client.post("/v1/revision", json=CARD, headers=a)
    assert r.status_code == 201, r.text
    cid = r.json()["id"]
    assert r.json()["status"] == "due" and r.json()["attempts"] == 0 and r.json()["timestampMs"] == 28000
    # idempotent re-send with the same clientId
    r2 = client.post("/v1/revision", json=CARD, headers=a)
    assert r2.status_code == 201 and r2.json()["id"] == cid
    assert len(client.get("/v1/revision", headers=a).json()["cards"]) == 1
    # other user cannot see / change / delete
    assert client.get("/v1/revision", headers=b).json()["cards"] == []
    assert client.patch(f"/v1/revision/{cid}", json={"status": "mastered"}, headers=b).status_code == 404
    assert client.delete(f"/v1/revision/{cid}", headers=b).status_code == 404
    # owner: retry → attempts, mastered, delete
    r = client.patch(f"/v1/revision/{cid}", json={"attempts": 1}, headers=a)
    assert r.json()["attempts"] == 1
    r = client.patch(f"/v1/revision/{cid}", json={"status": "mastered"}, headers=a)
    assert r.json()["status"] == "mastered"
    assert client.patch(f"/v1/revision/{cid}", json={"status": "learned"}, headers=a).status_code == 422
    assert client.delete(f"/v1/revision/{cid}", headers=a).json() == {"deleted": True}
    assert client.get("/v1/revision", headers=a).json()["cards"] == []
    bad = dict(CARD, videoUrl="https://evil.example/x", clientId="c2")
    assert client.post("/v1/revision", json=bad, headers=a).status_code == 422


def test_account_deletion_removes_revision_cards(client):
    h = auth("rev-del")
    client.post("/v1/revision", json=CARD, headers=h)
    assert client.delete("/v1/account", headers=h).json() == {"deleted": True}
    assert client.get("/v1/revision", headers=h).json()["cards"] == []
