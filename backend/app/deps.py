"""Shared dependencies: provider instances bound to the app's HTTP client."""

from __future__ import annotations

from typing import Protocol

import httpx
from fastapi import Request

from .config import Settings, get_settings
from .providers.fixture import FixtureGeminiProvider, FixtureTranslationProvider
from .providers.gemini import GeminiProvider
from .providers.gemini_translate import GeminiTranslationProvider
from .providers.translation import TranslationProvider


class Providers:
    def __init__(self, settings: Settings, client: httpx.AsyncClient):
        if settings.provider_mode == "live":
            self.gemini = GeminiProvider(settings, client)
            # Dedicated Cloud Translation when configured; otherwise translate through Gemini.
            self.translation = TranslationProvider(settings, client) if settings.google_translate_api_key else GeminiTranslationProvider(self.gemini)
        else:
            self.translation = FixtureTranslationProvider()
            self.gemini = FixtureGeminiProvider()
        self.mode = settings.provider_mode


class HasProviders(Protocol):
    providers: Providers


def get_providers(request: Request) -> Providers:
    return request.app.state.providers


def get_settings_dep() -> Settings:
    return get_settings()
