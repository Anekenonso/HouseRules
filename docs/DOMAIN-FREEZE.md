# Domain freeze decision sheet

Passkey enrolment binds to the WebAuthn RP ID (the domain). Changing
the domain after testers enrol orphans their passkeys. Freeze first,
enrol second — code refuses tester enrolment until frozen.

## Decision (Austin fills, smallest set)

| # | Decision | Options | Chosen |
|---|---|---|---|
| 1 | Production domain | custom domain / `*.vercel.app` subdomain | `*.vercel.app` subdomain |
| 2 | Exact origin | `https://…` (no trailing path) | `https://houserules-pay.vercel.app` |
| 3 | Registrar/DNS owner | Austin account only | Austin Vercel account (Trades With Ken) |
| 4 | Freeze date | before first tester enrolment | 2026-12-15 (before any tester enrolment) |

## Rules once frozen

- `NEXT_PUBLIC_APP_URL` = the frozen origin, everywhere (preview
  deployments use their own origin and must never enrol real testers).
- RP ID never changes for the hackathon; a new domain = new enrolment
  for every payer, spender, and seller.
- WhatsApp links point at the frozen origin so the Chrome handoff
  lands on the same RP ID the passkey was created under.
- Record the frozen origin + date in `docs/GATE-CHECKLIST.md` outcome.

## Verified / UNVERIFIED

Verified 2026-12-15: `https://houserules-pay.vercel.app/` serves the
testnet demo over TLS (`/`, `/demo`, `/proof` HTTP 200, honest
testnet/no-real-money labels). Still UNVERIFIED: passkey enrolment
under that RP ID on roster phones, and `NEXT_PUBLIC_APP_URL` in Vercel
matching this origin (share-card metadata still pointed at another
`*.vercel.app` origin when checked — update env + redeploy, then
re-check). No tester enrolment until that matches.
