#!/usr/bin/env bash
# gen-changelog.sh — Regenerate CHANGELOG.md from the git history.
#
# Usage: ./scripts/gen-changelog.sh [--release] [--check]
#
#   (no flags)  Rewrite CHANGELOG.md from the full history. Commits after the
#               newest v* tag land under [Unreleased].
#   --release   Same, but label the commits after the newest tag with the
#               version currently in /VERSION instead of [Unreleased]. Use this
#               as part of a release, right after bumping. No tag is created —
#               `scripts/release.sh` does that.
#   --check     Print the [Unreleased] section to stdout without writing any
#               file. Handy for a release preview.
#
# Commit grouping and formatting live in cliff.toml.
set -euo pipefail

REPO_ROOT="$(git rev-parse --show-toplevel)"
CONFIG="$REPO_ROOT/cliff.toml"
OUTPUT="$REPO_ROOT/CHANGELOG.md"
VERSION_FILE="$REPO_ROOT/VERSION"

if ! command -v git-cliff >/dev/null 2>&1; then
  cat >&2 <<'MSG'
error: git-cliff is not installed.

  macOS:  brew install git-cliff
  cargo:  cargo install git-cliff
  other:  https://git-cliff.org/docs/installation

The changelog is generated from commit messages, so nothing is lost — install
git-cliff and re-run `make changelog`.
MSG
  exit 1
fi

mode="${1:-}"

case "$mode" in
  --check)
    git-cliff --config "$CONFIG" --repository "$REPO_ROOT" --unreleased
    ;;
  --release)
    version="$(tr -d '[:space:]' < "$VERSION_FILE")"
    if [ -z "$version" ]; then
      echo "error: /VERSION is empty" >&2
      exit 1
    fi
    git-cliff --config "$CONFIG" --repository "$REPO_ROOT" \
      --tag "v${version}" --output "$OUTPUT"
    echo "✅ CHANGELOG.md regenerated with v${version} as the newest release"
    ;;
  "")
    git-cliff --config "$CONFIG" --repository "$REPO_ROOT" --output "$OUTPUT"
    echo "✅ CHANGELOG.md regenerated"
    ;;
  *)
    echo "Usage: $0 [--release|--check]" >&2
    exit 1
    ;;
esac
