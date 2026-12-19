# HouseRules mainnet security + ops readiness

Audit slice: bypass completeness, relayer, API write auth, invite
tokens, PIN/receipt scoping, secrets, ops. **Nothing here authorises a
mainnet deploy, spend, or key creation.** Mainnet is a code change, not
an env flip: the relayer, envelope inspector, chain server, and
constants are hard-coded testnet (`testnet_only` refusals, testnet
passphrase, pinned testnet contracts). That is a safety feature — keep
it until the mainnet PR replaces it deliberately, in one reviewed diff.

## Findings (severity / status)

| ID | Sev | Finding | Status |
|---|---|---|---|
| F-01 | HIGH | Invite accept was non-atomic: read → sponsor creates seller account (2 XLM) → mark accepted, result unchecked. Concurrent accepts of one link could each spend sponsor funds and overwrite the enrolled signer/claim address. | **Fixed this PR**: atomic claim (`src/lib/testnet/invite-claim.ts`) before any sponsor spend; release-on-failure; token never echoed. Live-DB race test UNVERIFIED (no DB in audit env). |
| F-02 | HIGH | Unauthenticated household creation + activation = sponsor drain on mainnet: anyone can create a household, invite themselves as spender/seller, activate, and receive deploy fees + seller account + funded USDC. Testnet demo behaviour; mainnet must be invite-only pilot with per-day sponsor caps and Austin-approved activation. | **Open — mainnet blocker.** `HOUSERULES_PAUSED` kill switch added; allowlist/caps still to build in the mainnet PR. |
| F-03 | MED | Revoked spender / removed seller sessions stayed valid until 30-day cookie expiry (API access; chain rule still refused payments). | **Fixed this PR**: `requireActor` re-checks actor status every request. |
| F-04 | MED | Cookie-authenticated writes had no Origin check (SameSite=Lax only). | **Fixed this PR**: same-origin required for session writes (`checkSameOrigin`); frozen `NEXT_PUBLIC_APP_URL` wins when set. |
| F-05 | MED | No incident pause: stopping relayer/chain submission needed a code deploy or secret removal. | **Fixed this PR**: `RELAYER_PAUSED=1` / `HOUSERULES_PAUSED=1` env kill switches (503, idempotency key not claimed) + `/api/health` reports them. |
| F-06 | MED | `API_WRITE_TOKEN` had no strength floor; dev-open keyed only on `NODE_ENV`. | **Fixed this PR**: production token <32 chars refused (`write_auth_weak`); dev-open never on non-testnet. |
| F-07 | MED | Rate-limit bucket trusted client-spoofable `x-forwarded-for` first entry; JSON body cap trusted `content-length` (chunked bypass). | **Partly fixed**: trusted-bucket helper wired into relayer; streaming body cap wired into invite accept. Remaining routes still use `src/app/api/_shared.ts` helpers — swap them in the consolidation PR. |
| F-08 | MED | No health/monitoring endpoint; alerts webhook unsigned (receiver cannot verify origin); budget/rate-limit state in-memory (resets on redeploy, per-instance). | **Partly fixed**: `GET /api/health` added. Webhook HMAC + DB-backed budget still open; until then the relayer wallet balance + manual refill is the hard budget backstop. |
| F-09 | MED | `getBundle` returns every member/seller `credentialId` + signer public key to any household actor (same-phone multi-role convenience). On mainnet separate phones, a seller should not receive the payer's credential id. | **Open**: role-scope the bundle in the mainnet PR; UI recovery flow depends on it today. |
| F-10 | LOW | Invite links stored plaintext in payer `localStorage` until accepted/expired (pruned on refresh; link never rendered as text, copy-button only; token in URL fragment, SHA-256 at rest, 72h, single-use). Shared-phone risk remains while pending. | Accepted for pilot with 72h expiry; shorten to 24h + revoke-invite UI before open signup. |
| F-11 | LOW | Admin/activate/trustline submissions have no per-actor rate limit or idempotency (payer/seller-session gated, fee-capped, on-chain authorised — fee-drain only, bounded by relayer balance). | Open; add limits with F-02 caps. |

Verified good, no change: relayer fee-only envelope guard (single
transfer invoke, intent match, no relayer/source auth, fee cap 0.5 XLM,
15-min time bounds, unknown-signer refusal); DB idempotency (unique key
+ envelope, unknown-outcome never resubmitted); PIN device key
(PBKDF2 ≥210k, AES-GCM, trivial-PIN refusal, backoff/wipe, key never
leaves phone, PIN state in-memory and cleared on role switch); receipts
role-scoped, in-memory only, legacy storage purged; proof/alert writes
Bearer-gated, PII-screened, webhook payload codes+hash only.

## Bypass suite completeness

