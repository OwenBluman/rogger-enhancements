#!/bin/sh
# Release a new extension version:  scripts/release.sh 0.7.2
#   1. checks the new version is higher than manifest.json's
#   2. runs the extension and backend tests (stops on failure, nothing changed)
#   3. sets the version, builds the teammate zip and the Web Store zip
#   4. refreshes your installed live copy (~/rogger-enhancements-live) so a reload picks it up
# Commit the version bump yourself afterwards.
set -e
cd "$(dirname "$0")/.."
NEW=${1:?usage: scripts/release.sh <new version, e.g. 0.7.2>}
BACKEND_URL=${BACKEND_URL:-https://rogger-strava.vercel.app}
OLD=$(python3 -c "import json; print(json.load(open('manifest.json'))['version'])")
python3 - "$OLD" "$NEW" <<'PY'
import sys
old, new = sys.argv[1:]
key = lambda v: tuple(int(x) for x in v.split("."))
if not all(p.isdigit() for p in new.split(".")) or key(new) <= key(old):
    sys.exit(f"new version must look like 1.2.3 and be higher than {old} (got {new})")
PY

echo "== tests"
node tests/e2e/run.mjs
(cd backend && TEST_DATABASE_URL=${TEST_DATABASE_URL:-postgresql:///rogger_test} .venv/bin/pytest -q)

echo "== version $OLD -> $NEW"
python3 - "$OLD" "$NEW" <<'PY'
import sys
old, new = sys.argv[1:]
s = open("manifest.json").read()
open("manifest.json", "w").write(s.replace(f'"version": "{old}"', f'"version": "{new}"', 1))
PY

echo "== build"
BACKEND_URL=$BACKEND_URL scripts/package.sh
STORE=1 BACKEND_URL=$BACKEND_URL scripts/package.sh

LIVE="$HOME/rogger-enhancements-live/rogger-enhancements"
if [ -d "$LIVE" ]; then
  T=$(mktemp -d)
  unzip -q "dist/rogger-plus-plus-$NEW.zip" -d "$T"
  rsync -a --delete "$T/rogger-plus-plus/" "$LIVE/"
  rm -rf "$T"
  echo "refreshed $LIVE (click reload in chrome://extensions)"
fi

cat <<MSG

Released $NEW:
  teammates (zip):  dist/rogger-plus-plus-$NEW.zip
  Web Store:        dist/rogger-plus-plus-$NEW-store.zip  (Package > Upload new package > Submit for review)
Next: git commit -am "release $NEW"
MSG
