#!/bin/zsh -l
# launchd entry point for the school-paper sorter (src/scripts/schoolPaperIntake.ts). One run files the inbox and starts homework once.
# Logs go to ~/SunnyData/paper-sorter-logs/<day>.log (30-day lifetime, src/server/storagePolicy.ts).
set -u
# launchd starts with a bare PATH; Homebrew holds node and npx on the kiosk.
export PATH="${SUNNY_TOOLS:-/opt/homebrew/bin:/usr/local/bin}:$PATH"
REPO="${SUNNY_REPO:-$HOME/Development/sunny}"
LOGDIR="$HOME/SunnyData/paper-sorter-logs"
mkdir -p "$LOGDIR"
LOG="$LOGDIR/$(date +%Y-%m-%d).log"
cd "$REPO" || { echo " 🎮 [paper-sorter] [run] [failed] reason=repo_missing repo=$REPO" >> "$LOG"; exit 1; }
npx tsx src/scripts/schoolPaperIntake.ts "$@" >> "$LOG" 2>&1
code=$?
[ $code -ne 0 ] && echo " 🎮 [paper-sorter] [run] [failed] exit=$code" >> "$LOG"
exit $code
