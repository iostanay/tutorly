"""Authentication.

Two principal kinds:
  * user  — a Supabase JWT, verified against the project's JWKS
            (https://<project>.supabase.co/auth/v1/.well-known/jwks.json, ES256/RS256) or,
            for local development only, the legacy HS256 shared secret.
  * guest — a short-lived token minted and signed by this backend (HS256 with
            GUEST_TOKEN_SECRET). Guests get a tight quota and no persistent storage.

Identity is always derived from the token. Nothing in a request body can change the owner.
"""

from __future__ import annotations

import logging
import threading
import time
import uuid
from dataclasses import dataclass

import httpx
import jwt
from fastapi import Depends, HTTPException, Request
from jwt import PyJWK, PyJWKClient

from .config import Settings, get_settings

log = logging.getLogger("tutorly.auth")


@dataclass(frozen=True)
class Principal:
    kind: str  # 'user' | 'guest'
    id: str
    email: str | None = None

    @property
    def subject(self) -> str:
        return f"{self.kind}:{self.id}"

    @property
    def is_user(self) -> bool:
        return self.kind == "user"


class _JwksCache:
    """Thread-safe JWKS client cache keyed by URL; PyJWKClient already caches keys internally."""

    def __init__(self) -> None:
        self._clients: dict[str, PyJWKClient] = {}
        self._lock = threading.Lock()

    def get(self, url: str, lifespan: int) -> PyJWKClient:
        with self._lock:
            c = self._clients.get(url)
            if c is None:
                c = PyJWKClient(url, cache_keys=True, lifespan=lifespan, timeout=10)
                self._clients[url] = c
            return c


_jwks = _JwksCache()


def _unauthorized(msg: str) -> HTTPException:
    return HTTPException(status_code=401, detail={"code": "unauthorized", "message": msg}, headers={"WWW-Authenticate": "Bearer"})


def verify_supabase_jwt(token: str, settings: Settings) -> Principal:
    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError as e:
        raise _unauthorized("Malformed token") from e
    alg = header.get("alg")
    options = {"require": ["exp", "sub"]}
    audience = "authenticated"
    try:
        if alg in ("ES256", "RS256") and settings.supabase_url:
            url = settings.supabase_url.rstrip("/") + "/auth/v1/.well-known/jwks.json"
            client = _jwks.get(url, settings.supabase_jwks_cache_seconds)
            try:
                signing_key: PyJWK = client.get_signing_key_from_jwt(token)
            except (jwt.PyJWKClientError, httpx.HTTPError) as e:
                log.warning("JWKS fetch failed: %s", e)
                raise _unauthorized("Could not verify token signature") from e
            claims = jwt.decode(token, signing_key.key, algorithms=[alg], audience=audience, options=options)
        elif alg == "HS256" and settings.supabase_jwt_secret:
            claims = jwt.decode(token, settings.supabase_jwt_secret, algorithms=["HS256"], audience=audience, options=options)
        else:
            raise _unauthorized("Unsupported token algorithm or auth not configured")
    except jwt.ExpiredSignatureError as e:
        raise HTTPException(status_code=401, detail={"code": "token_expired", "message": "Session expired. Please sign in again."}, headers={"WWW-Authenticate": "Bearer"}) from e
    except jwt.PyJWTError as e:
        raise _unauthorized("Invalid token") from e
    sub = str(claims.get("sub", ""))
    if not sub:
        raise _unauthorized("Token has no subject")
    return Principal(kind="user", id=sub, email=claims.get("email"))


GUEST_ISSUER = "tutorly-guest"


def mint_guest_token(settings: Settings, renew: str | None = None) -> tuple[str, int]:
    """Mint a guest token. With `renew` (a previous guest token, possibly expired but correctly
    signed) the SAME guest id is kept, so prepaid credits survive the 7-day token rotation."""
    now = int(time.time())
    exp = now + settings.guest_token_ttl_seconds
    sub = f"g_{uuid.uuid4().hex}"
    if renew:
        try:
            old = jwt.decode(renew, settings.guest_token_secret, algorithms=["HS256"], issuer=GUEST_ISSUER, options={"require": ["sub", "iss"], "verify_exp": False})
            if old.get("kind") == "guest" and str(old.get("sub", "")).startswith("g_"):
                sub = str(old["sub"])
        except jwt.PyJWTError:
            pass  # unknown/forged token → fresh identity
    claims = {"iss": GUEST_ISSUER, "sub": sub, "iat": now, "exp": exp, "kind": "guest"}
    return jwt.encode(claims, settings.guest_token_secret, algorithm="HS256"), exp * 1000


def verify_guest_token(token: str, settings: Settings) -> Principal | None:
    try:
        claims = jwt.decode(token, settings.guest_token_secret, algorithms=["HS256"], issuer=GUEST_ISSUER, options={"require": ["exp", "sub", "iss"]})
    except jwt.PyJWTError:
        return None
    if claims.get("kind") != "guest":
        return None
    return Principal(kind="guest", id=str(claims["sub"]))


def _bearer(request: Request) -> str | None:
    auth = request.headers.get("authorization", "")
    if not auth.lower().startswith("bearer "):
        return None
    return auth[7:].strip() or None


def get_principal(request: Request, settings: Settings = Depends(get_settings)) -> Principal:
    """Any authenticated principal (user or guest)."""
    token = _bearer(request)
    if not token:
        raise _unauthorized("Missing bearer token")
    guest = verify_guest_token(token, settings)
    if guest:
        return guest
    if not settings.auth_configured:
        raise _unauthorized("Account sign-in is not configured on this server")
    return verify_supabase_jwt(token, settings)


def get_user(principal: Principal = Depends(get_principal)) -> Principal:
    """A signed-in user only (notes, attempts, account)."""
    if not principal.is_user:
        raise HTTPException(status_code=403, detail={"code": "sign_in_required", "message": "Sign in to use this feature."})
    return principal
