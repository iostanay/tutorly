"""/v1/translate, /v1/explain, /v1/quiz"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException
from pydantic import ValidationError
from sqlalchemy.orm import Session

from .. import ai, cache, usage
from ..auth import Principal, get_principal
from ..config import Settings, get_settings
from ..db import get_session
from ..deps import Providers, get_providers
from ..languages import UnsupportedLanguage, normalize_code, registry_payload, require_target
from ..providers.base import ProviderError
from ..schemas import (
    ExplainRequest,
    ExplainResponse,
    KeyTerm,
    PassageCue,
    PracticeRequest,
    PracticeResponse,
    QuizRequest,
    QuizResponse,
    TranslatedCue,
    TranslateRequest,
    TranslateResponse,
    UsageInfo,
)

log = logging.getLogger("tutorly.learn")
router = APIRouter(prefix="/v1", tags=["learn"])


def _total_chars(cues: list[PassageCue]) -> int:
    return sum(len(c.text) for c in cues)


def _check_size(cues: list[PassageCue], settings: Settings, what: str = "passage") -> None:
    if len(cues) > settings.max_cues_per_request:
        raise HTTPException(400, {"code": "too_many_cues", "message": f"At most {settings.max_cues_per_request} cues per request."})
    if _total_chars(cues) > settings.max_request_chars:
        raise HTTPException(400, {"code": "too_long", "message": f"The {what} is longer than {settings.max_request_chars} characters. Select less text."})


def _lang(code: str, capability: str = "translate") -> str:
    try:
        return require_target(code, capability).code
    except UnsupportedLanguage as e:
        raise HTTPException(400, {"code": "unsupported_language" if not e.capability else "capability_unavailable", "message": str(e)}) from e


@router.get("/languages")
def languages() -> dict:
    """Central registry: codes, native names, direction, provider mappings and capability flags."""
    return registry_payload()


@router.post("/translate", response_model=TranslateResponse, response_model_by_alias=True)
async def translate(
    req: TranslateRequest,
    principal: Principal = Depends(get_principal),
    providers: Providers = Depends(get_providers),
    settings: Settings = Depends(get_settings),
    session: Session = Depends(get_session),
) -> TranslateResponse:
    target = _lang(req.target_language)
    source = normalize_code(req.source_language)
    _check_size(req.cues, settings)
    provider = providers.translation
    model = getattr(provider, "model", "nmt") if provider.name != "fixture" else None

    # Cache lookup per cue.
    keys = [cache.cache_key(c.text, source, target, provider.name, model) for c in req.cues]
    hits = cache.lookup(session, keys)
    misses = [(i, c) for i, c in enumerate(req.cues) if keys[i] not in hits]
    miss_chars = sum(len(c.text) for _, c in misses)

    # Idempotent retry: already charged → serve from cache without charging again.
    already = usage.find_existing(session, principal.subject, req.request_id)
    if misses and not already:
        usage.preflight(session, principal, settings, translate_chars=miss_chars)

    results: dict[int, str] = {i: hits[keys[i]].translated_text for i in range(len(req.cues)) if keys[i] in hits}
    detected = source
    charged = 0
    if misses:
        try:
            r = await provider.translate([c.text for _, c in misses], target, source)
        except ProviderError as e:
            raise HTTPException(e.status, {"code": e.code, "message": e.message}, headers={"Retry-After": str(e.retry_after)} if e.retry_after else None) from e
        detected = normalize_code(r.detected_source) or r.detected_source
        entries = []
        for (i, c), text in zip(misses, r.texts, strict=True):
            results[i] = text
            entries.append((keys[i], source, target, provider.name, model, text))
        cache.store(session, entries)
        if not already:
            if usage.charge(session, principal, request_id=req.request_id, kind="translate", translate_chars=r.characters, settings=settings):
                charged = r.characters
    cache.bump_hits(session, [hits[k] for k in set(keys) if k in hits])

    snap = usage.snapshot(session, principal, settings)
    return TranslateResponse(
        provider=provider.name,
        model=model,
        sourceLanguage=detected,
        targetLanguage=target,
        cues=[TranslatedCue(id=c.id, text=results[i], cached=keys[i] in hits) for i, c in enumerate(req.cues)],
        usage=UsageInfo(charactersCharged=charged, remaining=snap["remaining"]),
    )


@router.post("/explain", response_model=ExplainResponse, response_model_by_alias=True)
async def explain(
    req: ExplainRequest,
    principal: Principal = Depends(get_principal),
    providers: Providers = Depends(get_providers),
    settings: Settings = Depends(get_settings),
    session: Session = Depends(get_session),
) -> ExplainResponse:
    target = _lang(req.target_language, "explain")
    source = normalize_code(req.source_language)
    _check_size(req.passage, settings)
    if _total_chars(req.context_before) + _total_chars(req.context_after) > settings.max_context_chars:
        raise HTTPException(400, {"code": "too_long", "message": "Too much surrounding context."})
    already = usage.find_existing(session, principal.subject, req.request_id)
    if not already:
        usage.preflight(session, principal, settings, ai_requests=1)
    system, user = ai.build_explain_prompt(req, source)
    try:
        gen = await providers.gemini.generate_json(system=system, user=user, schema=ai.EXPLAIN_SCHEMA)
    except ProviderError as e:
        raise HTTPException(e.status, {"code": e.code, "message": e.message}) from e
    d = gen.data
    try:
        key_terms = [KeyTerm.model_validate(k) for k in (d.get("keyTerms") or [])][:6]
        resp = ExplainResponse(
            provider=providers.gemini.name,
            model=gen.model,
            targetLanguage=target,
            mode=req.mode,
            translation=str(d.get("translation", "")).strip(),
            explanation=str(d.get("explanation", "")).strip(),
            example=str(d.get("example") or "").strip()[:2000],
            extraExamples=[str(x).strip()[:1000] for x in (d.get("extraExamples") or []) if str(x).strip()][:2],
            assumptions=[str(x).strip()[:500] for x in (d.get("assumptions") or []) if str(x).strip()][:3],
            keyTerms=key_terms,
            contextSufficient=bool(d.get("contextSufficient", True)),
            caveat=(str(d["caveat"]).strip() if d.get("caveat") else None),
        )
    except (ValidationError, TypeError) as e:
        raise HTTPException(502, {"code": "provider_bad_response", "message": "The AI response was malformed."}) from e
    if not resp.explanation:
        raise HTTPException(502, {"code": "provider_bad_response", "message": "The AI returned an empty explanation."})
    charged = 0
    if not already and usage.charge(session, principal, request_id=req.request_id, kind="explain", ai_requests=1, provider_tokens=gen.total_tokens, settings=settings):
        charged = 1
    snap = usage.snapshot(session, principal, settings)
    resp.usage = UsageInfo(requestsCharged=charged, remaining=snap["remaining"])
    return resp


@router.post("/quiz", response_model=QuizResponse, response_model_by_alias=True)
async def quiz(
    req: QuizRequest,
    principal: Principal = Depends(get_principal),
    providers: Providers = Depends(get_providers),
    settings: Settings = Depends(get_settings),
    session: Session = Depends(get_session),
) -> QuizResponse:
    target = _lang(req.target_language, "practice")
    source = normalize_code(req.source_language)
    _check_size(req.passage, settings)
    if _total_chars(req.passage) < 40:
        raise HTTPException(400, {"code": "too_short", "message": "Select a longer passage (at least a sentence or two) to build a quiz."})
    already = usage.find_existing(session, principal.subject, req.request_id)
    if not already:
        usage.preflight(session, principal, settings, ai_requests=1)
    system, user = ai.build_quiz_prompt(req, source)
    try:
        gen = await providers.gemini.generate_json(system=system, user=user, schema=ai.QUIZ_SCHEMA, temperature=0.6)
    except ProviderError as e:
        raise HTTPException(e.status, {"code": e.code, "message": e.message}) from e
    try:
        questions = ai.validate_quiz(gen.data)
    except (ValidationError, ValueError) as e:
        log.warning("quiz rejected: %s", e)
        raise HTTPException(502, {"code": "provider_bad_response", "message": "The AI returned an invalid quiz. Please try again."}) from e
    charged = 0
    if not already and usage.charge(session, principal, request_id=req.request_id, kind="quiz", ai_requests=1, provider_tokens=gen.total_tokens, settings=settings):
        charged = 1
    snap = usage.snapshot(session, principal, settings)
    return QuizResponse(
        provider=providers.gemini.name,
        model=gen.model,
        targetLanguage=target,
        questions=questions,
        coverage=ai.coverage_text(req),
        usage=UsageInfo(requestsCharged=charged, remaining=snap["remaining"]),
    )


@router.post("/practice", response_model=PracticeResponse, response_model_by_alias=True)
async def practice(
    req: PracticeRequest,
    principal: Principal = Depends(get_principal),
    providers: Providers = Depends(get_providers),
    settings: Settings = Depends(get_settings),
    session: Session = Depends(get_session),
) -> PracticeResponse:
    """One short question from the passage (mistake-to-mastery). Charged as one AI request."""
    target = _lang(req.target_language, "practice")
    source = normalize_code(req.source_language)
    _check_size(req.passage, settings)
    if _total_chars(req.passage) < 25:
        raise HTTPException(400, {"code": "too_short", "message": "Select a slightly longer passage (a sentence or two) to practise on."})
    already = usage.find_existing(session, principal.subject, req.request_id)
    if not already:
        usage.preflight(session, principal, settings, ai_requests=1)
    system, user = ai.build_practice_prompt(req, source)
    try:
        gen = await providers.gemini.generate_json(system=system, user=user, schema=ai.PRACTICE_SCHEMA, temperature=0.5)
    except ProviderError as e:
        raise HTTPException(e.status, {"code": e.code, "message": e.message}) from e
    try:
        question = ai.validate_practice(gen.data)
    except (ValidationError, ValueError) as e:
        log.warning("practice rejected: %s", e)
        raise HTTPException(502, {"code": "provider_bad_response", "message": "The AI returned an invalid question. Please try again."}) from e
    charged = 0
    if not already and usage.charge(session, principal, request_id=req.request_id, kind="practice", ai_requests=1, provider_tokens=gen.total_tokens, settings=settings):
        charged = 1
    snap = usage.snapshot(session, principal, settings)
    return PracticeResponse(provider=providers.gemini.name, model=gen.model, targetLanguage=target, question=question, coverage=ai.coverage_text(req), usage=UsageInfo(requestsCharged=charged, remaining=snap["remaining"]))
