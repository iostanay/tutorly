#!/usr/bin/env bash
# Scans the extension build, the ZIP and the source tree for credentials. Exit 1 on findings.
set -euo pipefail
cd "$(dirname "$0")/.."
status=0
patterns='AIza[0-9A-Za-z_-]{30,}|sk_(live|test)_[0-9A-Za-z]{10,}|whsec_[0-9A-Za-z]{10,}|eyJhbGciOi[0-9A-Za-z_-]{20,}\.[0-9A-Za-z_-]{10,}|SUPABASE_SERVICE_ROLE_KEY=.{5,}|GEMINI_API_KEY=.{5,}|GOOGLE_TRANSLATE_API_KEY=.{5,}|-----BEGIN (RSA |EC )?PRIVATE KEY-----'
echo "== extension/dist =="
if [ -d extension/dist ]; then
  if grep -rEIn "$patterns" extension/dist; then status=1; else echo "clean"; fi
fi
echo "== extension zip(s) =="
for z in extension/dist/*.zip; do
  [ -f "$z" ] || continue
  tmp=$(mktemp -d); unzip -qo "$z" -d "$tmp"
  if grep -rEIn "$patterns" "$tmp"; then status=1; else echo "$z clean"; fi
  if [ -e "$tmp/.env" ] || find "$tmp" -name "*.env" | grep -q .; then echo "ENV FILE IN ZIP"; status=1; fi
  rm -rf "$tmp"
done
echo "== source tree (excluding node_modules/.venv/dist) =="
if grep -rEIn --exclude-dir=node_modules --exclude-dir=.venv --exclude-dir=dist --exclude-dir=.wxt --exclude-dir=.git --exclude=secret_scan.sh --exclude=*.lock* "$patterns" . ; then status=1; else echo "clean"; fi
echo "== .env files tracked by git? =="
if git ls-files | grep -E '(^|/)\.env$'; then echo "TRACKED .env"; status=1; else echo "none"; fi
exit $status
