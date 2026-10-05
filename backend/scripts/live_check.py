"""Live provider verification. Run only with real keys:

    cd backend && PROVIDER_MODE=live .venv/bin/python scripts/live_check.py

Exercises Google Cloud Translation and Gemini through the same provider classes the API uses
and prints representative language scenarios (en→bn, en→es, ja→en, plus every registry
language). Paste the output into PHASES.md under Phase 3/5 as live evidence. Nothing here is
mocked; it fails loudly if keys are missing or providers reject the request.
"""

from __future__ import annotations

import asyncio
import sys

import httpx

from app import ai
from app.config import get_settings
from app.languages import LANGUAGES
from app.providers.gemini import GeminiProvider
from app.providers.gemini_translate import GeminiTranslationProvider
from app.providers.translation import TranslationProvider
from app.schemas import ExplainRequest, PassageCue, QuizRequest

SAMPLES = [
    ("en", "bn", "A for loop repeats a block of code for each item in a sequence."),
    ("en", "es", "A for loop repeats a block of code for each item in a sequence."),
    ("ja", "en", "for ループは、シーケンスの各要素に対してコードブロックを繰り返します。"),
]


async def main() -> int:
    s = get_settings()
    if s.provider_mode != "live" or not s.gemini_api_key:
        print("Refusing: PROVIDER_MODE must be live and GEMINI_API_KEY set.", file=sys.stderr)
        return 2
    async with httpx.AsyncClient(timeout=30) as client:
        gm = GeminiProvider(s, client)
        tr = TranslationProvider(s, client) if s.google_translate_api_key else GeminiTranslationProvider(gm)
        print(f"== Translation ({tr.name}) ==")
        for src, tgt, text in SAMPLES:
            r = await tr.translate([text], tgt, src)
            print(f"{src}->{tgt}: {r.texts[0]}")
        print("\n== Every registry language (en -> X) ==")
        r = await tr.translate(["Welcome to the lesson."], "en", "en")
        for code in LANGUAGES:
            if code == "en":
                continue
            r = await tr.translate(["Welcome to the lesson."], code, "en")
            print(f"en->{code}: {r.texts[0]}")
        print(f"\n== Explanation ({gm.name} / {gm.model}) ==")
        req = ExplainRequest(
            passage=[PassageCue(id="c0", startMs=28000, endMs=34000, text=SAMPLES[0][2])],
            contextBefore=[PassageCue(id="b", startMs=19000, endMs=28000, text="Now let's talk about loops.")],
            contextAfter=[],
            targetLanguage="bn",
            sourceLanguage="en",
            videoTitle="Learn Python",
            provenance="transcript_panel",
            scope="full",
            requestId="live-check-explain",
        )
        system, user = ai.build_explain_prompt(req, "en")
        g = await gm.generate_json(system=system, user=user, schema=ai.EXPLAIN_SCHEMA)
        print(g.data)
        print("\n== Quiz ==")
        qreq = QuizRequest(passage=req.passage + [PassageCue(id="c1", startMs=34000, endMs=43000, text="Use range to count: for i in range(3) prints 0, 1 and 2.")], targetLanguage="es", sourceLanguage="en", videoTitle="Learn Python", scope="full", requestId="live-check-quiz")
        system, user = ai.build_quiz_prompt(qreq, "en")
        g = await gm.generate_json(system=system, user=user, schema=ai.QUIZ_SCHEMA, temperature=0.6)
        qs = ai.validate_quiz(g.data)
        for q in qs:
            print("-", q.question, "| correct:", q.choices[q.correct_index])
        print(f"\nTokens: {g.total_tokens}")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
