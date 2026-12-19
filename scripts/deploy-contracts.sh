#!/usr/bin/env bash
# HouseRules contract deployment — shared contracts + WASM upload +
# TTL extension, with a written manifest. Dry-run by default.
#
#   scripts/deploy-contracts.sh build
#   scripts/deploy-contracts.sh deploy-shared --network testnet \
#       --source houserules-deployer            # dry-run, prints plan
#   scripts/deploy-contracts.sh deploy-shared --network testnet \
#       --source houserules-deployer --execute  # actually deploys
#   scripts/deploy-contracts.sh verify --network testnet \
#       --id C... --wasm target/wasm32v1-none/release/ed25519_verifier.wasm
#   scripts/deploy-contracts.sh extend --network testnet \
#       --source houserules-keeper --id C... --wasm-hash <hex> --execute
#
# Rules enforced here, not left to operator memory:
# - Stellar CLI must report exactly 30.0.1 (pinned toolchain).
# - --source is a Stellar CLI identity NAME. Secret keys (S...) are
#   refused: keys live in the CLI keystore / platform secret store,
#   never in argv, env dumps, or this repo.
# - Mainnet requires HR_MAINNET_CONFIRM=deploy-mainnet in the
#   environment AND --execute. Nothing in this script defaults to
#   mainnet. Deploying is not approving: Austin approval + funding
#   gates are in docs/CONTRACTS-MAINNET.md §6.
# - Every execute run appends to deploy-manifest.<network>.log
#   (gitignored): timestamp, git commit, tool versions, WASM
#   SHA-256/size, contract IDs / WASM hashes returned by the CLI.
#   Copy the verified IDs+hashes into the TTL keeper manifest and
#   app configuration only after `verify` matches for each contract.
#
# Shared contracts (deploy once per network, stateless or
# per-account-keyed): ed25519-verifier, webauthn-verifier,
# recipient-guard, spending-limit-policy.
# smart-account WASM is uploaded once; households instantiate it via
# the app with constructor args (owner/spender signers, token,
# policy IDs, cap, period, validity, initial recipients) — a shell
# script must never invent those.
set -euo pipefail

PINNED_CLI="30.0.1"
EXTEND_LEDGERS="${HR_EXTEND_LEDGERS:-535679}"
WASM_DIR="target/wasm32v1-none/release"
SHARED_PACKAGES=(ed25519-verifier webauthn-verifier recipient-guard spending-limit-policy)
ALL_PACKAGES=("${SHARED_PACKAGES[@]}" smart-account)

MODE="${1:-}"; shift || true
NETWORK="testnet"; SOURCE=""; EXECUTE=0; CONTRACT_ID=""; WASM_HASH=""; WASM_FILE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --network) NETWORK="$2"; shift 2 ;;
    --source) SOURCE="$2"; shift 2 ;;
    --execute) EXECUTE=1; shift ;;
    --id) CONTRACT_ID="$2"; shift 2 ;;
    --wasm-hash) WASM_HASH="$2"; shift 2 ;;
    --wasm) WASM_FILE="$2"; shift 2 ;;
    *) echo "unknown arg: $1" >&2; exit 64 ;;
  esac
done

die() { echo "ERROR: $*" >&2; exit 1; }
wasm_for() { echo "$WASM_DIR/$(echo "$1" | tr '-' '_').wasm"; }

check_cli() {
  command -v stellar >/dev/null || die "stellar CLI not found; install exactly $PINNED_CLI"
  local v; v="$(stellar --version 2>/dev/null | head -1)"
  case "$v" in
    *"$PINNED_CLI"*) echo "stellar CLI: $v" ;;
    *) die "stellar CLI must be exactly $PINNED_CLI, found: $v" ;;
  esac
  command -v cargo >/dev/null && cargo --version || echo "cargo: NOT FOUND"
  command -v rustc >/dev/null && rustc --version || echo "rustc: NOT FOUND"
}

guard_network_and_source() {
  case "$NETWORK" in testnet|mainnet) ;; *) die "--network must be testnet|mainnet" ;; esac
  if [ "$NETWORK" = "mainnet" ] && [ "${HR_MAINNET_CONFIRM:-}" != "deploy-mainnet" ]; then
    die "mainnet requires HR_MAINNET_CONFIRM=deploy-mainnet (Austin approval gate, docs/CONTRACTS-MAINNET.md §6)"
  fi
  [ -n "$SOURCE" ] || die "--source <stellar-cli-identity-name> required"
  case "$SOURCE" in
    S??????????????????????????????????????????????????????*)
      die "--source must be an identity name, never a secret key" ;;
  esac
}

manifest() {
  local f="deploy-manifest.$NETWORK.log"
  printf '%s %s\n' "$(date -u +%FT%TZ)" "$*" >> "$f"
  echo "manifest[$f]: $*"
}

run() {
  echo "+ $*"
  if [ "$EXECUTE" = "1" ]; then "$@"; else echo "  (dry-run; pass --execute to run)"; fi
}

