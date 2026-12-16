# HouseRules deployment readiness (testnet)

Testnet only. **No public deploy, mainnet, or tester money until the
Austin gate closes** (roster, production domain freeze, real-phone
passkey proof, live exact-net exit rehearsal — `docs/GATE-STATUS.md`).
This doc is the runbook for when that gate closes; nothing here is a
claim that a deployment exists today.

## Store selection

| Database URL env | Proof / alerts / idempotency stores | Label |
|---|---|---|
| usable `postgres://` URL in `DATABASE_URL`, else `HOUSERULES_DB_DATABASE_URL`, else `POSTGRES_URL`, else `DATABASE_URL_UNPOOLED`, else `HOUSERULES_DB_DATABASE_URL_UNPOOLED`, else `POSTGRES_URL_NON_POOLING` | DB-backed (`src/lib/db/stores.ts`, Neon Postgres) | `storeMode: "database"` on `GET /api/proof`, `GET /api/relayer` |
| none usable (absent, empty, or placeholder) | In-memory single-instance demo stores | `storeMode: "in_memory_demo"` — state resets on restart, never pitched as durable |

`GET /api/proof` also returns `databaseEnv` with variable **names only**
(`source`, `present`, `ignored`) so an empty/placeholder `DATABASE_URL`
shadowing Neon aliases, or vars set on the wrong Vercel project, can be
diagnosed without exposing values. Env changes need a production
redeploy; check the deployment serving the frozen domain, not a preview.

## Database migration

```bash
# Direct (non-pooled) Neon URL: DATABASE_URL_UNPOOLED, or
# HOUSERULES_DB_DATABASE_URL_UNPOOLED for named Neon storage.
# WARNING: once a usable URL resolves, storeMode flips to "database"
# and GET /api/proof queries tables immediately — run this migration
# first or immediately after merging, or proof returns 500 until
# tables exist. That 500 means env wiring worked, migration pending.
DATABASE_URL_UNPOOLED='<direct Neon production-branch URL>' npx drizzle-kit migrate
```

Migration: `drizzle/0000_houserules_initial.sql` (8 tables, unique
proof `tx_hash+kind`, unique idempotency envelope, simulated-hash and
testnet check constraints). Applying it to a real Neon database is
**UNVERIFIED** until Austin provisions the project and the run is
recorded with its commit.

## Environment

Copy `.env.example`; set real values only in the deployment platform's
secret store. Required before any public testnet deployment:

- `NEXT_PUBLIC_APP_URL` — frozen production origin (passkey RP ID
  source). Enrolment stays refused until the domain is frozen.
- `NEXT_PUBLIC_STELLAR_NETWORK=testnet` — APIs refuse to serve on any
  other network (`testnet_only` 503).
- `DATABASE_URL` + `DATABASE_URL_UNPOOLED` — Neon pooled/direct.
  Named Neon storage (`houserules-db`) prefixes these in Vercel as
  `HOUSERULES_DB_DATABASE_URL` + `HOUSERULES_DB_DATABASE_URL_UNPOOLED`;
  the resolver accepts both, standard names first. Do not rename or
  duplicate them by hand.
- `API_WRITE_TOKEN` — Bearer token for `POST /api/proof` and
  `POST /api/alerts`. Unset in production = writes refused (503,
  `write_auth_not_configured`); local dev without it is labelled
  dev-open. `GET /api/proof` stays public by design.
- `RELAYER_SECRET_KEY` — fee-only relayer. Unset = labelled 503,
  nothing submitted, idempotency key not claimed. The relayer cannot
  move principal or alter pre-signed auth.
- Optional: `ALERT_WEBHOOK_URL` (https; codes + public hash only).

## Gated funding legs (labelled, not live)

`src/lib/funding/gates.ts` is the single source for leg status:

- **Stellar USDC** — live on testnet, spike-proven.
- **CCTP USDC-in** — self-relayed into Stellar (domain 27); Circle
  Forwarding does not deliver to Stellar. Fee/timing/landed amount
  UNVERIFIED until a measured testnet transfer is archived. No quote
  is shown before then.
- **VTpass biller** — behind the gate decision, funded VTU float, and
  live solo KYC (all UNVERIFIED). Value would land on the named
  reference through a third-party balance, labelled per row.

## Pre-deploy checklist (all must pass, in order)

- [ ] Austin gate closed: roster + dignity check, domain frozen,
      real-phone passkey/device-key proof, Busha exact-net rehearsal.
- [ ] Neon project provisioned; migration applied and recorded.
- [ ] `API_WRITE_TOKEN`, `RELAYER_SECRET_KEY`, DB URLs set in platform
      secrets; none in repo/chat; secrets scan clean on tracked tree.
- [ ] Fresh-clone zero-secret check recorded with commit
      (`docs/FRESH-CLONE.md`).
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` green
      on the deploy commit.
- [ ] Judge path walked on a phone: `/demo` → `/proof` → refusal hash
      opens in explorer; simulated rows show no hash.
- [ ] Honest labels intact: claim balance ≠ bank/OPay naira, partner
      payout pending, ₦9,800 is a mock figure, subscription anchors
      ₦1,500/₦5,000 with no percentage fee, seller bears exit fee.

## UNVERIFIED

Live Neon migration + DB store behaviour under concurrency, production
domain/RP ID, real-phone passkey, CCTP measured transfer, VTpass
account/float/KYC, exact-net seller exit, mainnet dust, tester proof,
willingness to pay.
