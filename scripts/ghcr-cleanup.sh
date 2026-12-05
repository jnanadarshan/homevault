#!/usr/bin/env bash
# ghcr-cleanup.sh — Delete old versions of the HomeVault image on ghcr.io.
#
# Run by .github/workflows/cleanup-images.yml.
#
# Kept:
#   * the newest KEEP releases (tags X.Y.Z), and whatever carries "latest"
#   * anything with a tag that is not a version number
#   * every per-architecture image a kept tag points to. Those are untagged, so
#     deleting "all untagged versions" would break the multi-arch tags.
# Everything else is deleted. Untagged versions younger than a day are left
# alone, as a push in progress may not have tagged them yet.
#
# Environment:
#   GH_TOKEN   token with admin rights on the package (required)
#   OWNER      user that owns the package (required)
#   PACKAGE    package name (default: homevault)
#   KEEP       releases to keep (default: 5)
#   DRY_RUN    "true" only lists what would be deleted
set -euo pipefail

: "${GH_TOKEN:?GH_TOKEN is required}"
: "${OWNER:?OWNER is required}"
OWNER="${OWNER,,}"
PACKAGE="${PACKAGE:-homevault}"
KEEP="${KEEP:-5}"
DRY_RUN="${DRY_RUN:-false}"

[[ "$KEEP" =~ ^[1-9][0-9]*$ ]] || { echo "KEEP must be a number of at least 1, not '$KEEP'" >&2; exit 1; }

api="users/${OWNER}/packages/container/${PACKAGE}/versions"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

gh api --paginate "${api}?per_page=100" | jq -s 'add // []' > "$work/versions.json"

# Ids and digests of the tagged versions to keep.
jq -r --argjson keep "$KEEP" '
  def tags: .metadata.container.tags;
  def semver: test("^[0-9]+\\.[0-9]+\\.[0-9]+$");
  def release: [tags[] | select(semver) | split(".") | map(tonumber)] | max;
  ([.[] | select(release != null)] | sort_by(release) | reverse | .[:$keep]) as $newest
  | ($newest
     + [.[] | select(tags | index("latest"))]
     + [.[] | select(any(tags[]; . != "latest" and (semver | not)))])
  | unique_by(.id)[] | "\(.id) \(.name)"
' "$work/versions.json" > "$work/kept"

if ! jq -e 'any(.[]; .metadata.container.tags | index("latest"))' "$work/versions.json" >/dev/null; then
  echo "No version is tagged 'latest'; refusing to delete anything." >&2
  exit 1
fi

# Add the images each kept tag refers to. If any manifest cannot be read, stop:
# without it there is no telling which untagged versions are in use.
registry_token="$(curl -fsS -u "${OWNER}:${GH_TOKEN}" \
  "https://ghcr.io/token?service=ghcr.io&scope=repository:${OWNER}/${PACKAGE}:pull" | jq -er .token)"
: > "$work/children"
while read -r _ digest; do
  curl -fsS \
    -H "Authorization: Bearer ${registry_token}" \
    -H "Accept: application/vnd.oci.image.index.v1+json" \
    -H "Accept: application/vnd.docker.distribution.manifest.list.v2+json" \
    -H "Accept: application/vnd.oci.image.manifest.v1+json" \
    -H "Accept: application/vnd.docker.distribution.manifest.v2+json" \
    "https://ghcr.io/v2/${OWNER}/${PACKAGE}/manifests/${digest}" > "$work/manifest.json" \
    || { echo "Could not read manifest ${digest}; nothing deleted." >&2; exit 1; }
  jq -r '.manifests[]?.digest' "$work/manifest.json" >> "$work/children"
done < "$work/kept"

# Tagged versions go first, so no tag is ever left pointing at deleted images.
jq -r \
  --rawfile kept "$work/kept" \
  --rawfile children "$work/children" '
  def lines: split("\n") | map(select(length > 0));
  ($kept | lines | map(split(" ")[0] | tonumber)) as $ids
  | ($children | lines) as $used
  | (now - 86400) as $day_ago
  | map(select(
      (.id as $id | $ids | index($id) | not)
      and (.name as $name | $used | index($name) | not)
      and ((.metadata.container.tags | length) > 0 or (.created_at | fromdateiso8601) < $day_ago)))
  | sort_by((.metadata.container.tags | length) == 0)[]
  | "\(.id) \(.name) \(.metadata.container.tags | join(","))"
' "$work/versions.json" > "$work/delete"

echo "Versions: $(jq length "$work/versions.json"), tagged kept: $(wc -l < "$work/kept"), to delete: $(wc -l < "$work/delete")"

failed=0
while read -r id digest tags; do
  label="${tags:-untagged} (${digest:0:19})"
  if [ "$DRY_RUN" = "true" ]; then
    echo "would delete $label"
  elif gh api --silent --method DELETE "${api}/${id}"; then
    echo "deleted $label"
  else
    # GitHub refuses to delete public versions with more than 5,000 downloads.
    echo "::warning::could not delete $label"
    failed=$((failed + 1))
    [ -z "$tags" ] || { echo "Stopping, so the images of that tag stay." >&2; exit 1; }
  fi
done < "$work/delete"

[ "$failed" -eq 0 ] || echo "$failed untagged version(s) could not be deleted."
