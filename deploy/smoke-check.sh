#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${1:-https://your-domain.example}"
BASE_URL="${BASE_URL%/}"

echo "[smoke-check] Checking $BASE_URL..."

HEALTH_JSON="$(curl -fsS --max-time 10 "$BASE_URL/api/health")"
echo "$HEALTH_JSON" | grep -q '"status":"ok"' || {
  echo "FAIL: /api/health did not return status ok: $HEALTH_JSON" >&2
  exit 1
}

HOME_HTML="$(curl -fsS --max-time 10 "$BASE_URL/")"
echo "$HOME_HTML" | grep -qi '<title>' || {
  echo "FAIL: / missing <title>" >&2
  exit 1
}

for STATIC in robots.txt sitemap.xml llms.txt; do
  CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$BASE_URL/$STATIC")"
  [[ "$CODE" == "200" ]] || {
    echo "FAIL: /$STATIC returned HTTP $CODE" >&2
    exit 1
  }
done

SESSION_CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$BASE_URL/api/session")"
[[ "$SESSION_CODE" == "401" ]] || {
  echo "FAIL: unauthenticated /api/session returned HTTP $SESSION_CODE (expected 401)" >&2
  exit 1
}

echo "[smoke-check] ALL CHECKS PASSED for $BASE_URL."
