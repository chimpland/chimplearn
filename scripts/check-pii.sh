#!/usr/bin/env bash
# Fail if the fork's own changes (tree diff against upstream/main) add personal data.
# ponytail: pattern scan, not a full PII detector; add gitleaks if secrets become a concern.
set -euo pipefail
git remote get-url upstream >/dev/null 2>&1 || git remote add upstream https://github.com/amosblomqvist/learnharness
git fetch -q upstream main
hits=$(git diff upstream/main HEAD -- . ':!package-lock.json' ':!*.png' ':!*.woff*' ':!*.ttf' ':!public/fonts/*.txt' \
  | grep -E '^\+[^+]' \
  | grep -nE '/Users/[A-Za-z]|/home/[a-z][a-z0-9_-]+/|[Cc]:\\Users\\|[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}' \
  | grep -vE 'users\.noreply\.github\.com|/Users/(private|example|user)/|@example\.(com|org)|@(types|testing-library|vitejs|electron|anthropic-ai|modelcontextprotocol|ai-sdk|radix-ui|next|babel|eslint|typescript-eslint)/' || true)
if [ -n "$hits" ]; then echo "Possible personal data in the fork's changes:"; echo "$hits"; exit 1; fi
echo "No personal data found."
