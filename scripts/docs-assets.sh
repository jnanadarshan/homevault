#!/usr/bin/env bash
# docs-assets.sh — Fetch Swagger UI for the API explorer page of the docs.
#
# The files are served from the docs site itself, so readers' browsers contact
# nobody else. They are not committed. To upgrade, change VERSION and set
# INTEGRITY to the output of: npm view swagger-ui-dist@VERSION dist.integrity
set -euo pipefail

VERSION=5.36.0
INTEGRITY=sha512-Lt6/Kb0gXmLdiabLhvso4VdJP9V7qJWB0zh0gzeXUV3+CMOTzMmvpJRSXN7EAjfwixwmoi9ezDbLHiexC7lA9A==

root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/docs/assets/swagger-ui"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

(cd "$work" && npm pack --silent --ignore-scripts "swagger-ui-dist@${VERSION}" >/dev/null)
archive="$work/swagger-ui-dist-${VERSION}.tgz"
got="sha512-$(openssl dgst -sha512 -binary "$archive" | openssl base64 -A)"
[ "$got" = "$INTEGRITY" ] || { echo "swagger-ui-dist ${VERSION}: checksum mismatch" >&2; exit 1; }

mkdir -p "$out"
tar -xzf "$archive" -C "$work" package/swagger-ui-bundle.js package/swagger-ui.css package/LICENSE package/NOTICE
cp "$work"/package/{swagger-ui-bundle.js,swagger-ui.css,LICENSE,NOTICE} "$out/"
echo "Swagger UI ${VERSION} is in docs/assets/swagger-ui"
