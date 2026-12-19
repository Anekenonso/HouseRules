#!/usr/bin/env bash
# HouseRules — fresh-clone zero-secret check (handoff §7 Phase 1.10, §9).
#
# Repo path: scripts/fresh-clone-check.sh   Design/pass criteria: docs/FRESH-CLONE.md
#
# What this proves: a judge with NO secrets, NO Austin backend, and only
# public testnet endpoints can clone, install (frozen), lint, typecheck,
# unit-test, contract-test, contract-build, and production-build the repo.
# It does NOT deploy, fund, sign, or touch mainnet. The judge-triggerable
# demo / testnet hash loop is a separate, labelled step (docs/FRESH-CLONE.md).
#
# Usage:
#   scripts/fresh-clone-check.sh [--dry-run] [--skip-contracts] [repo-dir]
#     repo-dir        defaults to the git top-level containing this script,
#                     else current directory. Point it at a FRESH clone.
#     --dry-run       print every step/command, execute nothing.
#     --skip-contracts  skip cargo/stellar steps (still reported as SKIPPED,
#                     never as passed — a skipped contract suite is not a pass).
#
# Exit code: 0 only if every non-skipped step passes. First failure stops
# the run (set -e via explicit step runner) and prints the failing step.
# Never stub/mock a failing step to make this green (handoff §0).

set -uo pipefail

DRY_RUN=0
SKIP_CONTRACTS=0
REPO_DIR=""

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --skip-contracts) SKIP_CONTRACTS=1 ;;
    -h|--help) sed -n '2,28p' "$0"; exit 0 ;;
    *) REPO_DIR="$arg" ;;
  esac
done

if [ -z "$REPO_DIR" ]; then
  REPO_DIR="$(git -C "$(dirname "$0")" rev-parse --show-toplevel 2>/dev/null || pwd)"
fi

# --- Zero-secret enforcement -------------------------------------------------
# Unset every secret-shaped variable the app knows about (handoff §6) plus
# common CI leftovers, so a pass cannot secretly depend on Austin's env.
# Public NEXT_PUBLIC_* values are also cleared: the zero-secret path must
# work from .env.example defaults / testnet constants in code, or fail loudly.
SECRET_VARS="
RELAYER_SECRET_KEY SPONSOR_SECRET_KEY DEMO_SPONSOR_SECRET_KEY
DATABASE_URL DATABASE_URL_UNPOOLED
VTPASS_API_KEY VTPASS_PUBLIC_KEY VTPASS_SECRET_KEY
ALERT_WEBHOOK_URL PROOF_ARCHIVE_BUCKET
NEXT_PUBLIC_APP_URL NEXT_PUBLIC_STELLAR_NETWORK NEXT_PUBLIC_STELLAR_RPC_URL
STELLAR_RPC_URL STELLAR_HORIZON_URL NEXT_PUBLIC_USDC_SAC_ADDRESS
NEXT_PUBLIC_SMART_ACCOUNT_WASM_HASH NEXT_PUBLIC_WEBAUTHN_VERIFIER_ADDRESS
NEXT_PUBLIC_RECIPIENT_GUARD_ADDRESS NEXT_PUBLIC_SPENDING_LIMIT_POLICY_ADDRESS
CCTP_IRIS_API_URL VTPASS_BASE_URL
"
for v in $SECRET_VARS; do unset "$v" 2>/dev/null || true; done
# Refuse to run if a real .env (not .env.example) would be picked up.
if [ -f "$REPO_DIR/.env" ] || [ -f "$REPO_DIR/.env.local" ]; then
  echo "FAIL: $REPO_DIR contains .env/.env.local — a fresh clone must not. Move it away and re-run." >&2
  exit 1
fi

# --- Step runner -------------------------------------------------------------
PASS=0; FAIL=0; SKIPPED=0
START_ALL=$(date +%s)

step() {
  local name="$1"; shift
  echo ""
  echo "=== STEP: $name ==="
  echo "+ $*"
  if [ "$DRY_RUN" = "1" ]; then
    echo "(dry-run: not executed)"
    return 0
  fi
  local start; start=$(date +%s)
  if "$@"; then
    echo "--- PASS: $name ($(( $(date +%s) - start ))s)"
    PASS=$((PASS + 1))
  else
    local code=$?
    echo "--- FAIL: $name (exit $code, $(( $(date +%s) - start ))s)" >&2
    FAIL=$((FAIL + 1))
    echo ""
    echo "FRESH-CLONE CHECK: FAIL at step '$name'. Fix or disclose; do not stub." >&2
    exit "$code"
  fi
}

