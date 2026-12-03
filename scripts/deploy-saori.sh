#!/usr/bin/env bash
# One-command deploy to the Saori kiosk. Run from a dev Mac:  scripts/deploy-saori.sh <commit-sha>
# Steps (the recipe used for every deploy since 2026-11-09):
#   1. Saori is reachable and idle (no session or board-build write in the last 10 minutes; never restart during a session).
#   2. Back up ~/SunnyData/*.db and the girls' context into ~/SunnyData/backups/<timestamp>.
#   3. Fast-forward Saori's checkout to <sha> (never a merge commit, never a reset).
#   4. Build. A failed build stops here and the running kiosk is left untouched.
#   5. Keep the last run's ~/kiosk-run.log (timestamped in ~/kiosk-run-logs, newest 30), restart the kiosk
#      (sunny:run --subject homework; never --homework-domain) and wait for its startup checks.
set -euo pipefail

SHA="${1:-}"
HOST="${SAORI_HOST:-jtaylor@Saori.local}"
IDLE_MINUTES="${IDLE_MINUTES:-10}"
if [[ -z "$SHA" ]]; then echo "usage: scripts/deploy-saori.sh <commit-sha>" >&2; exit 2; fi
if ! git cat-file -e "$SHA^{commit}" 2>/dev/null; then echo " 🎮 [deploy] [commit] [unknown] $SHA is not in this checkout" >&2; exit 2; fi
if ! git branch -r --contains "$SHA" | grep -q .; then echo " 🎮 [deploy] [commit] [not-pushed] push $SHA first; Saori fetches from GitHub" >&2; exit 2; fi

say() { echo " 🎮 [deploy] $*"; }
remote() { ssh -o ConnectTimeout=8 -o BatchMode=yes "$HOST" "export PATH=/opt/homebrew/bin:\$PATH; cd ~/Development/sunny; $1"; }

say "[reach] [checking] $HOST"
if ! remote 'true' 2>/dev/null; then
  say "[reach] [failed] Saori did not answer: asleep, taken, or its VPN is on. Nothing changed."
  exit 1
fi

# Idle is her session or a board build, never the server log (weather and the waiting screen write it with nobody there).
idle=$(ssh -o ConnectTimeout=8 -o BatchMode=yes "$HOST" "export PATH=/opt/homebrew/bin:\$PATH; cd ~/Development/sunny && bash -s" < "$(dirname "$0")/saori-idle-minutes.sh")
if (( idle < IDLE_MINUTES )) && [[ "${FORCE_BUSY:-}" != "1" ]]; then
  say "[idle] [busy] a session or board build wrote ${idle} min ago; a child may be playing. Nothing changed."
  exit 1
fi
say "[idle] [ok] last session or board-build write ${idle} min ago"

# Standing rule (owner, 2026-11-18: "fix the backups issue permanently"): keep the newest 5 deploy backups and
# delete older ones before every deploy. Only timestamped deploy backups; a backup taken before a record change
# (rescore-*, ila-current-*, pre-*) is never touched.
pruned=$(remote "cd ~/SunnyData/backups 2>/dev/null && old=\$(ls -d 20[0-9][0-9][01][0-9][0-3][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9] 2>/dev/null | sort -r | tail -n +6); [ -n \"\$old\" ] && printf \"%s\\n\" \"\$old\" | xargs rm -rf && printf \"%s \" \$old; true")
if [[ -n "$pruned" ]]; then say "[backup] [pruned] kept=5 removed=$(echo $pruned | wc -w | tr -d ' ') $(echo $pruned)"; fi

# Saori's disk filled on 2026-11-18 and Sunny crashed mid-session (BUGS.md S18): never deploy onto a nearly full disk.
free_gb=$(remote "df -g ~ | awk 'NR==2 {print \$4}'")
min_gb=${MIN_FREE_GB:-10}
if (( ${free_gb:-0} < min_gb )); then
  say "[disk] [low] Saori has ${free_gb} GB free (need ${min_gb}). Nothing changed."
  exit 1
