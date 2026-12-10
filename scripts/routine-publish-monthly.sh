#!/usr/bin/env bash
# Publish one month's feed JSON and podcast script to feed/months/ and push to main. Run by the monthly routine.
# Usage: scripts/routine-publish-monthly.sh /path/monthly.json /path/script.txt [--month YYYY-MM]
# Env:   FEED_BRANCH (default main), NO_PUSH=1 to commit locally only, MONTHLY_RESULT_FILE (default /tmp/tldr-monthly-result),
#        REPO_DIR (default: this repo; tests), TODAY=YYYY-MM-DD (passed as --today; tests and dry runs).
# Exit:  0 published, unchanged, or not the last day of the month; 1 checks failed, no feed days, or push failed.
# Result marker, one word in $MONTHLY_RESULT_FILE: published | unchanged | notmonthend | nofeed | failed.
set -euo pipefail
JSON="$(realpath "${1:?usage: routine-publish-monthly.sh monthly.json script.txt [--month YYYY-MM]}")"
SCRIPT="$(realpath "${2:?usage: routine-publish-monthly.sh monthly.json script.txt [--month YYYY-MM]}")"
shift 2
cd "${REPO_DIR:-$(dirname "$0")/..}"
BRANCH="${FEED_BRANCH:-main}"
RESULT_FILE="${MONTHLY_RESULT_FILE:-/tmp/tldr-monthly-result}"
result() { echo "$1" > "$RESULT_FILE" 2>/dev/null || true; }
result failed
ARGS=("$@")
[ -z "${TODAY:-}" ] || ARGS+=(--today "$TODAY")
YM=$(node -p "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).date.slice(0,7)" "$JSON")

publish_once() {
  git fetch -q origin "$BRANCH"
  git checkout -q -B "$BRANCH" "origin/$BRANCH"        # always start from the latest remote state
  local prc=0
  node scripts/publish-monthly.js "$JSON" "$SCRIPT" ${ARGS[@]+"${ARGS[@]}"} || prc=$?   # guard + validate + write
  [ "$prc" != 4 ] || return 4
  [ "$prc" != 5 ] || return 5
  [ "$prc" != 2 ] || return 2
  [ "$prc" = 0 ] || return 1
  git add feed/months || return 1
  if git diff --cached --quiet; then return 2; fi
  git -c user.name="TLDR Feed Bot" -c user.email="noreply@anthropic.com" commit -q -m "feed: monthly $YM" || return 1
}

for attempt in 1 2 3 4; do
  rc=0; publish_once || rc=$?
  if [ "$rc" = 2 ]; then echo "monthly feed unchanged for $YM"; result unchanged; exit 0; fi
  if [ "$rc" = 4 ]; then echo "not the last day of the month: nothing to do"; result notmonthend; exit 0; fi
  if [ "$rc" = 5 ]; then echo "no feed days for the month" >&2; result nofeed; exit 1; fi
  if [ "$rc" != 0 ]; then echo "CHECKS FAILED: nothing pushed" >&2; result failed; exit 1; fi
  if [ "${NO_PUSH:-}" = 1 ]; then echo "NO_PUSH set: committed locally, not pushed"; result published; exit 0; fi
  if git push -q origin "HEAD:$BRANCH"; then echo "pushed monthly feed: $YM"; result published; exit 0; fi
  echo "push attempt $attempt failed, retrying" >&2
  sleep $((2 ** attempt))
done
echo "PUSH FAIL after 4 attempts" >&2
result failed
exit 1
