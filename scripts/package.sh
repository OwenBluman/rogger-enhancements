#!/bin/sh
# Build the extension zip, pointed at a deployed backend (config.js + host_permissions),
# without touching your working files. Never includes the private key, tests, backend or docs.
#
#   BACKEND_URL=https://<app>.vercel.app scripts/package.sh
#       -> dist/rogger-plus-plus-<version>.zip, a rogger-plus-plus/ folder to unzip and
#          "Load unpacked" (keeps the manifest "key", so the extension ID stays fixed)
#   STORE=1 BACKEND_URL=... scripts/package.sh
#       -> dist/rogger-plus-plus-<version>-store.zip for the Chrome Web Store: manifest.json
#          at the zip root and no "key" field (the store assigns its own ID)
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
files = {"manifest.json", "config.js", "vendor", m["background"]["service_worker"], *m.get("icons", {}).values()}
for cs in m["content_scripts"]:
    files.update(f for f in cs.get("js", []) + cs.get("css", []) if not f.startswith("vendor/"))
missing = sorted(f for f in files if not os.path.exists(f))
if missing:
    sys.exit("manifest references missing files: " + ", ".join(missing))
print(" ".join(sorted(files)))
PY
)
NAME=rogger-plus-plus
mkdir -p "$STAGE/$NAME"
for f in $FILES; do mkdir -p "$STAGE/$NAME/$(dirname "$f")" && cp -R "$f" "$STAGE/$NAME/$f"; done
STAGE_DIR="$STAGE/$NAME" BACKEND_URL="$BACKEND_URL" STORE="${STORE:-}" python3 - <<'PY'
import json, os
d, url = os.environ["STAGE_DIR"], os.environ["BACKEND_URL"]
with open(f"{d}/config.js", "w") as f:
    f.write(f'self.ROGGER_CONFIG = {{\n  backendUrl: "{url}",\n}};\n')
m = json.load(open(f"{d}/manifest.json"))
m["host_permissions"] = [f"{url}/*"]
if os.environ["STORE"]:
    m.pop("key", None)
json.dump(m, open(f"{d}/manifest.json", "w"), indent=2)
PY
mkdir -p dist
if [ -n "${STORE:-}" ]; then
  OUT="dist/$NAME-$VERSION-store.zip"
  rm -f "$OUT"
  (cd "$STAGE/$NAME" && zip -qr - .) > "$OUT"
else
  OUT="dist/$NAME-$VERSION.zip"
  rm -f "$OUT"
  (cd "$STAGE" && zip -qr - "$NAME") > "$OUT"
fi
rm -rf "$STAGE"
echo "built $OUT (backend: $BACKEND_URL)"
