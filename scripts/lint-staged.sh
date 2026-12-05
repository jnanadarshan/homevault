#!/bin/sh
# Lints what is being committed. Run by .githooks/pre-commit.
set -e
cd "$(git rev-parse --show-toplevel)"
staged=$(git diff --cached --name-only --diff-filter=ACMR)

if echo "$staged" | grep -q '^backend/.*\.go$'; then
    unformatted=$(cd backend && gofmt -l .)
    if [ -n "$unformatted" ]; then
        echo "Not gofmt-formatted:"; echo "$unformatted"; exit 1
    fi
    if command -v golangci-lint >/dev/null 2>&1; then
        (cd backend && golangci-lint run --new-from-rev=HEAD)
    else
        (cd backend && go vet ./...)
    fi
fi

if echo "$staged" | grep -q '^frontend/.*\.\(ts\|tsx\|js\|mjs\|cjs\)$'; then
    (cd frontend && npm run --silent lint -- --quiet)
fi
