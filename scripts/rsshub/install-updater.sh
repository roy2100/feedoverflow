#!/usr/bin/env bash
set -euo pipefail

# Install and load the daily launchd job `com.feedoverflow.rsshub-update`
# that runs scripts/rsshub/update.sh once a day (default 04:00 local time).
#
# Usage:
#   scripts/rsshub/install-updater.sh
#   HOUR=5 MINUTE=30 scripts/rsshub/install-updater.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../lib.sh
source "$SCRIPT_DIR/../lib.sh"

UPDATER_LABEL="com.feedoverflow.rsshub-update"
UPDATER_PLIST="$HOME/Library/LaunchAgents/$UPDATER_LABEL.plist"
UPDATER_SCRIPT="$SCRIPT_DIR/update.sh"
LOG_FILE="$DEPLOY_ROOT/logs/rsshub-update.log"
HOUR="${HOUR:-4}"
MINUTE="${MINUTE:-0}"

mkdir -p "$(dirname "$UPDATER_PLIST")" "$(dirname "$LOG_FILE")"
chmod +x "$UPDATER_SCRIPT"

echo "==> write launchd plist → $UPDATER_PLIST (daily at $(printf '%02d:%02d' "$HOUR" "$MINUTE"))"
cat > "$UPDATER_PLIST" <<PLISTEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>$UPDATER_LABEL</string>
	<key>ProgramArguments</key>
	<array>
		<string>/bin/bash</string>
		<string>$UPDATER_SCRIPT</string>
	</array>
	<key>EnvironmentVariables</key>
	<dict>
		<key>PATH</key>
		<string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
	</dict>
	<key>StartCalendarInterval</key>
	<dict>
		<key>Hour</key>
		<integer>$HOUR</integer>
		<key>Minute</key>
		<integer>$MINUTE</integer>
	</dict>
	<key>StandardOutPath</key>
	<string>$LOG_FILE</string>
	<key>StandardErrorPath</key>
	<string>$LOG_FILE</string>
</dict>
</plist>
PLISTEOF

uid="$(id -u)"
domain="gui/$uid"
launchctl bootout "$domain/$UPDATER_LABEL" 2>/dev/null || true
for _ in $(seq 1 20); do
  launchctl print "$domain/$UPDATER_LABEL" >/dev/null 2>&1 || break
  sleep 0.5
done

for _ in $(seq 1 6); do
  if launchctl bootstrap "$domain" "$UPDATER_PLIST" 2>/dev/null; then
    echo "OK: $UPDATER_LABEL loaded (daily at $(printf '%02d:%02d' "$HOUR" "$MINUTE"), log → $LOG_FILE)"
    exit 0
  fi
  sleep 1
done

echo "!! launchctl bootstrap failed for $UPDATER_LABEL" >&2
exit 1
