#!/usr/bin/env bash
# Minutes since anything a child or a board build did on the kiosk: her newest session events, or the newest write to a
# learning record (the Planner builds a board there). Run from the Sunny checkout. The server log is not used: weather
# refreshes and the waiting screen write it every few minutes with nobody there (owner, 2026-11-29 and 11-30).
set -uo pipefail
newest=$(find logs/sessions src/context -type f \( -name events.ndjson -o -path '*/homework/cycles/*' \) -print0 2>/dev/null \
  | perl -0ne 'chomp; my $t = (stat $_)[9]; $m = $t if defined $t && $t > ($m // 0); END { print $m // 0 }')  # one reader, however many files
if [[ -z "$newest" || "$newest" == "0" ]]; then echo 9999; exit 0; fi
echo $(( ($(date +%s) - newest) / 60 ))
