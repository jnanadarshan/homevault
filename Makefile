.PHONY: install-backend install-frontend install build-backend build-frontend build wasm
.PHONY: run-backend run-frontend go dev start stop clean help
.PHONY: docker docker-repush buildx-ensure release-login docker-push-all
.PHONY: version lint install-hooks bump-patch bump-minor bump-major bump-auto
.PHONY: changelog changelog-preview release gh-release docs docs-build docs-deps

# Default target
help:
	@echo "HomeVault Management Commands:"
	@echo "  make install         - Install backend and frontend dependencies"
	@echo "  make build           - Build backend and frontend"
	@echo "  make clean           - Stop, then remove build artifacts (caches and binaries)"
	@echo "  make go              - Install, build, and run both locally"
	@echo "  make dev             - Run backend and frontend concurrently in development mode"
	@echo "  make start           - Serve the already-built app locally (run 'make build' first)"
	@echo "  make stop            - Stop this checkout's backend/frontend processes"
	@echo "  make run-backend     - Run backend server"
	@echo "  make run-frontend    - Run frontend dev server"
	@echo ""
	@echo "Docker:"
	@echo "  make docker              - Build and run docker-compose.local.yml locally (start containers)"
	@echo "  make docker-push-all     - Push to the private registries in Makefile.local, if any"
	@$(MAKE) --no-print-directory help-local
	@echo ""
	@echo "Versioning ($(VERSION)):"
	@echo "  make version             - Print the current version"
	@echo "  make install-hooks       - Install git hooks (auto-bumps patch + changelog on every commit)"
	@echo "  make bump-patch          - Manually bump patch version (x.y.Z)"
	@echo "  make bump-minor          - Manually bump minor version and reset patch (x.Y.0)"
	@echo "  make bump-major          - Manually bump major version and reset minor/patch (X.0.0)"
	@echo "  make bump-auto           - Bump per the commit types since the last v* tag"
	@echo ""
	@echo "Changelog & release:"
	@echo "  make docs                - Preview the documentation website"
	@echo "  make docs-build          - Build the documentation website, strictly"
	@echo "  make changelog           - Regenerate CHANGELOG.md from the git history"
	@echo "  make changelog-preview   - Print the unreleased section without writing"
	@echo "  make release             - Bump + changelog, staged   [BUMP=auto COMMIT=1 PUSH=1]"
	@echo "  make gh-release          - Release: commit+tag+push; GitHub Actions publishes [BUMP=auto]"

# Installation
install-backend:
	@echo "Installing backend dependencies..."
	cd backend && go mod tidy

install-frontend:
	@echo "Installing frontend dependencies..."
	cd frontend && npm install

install: install-backend install-frontend

# Building
build-backend:
	@echo "Building backend..."
	cd backend && go build -o homevault-server ./cmd/server/

build-frontend:
	@echo "Building frontend..."
	cd frontend && npm run build

# Build Go WASM sync engine → frontend/public/homevault-sync.wasm
wasm:
	@echo "Building Go WASM sync engine..."
	$(MAKE) -C frontend/wasm build

build: build-backend wasm build-frontend

# Cleaning
clean: stop
	@echo "Cleaning build artifacts and caches..."
	rm -rf frontend/.next
	rm -rf frontend/node_modules/.cache
	rm -f backend/homevault-server
	rm -f frontend/tsconfig.tsbuildinfo
	@echo "Clean complete."

# Running
run-backend: build-backend
	@echo "Starting backend..."
	cd backend && ./homevault-server

run-frontend:
	@echo "Starting frontend..."
	cd frontend && npm run dev

# Stop processes (only those started from this checkout; see scripts/stop.sh)
stop:
	@echo "Stopping HomeVault processes..."
	@bash scripts/stop.sh

# Recommended for local development
dev:
	@echo "Starting backend and frontend concurrently..."
	@# Use the orchestration script which starts each process in its own session
	@mkdir -p scripts
	@chmod +x scripts/dev.sh
	@./scripts/dev.sh

# Serve the already-built app locally (does not rebuild; run "make build" first)
start:
	@echo "Starting HomeVault (built app)..."
	@chmod +x scripts/start.sh
	@./scripts/start.sh

# The "go" command: install, build, and run both
go: install build dev

# Docker helper: remove current container, rebuild image, and redeploy
docker-repush:
	@echo "Stopping and removing existing container (if any)..."
	@docker compose stop homevault || true
	@docker rm -f homevault-app > /dev/null 2>&1 || true
	@echo "Rebuilding the image from this checkout..."
	@docker build --no-cache --build-arg VERSION=$(VERSION) -t ghcr.io/jnanadarshan/homevault:latest .
	@echo "Starting service 'homevault'..."
	@docker compose up -d --pull never --force-recreate --remove-orphans homevault
	@echo "docker-repush complete."