case "$MODE" in
  build)
    check_cli
    for p in "${ALL_PACKAGES[@]}"; do
      echo "+ stellar contract build --package $p"
      stellar contract build --package "$p"
      local_wasm="$(wasm_for "$p")"
      [ -f "$local_wasm" ] || die "expected WASM missing: $local_wasm"
      sha256sum "$local_wasm"
      wc -c "$local_wasm"
    done
    echo "Record every SHA-256 above in the deploy manifest before uploading."
    ;;
  deploy-shared)
    guard_network_and_source
    [ "$EXECUTE" = "1" ] && check_cli
    echo "network=$NETWORK source=$SOURCE execute=$EXECUTE"
    if [ "$EXECUTE" = "1" ]; then
      manifest "deploy-shared start commit=$(git rev-parse HEAD 2>/dev/null || echo unknown) cli=$(stellar --version | head -1)"
    fi
    for p in "${SHARED_PACKAGES[@]}"; do
      w="$(wasm_for "$p")"
      if [ "$EXECUTE" = "1" ]; then
        [ -f "$w" ] || die "build first: $w missing (scripts/deploy-contracts.sh build)"
        manifest "$p wasm=$w sha256=$(sha256sum "$w" | cut -d' ' -f1) bytes=$(wc -c < "$w")"
        echo "+ stellar contract deploy --wasm $w --source-account $SOURCE --network $NETWORK"
        id="$(stellar contract deploy --wasm "$w" --source-account "$SOURCE" --network "$NETWORK")"
        echo "$p contract-id: $id"
        manifest "$p contract-id=$id"
        # Extend instance + code immediately: a fresh instance TTL
        # can be far shorter than persistent-entry TTLs (measured
        # ~4 days vs ~27 on testnet), so this is not optional polish.
        hash="$(sha256sum "$w" | cut -d' ' -f1)"
        stellar contract extend --id "$id" --ledgers-to-extend "$EXTEND_LEDGERS" \
          --source-account "$SOURCE" --network "$NETWORK" --durability persistent
        stellar contract extend --wasm-hash "$hash" --ledgers-to-extend "$EXTEND_LEDGERS" \
          --source-account "$SOURCE" --network "$NETWORK" --durability persistent
        manifest "$p ttl-extended ledgers=$EXTEND_LEDGERS wasm-hash=$hash"
      else
        echo "+ stellar contract deploy --wasm $w --source-account $SOURCE --network $NETWORK"
        echo "+ stellar contract extend --id <new-id> --ledgers-to-extend $EXTEND_LEDGERS --source-account $SOURCE --network $NETWORK --durability persistent"
        echo "+ stellar contract extend --wasm-hash <sha256($w)> --ledgers-to-extend $EXTEND_LEDGERS --source-account $SOURCE --network $NETWORK --durability persistent"
        echo "  (dry-run; pass --execute to run)"
      fi
    done
    # Smart-account: upload code once, instantiate per household in app.
    w="$(wasm_for smart-account)"
    if [ "$EXECUTE" = "1" ]; then
      [ -f "$w" ] || die "build first: $w missing"
      manifest "smart-account wasm=$w sha256=$(sha256sum "$w" | cut -d' ' -f1) bytes=$(wc -c < "$w")"
      echo "+ stellar contract upload --wasm $w --source-account $SOURCE --network $NETWORK"
      hash="$(stellar contract upload --wasm "$w" --source-account "$SOURCE" --network "$NETWORK")"
      echo "smart-account wasm-hash: $hash"
      manifest "smart-account wasm-hash=$hash"
      stellar contract extend --wasm-hash "$hash" --ledgers-to-extend "$EXTEND_LEDGERS" \
        --source-account "$SOURCE" --network "$NETWORK" --durability persistent
      manifest "smart-account code ttl-extended ledgers=$EXTEND_LEDGERS"
    else
      echo "+ stellar contract upload --wasm $w --source-account $SOURCE --network $NETWORK"
      echo "+ stellar contract extend --wasm-hash <uploaded-hash> --ledgers-to-extend $EXTEND_LEDGERS --source-account $SOURCE --network $NETWORK --durability persistent"
      echo "  (dry-run; pass --execute to run)"
    fi
    echo "Next: verify each ID (mode=verify), fill scripts/ttl-manifest.$NETWORK.json, run ttl-keeper --check."
    ;;
  verify)
    [ -n "$CONTRACT_ID" ] && [ -n "$WASM_FILE" ] || die "verify needs --id C... --wasm <file>"
    check_cli
    local_hash="$(sha256sum "$WASM_FILE" | cut -d' ' -f1)"
    echo "local  $WASM_FILE sha256=$local_hash"
    echo "+ stellar contract info hash --id $CONTRACT_ID --network $NETWORK"
    onchain_hash="$(stellar contract info hash --id "$CONTRACT_ID" --network "$NETWORK")"
    echo "onchain $CONTRACT_ID hash=$onchain_hash"
    [ "$local_hash" = "$onchain_hash" ] || die "MISMATCH — do not configure app/signers against $CONTRACT_ID"
    echo "MATCH: $CONTRACT_ID runs exactly $WASM_FILE"
    ;;
  extend)
    guard_network_and_source
    [ -n "$CONTRACT_ID" ] || [ -n "$WASM_HASH" ] || die "extend needs --id and/or --wasm-hash"
    [ "$EXECUTE" = "1" ] && check_cli
    if [ -n "$CONTRACT_ID" ]; then
      run stellar contract extend --id "$CONTRACT_ID" --ledgers-to-extend "$EXTEND_LEDGERS" \
        --source-account "$SOURCE" --network "$NETWORK" --durability persistent
    fi
    if [ -n "$WASM_HASH" ]; then
      run stellar contract extend --wasm-hash "$WASM_HASH" --ledgers-to-extend "$EXTEND_LEDGERS" \
        --source-account "$SOURCE" --network "$NETWORK" --durability persistent
    fi
    echo "Instance and code are separate entries; extending one does not extend the other."
    ;;
  *)
    echo "usage: $0 build|deploy-shared|verify|extend [--network testnet|mainnet] [--source identity] [--execute] [--id C...] [--wasm-hash hex] [--wasm file]" >&2
    exit 64
    ;;
esac
