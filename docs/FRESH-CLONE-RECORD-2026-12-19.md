# Fresh-clone record — 2026-12-19 (UNVERIFIED, blocked)

Commit examined: `fb083ce254b2b1051155d94b718529d76d70e9fb` (main,
merge of PR #34). Open PRs at check time: none.

**Real run: NOT DONE — UNVERIFIED.** The cloned content failed an
execution-risk check on this machine, so install / lint / typecheck
/ test / build and contract steps were not run inside the clone.
Nothing in this record is a pass. Contract toolchain (cargo/stellar)
is also absent here, so contract steps would be UNVERIFIED regardless.

What was verified by plain-text reading only:

- `package.json`: pnpm 12.29.0 pinned, Node 24.x engines, scripts
  lint / typecheck / test (vitest tests/unit) / build all present.
- README judge path gives zero-secret commands and the /demo →
  /proof route; `docs/FRESH-CLONE.md` + script define pass criteria
  and already state the real run must come from CI or a clean clone.
- `.gitignore` covers `.env*` (except example), agent instruction
  files and local key/state files. Root listing shows no agent
  instruction file; full tracked-tree + history secrets scan is
  still UNVERIFIED (needs the clean run below).

To close (before mainnet, again on submission commit): run
`scripts/fresh-clone-check.sh` in CI or a clean manual clone with
zero secrets, record date, commit, each step result, contract
WASM hashes, wall-clock, and the log link here and in the README
judge path. A skipped contract step is recorded as SKIPPED, never
as passed.
