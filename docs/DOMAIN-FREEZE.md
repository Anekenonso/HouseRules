# Domain freeze decision sheet

Passkey enrolment binds to the WebAuthn RP ID (the domain). Changing
the domain after testers enrol orphans their passkeys. Freeze first,
enrol second — code refuses tester enrolment until frozen.

## Decision (Austin fills, smallest set)

| # | Decision | Options | Chosen |
|---|---|---|---|
| 1 | Production domain | custom domain / `*.vercel.app` subdomain | |
| 2 | Exact origin | `https://…` (no trailing path) | |
| 3 | Registrar/DNS owner | Austin account only | |
| 4 | Freeze date | before first tester enrolment | |

## Rules once frozen

- `NEXT_PUBLIC_APP_URL` = the frozen origin, everywhere (preview
  deployments use their own origin and must never enrol real testers).
- RP ID never changes for the hackathon; a new domain = new enrolment
  for every payer, spender, and seller.
- WhatsApp links point at the frozen origin so the Chrome handoff
  lands on the same RP ID the passkey was created under.
- Record the frozen origin + date in `docs/GATE-CHECKLIST.md` outcome.

## UNVERIFIED until done

Domain ownership/DNS, TLS on the frozen origin, passkey enrolment
under that RP ID on roster phones.
