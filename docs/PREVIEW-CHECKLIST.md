# Deployment preview checklist (exact manual steps)

No deploy until the gate closes (`docs/GATE-CHECKLIST.md`). These are
Austin's manual steps; secrets go only into platform secret stores,
never repo/chat. Preview deployments must never enrol real testers
(passkey RP ID differs from the frozen domain).

## 1. Neon (database)

- [ ] Create Neon project (Austin account), region nearest Nigeria.
- [ ] Copy pooled connection string → `DATABASE_URL`;
      direct (non-pooled) string → `DATABASE_URL_UNPOOLED`.
- [ ] Apply migration against the direct URL:
      `npx drizzle-kit migrate` (8 tables,
      `drizzle/0000_houserules_initial.sql`); record date + commit.
- [ ] Verify tables exist; note UNVERIFIED concurrency behaviour
      until load-tested.

## 2. Vercel (app)

- [ ] Import `Anekenonso/HouseRules` into Austin's Vercel team;
      framework preset Next.js; root directory repo root.
- [ ] Set env vars (Production + Preview) from `.env.example`:
      `NEXT_PUBLIC_APP_URL` (frozen origin),
      `NEXT_PUBLIC_STELLAR_NETWORK=testnet`, RPC/Horizon URLs,
      contract addresses/WASM hash (recorded testnet values),
      `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `API_WRITE_TOKEN`,
      `RELAYER_SECRET_KEY`, `SPONSOR_SECRET_KEY`,
      relayer budget/rate limits; optional `ALERT_WEBHOOK_URL`.
      CCTP/VTpass vars stay unset until those legs pass their gates.
- [ ] Attach the frozen domain; confirm TLS; confirm preview URLs
      are not shared with testers.
- [ ] Deploy preview from the gate-passed commit only.

## 3. Verify before sharing any link

- [ ] `GET /api/proof` shows `storeMode: "database"`, testnet label.
- [ ] `POST /api/proof` without Bearer token → 401; with token → 2xx.
- [ ] Judge path on a phone: `/demo` → `/proof` → refusal hash opens
      in explorer; simulated rows show no hash.
- [ ] Share card renders (name + pitch + testnet label); copy-link
      and download work on a phone.
- [ ] Secrets scan clean on tracked tree; no `AGENTS.md`, no
      workflow files, no internal notes in public artifacts.
- [ ] Honest labels intact: claim balance ≠ bank/OPay naira, partner
      payout pending, ₦1,500/₦5,000 subscription, no percentage fee,
      seller bears exit fee.
