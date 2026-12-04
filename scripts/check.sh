#!/usr/bin/env bash
# Syntax-checks every JS file, validates manifest.json and runs the unit tests.
set -euo pipefail
cd "$(dirname "$0")/.."

while IFS= read -r -d '' file; do
  node --check "$file"
  echo "ok  $file"
done < <(find extension scripts test \( -name '*.js' -o -name '*.mjs' \) -print0 | sort -z)

jq -e '.manifest_version == 3 and (.permissions // [] | length == 0) and (.host_permissions // [] | length == 0)' \
  extension/manifest.json >/dev/null
echo "ok  extension/manifest.json (MV3, no permissions)"

node --test test/*.test.js
