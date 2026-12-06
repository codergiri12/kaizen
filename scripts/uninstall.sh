#!/bin/bash
# Turns the Kaizen DNS filter off and restores normal DNS. Run with sudo.
set -uo pipefail
[ "$(id -u)" = "0" ] || { echo "run with sudo"; exit 1; }
# Tell the helper this is the approved route (it stops repairing DNS), then restore DNS, then stop it.
mkdir -p "/Library/Application Support/Kaizen" && touch "/Library/Application Support/Kaizen/disabled"
networksetup -listallnetworkservices | tail -n +2 | grep -v '^\*' | while read -r svc; do
  networksetup -setdnsservers "$svc" empty 2>/dev/null && echo "DNS restored (automatic) on: $svc"
done
dscacheutil -flushcache; killall -HUP mDNSResponder 2>/dev/null || true
launchctl bootout system /Library/LaunchDaemons/com.kaizen.dns.plist 2>/dev/null || true
rm -f /Library/LaunchDaemons/com.kaizen.dns.plist
rm -rf "/Library/Application Support/Kaizen"
echo "Kaizen filter is OFF."
