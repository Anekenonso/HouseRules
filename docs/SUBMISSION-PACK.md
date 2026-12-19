# Submission pack (paste-ready) (Stellar Hacks: Full Orbit)

Deadline 2026-12-29 21:00 WAT; internal submit target 15:00 WAT.
Judging: Working product 30 / Innovation 25 / Market fit 25 /
Code quality 20. Austin submits and posts himself. Refresh every
number from the live product on the day; only demo-video link and
tester-round figures stay blank until they exist.

## Fields (draft, verify before paste)

- Project name + one-line pitch: HouseRules — No cash, no
  accusation. A payer gives a family member spending power that can
  only pay approved sellers, under a cap, revocable instantly, with
  public proof for every payment and refusal.
- Problem / who: payer delegating household spending without cash or
  accusation; family first, household staff and SME runners follow.
- How it works: payer-owned ruled smart account, spender delegate,
  recipient-guard allowlist + spending-limit policies on Stellar.
- Live link: https://houserules-pay.vercel.app (household
  /household, proof /proof, about /about). Repo:
  https://github.com/Anekenonso/HouseRules
- Run instructions: README "Run it" — clone, pinned pnpm frozen
  install, dev, http://localhost:3000, zero secrets. Local proof
  page does not show production DB rows; live proof page does.
- On-chain proof: recipient guard
  CB35EQNL2TBNADVRKGUQC7UD35DAGKBALCNAVWVI756WK3KT5ZHD54CB,
  spending limit
  CCC4SB7Q64CR6UBKZ2VW4BQCPZJBER6CZONRMBNVHX6DP2LVUJ3AJZ3Q,
  USDC SAC CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA.
  Approved 58334b716192ff839556bfbb99f3f3900bd0f83e951903906f5dfb73586ab6e6;
  unapproved 4108 56a50de5eee799e0f40e9c617f69f9b89a3069cd78b6d61df72d9bce942a88c6;
  over-cap 3221 f1bb4a7088b18538480fad9169d113aa3d40c0a848c56d26e1816f70020c867e;
  paused 3016 2b97cbbb360844b37f6242bdae47011df64550586a9e4c30f21e14036631226f;
  revoked 3000 c5ea9e6b9420b63493a3795d26786c8706e28ce3e708205427418d81f814df9b;
  sponsored claim 0 XLM 1f2bdae5018a3b578ecc9e03e5c6901e8cfc589278885745226b456bcfc47636;
  platform-principal refused 3bd70fd5db19b6b22e968ff5197165b24a32b913b464ba10051104e91ae04480.
  Tester hashes added from live proof page on the day: 4
  rule-proving household rows headline; 3 undecided rows segregated,
  never counted as rule proof.
- Demo video: [link + duration — record from docs/DEMO-SCRIPT.md,
  real household flow, muted-readable]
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
- Live deployment runs on the Stellar test network; mainnet pending
  founder approval and funding (docs/MAINNET-READINESS.md).
- Recorded refusals are submitted failed transactions (fee charged,
  balances unchanged). Undecided rows failed before the guard ran
  and are not rule proof.
- Seeded vs testers' own money disclosed per proof row.
- Unfinished/mocked/pending parts listed; unaudited custom policy
  disclosed; prior ideation/research disclosed if the form asks
  (only submission-period work is scored).
- Live figures may differ from submission/demo; snapshot time stated.

## Pre-submit checklist

- [x] README real-product copy, run path, roadmap before MIT licence.
- [x] Proof page rule-proving headline, undecided segregated, contract IDs.
- [ ] Tracked tree audited: no `AGENTS.md`, internal notes, secrets.
- [ ] Numbers reconciled across video/README/submission/live app.
- [ ] Every proof hash clicked through to explorer.
- [ ] Fresh-clone run recorded on the submission commit.
