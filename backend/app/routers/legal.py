"""Public legal pages: /privacy (also /privacy.md).

The privacy document is the single source of truth in `app/legal/privacy.md` (docs/PRIVACY.md is a
symlink to it) so the text the store listing links to is exactly the one in the repository.
Served as plain HTML with no scripts, no cookies, no tracking.
"""

from __future__ import annotations

import html
from functools import lru_cache
from pathlib import Path

import markdown
from fastapi import APIRouter
from fastapi.responses import HTMLResponse, PlainTextResponse

router = APIRouter(tags=["legal"])

LEGAL_DIR = Path(__file__).resolve().parents[1] / "legal"

_PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title>
<style>
body{{max-width:860px;margin:2rem auto;padding:0 1rem;font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#1c1b22;background:#fff}}
h1,h2,h3{{line-height:1.25}} table{{border-collapse:collapse;width:100%;font-size:14px}} th,td{{border:1px solid #d9d8e0;padding:.4rem .5rem;vertical-align:top;text-align:left}}
th{{background:#f4f3f8}} code{{background:#f4f3f8;padding:.1em .3em;border-radius:4px}} a{{color:#4f46e5}}
footer{{margin-top:3rem;font-size:13px;color:#6b6a75}}
@media (prefers-color-scheme:dark){{body{{background:#121216;color:#ecebf2}} th{{background:#1f1e26}} th,td{{border-color:#33323d}} code{{background:#1f1e26}} a{{color:#a5b4fc}}}}
</style></head><body>
{body}
<footer>Tutorly · this page is served by the Tutorly backend and loads no scripts or trackers.</footer>
</body></html>"""


@lru_cache(maxsize=4)
def _render(name: str) -> tuple[str, str]:
    src = (LEGAL_DIR / f"{name}.md").read_text(encoding="utf-8")
    body = markdown.markdown(src, extensions=["tables", "fenced_code"])
    first = next((line for line in src.splitlines() if line.startswith("# ")), "# Tutorly")
    title = html.escape(first[2:].strip())
    return src, _PAGE.format(title=title, body=body)


@router.get("/privacy", response_class=HTMLResponse, include_in_schema=False)
def privacy_html() -> HTMLResponse:
    _, page = _render("privacy")
    return HTMLResponse(page, headers={"Cache-Control": "public, max-age=600"})


@router.get("/privacy.md", response_class=PlainTextResponse, include_in_schema=False)
def privacy_md() -> PlainTextResponse:
    src, _ = _render("privacy")
    return PlainTextResponse(src, media_type="text/markdown; charset=utf-8")
