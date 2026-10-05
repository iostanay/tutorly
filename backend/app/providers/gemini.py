"""Gemini API client (REST, generateContent with JSON schema output).

POST {endpoint}/models/{model}:generateContent   header: x-goog-api-key
body: {"systemInstruction": {...}, "contents": [...], "generationConfig": {"responseMimeType": "application/json", "responseJsonSchema": {...}}}
resp: {"candidates": [{"content": {"parts": [{"text": "<json>"}]}, "finishReason": ...}], "usageMetadata": {...}}
Verified against https://ai.google.dev/api/generate-content on 2026-10-05. The model name comes
from GEMINI_MODEL (default gemini-3.8-flash, listed as current on the models page that day).

We use the REST surface directly rather than the SDK so that timeouts/retries are explicit and
the dependency surface is small.
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from typing import Any

import httpx

from ..config import Settings
from .base import ProviderError, map_status, request_with_retries

log = logging.getLogger("tutorly.gemini")
PROVIDER_NAME = "gemini"


@dataclass
class GenerationResult:
    data: dict[str, Any]
    model: str
    total_tokens: int | None


class GeminiProvider:
    name = PROVIDER_NAME

    def __init__(self, settings: Settings, client: httpx.AsyncClient):
        if not settings.gemini_api_key:
            raise RuntimeError("GEMINI_API_KEY missing")
        self._key = settings.gemini_api_key
        self._model = settings.gemini_model
        self._endpoint = settings.gemini_endpoint.rstrip("/")
        self._retries = settings.provider_max_retries
        self._client = client

    @property
    def model(self) -> str:
        return self._model

    async def generate_json(self, *, system: str, user: str, schema: dict[str, Any], temperature: float = 0.3) -> GenerationResult:
        url = f"{self._endpoint}/models/{self._model}:generateContent"
        body = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "generationConfig": {
                "temperature": temperature,
                "responseMimeType": "application/json",
                "responseJsonSchema": schema,
            },
        }
        resp = await request_with_retries(
            self._client,
            "POST",
            url,
            headers={"x-goog-api-key": self._key, "Content-Type": "application/json"},
            json=body,
            max_retries=self._retries,
            provider="Gemini",
        )
        if resp.status_code != 200:
            raise map_status("Gemini", resp)
        try:
            payload = resp.json()
            candidates = payload.get("candidates") or []
            if not candidates:
                reason = (payload.get("promptFeedback") or {}).get("blockReason")
                raise ProviderError("provider_blocked", f"Gemini returned no answer{f' ({reason})' if reason else ''}.", status=502)
            cand = candidates[0]
            finish = cand.get("finishReason")
            parts = (cand.get("content") or {}).get("parts") or []
            text = "".join(p.get("text", "") for p in parts if isinstance(p, dict))
            usage = payload.get("usageMetadata") or {}
            total = usage.get("totalTokenCount")
        except ProviderError:
            raise
        except (AttributeError, TypeError, ValueError) as e:
            raise ProviderError("provider_bad_response", "Gemini returned an unexpected payload.") from e
        if finish not in (None, "STOP"):
            raise ProviderError("provider_truncated", f"Gemini stopped early ({finish}). Try a shorter passage.", status=502)
        try:
            data = json.loads(text)
        except json.JSONDecodeError as e:
            raise ProviderError("provider_bad_response", "Gemini returned invalid JSON.") from e
        if not isinstance(data, dict):
            raise ProviderError("provider_bad_response", "Gemini returned a non-object JSON value.")
        return GenerationResult(data=data, model=self._model, total_tokens=int(total) if isinstance(total, int) else None)
