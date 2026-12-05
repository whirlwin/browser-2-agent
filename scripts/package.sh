#!/usr/bin/env bash
# Builds dist/browser-2-agent-<version>.zip for the Chrome Web Store from
# extension/. The store rejects a manifest with a "key" field, so it is
# removed from the packaged copy. The store then gives a new item its own id,
# unless the first upload also carries the matching private key as key.pem at
# the zip root; this script never adds it.
set -euo pipefail
cd "$(dirname "$0")/.."

command -v jq >/dev/null || { echo "package.sh needs jq" >&2; exit 1; }
command -v zip >/dev/null || { echo "package.sh needs zip" >&2; exit 1; }

version=$(jq -r .version extension/manifest.json)
out="$PWD/dist/browser-2-agent-$version.zip"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT

cp -R extension/. "$stage/"
jq 'del(.key)' extension/manifest.json > "$stage/manifest.json"
find "$stage" -name '.DS_Store' -delete

mkdir -p dist
rm -f "$out"
(cd "$stage" && zip -qrX "$out" .)
echo "wrote ${out#"$PWD"/}"
