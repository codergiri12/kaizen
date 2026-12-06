#!/bin/zsh
# Kaizen sandbox: a throwaway copy of Kaizen on http://127.0.0.1:4319 with a time machine.
# Its own data folder (~/.kaizen-sandbox, wiped on every start), its own port. It never touches ~/.kaizen or the blocker.
#   scripts/sandbox.sh          start fresh (a first-run install: your starter ladder, no history)
#   scripts/sandbox.sh keep     restart with new code, keeping the sandbox's data and time
#   scripts/sandbox.sh stop
cd "$(dirname "$0")/.."
H="$HOME/.kaizen-sandbox"; PIDF="$HOME/.kaizen-sandbox.pid"
[ -f "$PIDF" ] && kill "$(cat "$PIDF")" 2>/dev/null; rm -f "$PIDF"
[ "$1" = "stop" ] && { echo "Sandbox stopped."; exit 0; }
[ "$1" = "keep" ] || case "$H" in "$HOME/.kaizen-sandbox") rm -rf "$H";; esac
mkdir -p "$H"
# A module can add sandbox-only settings (e.g. point it at a fake copy of the app it reads): modules/<id>/sandbox.env
for f in modules/*/sandbox.env(N); do set -a; source "$f"; set +a; done
KAIZEN_HOME="$H" KAIZEN_PORT=4319 KAIZEN_SANDBOX=1 nohup "$(command -v node)" --disable-warning=ExperimentalWarning bin/kaizen.js start > "$H/service.log" 2>&1 &
echo $! > "$PIDF"
for i in {1..20}; do curl -s 127.0.0.1:4319/api/health >/dev/null 2>&1 && break; sleep 0.5; done
echo "Sandbox on http://127.0.0.1:4319  (data: $H)"
