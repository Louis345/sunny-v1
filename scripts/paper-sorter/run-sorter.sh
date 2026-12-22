#!/bin/zsh -l
# launchd entry point for the school-paper sorter (src/scripts/schoolPaperIntake.ts). One run files the inbox and starts homework once.
# Logs go to ~/SunnyData/paper-sorter-logs/<day>.log (30-day lifetime, src/server/storagePolicy.ts).
set -u
REPO="${SUNNY_REPO:-$HOME/Development/sunny}"
LOGDIR="$HOME/SunnyData/paper-sorter-logs"
mkdir -p "$LOGDIR"
LOG="$LOGDIR/$(date +%Y-%m-%d).log"
cd "$REPO" || { echo " 🎮 [paper-sorter] [run] [failed] reason=repo_missing repo=$REPO" >> "$LOG"; exit 1; }
npx tsx src/scripts/schoolPaperIntake.ts "$@" >> "$LOG" 2>&1
status=$?
[ $status -ne 0 ] && echo " 🎮 [paper-sorter] [run] [failed] exit=$status" >> "$LOG"
exit $status
