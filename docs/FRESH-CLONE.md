# Fresh-clone zero-secret run — design + pass criteria (gate pack C)

**Handoff:** §7 (first run 19 Dec, not 28 Dec), §9 mandatory checks,
§11 submission checklist. **Script:** `scripts/fresh-clone-check.sh`.
**Judging reality:** judges clone, build, and run submissions; anything
they cannot confirm counts as not done (§1). This check is therefore a
never-cut item, and its result is recorded with date + commit in the
README judge path.

**Recorded real run — PASS 2026-12-19.** Clean clone of main
`fb083ce`, zero secrets, `scripts/fresh-clone-check.sh`:
11 passed, 0 skipped, 129s total. Frozen install, lint, typecheck,
257/257 unit tests, secrets scan clean, cargo contract tests,
stellar-cli 30.0.1 contract builds (recipient-guard 18,294 bytes,
smart-account 41,715 bytes optimized), production build. Node
24.22.1 (engines 24.x), pnpm 12.29.0 via npx fallback, rustc
1.100.1. Re-run on the exact submission commit before submitting.

## Zero-secret definition

- Fresh `git clone` of the public repo; no `.env`/`.env.local`
  (script hard-fails if present), every §6 secret **and** public env
  var unset by the script before any step runs.
- No Austin backend, no database, no relayer/sponsor keys, no VTpass
  keys. Public testnet endpoints only where a step needs network at
  all (install registry + optional testnet loop below).
- Production secrets are evidence infrastructure, not the run path
  (§6). If build/test needs a secret, that is a repo defect to fix or
  disclose in honest labels — never a reason to hand judges a key.

## Steps (script order; handoff §9 commands)

```bash
git clone <repo-url> houserules && cd houserules
scripts/fresh-clone-check.sh            # or: bash scripts/fresh-clone-check.sh
```

| # | Step | Command | Pass criteria |
|---|---|---|---|
| 1 | Toolchain recorded | `node/corepack/stellar/rustc/cargo --version` | Versions printed; Node 24.x per `.nvmrc`/engines (§4 pin Node 24.24.0, pnpm 12.29.0). Missing stellar/rustc is printed, then contract steps fail honestly — not silently skipped |
| 2 | Pinned pnpm | `corepack enable && corepack prepare pnpm@12.29.0 --activate` | pnpm 12.29.0 active (also `packageManager` field) |
| 3 | Frozen install | `pnpm install --frozen-lockfile` | Exit 0, lockfile unmodified (`git status` clean after) |
| 4 | Lint | `pnpm lint` | Exit 0. Missing `lint` script = repo fail |
| 5 | Typecheck | `pnpm typecheck` | Exit 0, zero errors. Missing script = repo fail |
| 6 | Unit tests | `pnpm test` | All pass, zero skipped/ignored (§9). Includes `tests/unit/auth-fallback.test.ts` after its one-line vitest import swap |
| 7 | Secrets scan | `git grep` Stellar-secret pattern over tracked files (`.env.example` excluded) | Zero hits. Any hit = stop, rotate, purge history per runbook — not a waivable warning |
| 8 | Contract tests | `cargo test --workspace` | All pass, zero ignored; bypass suite included (§7A) |
| 9 | Contract build | `stellar contract build --package recipient-guard` + `--package smart-account` | Both build; WASM hashes printed/recorded for README match check |
| 10 | Production build | `pnpm build` | Exit 0 with zero env. Build-time DB/secret dependency = fail |

Script behaviour: first failure stops with the step name + exit code;
`--skip-contracts` reports contract steps as **SKIPPED, never passed**
(partial result must be recorded as partial); `--dry-run` executes
nothing and proves nothing. Total wall-clock printed — judge budget
is the §9 target: clone → testnet hashes within **15 minutes**.

## Beyond the script: judge testnet loop (manual/CI, still zero-secret)

The script proves buildability. The full §9 fresh-clone bar also
requires, from the same clean clone with no secrets: testnet approved
payment, submitted-failure refusal (unapproved + over-cap), and
revoke-bites, each producing a public hash a fresh viewer can decode
on the explorer — via the judge demo mode / `scripts/sponsored-claim-spike.mjs`
path using a throwaway testnet deployer + friendbot, never Austin's
keys or backend. Record: date, commit, three+ hashes, elapsed minutes,
operator (not Austin-assisted). If this loop needs any production
secret or Austin's laptop, the judge path is broken by definition.

Also mandatory before freeze (§9): deployed WASM hash == repo-built
hash at frozen commit (or divergence explained + redeployed);
explorer-decode check per proof-row hash type; numbers/claims
consistency sweep. Those are submission-pack checks, not this script.

## Where the real run happens (not here)

1. **CI (preferred, every PR):** GitHub Actions per §4 pins
   (`actions/checkout`, `pnpm/action-setup`, `actions/setup-node`,
   order: checkout → pnpm → node → frozen install), then this script.
   Public-repo standard runners are free; CI log URL is the evidence.
   Contract steps need Rust + Stellar CLI installed in the workflow —
   pin versions there (CLI 30.0.1, §4) and record them.
2. **Manual clean clone:** a machine/container that has never held
   HouseRules secrets, following only the README. First run 19 Dec
   (§7), again at freeze, again on the exact submission commit.
3. **Never** inside a flagged/untrusted clone on a machine holding
   credentials, and never with production env sourced "just to see".

## Failure handling

Any step fails → fix or disclose in honest labels (§10A); never stub,
skip, or mock to green (§0). Scope pressure does not cut this check
(never-cut list, §7). If contract toolchain installation is the only
blocker for a judge, README must say exactly that, with the CI log as
the substitute evidence and its limits stated.
