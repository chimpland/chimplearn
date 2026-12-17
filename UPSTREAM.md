# Merging upstream LearnHarness

This repository is a fork of [amosblomqvist/learnharness](https://github.com/amosblomqvist/learnharness).
`main` mirrors upstream. `chimplearn` is the default branch and holds the fork's changes.
The `upstream-sync` workflow merges upstream into `sync/upstream` every day and opens a PR into `chimplearn`.
A clean merge auto-merges after CI passes. A merge with conflicts gets the `needs-agent` label.

## Resolve a sync PR

1. Run `scripts/sync-upstream.sh`. It recreates `sync/upstream` from `origin/chimplearn`, merges `upstream/main` and prints the conflicting files.
2. Resolve each file with the rules below.
3. Run `npm ci && npm run plugins:setup && npm run typecheck && npm test && npm run lint && scripts/check-pii.sh`.
4. Commit the merge. Do not rebase. Push with `git push -f origin sync/upstream` (the fork owns this branch).
5. Remove the `needs-agent` label. The next workflow run enables auto-merge.

If you are not sure about a hunk, keep upstream's version, add a `// SYNC-TODO:` comment and list it in the PR.

## Rules for conflicts

- `src/agent/antigravity/**` and other Antigravity files: take upstream (`git checkout --theirs <file>`). The fork no longer carries its own Antigravity provider.
- Shared files (for example `components/question-dock.tsx`, `components/dictation.tsx`, `components/home.tsx`, `components/chat.tsx`, settings): start from upstream, then apply the Chimplearn change again. Never revert an upstream fix.
- Tests: keep the cases from both sides.
- `README.md`: keep the fork's version.

## Rules for fork changes

- Put new behavior in files that only the fork has: `components/study/**`, `components/voice-*`, `src/core/voice-math/**`, `native/**`, `app/chimpland.css`, `app/voice.css`. New files never conflict.
- In upstream files, add the smallest possible hook (one import, one component, one call) and keep the logic in a fork-only file.
- No personal data: no names, email addresses, local paths, account IDs or user-specific values in code, comments, tests, fixtures, docs or commit messages. Commit as a `users.noreply.github.com` address.
- Write neutral comments and docs: say what the code does, not who asked for it.

## Collaborating on `chimplearn`

- Fetch and integrate `origin/chimplearn` before committing or pushing new work so local changes do not drift behind recent commits.
- When resolving conflicts in shared files (such as `components/chat.tsx`, `components/home.tsx`, or `components/new-session.tsx`), preserve both upstream fixes and existing fork features rather than overwriting either side.
- After syncing upstream changes that touch plugin SDK types or dependencies, run `npm ci && npm run plugins:setup` before `npm run typecheck`.
- After updating `chimplearn`, rebuild the macOS bundle with `npm run desktop:chimplearn` if you run the installed desktop app.
