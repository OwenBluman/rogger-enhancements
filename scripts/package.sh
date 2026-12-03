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
# Everything the manifest loads (plus config.js, which background.js imports, and
# vendor/ for the dictionaries); fails if any of it is missing.
FILES=$(python3 - <<'PY'
import json, os, sys
m = json.load(open("manifest.json"))
files = {"manifest.json", "config.js", "vendor", m["background"]["service_worker"]}
for cs in m["content_scripts"]:
    files.update(f for f in cs.get("js", []) + cs.get("css", []) if not f.startswith("vendor/"))
missing = sorted(f for f in files if not os.path.exists(f))
if missing:
    sys.exit("manifest references missing files: " + ", ".join(missing))
print(" ".join(sorted(files)))
PY
)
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
