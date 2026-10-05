#!/bin/bash
# Starts the Tutorly backend on your Mac (double-click in Finder). Fixture mode needs no API keys.
cd "$(dirname "$0")/backend" || exit 1
PY=""
for c in python3.13 python3.12 python3.11 /opt/homebrew/bin/python3 /usr/local/bin/python3 python3; do
  if command -v "$c" >/dev/null 2>&1 && "$c" -c 'import sys; sys.exit(0 if sys.version_info >= (3,11) else 1)' 2>/dev/null; then PY="$c"; break; fi
done
if [ -z "$PY" ]; then
  echo "Tutorly needs Python 3.11 or newer. Install it with:  brew install python@3.12"
  echo "(or download from https://www.python.org/downloads/macos/), then run this again."
  read -r -p "Press Enter to close."; exit 1
fi
echo "Using $($PY --version) at $(command -v "$PY")"
if [ ! -f .venv/.ok ] || [ pyproject.toml -nt .venv/.ok ]; then
  rm -rf .venv
  "$PY" -m venv .venv || exit 1
  .venv/bin/python -m pip install --quiet --upgrade pip
  .venv/bin/python -m pip install --quiet -e . || { echo "Install failed."; read -r -p "Press Enter to close."; exit 1; }
  touch .venv/.ok
fi
[ -f .env ] || cp .env.example .env
old=$(lsof -ti tcp:8000 2>/dev/null); if [ -n "$old" ]; then echo "Stopping previous backend ($old)"; kill $old 2>/dev/null; sleep 1; fi
echo "Backend starting at http://localhost:8000  (leave this window open; Ctrl+C to stop)"
exec .venv/bin/python -m uvicorn app.main:app --port 8000