Evidence: `docs/USDC-BYPASS-EVIDENCE.md` (testnet USDC, Horizon-verified
hashes, balances unchanged). Every case below has a submitted FAILED
hash except negative amount, labelled honestly.

| Case | Result | Proof |
|---|---|---|
| approve(smart → spender) | FAILED 3223 | hash in evidence doc |
| transfer_from (no allowance) | FAILED SAC #9 | hash |
| burn | FAILED 3223 | hash |
| second token (XLM SAC) | FAILED 3002 | hash |
| muxed mismatch (approved G + muxed id) | FAILED 4108 | hash |
| zero amount | FAILED 4107 | hash |
| negative amount | guard 4107 by same `amount <= 0` check; contract unit test covers `0, -1, i128::MIN` (`contracts/recipient-guard/src/test.rs`); API schema rejects `0`/negative before the relayer (unit test this PR) | **UNVERIFIED-by-hash** |
| spender selects owner rule | FAILED 3002 | hash |
| spender admin: add seller / add signer / remove policy / weaker Default rule / raise cap | all FAILED 3002 | hashes |
| expired-auth replay | included FAILED, fee charged | hash |
| unapproved seller / over-cap | FAILED 4108 / 3221 | hashes + live proof rows |

Closing negative-amount by hash (testnet only, before mainnet): add one
case to `scripts/testnet-usdc-bypass-spike.mjs` — spender-signed
`transfer(smart → approved, -1_000_000)` built directly (the app schema
rightly refuses to build it), submit, expect included FAILED with
diagnostic 4107 (or 3223 if spending-limit fires first), balances
unchanged; archive hash in the evidence doc. Until that run exists, do
not claim a negative-amount hash. Austin may instead accept in writing
that schema + guard + SAC layers make it unreachable; the label stays
either way.

## Relayer mainnet values (pilot)

Fee-only signing and idempotency carry over unchanged; only the network
gate, passphrase, contracts, and limits change — in the mainnet PR, not
by env. Set explicitly in Vercel (validated by
`mainnetRelayerLimitIssues` in `src/lib/ops/guards.ts`):

| Env | Mainnet pilot value | Why |
|---|---|---|
| `RELAYER_DAILY_MAX_SUBMISSIONS` | `60` | pilot households only |
| `RELAYER_DAILY_FEE_BUDGET_STROOPS` | `120000000` (12 XLM reserved max-fee/day) | reservations count max fee (~0.33 XLM/envelope observed), charged fees are lower; binding daily cap |
| `RELAYER_RATE_LIMIT_PER_MINUTE` | `5` | per trusted client bucket |
| per-envelope fee cap (code) | keep `5_000_000` stroops (0.5 XLM) until mainnet fees are measured, then lower | hard bound per submission |

Alerts on: `submission_unknown` (critical), budget exhausted, refusal
spike, health non-200, relayer balance <5 XLM, sponsor balance <5 XLM
or <2 USDC. Budget/rate state is in-memory today (F-08): a redeploy
resets the day counter, so the wallet balance is the real cap — refill
manually, never auto-top-up.

## Env value sheet — mainnet (Austin sets in Vercel; secrets never in chat)

Fresh relayer + sponsor keypairs are generated **locally by Austin**
(e.g. Stellar Lab / SDK offline), secrets pasted only into Vercel env,
**public keys only** shared in chat for funding/verification. Deployer
key likewise never leaves Austin's machine; it is not a Vercel env var.

| Var | Value |
|---|---|
| `NEXT_PUBLIC_APP_URL` | `https://houserules-pay.vercel.app` (frozen origin / RP ID) |
| `NEXT_PUBLIC_STELLAR_NETWORK` | `public` — only in the mainnet PR deploy, never before |
| `NEXT_PUBLIC_STELLAR_RPC_URL` / `STELLAR_RPC_URL` | mainnet Soroban RPC (provider TBD by Austin; record choice) |
| `STELLAR_HORIZON_URL` | `https://horizon.stellar.org` |
| `NEXT_PUBLIC_USDC_SAC_ADDRESS` | mainnet USDC SAC — verify from issuer at deploy time, do not copy from chat/docs |
| `NEXT_PUBLIC_SMART_ACCOUNT_WASM_HASH` | hash of the exact audited WASM uploaded on mainnet |
| `NEXT_PUBLIC_WEBAUTHN_VERIFIER_ADDRESS` / `NEXT_PUBLIC_ED25519_VERIFIER_ADDRESS` | mainnet verifier deployments, verified on-chain |
| `NEXT_PUBLIC_RECIPIENT_GUARD_ADDRESS` / `NEXT_PUBLIC_SPENDING_LIMIT_POLICY_ADDRESS` | mainnet policy deployments from the deploy run |
| `RELAYER_SECRET_KEY` / `RELAYER_PUBLIC_KEY` | fresh keypair; secret in Vercel only, public key in chat |
| `SPONSOR_SECRET_KEY` | fresh keypair; secret in Vercel only |
| `DEMO_SPONSOR_SECRET_KEY` | unset on mainnet (demo only) |
| `DATABASE_URL` / `DATABASE_URL_UNPOOLED` | Neon mainnet branch (or `HOUSERULES_DB_*` prefixed names — do not rename/duplicate) |
| `API_WRITE_TOKEN` | fresh ≥32-char random, Vercel only |
| `ALERT_WEBHOOK_URL` | https receiver; codes+hash only |
| `RELAYER_DAILY_MAX_SUBMISSIONS` / `RELAYER_DAILY_FEE_BUDGET_STROOPS` / `RELAYER_RATE_LIMIT_PER_MINUTE` | `60` / `120000000` / `5` |
| `HOUSERULES_PAUSED` / `RELAYER_PAUSED` | unset/`0` normally; `1` = incident pause |
| `CCTP_IRIS_API_URL`, `VTPASS_*`, `PROOF_ARCHIVE_BUCKET` | unset until those legs are separately approved |