fi
say "[disk] [ok] ${free_gb} GB free"

# The backup is the girls' record, not rebuildable debug: request dumps, screenshot checks and set-aside builds stay
# out (they were 770 MB of each 1 GB backup).
ts=$(date +%Y%m%d-%H%M%S)
remote "mkdir -p ~/SunnyData/backups/$ts && cp ~/SunnyData/*.db* ~/SunnyData/backups/$ts/ 2>/dev/null; tar czf ~/SunnyData/backups/$ts/context.tgz --exclude='*/provider-diagnostics' --exclude='*/canvas-verification' --exclude='*/superseded' src/context/ila src/context/reina && echo ok" | grep -q ok
size=$(remote "du -sh ~/SunnyData/backups/$ts | cut -f1")
say "[backup] [saved] ~/SunnyData/backups/$ts size=$size"

# The deploy list (owner, 2026-11-25): say exactly which changes go out, and keep docs/DEPLOYS.md in step with it.
running=$(remote "git rev-parse HEAD")
say "[list] [on-saori] $(git log --oneline -1 "$running" 2>/dev/null || echo "$running")"
git log --reverse --format='%h %s' "$running..$SHA" | sed 's/^/ 🎮 [deploy] [list] [going-out] /'

remote "git fetch -q && git merge -q --ff-only $SHA && git log --oneline -1" | sed 's/^/ 🎮 [deploy] [checkout] /'

if ! remote "npm run build > ~/deploy-build.log 2>&1"; then
  say "[build] [failed] see ~/deploy-build.log on Saori; the running kiosk was not restarted"
  remote "tail -20 ~/deploy-build.log"
  exit 1
fi
say "[build] [passed]"

# Contract 70: the last run's log is kept (timestamped, newest 30) instead of being overwritten by the restart.
ssh -o ConnectTimeout=8 -o BatchMode=yes "$HOST" "bash -s ~/kiosk-run.log ~/kiosk-run-logs" < "$(dirname "$0")/rotate-kiosk-log.sh" || say "[kiosk-log] [rotate-failed] continuing"
remote "pkill -f sunnyRun; pkill -f launch-kiosk; pkill -f 'server.ts --serve-static'; pkill -f kiosk-browser-profile; sleep 3; SUNNY_KIOSK_DEBUG_PORT=9222 nohup npm run sunny:run -- --subject homework > ~/kiosk-run.log 2>&1 < /dev/null & echo started" >/dev/null
say "[kiosk] [restarting]"

for _ in $(seq 1 40); do
  if remote "grep -aq 'kiosk-visible\] \[confirmed\]' ~/kiosk-run.log" 2>/dev/null; then
    remote "grep -a 'startup-check\|kiosk-visible' ~/kiosk-run.log | cut -c1-200"
    if remote "grep -aq 'startup-check.*\(failed\|refused\)' ~/kiosk-run.log"; then
      say "[kiosk] [up-with-warnings] read the startup-check lines above"
      exit 1
    fi
    # 2026-12-02: "done" only when Sunny is still up ~30 s after opening (it once quit seconds after this line).
    sleep 30
    if ! ssh -o ConnectTimeout=8 -o BatchMode=yes "$HOST" "bash -s ~/kiosk-run.log" < "$(dirname "$0")/kiosk-stayed-up.sh"; then
      say "[kiosk] [did-not-stay-up] Sunny quit or is not listening 30 s after opening; see ~/kiosk-run.log on Saori"
      exit 1
    fi
    say "[done] Saori runs $(git log --oneline -1 "$SHA")"
    exit 0
  fi
  sleep 5
done
say "[kiosk] [not-confirmed] no kiosk-visible line after 200 s; see ~/kiosk-run.log on Saori"
remote "tail -20 ~/kiosk-run.log | cut -c1-200"
exit 1
