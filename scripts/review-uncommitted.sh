#!/usr/bin/env sh
# Review uncommitted work before committing: see scripts/ai-kit/review-uncommitted.mjs.
# Usage: scripts/review-uncommitted.sh [--staged] [--model]
set -e
cd "$(dirname "$0")/.."
exec node scripts/ai-kit/review-uncommitted.mjs "$@"
