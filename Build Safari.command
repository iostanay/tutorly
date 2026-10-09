#!/bin/bash
# Tutorly — build the Safari extension and wrap it in an Xcode project.
# Double-click in Finder. Needs Xcode (App Store) installed once; Command Line Tools alone are not enough.
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(pwd)"
BACKEND="${TUTORLY_BACKEND_ORIGIN:-https://tutorly-api-z7ji.onrender.com}"

echo "== Tutorly · Safari build =="
echo "Backend origin baked into the extension: $BACKEND"
echo

if ! xcode-select -p >/dev/null 2>&1 || ! xcrun --find safari-web-extension-converter >/dev/null 2>&1; then
  echo "Xcode is not installed (or not selected)."
  echo "  1. Install Xcode from the App Store (free, ~3 GB), open it once and accept the licence."
  echo "  2. Run:  sudo xcode-select -s /Applications/Xcode.app"
  echo "  3. Double-click this file again."
  read -r -p "Press Enter to close…" _; exit 1
fi

echo "-- 1/3 building extension (dist/safari-mv3)…"
cd "$ROOT/extension"
[ -d node_modules ] || npm install
TUTORLY_BACKEND_ORIGIN="$BACKEND" TUTORLY_SUPABASE_URL="${TUTORLY_SUPABASE_URL:-}" TUTORLY_SUPABASE_ANON_KEY="${TUTORLY_SUPABASE_ANON_KEY:-}" npm run build:safari
python3 -c "import json;m=json.load(open('dist/safari-mv3/manifest.json'));assert 'sidePanel' not in m['permissions'] and 'side_panel' not in m;print('   manifest OK:', m['permissions'], m['host_permissions'])"

echo "-- 2/3 converting to an Xcode project (safari/Tutorly)…"
cd "$ROOT"
rm -rf safari/Tutorly
mkdir -p safari
xcrun safari-web-extension-converter "$ROOT/extension/dist/safari-mv3" \
  --project-location "$ROOT/safari" \
  --app-name "Tutorly" \
  --bundle-identifier "app.tutorly.safari" \
  --swift --macos-only --copy-resources --no-prompt --no-open --force

# The converter names the app target "<prefix>.<AppName>" but the extension "<id>.Extension";
# Xcode refuses an embedded extension whose id is not prefixed by the app id. Align them.
PBX="$ROOT/safari/Tutorly/Tutorly.xcodeproj/project.pbxproj"
sed -i '' 's/PRODUCT_BUNDLE_IDENTIFIER = app\.tutorly\.Tutorly;/PRODUCT_BUNDLE_IDENTIFIER = app.tutorly.safari;/' "$PBX"
grep -q "PRODUCT_BUNDLE_IDENTIFIER = app.tutorly.safari;" "$PBX" && echo "   bundle ids: app.tutorly.safari / app.tutorly.safari.Extension"

# Real app icon (brand/AppIcon.appiconset) instead of the converter's placeholder.
ICONSET="$ROOT/safari/Tutorly/Tutorly/Assets.xcassets/AppIcon.appiconset"
if [ -d "$ROOT/brand/AppIcon.appiconset" ]; then
  rm -rf "$ICONSET" && cp -R "$ROOT/brand/AppIcon.appiconset" "$ICONSET" && echo "   app icon: brand/AppIcon.appiconset"
fi

echo "-- 3/3 done."
echo
echo "Next (one-time, in Xcode):"
echo "  1. open \"$ROOT/safari/Tutorly/Tutorly.xcodeproj\"   (opening it now)"
echo "  2. Project → Signing & Capabilities → Team: your Apple ID (Personal Team is fine for local use)."
echo "  3. Press ⌘R. A small 'Tutorly' app launches; click 'Quit and Open Safari Settings'."
echo "  4. Safari → Settings → Developer → tick 'Allow unsigned extensions' (re-tick after every Safari restart)."
echo "     (Safari 17+: Settings → Advanced → 'Show features for web developers' first.)"
echo "  5. Safari → Settings → Extensions → tick Tutorly → 'Always Allow on Every Website…' or allow youtube.com + the backend."
echo "  6. Open a YouTube video → toolbar Tutorly icon → the panel opens in its own window."
echo
echo "Rebuild after code changes: double-click this file again, then ⌘R in Xcode."
open "$ROOT/safari/Tutorly/Tutorly.xcodeproj" || true
read -r -p "Press Enter to close…" _
