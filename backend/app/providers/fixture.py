"""Fixture providers for repeatable tests and a visibly labelled development demo.

Every string they return starts with "[FIXTURE]" and responses carry provider="fixture", so a
fixture result can never be mistaken for a real translation or explanation. The live server
refuses to start in production with PROVIDER_MODE=fixture (see config.validate_for_startup).
"""

from __future__ import annotations

from typing import Any

from .translation import TranslationResult

PROVIDER_NAME = "fixture"


class FixtureTranslationProvider:
    name = PROVIDER_NAME

    async def translate(self, texts: list[str], target: str, source: str | None) -> TranslationResult:
        out = [f"[FIXTURE {target}] {t}" for t in texts]
        return TranslationResult(out, source or "en", self.name, None, sum(len(t) for t in texts))


class FixtureGeminiProvider:
    name = PROVIDER_NAME
    model = "fixture"

    async def generate_json(self, *, system: str, user: str, schema: dict[str, Any], temperature: float = 0.3) -> Any:
        from .gemini import GenerationResult

        props = schema.get("properties", {})
        if "questions" in props:
            data = {
                "questions": [
                    {
                        "question": f"[FIXTURE] Question {i + 1} about the selected passage?",
                        "choices": [f"[FIXTURE] Choice A{i}", f"[FIXTURE] Choice B{i}", f"[FIXTURE] Choice C{i}", f"[FIXTURE] Choice D{i}"],
                        "correctIndex": i % 4,
                        "explanation": "[FIXTURE] This is a canned explanation for development.",
                    }
                    for i in range(5)
                ]
            }
        elif "correctIndex" in props:
            data = {
                "question": "[FIXTURE] What does the selected passage say?",
                "choices": ["[FIXTURE] The right answer", "[FIXTURE] Wrong A", "[FIXTURE] Wrong B", "[FIXTURE] Wrong C"],
                "correctIndex": 0,
                "explanation": "[FIXTURE] The first choice restates the passage; the others do not appear in it.",
            }
        else:
            detailed = "DETAILED" in user
            data = {
                "translation": "[FIXTURE] translation of the selected passage",
                "explanation": "[FIXTURE] " + ("A detailed explanation with steps would appear here." if detailed else "A simple explanation would appear here.") + " This is development demo output, not an AI answer.",
                "example": "[FIXTURE] for i in range(3): print(i)",
                "extraExamples": ["[FIXTURE] extra example beyond the passage"] if detailed else [],
                "assumptions": ["[FIXTURE] assumed the learner knows what a variable is"] if detailed else [],
                "keyTerms": [{"term": "[FIXTURE] term", "meaning": "[FIXTURE] meaning"}],
                "contextSufficient": True,
                "caveat": None,
            }
        return GenerationResult(data=data, model=self.model, total_tokens=0)
