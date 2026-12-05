#!/usr/bin/env bash
# release.sh — Cut a HomeVault release: bump the version, regenerate the
# changelog, and stage both.
#
# Usage: ./scripts/release.sh [patch|minor|major|auto] [--commit] [--push]
#        Defaults to `auto`, which derives the bump level from the Conventional
#        Commits made since the last v* tag.
#
#   --commit  Also create the release commit (`chore(release): vX.Y.Z`, made
#             with --no-verify so the pre-commit hook does not double-bump) and
#             the annotated `vX.Y.Z` tag.
#   --push    Push the release commit and the tag to `origin`. Implies --commit.
#
# Without --commit nothing is committed: the version files and CHANGELOG.md are
# left staged so you can review the diff first.
set -euo pipefail

REPO_ROOT="$(git rev-parse --show-toplevel)"
cd "$REPO_ROOT"

bump="auto"
do_commit=0
do_push=0

for arg in "$@"; do
  case "$arg" in
    patch|minor|major|auto) bump="$arg" ;;
    --commit)               do_commit=1 ;;
    --push)                 do_commit=1; do_push=1 ;;
    *)
      echo "Usage: $0 [patch|minor|major|auto] [--commit] [--push]" >&2
      exit 1
      ;;
  esac
done

# A release must describe a clean tree — otherwise unrelated work gets swept
# into the release commit and the changelog describes commits that do not exist.
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "error: working tree has uncommitted changes — commit or stash them first." >&2
  git status --short --untracked-files=no >&2
  exit 1
fi

previous="$(tr -d '[:space:]' < VERSION)"
new_version="$(./scripts/bump-version.sh "$bump")"
echo "▸ Version ${previous} → ${new_version} (${bump})"

./scripts/gen-changelog.sh --release

git add VERSION frontend/version.ts frontend/package.json CHANGELOG.md

if [ "$do_commit" -eq 0 ]; then
  cat <<MSG

✅ Release v${new_version} staged. Review, then:

     git commit --no-verify -m "chore(release): v${new_version}"
     git tag -a "v${new_version}" -m "v${new_version}"

   (--no-verify keeps the pre-commit hook from bumping the patch again.)
MSG
  exit 0
fi

git commit --no-verify -m "chore(release): v${new_version}"
git tag -a "v${new_version}" -m "v${new_version}"
echo "✅ Committed and tagged v${new_version}"

if [ "$do_push" -eq 1 ]; then
  branch="$(git rev-parse --abbrev-ref HEAD)"
  git push origin "$branch"
  git push origin "v${new_version}"
  echo "✅ Pushed ${branch} and v${new_version} to origin"
else
  echo "   Push when ready:  git push origin HEAD && git push origin v${new_version}"
fi
