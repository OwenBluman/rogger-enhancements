#!/bin/sh
# Build the shareable extension zip:  BACKEND_URL=https://<app>.vercel.app scripts/package.sh
# Points the packaged copy at BACKEND_URL (config.js + host_permissions) without
# touching your working files. Never includes key.pem, tests, backend or docs.
set -e
cd "$(dirname "$0")/.."
: "${BACKEND_URL:?set BACKEND_URL, e.g. BACKEND_URL=https://my-app.vercel.app}"
BACKEND_URL=${BACKEND_URL%/}
VERSION=$(python3 -c "import json; print(json.load(open('manifest.json'))['version'])")
STAGE=$(mktemp -d)
FILES="manifest.json background.js bridge.js config.js content.js spell-engine.js format.js elevation-chart.js run-panel.js strava-ui.js strava-ui.css vendor"
mkdir -p "$STAGE/rogger-enhancements"
cp -R $FILES "$STAGE/rogger-enhancements/"
STAGE_DIR="$STAGE/rogger-enhancements" BACKEND_URL="$BACKEND_URL" python3 - <<'PY'
import json, os
d, url = os.environ["STAGE_DIR"], os.environ["BACKEND_URL"]
with open(f"{d}/config.js", "w") as f:
    f.write(f'self.ROGGER_CONFIG = {{\n  backendUrl: "{url}",\n}};\n')
m = json.load(open(f"{d}/manifest.json"))
m["host_permissions"] = [f"{url}/*"]
json.dump(m, open(f"{d}/manifest.json", "w"), indent=2)
PY
mkdir -p dist
OUT="dist/rogger-enhancements-$VERSION.zip"
rm -f "$OUT"
(cd "$STAGE" && zip -qr - rogger-enhancements) > "$OUT"
rm -rf "$STAGE"
echo "built $OUT (backend: $BACKEND_URL)"
