#!/usr/bin/env bash
# Minutes since anything a child or a board build did on the kiosk: her newest session events, or the newest write to a
# learning record (the Planner builds a board there). Run from the Sunny checkout. The server log is not used: weather
# refreshes and the waiting screen write it every few minutes with nobody there (owner, 2026-11-29 and 11-30).
set -uo pipefail
newest=$(find logs/sessions src/context -type f \( -name events.ndjson -o -path '*/homework/cycles/*' \) -print0 2>/dev/null \
  | xargs -0 perl -e 'my $m = 0; for (@ARGV) { my $t = (stat $_)[9]; $m = $t if $t > $m } print $m')
if [[ -z "$newest" || "$newest" == "0" ]]; then echo 9999; exit 0; fi
echo $(( ($(date +%s) - newest) / 60 ))