docker:
	@echo "Building and starting containers using docker-compose.local.yml..."
	@docker compose -f docker-compose.local.yml down || true
	@docker compose -f docker-compose.local.yml build --no-cache
	@docker compose -f docker-compose.local.yml up -d --force-recreate --remove-orphans
	@echo "Containers started (docker-compose.local.yml)."

# ── Documentation website ────────────────────────────────────────────────────

docs-deps:
	@test -x .venv-docs/bin/python || python3 -m venv .venv-docs
	@.venv-docs/bin/python -m pip install -q -r requirements-docs.txt
	@./scripts/docs-assets.sh

docs: docs-deps
	@.venv-docs/bin/zensical serve

docs-build: docs-deps
	@.venv-docs/bin/zensical build --clean --strict

# ── Version, changelog & release ─────────────────────────────────────────────

VERSION := $(shell cat VERSION 2>/dev/null || echo 0.0.0)

version:
	@echo $(VERSION)

lint:
	@cd backend && golangci-lint run
	@cd frontend && npm run lint

install-hooks:
	@git config core.hooksPath .githooks
	@chmod +x .githooks/pre-commit scripts/*.sh
	@echo "✅ Git hooks installed (.githooks/pre-commit active — lints, then auto-bumps the patch version)"

bump-patch:
	@new=$$(./scripts/bump-version.sh patch) && \
		git add VERSION frontend/version.ts frontend/package.json && \
		echo "✅ Version bumped to $$new (staged — commit when ready)"

bump-minor:
	@new=$$(./scripts/bump-version.sh minor) && \
		git add VERSION frontend/version.ts frontend/package.json && \
		echo "✅ Version bumped to $$new (staged — commit when ready)"

bump-major:
	@new=$$(./scripts/bump-version.sh major) && \
		git add VERSION frontend/version.ts frontend/package.json && \
		echo "✅ Version bumped to $$new (staged — commit when ready)"

bump-auto:
	@new=$$(./scripts/bump-version.sh auto) && \
		git add VERSION frontend/version.ts frontend/package.json && \
		echo "✅ Version bumped to $$new (staged — commit when ready)"

changelog:
	@./scripts/gen-changelog.sh

changelog-preview:
	@./scripts/gen-changelog.sh --check

# BUMP=patch|minor|major|auto (default auto — derived from the commit types
# since the last v* tag). Stages the release; add COMMIT=1 to also commit+tag,
# PUSH=1 to push as well.
BUMP ?= auto
release:
	@./scripts/release.sh $(BUMP) $(if $(PUSH),--push,$(if $(COMMIT),--commit,))

# Release: bump + regenerate CHANGELOG.md + commit + tag + push. The pushed tag
# starts the Release workflow, which builds the image, pushes it to ghcr.io and
# creates the GitHub Release. BUMP=patch|minor|major|auto (default auto).
gh-release:
	@$(MAKE) --no-print-directory release BUMP=$(BUMP) COMMIT=1 PUSH=1
	@echo "✅ Pushed v$$(cat VERSION) — follow the Release workflow on GitHub"

# ── Private container registries ─────────────────────────────────────────────
# ghcr.io is published only by GitHub Actions. These settings serve the targets
# in the git-ignored Makefile.local.

# Multi-arch targets for registry pushes.
PLATFORMS        ?= linux/amd64,linux/arm64
BUILDX_BUILDER   ?= multiplatform

# How many older version tags to keep in each registry after a push.
KEEP_VERSIONS    ?= 1

# Load tokens from .env.local / .env.
LOAD_ENV = set -a; if [ -f .env.local ]; then . ./.env.local; fi; if [ -f .env ]; then . ./.env; fi; set +a;

# Private registries and other machine-specific targets live in the git-ignored
# Makefile.local. It can add prerequisites to docker-push-all and release-login.
-include Makefile.local

help-local::

release-login:

buildx-ensure:
	@if ! docker buildx inspect $(BUILDX_BUILDER) >/dev/null 2>&1; then \
		echo "🧰 Creating buildx builder '$(BUILDX_BUILDER)'..."; \
		docker buildx create --name $(BUILDX_BUILDER) --driver docker-container --bootstrap >/dev/null; \
	fi
	@docker buildx inspect --bootstrap $(BUILDX_BUILDER) >/dev/null

docker-push-all:
	@echo "✅ Done (v$(VERSION))."