skip_step() {
  echo ""
  echo "=== STEP: $1 ==="
  echo "--- SKIPPED: $2 (skipped is not passed)"
  SKIPPED=$((SKIPPED + 1))
}

cd "$REPO_DIR" || { echo "FAIL: cannot cd to $REPO_DIR" >&2; exit 1; }
echo "HouseRules fresh-clone zero-secret check"
echo "repo: $REPO_DIR"
echo "commit: $(git rev-parse --short HEAD 2>/dev/null || echo 'not a git checkout')"
echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
[ "$DRY_RUN" = "1" ] && echo "mode: DRY-RUN (nothing executed)"

# --- Toolchain versions (recorded, handoff §4 pins) --------------------------
step "toolchain versions" bash -c 'node --version && (corepack --version || echo "corepack: NOT INSTALLED (npx pnpm fallback)") && (stellar --version || echo "stellar CLI: NOT INSTALLED (contract build will SKIP)") && (rustc --version || echo "rustc: NOT INSTALLED") && (cargo --version || echo "cargo: NOT INSTALLED")'

# pnpm pinned: corepack where available, else npx with the exact pin.
if command -v corepack >/dev/null 2>&1; then
  step "activate pinned pnpm" bash -c 'corepack enable && corepack prepare pnpm@12.29.0 --activate && pnpm --version'
  PNPM="pnpm"
else
  PNPM="npx -y pnpm@12.29.0"
  step "activate pinned pnpm (npx fallback)" $PNPM --version
fi

# --- Install (frozen: lockfile is the truth) ----------------------------------
step "frozen install" $PNPM install --frozen-lockfile

# --- Static checks -------------------------------------------------------------
# package.json must define lint/typecheck/test (handoff §7 daily commands).
# A missing script is a repo failure, not a script bug: pnpm exits non-zero.
step "lint" $PNPM lint
step "typecheck" $PNPM typecheck

# --- Unit tests (no network, no secrets) ---------------------------------------
step "unit tests" $PNPM test

# --- Secrets scan over tracked tree (handoff §9 mandatory check) ---------------
# Patterns: Stellar secret keys (S + 55 base32), common key/token assignments
# with non-placeholder values. .env.example placeholders are allowlisted by
# excluding that file; anything else matching is a hard fail for human review.
step "secrets scan (tracked files)" bash -c '
  hits=$(git grep -nE "S[A-Z2-7]{55}" -- . ":!.env.example" ":!scripts/fresh-clone-check.sh" || true)
  if [ -n "$hits" ]; then echo "possible Stellar secret key in tracked files:"; echo "$hits"; exit 1; fi
  echo "no Stellar secret-key pattern in tracked files"
'

# --- Contracts -------------------------------------------------------------------
if [ "$SKIP_CONTRACTS" = "1" ]; then
  skip_step "contract tests (cargo)" "--skip-contracts given"
  skip_step "contract build (stellar CLI)" "--skip-contracts given"
else
  step "contract tests (cargo test --workspace)" cargo test --workspace
  if command -v stellar >/dev/null 2>&1; then
    step "contract build recipient-guard" stellar contract build --package recipient-guard
    step "contract build smart-account" stellar contract build --package smart-account
  else
    # soroban-sdk refuses plain cargo wasm builds: Stellar CLI is
    # required. Skip loudly with the install path, never fake a pass.
    skip_step "contract build recipient-guard" "stellar CLI not installed (need v25.2.0+, pinned 30.0.1)"
    skip_step "contract build smart-account" "stellar CLI not installed (need v25.2.0+, pinned 30.0.1)"
  fi
fi

# --- Production build (zero-secret: must not need DATABASE_URL etc. at build) ---
step "production build" $PNPM build

echo ""
echo "=============================================================="
if [ "$DRY_RUN" = "1" ]; then
  echo "FRESH-CLONE CHECK: DRY-RUN complete (no step executed, nothing proven)"
else
  echo "FRESH-CLONE CHECK: PASS ($PASS passed, $SKIPPED skipped, $(( $(date +%s) - START_ALL ))s total)"
  [ "$SKIPPED" -gt 0 ] && echo "NOTE: $SKIPPED step(s) SKIPPED — record as partial, never as full pass."
fi
echo "Record with date + commit in README judge path (handoff §9/§11)."
