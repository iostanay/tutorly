"""Shared provider plumbing: errors, timeouts, bounded retries."""

from __future__ import annotations

import asyncio
import logging
import random

import httpx

log = logging.getLogger("tutorly.providers")


class ProviderError(Exception):
    """Mapped to an HTTP error for the client. `code` is stable and documented in api.ts."""

    def __init__(self, code: str, message: str, status: int = 502, retry_after: int | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.retry_after = retry_after


RETRYABLE_STATUS = {408, 429, 500, 502, 503, 504}


async def request_with_retries(
    client: httpx.AsyncClient,
    method: str,
    url: str,
    *,
    max_retries: int,
    provider: str,
    **kwargs,
) -> httpx.Response:
    """Retry only on timeouts / transient statuses, with exponential backoff and jitter."""
    attempt = 0
    while True:
        try:
            resp = await client.request(method, url, **kwargs)
        except httpx.TimeoutException as e:
            if attempt >= max_retries:
                raise ProviderError("provider_timeout", f"{provider} timed out.", status=504) from e
            attempt += 1
            await asyncio.sleep(_backoff(attempt))
            continue
        except httpx.HTTPError as e:
            if attempt >= max_retries:
                raise ProviderError("provider_unavailable", f"{provider} is unreachable.", status=502) from e
            attempt += 1
            await asyncio.sleep(_backoff(attempt))
            continue
        if resp.status_code in RETRYABLE_STATUS and attempt < max_retries:
            attempt += 1
            await asyncio.sleep(_backoff(attempt))
            continue
        return resp


def _backoff(attempt: int) -> float:
    return min(4.0, 0.4 * (2 ** (attempt - 1))) + random.uniform(0, 0.2)


def map_status(provider: str, resp: httpx.Response) -> ProviderError:
    body = _safe_json(resp)
    msg = ""
    if isinstance(body, dict):
        err = body.get("error")
        if isinstance(err, dict):
            msg = str(err.get("message", ""))[:300]
    if resp.status_code in (401, 403):
        log.error("%s rejected credentials (%s): %s", provider, resp.status_code, msg)
        return ProviderError("provider_auth", f"{provider} rejected the server's credentials. Check the server configuration.", status=502)
    if resp.status_code == 402:
        log.error("%s billing problem (402): %s", provider, msg)
        return ProviderError("provider_billing", f"{provider} reports the project's credits are depleted or billing is not enabled. Top up / enable billing in Google AI Studio or use a key from a project with free-tier quota.", status=503)
    if resp.status_code == 429:
        ra = resp.headers.get("retry-after")
        return ProviderError("provider_quota", f"{provider} quota or rate limit exceeded. Try again later.", status=503, retry_after=int(ra) if ra and ra.isdigit() else 30)
    if resp.status_code == 400:
        return ProviderError("provider_bad_request", f"{provider} rejected the request: {msg or 'bad request'}", status=502)
    return ProviderError("provider_error", f"{provider} returned {resp.status_code}.", status=502)


def _safe_json(resp: httpx.Response):
    try:
        return resp.json()
    except ValueError:
        return None