## Funding sheet (Austin approves + funds; no spend in this audit)

| Account | Fund | Covers |
|---|---|---|
| Deployer (Austin local) | 30 XLM | WASM uploads (account/guard/policy/verifiers), contract deploys, rent/TTL headroom |
| Relayer (fresh) | 20 XLM | fee-only submissions; manual refill only, alert <5 XLM |
| Sponsor (fresh) | 10 XLM + 2 XLM per seller | seller claim account creation (2 XLM each) + trustline/fee headroom |
| Pilot USDC float | 5–10 USDC dust | first household funding + refusal probes; testers' own money beyond that, seeded pilot disclosed |

Verify every public key/address from Austin's own generation output
before funding; a wrong-address send is unrecoverable.

## Ops runbook

- **Monitoring**: external uptime check on `GET /api/health` (1–5 min),
  alert on non-200 / `databaseReachable:false` / unexpected
  `paused:true`. Daily: relayer + sponsor balances (Horizon), budget
  snapshot on `/api/relayer`, alert events table review.
- **Alerts**: `ALERT_WEBHOOK_URL` receiver must treat payloads as
  unauthenticated until HMAC lands (F-08) — use an unguessable https
  path, act only on codes/hashes, verify hashes on explorer.
- **Backups**: Neon point-in-time restore on the production branch;
  weekly logical export (`pg_dump` via unpooled URL, stored offline by
  Austin, never in repo/chat); restore drill into a scratch branch
  before mainnet and quarterly — UNVERIFIED until a drill is recorded.
  DB loss does not move principal (chain rules stand) but loses
  sessions/invites/proof rows; proof hashes remain on-chain.
- **Incident pause**: set `RELAYER_PAUSED=1` (stops chain submission)
  or `HOUSERULES_PAUSED=1` (also stops households/invites/accepts) in
  Vercel → redeploy → confirm `/api/health` shows paused. Payer pause/
  revoke on-chain remains available per household. Unpause = unset +
  redeploy + health check + one recorded refusal probe.
- **TTL keeper**: guard/policy entries extend 30d on use; idle
  households, smart-account instance, and WASM code entries still age.
  Weekly: `node scripts/ttl-keeper-check.mjs <guard> <policy>
  <smartAccount...>` (read-only, exit 2 = act). Extend before <7d via
  an Austin-approved fee-paying extension; archived entries need
  restore before use — never let a live household archive.
- **Secrets**: scan tracked tree before every deploy (this audit:
  no Stellar secrets, private keys, cloud keys, or credentialed DB URLs
  in tracked files; placeholders only in `.env.example`; full git
  history scan UNVERIFIED). Rotate `API_WRITE_TOKEN` and relayer/sponsor
  keys on any suspected exposure: pause → new keypair → fund → env swap
  → redeploy → drain old wallet → unpause.

## Mainnet approval gate (exact steps, in order)

1. Austin approves: mainnet PR scope incl. F-02 allowlist/caps, F-09
   bundle scoping, negative-amount hash or written acceptance.
2. Austin generates fresh deployer/relayer/sponsor keypairs locally;
   shares public keys only.
3. Austin funds per funding sheet; verifies addresses himself.
4. Mainnet PR merged: network gate, mainnet constants verified
   on-chain, limits above, migration on Neon mainnet branch, backup
   restore drill recorded, health monitor live.
5. Deploy with `HOUSERULES_PAUSED=1`; verify health, env names only,
   relayer public key; unpause; one dust payment + one recorded
   refusal with hashes archived before any tester money.

## UNVERIFIED

Live-DB invite race + session-status behaviour, mainnet fees/rent/TTL,
webhook receiver, backup restore, full-history secrets scan,
negative-amount hash, passkey on roster phones, seller cash-out —
none of these are passes until evidence is recorded.
