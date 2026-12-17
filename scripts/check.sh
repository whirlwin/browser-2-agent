#!/usr/bin/env bash
# Syntax-checks every JS file, validates manifest.json and runs the unit tests.
set -euo pipefail
cd "$(dirname "$0")/.."

while IFS= read -r -d '' file; do
  node --check "$file"
  echo "ok  $file"
done < <(find extension scripts test \( -name '*.js' -o -name '*.mjs' \) -print0 | sort -z)

# storage, scripting and activeTab (none shows an install warning) are the
# only permissions; site access is optional and asked for per site, only for
# https.
jq -e '.manifest_version == 3
  and ((.permissions // []) | sort) == ["activeTab", "scripting", "storage"]
  and ((.host_permissions // []) | length == 0)
  and .optional_host_permissions == ["https://*/*"]' \
  extension/manifest.json >/dev/null
echo "ok  extension/manifest.json (MV3, permissions storage, scripting and activeTab, optional https host access only)"

node --test test/*.test.js
