#!/usr/bin/env bash
# Uploads dist/browser-2-agent-<version>.zip to the Chrome Web Store and
# submits it for review, through the Chrome Web Store API. The dashboard
# cannot be scripted (Chrome blocks extensions on Web Store pages), so this
# is the only way to release without clicking.
#
#   scripts/publish.sh           package, upload, submit
#   scripts/publish.sh --upload  upload only, leave the draft unsubmitted
#   scripts/publish.sh --status  show the store item's state
#
# One-time setup, kept outside the repo in ~/.config/browser-2-agent
# (override with B2A_CONFIG):
#   oauth-client.json  a Desktop OAuth client from the Google Cloud project
#                      browser-2-agent, which has the Chrome Web Store API on
#   gcloud/            a gcloud config dir of its own, holding the Web Store
#                      refresh token; the first run opens a browser sign-in.
# Google blocks gcloud's built-in client for the Web Store scope, hence the
# own client. A separate CLOUDSDK_CONFIG keeps this token away from your
# normal gcloud and application default credentials.
set -euo pipefail
cd "$(dirname "$0")/.."

ITEM_ID="${B2A_ITEM_ID:-kjdbfiikhillaafopiklhjhjcioejedh}"
CONF="${B2A_CONFIG:-$HOME/.config/browser-2-agent}"
API="https://www.googleapis.com/chromewebstore/v1.1/items/$ITEM_ID"
UPLOAD_API="https://www.googleapis.com/upload/chromewebstore/v1.1/items/$ITEM_ID"
SCOPES="https://www.googleapis.com/auth/chromewebstore,https://www.googleapis.com/auth/cloud-platform"
export CLOUDSDK_CONFIG="$CONF/gcloud"

action="${1:-publish}"
case "$action" in
  publish|--publish) action=publish ;;
  --upload) action=upload ;;
  --status) action=status ;;
  *) echo "usage: $0 [--upload|--status]" >&2; exit 2 ;;
esac

[ -f "$CONF/oauth-client.json" ] || { echo "missing $CONF/oauth-client.json (see the comment at the top of $0)" >&2; exit 1; }
mkdir -p "$CLOUDSDK_CONFIG"
chmod 700 "$CONF" "$CLOUDSDK_CONFIG"

if ! gcloud auth application-default print-access-token >/dev/null 2>&1; then
  echo "Signing in to the Chrome Web Store (a browser window opens)..."
  gcloud auth application-default login --client-id-file="$CONF/oauth-client.json" --scopes="$SCOPES" >/dev/null
fi
token="$(gcloud auth application-default print-access-token)"

# Prints the response body either way, and fails on an HTTP error, so the
# store's reason (it is usually specific) reaches the terminal.
api() {
  local body status
  body="$(curl -sS -w '\n%{http_code}' -H "Authorization: Bearer $token" -H "x-goog-api-version: 2" "$@")"
  status="${body##*$'\n'}"
  body="${body%$'\n'*}"
  if [ "$status" -ge 400 ]; then
    jq -r '.error.message // .' <<<"$body" >&2 2>/dev/null || echo "$body" >&2
    return 1
  fi
  echo "$body"
}

if [ "$action" = status ]; then
  api "$API?projection=DRAFT" | jq '{id, uploadState, crxVersion, itemError}'
  exit 0
fi

version="$(jq -r .version extension/manifest.json)"
zip="dist/browser-2-agent-$version.zip"
# Always rebuild: a zip left over from an earlier run of the same version
# would ship stale code.
scripts/package.sh
echo "Uploading $zip (version $version) to item $ITEM_ID..."
reply="$(api -X PUT -T "$zip" "$UPLOAD_API")"
state="$(jq -r .uploadState <<<"$reply")"
for _ in 1 2 3 4 5 6 7 8 9 10; do
  [ "$state" = IN_PROGRESS ] || break
  sleep 3
  reply="$(api "$API?projection=DRAFT")"
  state="$(jq -r .uploadState <<<"$reply")"
done
if [ "$state" != SUCCESS ]; then
  echo "Upload failed:" >&2
  jq . <<<"$reply" >&2
  exit 1
fi
echo "Uploaded: draft is now version $(api "$API?projection=DRAFT" | jq -r '.crxVersion // "?"')."
[ "$action" = upload ] && exit 0

echo "Submitting for review..."
reply="$(api -X POST -H "Content-Length: 0" "$API/publish")"
jq '{status, statusDetail}' <<<"$reply"
jq -e '.status | index("OK") or index("ITEM_PENDING_REVIEW")' <<<"$reply" >/dev/null || {
  echo "Not submitted. If the store asks for privacy information, fill in the dashboard's Privacy practices tab from docs/store-listing.md and run this again." >&2
  exit 1
}
