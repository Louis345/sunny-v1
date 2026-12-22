#!/bin/zsh
# Installs the school-paper sorter's launchd job on Saori. Run only after the owner approves the deploy.
# Usage: scripts/paper-sorter/install-saori.sh [host]   (default jtaylor@Saori.local)
set -euo pipefail
HOST="${1:-jtaylor@Saori.local}"
HERE="${0:A:h}"
ssh "$HOST" 'mkdir -p ~/SunnyData/paper-sorter-logs ~/SunnyData/paper-questions ~/Library/LaunchAgents'
ssh "$HOST" "sed \"s|HOME_DIR|\$HOME|g\" > ~/Library/LaunchAgents/com.sunny.paper-sorter.plist" < "$HERE/com.sunny.paper-sorter.plist"
ssh "$HOST" 'plutil -lint ~/Library/LaunchAgents/com.sunny.paper-sorter.plist && launchctl bootout gui/$(id -u)/com.sunny.paper-sorter 2>/dev/null; launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.sunny.paper-sorter.plist'
echo " 🎮 [paper-sorter] [install] [ok] host=$HOST"
