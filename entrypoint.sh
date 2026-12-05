#!/bin/sh
set -eu

# TLS is terminated upstream (Cloudflare → Nginx Proxy Manager). This container
# serves plain HTTP on :5959. Next.js is the only network listener; it serves the
# app and proxies /api/proxy/* to the Go backend on 127.0.0.1:59234.
#
# Privileges are separated:
#   this script    root, only supervises
#   backend        PUID:PGID, owns the data in /homevault
#   web (Next.js)  its own user, cannot read the data
#   mount helper   root, only with NAS_MOUNT=true; see backend/internal/nas

PUID=${PUID:-1000}
PGID=${PGID:-1000}
WEB_UID=10001
[ "$PUID" = "$WEB_UID" ] && WEB_UID=10002

export BACKEND_PORT="${BACKEND_PORT:-59234}"
export PORT="${PORT:-5959}"
unset MOUNT_SOCKET MOUNT_SOCKET_GID

start_web() {
    cd /app/frontend
    exec "$@" env HOSTNAME=0.0.0.0 node -r ./server/hardening.cjs -r ./server/precompressed.cjs server.js
}

AS_APP=""
AS_WEB=""
HELPER_PID=""

if [ "$(id -u)" = "0" ]; then
    case "$PUID$PGID" in
        *[!0-9]*) echo "PUID and PGID must be numbers" >&2; exit 1 ;;
    esac
    [ "$PUID" = "0" ] && echo "WARNING: PUID=0 runs the backend as root. Use an unprivileged user." >&2
    AS_APP="su-exec $PUID:$PGID"
    AS_WEB="su-exec $WEB_UID:$WEB_UID"

    # Hand the data directory to the backend's user. -h changes a link itself,
    # never what it points to; -xdev stays off other mounts.
    for dir in /homevault /data/backups; do
        [ -d "$dir" ] || continue
        find "$dir" -xdev \( ! -user "$PUID" -o ! -group "$PGID" \) -exec chown -h "$PUID:$PGID" {} + ||
            echo "WARNING: could not change the owner of everything in $dir to $PUID:$PGID" >&2
    done
else
    echo "Not started as root: running everything as $(id -u):$(id -g); NAS mounting is unavailable."
fi

umask 027

# Ensure the data directory has its subfolders BEFORE the backend starts, so it
# can open the database on first boot. Temporary files (snapshots, large
# uploads) go to disk, not to the in-memory /tmp.
if [ -d /homevault ]; then
    $AS_APP mkdir -p /homevault/config /homevault/db /homevault/images /homevault/backups /homevault/tmp
    $AS_APP find /homevault/tmp -mindepth 1 -delete
    BACKEND_TMPDIR=/homevault/tmp
else
    BACKEND_TMPDIR=/tmp
fi

# The helper starts only when asked for and when the container may mount.
if [ "${NAS_MOUNT:-false}" = "true" ]; then
    cap_eff=$(awk '/^CapEff:/ {print $2}' /proc/self/status)
    if [ "$(id -u)" != "0" ]; then
        echo "WARNING: NAS_MOUNT needs the container to start as root" >&2
    elif [ $(( (0x$cap_eff >> 21) & 1 )) != 1 ]; then
        echo "WARNING: NAS_MOUNT=true but SYS_ADMIN is missing; start with docker-compose.nas.yml" >&2
    else
        mkdir -p /run/homevault
        chown "0:$PGID" /run/homevault
        chmod 750 /run/homevault
        export MOUNT_SOCKET=/run/homevault/mount.sock
        MOUNT_SOCKET_GID="$PGID" /app/homevault-backend-bin mount-helper &
        HELPER_PID=$!
    fi
fi

# Logs go to stdout/stderr, so the rotation set in docker-compose.yml applies.
echo "Starting backend on 127.0.0.1:$BACKEND_PORT..."
TMPDIR="$BACKEND_TMPDIR" $AS_APP /app/homevault-backend-bin &
BACKEND_PID=$!

echo "Starting frontend on :$PORT..."
( start_web $AS_WEB ) &
WEB_PID=$!

stopping=0
trap 'stopping=1' TERM INT

# Stop the container as soon as any process exits, instead of serving a broken
# app. (BusyBox's "wait -n" can miss a killed child, so look every few seconds.)
SLEEP_PID=""
exited=0
while [ "$stopping" = "0" ] && [ "$exited" = "0" ]; do
    for pid in $WEB_PID $BACKEND_PID $HELPER_PID; do
        kill -0 "$pid" 2>/dev/null || exited=1
    done
    if [ "$exited" = "0" ]; then
        sleep 5 &
        SLEEP_PID=$!
        wait "$SLEEP_PID" || true # a signal ends the wait at once
    fi
done

[ "$stopping" = "1" ] || echo "A HomeVault process exited — shutting down" >&2
kill -TERM $WEB_PID $BACKEND_PID $HELPER_PID $SLEEP_PID 2>/dev/null || true
wait || true
[ "$stopping" = "1" ] && exit 0
exit 1
