# Submission pack skeleton (Stellar Hacks: Full Orbit)

Deadline 2026-12-29 21:00 WAT; internal submit target 15:00 WAT.
Judging: Working product 30 / Innovation 25 / Market fit 25 /
Code quality 20. Austin submits and posts himself. Fill fields short
and literal; refresh every number from the live product on the day.

## Fields (draft, verify before paste)

- Project name + one-line pitch: HouseRules — No cash, no
  accusation. A payer gives a family member spending power that can
  only pay approved sellers, under a cap, revocable instantly, with
  public proof for every payment and refusal.
- Problem / who: payer delegating household spending without cash or
  accusation; family first, household staff and SME runners follow.
- How it works: payer-owned ruled smart account, spender delegate,
  recipient-guard allowlist + spending-limit policies on Stellar.
- On-chain proof: contract IDs + tester hash bundle (approved,
  unapproved refusal, over-cap, pause/revoke, repeats) — link proof
  page; every hash explorer-verifiable.
- Live link / run instructions: frozen domain + zero-secret judge
  path (`/demo` → `/proof`), fresh-clone commands in README.
- Demo video: link, duration, muted-readable.
- Revenue: payer subscription ₦1,500 family / ₦5,000 SME anchors,
  no percentage fee, seller bears own exit fee. Willingness
  UNVERIFIED until prepaid.
- Roadmap: informal-merchant instant naira via licensed partner,
  staff/SME editions, CCTP funding leg.

## Honest labels (must appear)

- Claim balance is not bank/OPay naira; partner payout pending.
  Interim exit route Blink proven 2026-12-10 (9 Stellar USDC →
  ₦13,015.97 OPay, fees ₦187.03, hash `da7873f7e903f8f5156694fd01eae3ff3fae5129e2499a4d3c39e211a0a5b2f2`);
  Blink is the recommended withdrawal app (seller completes
  Blink's own setup/KYC in Blink; only simple-KYC withdrawal
  apps are recommended, never hard-KYC ones), exact net shown
  before confirm,
  seller bears fee. Palremit pending; Busha fallback.
- Example refusals have no public receipt; recorded refusals are submitted
  failed transactions (fee charged, balances unchanged).
- Seeded vs testers' own money disclosed per proof row.
- Unfinished/mocked/pending parts listed; unaudited custom policy
  disclosed; prior ideation/research disclosed if the form asks
  (only submission-period work is scored).
- Live figures may differ from submission/demo; snapshot time stated.

## Pre-submit checklist

- [ ] README judge path, roadmap before licence (MIT, LICENSE file), share card live.
- [ ] Tracked tree audited: no `AGENTS.md`, internal notes, secrets.
- [ ] Numbers reconciled across video/README/submission/live app.
- [ ] Every proof hash clicked through to explorer.
- [ ] Fresh-clone run recorded on the submission commit.
