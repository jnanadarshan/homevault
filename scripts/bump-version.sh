#!/usr/bin/env bash
# bump-version.sh — Bump the HomeVault project version (SemVer).
#
# Usage: ./scripts/bump-version.sh [patch|minor|major|auto]
#        Defaults to patch when called with no argument.
#
#   patch  x.y.Z -> x.y.Z+1
#   minor  x.Y.z -> x.Y+1.0
#   major  X.y.z -> X+1.0.0
#   auto   Derive the bump from the Conventional Commits made since the last
#          release tag: a breaking change bumps major, a feat bumps minor,
#          anything else bumps patch.
#
# Writes the new version to /VERSION, syncs frontend/version.ts and
# frontend/package.json, and prints the new version to stdout (consumed by the
# Makefile and the pre-commit hook).
set -euo pipefail

REPO_ROOT="$(git rev-parse --show-toplevel)"
VERSION_FILE="$REPO_ROOT/VERSION"
VERSION_TS="$REPO_ROOT/frontend/version.ts"
PACKAGE_JSON="$REPO_ROOT/frontend/package.json"

# Read current version
current="$(tr -d '[:space:]' < "$VERSION_FILE")"
IFS='.' read -r major minor patch <<< "$current"

# Inspect the commits since the last release tag and decide the bump level.
# Prints one of: major | minor | patch
detect_bump() {
  local last_tag range subjects bodies
  last_tag="$(git -C "$REPO_ROOT" describe --tags --abbrev=0 --match 'v[0-9]*' 2>/dev/null || true)"
  if [ -n "$last_tag" ]; then
    range="${last_tag}..HEAD"
  else
    range="HEAD"
  fi

  # `type!: subject` or a `BREAKING CHANGE:` footer means a major bump.
  subjects="$(git -C "$REPO_ROOT" log --format='%s' "$range" 2>/dev/null || true)"
  bodies="$(git -C "$REPO_ROOT" log --format='%B' "$range" 2>/dev/null || true)"

  if printf '%s\n' "$subjects" | grep -qE '^[a-zA-Z]+(\([^)]*\))?!:' \
    || printf '%s\n' "$bodies" | grep -qE '^BREAKING[ -]CHANGE:'; then
    echo major
  elif printf '%s\n' "$subjects" | grep -qE '^feat(\([^)]*\))?:'; then
    echo minor
  else
    echo patch
  fi
}

# Apply bump
bump="${1:-patch}"
if [ "$bump" = "auto" ]; then
  bump="$(detect_bump)"
fi

case "$bump" in
  patch)
    patch=$((patch + 1))
    ;;
  minor)
    minor=$((minor + 1))
    patch=0
    ;;
  major)
    major=$((major + 1))
    minor=0
    patch=0
    ;;
  *)
    echo "Usage: $0 [patch|minor|major|auto]" >&2
    exit 1
    ;;
esac

new_version="${major}.${minor}.${patch}"

# Write to VERSION file
printf '%s\n' "$new_version" > "$VERSION_FILE"

# Sync the TypeScript constant the UI displays.
if [ -f "$VERSION_TS" ]; then
  sed -i.bak \
    "s/export const APP_VERSION = \"[^\"]*\";/export const APP_VERSION = \"${new_version}\";/" \
    "$VERSION_TS"
  rm -f "${VERSION_TS}.bak"
fi

# Sync the npm package version. Only the first top-level "version" key is
# rewritten so nested dependency versions are never touched.
if [ -f "$PACKAGE_JSON" ]; then
  awk -v v="$new_version" '
    !done && /^[[:space:]]*"version"[[:space:]]*:/ {
      sub(/"version"[[:space:]]*:[[:space:]]*"[^"]*"/, "\"version\": \"" v "\"")
      done = 1
    }
    { print }
  ' "$PACKAGE_JSON" > "${PACKAGE_JSON}.tmp"
  mv "${PACKAGE_JSON}.tmp" "$PACKAGE_JSON"
fi

# Print the new version (consumed by Makefile / hooks)
echo "$new_version"
