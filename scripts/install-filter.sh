#!/bin/bash
# Turns on the Kaizen DNS filter. Run with sudo:  sudo scripts/install-filter.sh /Users/<you>/.kaizen [/path/to/node]
set -euo pipefail
[ "$(id -u)" = "0" ] || { echo "run with sudo"; exit 1; }
KHOME="${1:?pass your Kaizen home, e.g. /Users/you/.kaizen}"
SRC="$(cd "$(dirname "$0")/.." && pwd)"
NODE="${2:-$(command -v node || echo /usr/local/bin/node)}"   # 2nd argument: the Node the CLI runs on (the admin shell has a bare PATH)
DEST="/Library/Application Support/Kaizen"
PLIST="/Library/LaunchDaemons/com.kaizen.dns.plist"

# 1. Helper lives outside ~/Documents (root daemons can't read Documents without Full Disk Access).
mkdir -p "$DEST"
rm -f "$DEST/disabled"
cp "$SRC/helper/dns.js" "$DEST/dns.js"
chown -R root:wheel "$DEST"; chmod 755 "$DEST"; chmod 644 "$DEST/dns.js"

# 2. Daemon, restarted by launchd if it ever stops.
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.kaizen.dns</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$DEST/dns.js</string></array>
  <key>EnvironmentVariables</key><dict><key>KAIZEN_POLICY</key><string>$KHOME/policy.json</string></dict>
  <key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>2</integer>
  <key>StandardOutPath</key><string>/var/log/kaizen-dns.log</string><key>StandardErrorPath</key><string>/var/log/kaizen-dns.log</string>
</dict></plist>
EOF
chmod 644 "$PLIST"
launchctl bootout system "$PLIST" 2>/dev/null || true
launchctl bootstrap system "$PLIST"

# 3. Wait until it answers, THEN point the Mac at it (never leave the Mac without DNS).
for i in $(seq 1 20); do
  if dig +short +time=1 +tries=1 @127.0.0.1 example.com >/dev/null 2>&1 && [ -n "$(dig +short +time=1 +tries=1 @127.0.0.1 example.com)" ]; then OK=1; break; fi
  sleep 0.5
done
[ "${OK:-0}" = "1" ] || { echo "helper did not answer; DNS left unchanged. See /var/log/kaizen-dns.log"; exit 1; }

networksetup -listallnetworkservices | tail -n +2 | grep -v '^\*' | while read -r svc; do
  networksetup -setdnsservers "$svc" 127.0.0.1 2>/dev/null && echo "DNS → Kaizen on: $svc"
done
dscacheutil -flushcache; killall -HUP mDNSResponder 2>/dev/null || true
echo "Kaizen filter is ON. To remove it: kaizen uninstall (1-week wait)."
