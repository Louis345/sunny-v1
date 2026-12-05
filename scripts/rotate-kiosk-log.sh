#!/usr/bin/env bash
# Keep the kiosk's run logs (contract 70, 2026-12-03): a deploy used to overwrite ~/kiosk-run.log, losing the last run.
# Usage: rotate-kiosk-log.sh <kiosk-run.log> <archive-dir>. Moves the log to <archive-dir>/kiosk-run-<stamp>.log and
# keeps the newest KEEP (default 30). Never fails the deploy: any problem is printed and the script exits 0.
set -uo pipefail
log="${1:?usage: rotate-kiosk-log.sh <kiosk-run.log> <archive-dir>}"
dir="${2:?usage: rotate-kiosk-log.sh <kiosk-run.log> <archive-dir>}"
keep="${KEEP:-30}"
if [[ ! -f "$log" ]]; then echo " 🎮 [deploy] [kiosk-log] [none] nothing to rotate"; exit 0; fi
mkdir -p "$dir" || { echo " 🎮 [deploy] [kiosk-log] [failed] reason=mkdir"; exit 0; }
target="$dir/kiosk-run-$(date +%Y%m%d-%H%M%S).log"
[[ -e "$target" ]] && target="${target%.log}-$$.log"
if ! mv "$log" "$target"; then echo " 🎮 [deploy] [kiosk-log] [failed] reason=move"; exit 0; fi
removed=0
while IFS= read -r old; do
  [[ -n "$old" ]] || continue
  rm -f "$old" && removed=$((removed + 1))
done < <(ls -1 "$dir"/kiosk-run-*.log 2>/dev/null | sort -r | tail -n "+$((keep + 1))")
echo " 🎮 [deploy] [kiosk-log] [rotated] to=$target removed=$removed keep=$keep"
