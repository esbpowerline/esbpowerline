#!/usr/bin/env bash
# EMRD's monthly fuel-price memo, for the CMS fuel-price card.
#
# The ministry posts it near the end of the month at no fixed hour, so this
# looks every four hours. A look costs two page requests; a PDF is fetched only
# for a notice not yet confirmed. scripts/ingest-emrd-fuel.ts holds the rule: a
# memo that keeps the prices unchanged goes on the card by itself, anything
# else is held and you are told once.
#
# Writes rows to Postgres and the PDFs to state/emrd-fuel: no commit, no push,
# no deploy. It takes the shared lock because pi-ingest.sh does
# `git reset --hard` on the checkout.
set -uo pipefail
ROOT="$HOME/esb-ingest"; REPO="$ROOT/repo"; LOGS="$ROOT/logs"; NOTIFY="$ROOT/pi-notify.sh"
LOG="$LOGS/fuel-$(date +%Y%m%d).log"; FAILS="$ROOT/state/fuel.fails"
mkdir -p "$LOGS" "$ROOT/state"
exec >>"$LOG" 2>&1
notify() { [[ -x "$NOTIFY" ]] && "$NOTIFY" "$@"; }
echo "=== fuel $(date -Is) ==="

exec 9>"$ROOT/.ingest.lock"
flock -w 1800 9 || { echo "poll still running; skipping"; exit 0; }

export PATH="$HOME/.local/node/bin:$PATH" NODE_ENV=production
export ESB_PYTHON="$ROOT/venv/bin/python" ESB_EMRD_ARCHIVE="$ROOT/state/emrd-fuel"
cd "$REPO" || exit 1

out="$(timeout 600 npx tsx scripts/ingest-emrd-fuel.ts 2>&1)"; status=$?
printf '%s\n' "$out"
while IFS=$'\t' read -r tag level subject body; do
    [[ "$tag" == NOTIFY ]] && notify "$level" "$subject" "$body"
done <<<"$out"

# The ministry's site is often away for an hour. Six misses in a row is a day.
if (( status )); then
    n=$(( $(cat "$FAILS" 2>/dev/null || echo 0) + 1 )); echo "$n" >"$FAILS"
    (( n % 6 == 0 )) && notify warn "fuel notice: $n checks in a row failed" "$(tail -1 <<<"$out")"
else
    rm -f "$FAILS"
fi

find "$LOGS" -name 'fuel-*.log' -mtime +30 -delete
echo "=== fuel done $(date -Is) — exit $status ==="
