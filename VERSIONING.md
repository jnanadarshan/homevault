Semantic Versioning (SemVer)
----------------------------

This repository uses Semantic Versioning for the project release version. The canonical project version is stored in the `VERSION` file at the repository root.

- Spec: https://semver.org/

Where the version lives
- `/VERSION` — the single source of truth for the project release version.
- `frontend/version.ts` — the `APP_VERSION` constant shown in the UI, kept in sync automatically by `scripts/bump-version.sh`. Never edit it by hand.
- `frontend/package.json` — the npm `version` field, also kept in sync by `scripts/bump-version.sh`.
- Docker image tags, the `org.opencontainers.image.version` label and the version the server compares against new releases come from `/VERSION` at build time.

Releasing
- `make gh-release` commits, tags `vX.Y.Z` and pushes. The tag starts the Release workflow, which publishes the image to ghcr.io and then creates the GitHub Release. The tag must match `/VERSION`.

Guidelines
- Bump the MAJOR version when you make incompatible API changes.
- Bump the MINOR version when you add functionality in a backwards-compatible manner.
- Bump the PATCH version when you make backwards-compatible bug fixes.

See [docs/API.md](docs/API.md#versioning) for what counts as an incompatible API change.

Changelog
- `CHANGELOG.md` is generated from the git history with `make changelog` and follows [Keep a Changelog](https://keepachangelog.com/).
- Commit messages should follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:`, `type!:` or a `BREAKING CHANGE:` footer for breaking changes) so they group correctly and so `make bump-auto` / `make release` can derive the right SemVer level.
