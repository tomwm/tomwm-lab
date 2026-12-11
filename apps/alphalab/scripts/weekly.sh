#!/bin/bash
# Weekly AlphaLab run, for launchd (scripts/uk.co.tomwm.alphalab.weekly.plist).
# Pulls the week's data, then advances each experiment through Friday's round,
# waiting for the AI batch (it usually takes minutes; we give up after ~3 hours
# and the next run picks the round up where it stopped).
#
# Usage: scripts/weekly.sh [experiment-id ...]
# Live experiments are always included; dry runs only when named.

set -u
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
cd "$(dirname "$0")/.." || exit 1
mkdir -p data/logs

# One run at a time: wait (up to 3 hours) for a daily or weekly run to finish.
if [ -z "${ALPHALAB_LOCKED:-}" ]; then
  export ALPHALAB_LOCKED=1
  exec /usr/bin/lockf -t 10800 data/run.lock /bin/bash "$0" "$@"
fi
exec >>data/logs/weekly.log 2>&1

echo "=== $(date '+%Y-%m-%d %H:%M:%S') weekly run"

npm run --silent job -- daily || echo "daily ingest failed; advancing on the data we have"

live=$(sqlite3 data/alphalab.db "select id from experiments where kind = 'live'" 2>/dev/null)
exps=$(printf '%s\n' "$@" $live | awk 'NF && !seen[$0]++')

for exp in $exps; do
  for i in $(seq 1 90); do
    out=$(npm run --silent job -- advance --experiment="$exp" 2>&1)
    echo "$out" | tail -8
    echo "$out" | grep -q "paused at" || break
    sleep 120
  done
done

echo "=== $(date '+%Y-%m-%d %H:%M:%S') done"
