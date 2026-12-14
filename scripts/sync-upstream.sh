#!/usr/bin/env bash
# Merge upstream/main into sync/upstream (recreated from origin/chimplearn).
# Exit 0: clean merge, committed. Exit 1: conflicts, file list on stdout. See UPSTREAM.md.
set -euo pipefail
git remote get-url upstream >/dev/null 2>&1 || git remote add upstream https://github.com/amosblomqvist/learnharness
git fetch -q upstream main
git fetch -q origin chimplearn
git checkout -q -B sync/upstream origin/chimplearn
if git merge -q --no-edit upstream/main >/dev/null 2>&1; then echo "clean"; exit 0; fi
git diff --name-only --diff-filter=U
exit 1
