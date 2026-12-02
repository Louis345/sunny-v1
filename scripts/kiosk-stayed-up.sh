#!/usr/bin/env bash
# Is Sunny still up after it opened? (2026-12-02: a deploy said "done" while Sunny quit seconds later.)
# Usage: kiosk-stayed-up.sh <kiosk-run.log>. Fails if a shutdown follows the last "kiosk-visible" line, or nothing
# listens on Sunny's port. KIOSK_PORT_CHECK overrides the port check (tests).
set -uo pipefail
log="${1:?usage: kiosk-stayed-up.sh <kiosk-run.log>}"
port_check="${KIOSK_PORT_CHECK:-lsof -nP -iTCP:3001 -sTCP:LISTEN}"
last=$(grep -an 'kiosk-visible\] \[confirmed\]' "$log" | tail -1 | cut -d: -f1)
if [[ -z "$last" ]]; then echo " 🎮 [kiosk] [stayed-up] [failed] reason=never-opened"; exit 1; fi
if tail -n "+$last" "$log" | grep -aq '\[kiosk\] \[shutdown\]'; then
  echo " 🎮 [kiosk] [stayed-up] [failed] reason=shut-down-after-opening"
  tail -n "+$last" "$log" | grep -a 'window-closed\|browser-exit\|shutdown' | cut -c1-160
  exit 1
fi
if ! eval "$port_check" >/dev/null 2>&1; then echo " 🎮 [kiosk] [stayed-up] [failed] reason=not-listening"; exit 1; fi
echo " 🎮 [kiosk] [stayed-up] [ok]"
