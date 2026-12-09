#!/usr/bin/env bash
# Stop and remove the repogy launchd LaunchAgent (see install.sh).

set -euo pipefail
LABEL="local.repogy.server"
LEGACY_LABEL="local.pr-helper-git.server"
PLIST="$HOME/Library/LaunchAgents/${LABEL}.plist"

launchctl bootout "gui/$(id -u)/${LABEL}" 2>/dev/null || true
launchctl bootout "gui/$(id -u)/${LEGACY_LABEL}" 2>/dev/null || true
rm -f "$PLIST" "$HOME/Library/LaunchAgents/${LEGACY_LABEL}.plist"
echo "removed: ${LABEL} (logs kept in ~/Library/Logs/repogy/)"
