"""Google Cloud Translation v2 (Basic) client.

POST https://translation.googleapis.com/language/translate/v2?key=API_KEY
body: {"q": [..up to 128..], "target": "bn", "source": "en"?, "format": "text"}
resp: {"data": {"translations": [{"translatedText": "...", "detectedSourceLanguage": "en"}]}}
Verified against the REST reference on 2026-10-05.
"""

from __future__ import annotations

from dataclasses import dataclass

import httpx

from ..config import Settings
from .base import ProviderError, map_status, request_with_retries

PROVIDER_NAME = "google-translate-v2"
MAX_SEGMENTS = 128


@dataclass
class TranslationResult:
    texts: list[str]
    detected_source: str | None
    provider: str
    model: str | None
    characters: int


class TranslationProvider:
    name = PROVIDER_NAME

    def __init__(self, settings: Settings, client: httpx.AsyncClient):
        if not settings.google_translate_api_key:
            raise RuntimeError("GOOGLE_TRANSLATE_API_KEY missing")
        self._key = settings.google_translate_api_key
        self._endpoint = settings.google_translate_endpoint
        self._retries = settings.provider_max_retries
        self._client = client

    async def translate(self, texts: list[str], target: str, source: str | None) -> TranslationResult:
        if not texts:
            return TranslationResult([], source, self.name, "nmt", 0)
        if len(texts) > MAX_SEGMENTS:
            raise ProviderError("too_many_segments", f"At most {MAX_SEGMENTS} segments per request.", status=400)
        body: dict = {"q": texts, "target": target, "format": "text"}
        if source:
            body["source"] = source
        resp = await request_with_retries(
            self._client,
            "POST",
            self._endpoint,
            params={"key": self._key},
            json=body,
            max_retries=self._retries,
            provider="Google Translate",
        )
        if resp.status_code != 200:
            raise map_status("Google Translate", resp)
        try:
            items = resp.json()["data"]["translations"]
            out = [str(t["translatedText"]) for t in items]
            detected = next((t.get("detectedSourceLanguage") for t in items if t.get("detectedSourceLanguage")), None)
        except (KeyError, TypeError, ValueError) as e:
            raise ProviderError("provider_bad_response", "Google Translate returned an unexpected payload.") from e
        if len(out) != len(texts):
            raise ProviderError("provider_bad_response", "Google Translate returned the wrong number of segments.")
        return TranslationResult(out, source or detected, self.name, "nmt", sum(len(t) for t in texts))
