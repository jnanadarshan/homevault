#!/usr/bin/env bash
# Stop the HomeVault processes started from this checkout (backend, frontend,
# dev/start scripts and their children). Other Node or Go processes on the
# machine are left alone. Usage: scripts/stop.sh [--dry-run]
set -euo pipefail

ROOT_DIR=$(cd "$(dirname "$0")/.." && pwd -P)

proc_cwd() {
  if [ -e "/proc/$1/cwd" ]; then
    readlink "/proc/$1/cwd" 2>/dev/null || true
  else # macOS has no /proc
    lsof -a -p "$1" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' || true
  fi
}

# Command lines that belong to a locally run HomeVault.
PATTERN='^([^ ]*/)?homevault-server( |$)'
PATTERN="$PATTERN|^next-server "
PATTERN="$PATTERN|^npm run (start|dev|build)( |$)"
PATTERN="$PATTERN|^(([^ ]*/)?sh -c )?next (start|dev|build)( |$)"
PATTERN="$PATTERN|^([^ ]*/)?node [^ ]*/next (start|dev|build)( |$)"
PATTERN="$PATTERN|^([^ ]*/)?bash ([^ ]*/)?scripts/(start|dev)\.sh( |$)"
PATTERN="$PATTERN|^([^ ]*/)?go run .*cmd/server"

descendants() {
  local child
  for child in $(ps -Ao pid=,ppid= | awk -v p="$1" '$2 == p {print $1}'); do
    echo "$child"
    descendants "$child"
  done
}

find_pids() {
  local pid args cwd
  ps -Ao pid=,args= | while read -r pid args; do
    [[ $args =~ $PATTERN ]] || continue
    cwd=$(proc_cwd "$pid")
    case "$cwd/" in
      "$ROOT_DIR"/*) echo "$pid"; descendants "$pid" ;;
    esac
  done | sort -un
}

pids=$(find_pids)
if [ -z "$pids" ]; then
  echo "No HomeVault processes running."
  exit 0
fi

for pid in $pids; do
  echo "  $pid  $(ps -o args= -p "$pid" 2>/dev/null || true)"
done
[ "${1:-}" = "--dry-run" ] && exit 0

# shellcheck disable=SC2086
kill -TERM $pids 2>/dev/null || true

# Give them up to 10 seconds to exit cleanly (the backend closes its database).
for _ in $(seq 1 20); do
  alive=""
  for pid in $pids; do
    kill -0 "$pid" 2>/dev/null && alive="$alive $pid"
  done
  [ -z "$alive" ] && break
  sleep 0.5
done

if [ -n "$alive" ]; then
  echo "Forcing:$alive"
  # shellcheck disable=SC2086
  kill -KILL $alive 2>/dev/null || true
fi
echo "Stopped."
