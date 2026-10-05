"""Authoritative language registry (20 learning languages).

Per language: native display name, locale, text direction, provider-specific codes and which
capabilities are enabled. Keep in sync with extension/src/lib/languages.ts (the extension
also fetches /v1/languages at runtime so the backend remains the source of truth).

Verification status (2026-10-05):
  * Cloud Translation v2 codes checked against https://docs.cloud.google.com/translate/docs/languages
    (all 20 present; Simplified Chinese = "zh-CN").
  * Gemini publishes no per-model language list for gemini-3.8-flash; explanation/practice
    support is enabled for all 20 but is marked `verified_live=False` until
    backend/scripts/live_check.py has been run with real keys for that language.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class Language:
    code: str  # canonical BCP-47 we use everywhere
    name: str  # English name
    native_name: str
    locale: str
    direction: str  # 'ltr' | 'rtl'
    script: str  # for font fallback hints
    translate_code: str  # Google Cloud Translation v2 code
    gemini_name: str  # how we name the language in prompts
    translation_supported: bool = True
    explanation_supported: bool = True
    practice_supported: bool = True
    ui_available: bool = False  # interface string table exists
    verified_live: bool = False  # set by live_check evidence; never assume
    notes: str = ""
    sample: str = field(default="")

    def capabilities(self) -> dict:
        return {
            "translate": self.translation_supported,
            "explain": self.explanation_supported,
            "practice": self.practice_supported,
            "ui": self.ui_available,
            "verifiedLive": self.verified_live,
        }

    def to_dict(self) -> dict:
        return {
            "code": self.code,
            "name": self.name,
            "nativeName": self.native_name,
            "locale": self.locale,
            "direction": self.direction,
            "script": self.script,
            "providers": {"translate": self.translate_code, "gemini": self.gemini_name},
            "capabilities": self.capabilities(),
            "notes": self.notes,
        }


_L = Language
LANGUAGES: dict[str, Language] = {
    lang.code: lang
    for lang in [
        _L("en", "English", "English", "en-US", "ltr", "latin", "en", "English", ui_available=True),
        _L("bn", "Bengali", "বাংলা", "bn-BD", "ltr", "bengali", "bn", "Bengali (Bangla)", ui_available=True),
        _L("hi", "Hindi", "हिन्दी", "hi-IN", "ltr", "devanagari", "hi", "Hindi"),
        _L("ur", "Urdu", "اردو", "ur-PK", "rtl", "arabic", "ur", "Urdu"),
        _L("ta", "Tamil", "தமிழ்", "ta-IN", "ltr", "tamil", "ta", "Tamil"),
        _L("te", "Telugu", "తెలుగు", "te-IN", "ltr", "telugu", "te", "Telugu"),
        _L("mr", "Marathi", "मराठी", "mr-IN", "ltr", "devanagari", "mr", "Marathi"),
        _L("gu", "Gujarati", "ગુજરાતી", "gu-IN", "ltr", "gujarati", "gu", "Gujarati"),
        _L("kn", "Kannada", "ಕನ್ನಡ", "kn-IN", "ltr", "kannada", "kn", "Kannada"),
        _L("ml", "Malayalam", "മലയാളം", "ml-IN", "ltr", "malayalam", "ml", "Malayalam"),
        _L("pa", "Punjabi", "ਪੰਜਾਬੀ", "pa-IN", "ltr", "gurmukhi", "pa", "Punjabi (Gurmukhi)"),
        _L("es", "Spanish", "Español", "es-ES", "ltr", "latin", "es", "Spanish"),
        _L("pt", "Portuguese", "Português", "pt-BR", "ltr", "latin", "pt", "Portuguese"),
        _L("fr", "French", "Français", "fr-FR", "ltr", "latin", "fr", "French"),
        _L("de", "German", "Deutsch", "de-DE", "ltr", "latin", "de", "German"),
        _L("ar", "Arabic", "العربية", "ar-SA", "rtl", "arabic", "ar", "Arabic (Modern Standard)"),
        _L("ja", "Japanese", "日本語", "ja-JP", "ltr", "japanese", "ja", "Japanese"),
        _L("ko", "Korean", "한국어", "ko-KR", "ltr", "korean", "ko", "Korean"),
        _L("zh-CN", "Chinese (Simplified)", "简体中文", "zh-CN", "ltr", "han", "zh-CN", "Simplified Chinese"),
        _L("id", "Indonesian", "Bahasa Indonesia", "id-ID", "ltr", "latin", "id", "Indonesian"),
    ]
}

DEFAULT_LEARNING_LANGUAGE = "bn"

_ALIASES = {"zh": "zh-CN", "zh-hans": "zh-CN", "zh-cn": "zh-CN", "pt-br": "pt", "pt-pt": "pt", "in": "id", "iw": "he"}


def normalize_code(code: str | None) -> str | None:
    if not code:
        return None
    raw = code.strip()
    low = raw.lower()
    if low in _ALIASES:
        return _ALIASES[low] if _ALIASES[low] in LANGUAGES else None
    for k in LANGUAGES:
        if k.lower() == low:
            return k
    base = low.split("-")[0]
    for k in LANGUAGES:
        if k.lower() == base:
            return k
    return None


class UnsupportedLanguage(ValueError):
    def __init__(self, code: str, capability: str | None = None):
        if capability:
            super().__init__(f"{capability.capitalize()} is not available for language '{code}'.")
        else:
            super().__init__(f"Language '{code}' is not supported. Supported: {', '.join(LANGUAGES)}")
        self.code = code
        self.capability = capability


def require_target(code: str, capability: str = "translate") -> Language:
    """Resolve a code and check the requested capability; never silently fall back to English."""
    norm = normalize_code(code)
    if norm is None:
        raise UnsupportedLanguage(code)
    lang = LANGUAGES[norm]
    enabled = {"translate": lang.translation_supported, "explain": lang.explanation_supported, "practice": lang.practice_supported}[capability]
    if not enabled:
        raise UnsupportedLanguage(norm, capability)
    return lang


def registry_payload() -> dict:
    return {
        "defaultLearningLanguage": DEFAULT_LEARNING_LANGUAGE,
        "uiLocales": [c for c, l in LANGUAGES.items() if l.ui_available],
        "languages": [l.to_dict() for l in LANGUAGES.values()],
        "verification": "Translation codes verified against Cloud Translation docs; explanation/practice per-language quality is unverified until live_check evidence is recorded.",
    }
