# Contributing

Contributions of every size are welcome: bug reports, docs, translations and
code.

1. **Open an issue first** for anything bigger than a small fix, so we can
   agree on the approach.
2. Fork the repository and create a branch: `git checkout -b feat/my-change`.
3. Keep changes focused, and follow the existing style (`gofmt`, ESLint).
4. Run the checks:
   ```bash
   cd backend && go test ./... && go vet ./...
   cd ../frontend && npm run lint && npm run build
   ```
5. Use [Conventional Commits](https://www.conventionalcommits.org/) for commit
   messages (`feat: …`, `fix: …`, `docs: …`). The changelog is generated from
   them.
6. If you change the API, update `docs/API.md`, `docs/openapi.yaml` and the
   in-app Help → API tab.
7. Open a pull request that describes **what** changed and **why**, with
   screenshots for UI changes.

By contributing, you agree that your contributions are licensed under the
AGPL-3.0.

## Versioning and releases

HomeVault follows [Semantic Versioning](https://semver.org/). The current
version is in [`VERSION`](https://github.com/jnanadarshan/homevault/blob/main/VERSION) and is shown in **Settings → About**.
Release notes are in [the changelog](../changelog.md).

Container images are published for `linux/amd64` and `linux/arm64`:

| Tag | Meaning |
|---|---|
| `ghcr.io/jnanadarshan/homevault:latest` | Newest release |
| `ghcr.io/jnanadarshan/homevault:X.Y.Z` | A specific release. The newest 5 are kept |

Each tag covers both platforms. `latest` moves only when the new version is the
highest one. After a release, older images are deleted by the
[cleanup workflow](https://github.com/jnanadarshan/homevault/blob/main/.github/workflows/cleanup-images.yml);
set the repository variable `KEEP_RELEASES` to keep a different number. It can
also be started by hand, as a dry run.

Only GitHub Actions publishes. A maintainer, with
[git-cliff](https://git-cliff.org/) installed, runs `make gh-release` on `main`,
which bumps the version, updates the changelog, and pushes a `vX.Y.Z` tag. The
[Release workflow](https://github.com/jnanadarshan/homevault/blob/main/.github/workflows/build-and-push.yml)
then runs the checks, pushes the image and creates the GitHub Release that
installations check for updates. Pre-releases are not supported.

## License

HomeVault is free software, licensed under the
**[GNU Affero General Public License v3.0](https://github.com/jnanadarshan/homevault/blob/main/LICENSE)** (AGPL-3.0).

You may use, study, modify and share it. If you distribute a modified version,
**or run one as a network service for others**, you must make your modified
source code available to its users under the same license.
