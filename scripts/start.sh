#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR=$(cd "$(dirname "$0")/.." && pwd)

pids=()

kill_tree() {
  local _pid=$1
  local _sig=${2:-TERM}
  # find children and recurse
  local children
  children=$(ps -o pid= --ppid "${_pid}" | awk '{print $1}') || true
  for c in $children; do
    if [ -n "$c" ]; then
      kill_tree "$c" "${_sig}"
    fi
  done
  if kill -0 "${_pid}" 2>/dev/null; then
    kill -s "${_sig}" "${_pid}" 2>/dev/null || true
  fi
}

cleanup() {
  echo "Stopping HomeVault processes..."
  for pid in "${pids[@]}"; do
    if kill -0 "$pid" 2>/dev/null; then
      echo "Sending SIGTERM to pid $pid and its children"
      kill_tree "$pid" TERM || true
    fi
  done
  sleep 2
  for pid in "${pids[@]}"; do
    if kill -0 "$pid" 2>/dev/null; then
      echo "Forcing kill of pid $pid and its children"
      kill_tree "$pid" KILL || true
    fi
  done
}

trap 'cleanup; exit' INT TERM EXIT

if [ ! -x "$ROOT_DIR/backend/homevault-server" ]; then
  echo "Error: backend/homevault-server not found. Run 'make build' first." >&2
  exit 1
fi

if [ ! -d "$ROOT_DIR/frontend/.next" ]; then
  echo "Error: frontend/.next not found. Run 'make build' first." >&2
  exit 1
fi

echo "Starting backend..."
cd "$ROOT_DIR/backend"
# Use port 59234 by default to avoid conflicts with common services on 8080.
# The Next.js proxy (app/api/proxy/[...path]/route.ts) defaults to this same port.
# Override by setting BACKEND_PORT / BACKEND_URL in your shell before running.
export BACKEND_PORT=${BACKEND_PORT:-59234}
export BACKEND_URL=${BACKEND_URL:-http://localhost:${BACKEND_PORT}}
echo "Using BACKEND_URL=$BACKEND_URL"
./homevault-server &
backend_pid=$!
pids+=("$backend_pid")
echo "Backend PID: $backend_pid"

echo "Starting frontend..."
cd "$ROOT_DIR/frontend"
npm run start &
frontend_pid=$!
pids+=("$frontend_pid")
echo "Frontend PID: $frontend_pid"

echo "Waiting for processes... (press Ctrl+C to stop)"

wait
