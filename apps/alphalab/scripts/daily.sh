#!/bin/bash
# Daily AlphaLab update, for launchd (scripts/uk.co.tomwm.alphalab.daily.plist),
# Tuesday to Saturday at 06:00 UK, after each US close. Pulls prices, FX,
# rates and filings, then moves every live experiment forward to the latest
# close: fills, dividends, interest and valuations. Trading stays weekly; on
# Saturday this also starts the Friday round's AI batch, which the weekly run
# (scripts/weekly.sh) collects.

set -u
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
cd "$(dirname "$0")/.." || exit 1
mkdir -p data/logs

# One run at a time: wait (up to 3 hours) for a weekly or daily run to finish.
if [ -z "${ALPHALAB_LOCKED:-}" ]; then
  export ALPHALAB_LOCKED=1
  exec /usr/bin/lockf -t 10800 data/run.lock /bin/bash "$0" "$@"
fi

exec >>data/logs/daily.log 2>&1
echo "=== $(date '+%Y-%m-%d %H:%M:%S') daily run"
npm run --silent job -- daily
echo "=== $(date '+%Y-%m-%d %H:%M:%S') done"
