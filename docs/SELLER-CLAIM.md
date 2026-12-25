# Seller claim enrolment — flow, sequencing, phone matrix (gate pack C)

**Handoff:** §2A locked seller constraints, §3 seller flow, §5.5 exit,
§7 Phase 1.4–1.5, §7A claim gate, §8 authority/security. **Code:**
`src/lib/seller/claim.ts` (sequencing plan, platform guard, exact-net
arithmetic), `src/lib/auth/passkey.ts`, `src/lib/auth/device-key.ts`.
**Status: SPIKE-VERIFIED 2026-12-19.** One-tx sponsored sandwich
proven on testnet (seller 0 XLM, trustline included, hash
`1f2bdae5018a3b578ecc9e03e5c6901e8cfc589278885745226b456bcfc47636`),
seller paid 1 testnet USDC, platform-principal SAC attempt FAILED
on-chain (`3bd70fd5db19b6b22e968ff5197165b24a32b913b464ba10051104e91ae04480`),
classic platform attempts tx_bad_auth pre-ledger. Wired into invite
accept. Real-phone enrolment timings still UNVERIFIED until tester
rounds (`docs/LOWEST-END-PHONE-TEST.md`).

## The promise being engineered (locked, §2A)

Small digital seller (WhatsApp/Instagram/service, currently paid by
OPay/bank transfer) taps a claim link, enrols with fingerprint or PIN
in ~30 seconds (hard limit ~1 minute — exceeding it is a §7A kill
criterion), installs nothing, does no KYC to **receive**, holds
**0 XLM**, pays no monthly fee and no transaction percentage. Approved
payments land as exact amounts in her claim balance with a public
receipt per payment. She chooses: keep dollars / send to own wallet /
withdraw at an exact quoted net, bearing her own exit fee
(`docs/EXIT-QUOTE.md`). Informal-merchant instant naira to existing
bank/OPay is **phase two** and is never promised here.

Roster/domain are Austin TODOs (§12) — flagged, not assumed: seller
names, phone models, and the frozen production domain must exist
before this flow enrols a real tester. Passkeys bind to the RP domain;
enrolling on a preview origin orphans credentials (`assertRpFrozen`
in passkey.ts refuses until the domain is frozen).

## Two claim-account kinds (labelled per seller, §7A)

| | A. `classic-ed25519` (device key + PIN) | B. `smart-passkey` (WebAuthn) |
|---|---|---|
| Signer | Ed25519 key generated on her phone, PIN-encrypted at rest | P-256 passkey in platform credential manager |
| Address | Classic `G…`, derived on-device from public key (`accountAddressFromPublicKey`) | Smart account `C…`, WebAuthn verifier signer |
| Setup tx | One sponsored sandwich: BeginSponsoring + CreateAccount(0 XLM) + ChangeTrust(USDC) + EndSponsoring | Sponsored deploy; relayer carries deploy/rent |
| Trustline | Yes, sponsored (1×baseReserve) | Not needed for SAC USDC |
| Sponsor liability | 3×baseReserve (account 2 + trustline 1); at 0.5 XLM baseReserve = 1.5 XLM/seller — VERIFY live baseReserve + record actuals | Rent/TTL — measure at spike, do not guess (`sponsoredReserveXlm` returns null) |
| Moving balance later | Seller signs; relayer fee-bumps (classic inner tx seller-signed, unalterable) | Seller authorises via passkey; relayer submits/pays fees |
| Recovery | PIN forgotten + phone lost = key gone; backup prompt + small caps until proven | Credential-manager sync/second device per platform; still prompt backup |
| Choose when | No passkey (low-end/shared Android, no screen lock) — expected common case | Passkey probe passes on her actual phone |

Routing is by capability probe on her device (`decideAuthRoute`), never
by assumption. Record which kind each seller got — proof rows label it.

## Sequencing (enforced order; `enrolmentPlan()` in claim.ts)

1. **Open claim link.** Single-use, expiring token; recruited sellers
   only (unsolicited links read as scams, §8). Screen names who invited
   her; she confirms it is someone she knows. WhatsApp/Instagram
   webview detected → hand off to Chrome **before** any ceremony
   (Android intent URL; plain copy-link instruction elsewhere). Token
   stripped from URL after enrolment; server stores token hash only.
2. **Seller creates her key on her phone.** Passkey ceremony or
   device-key + PIN (4–6 digits, trivial PINs refused, backoff + wipe
   after 10 failures). Private key never leaves the phone; server sees
   public key/address only (`assertOnlyPublicMaterial` guard).
3. **Sponsored account creation.** Sandwich tx (kind A) signed by
   seller + sponsor, sponsor pays fee and carries reserves; or
   sponsored smart-account deploy (kind B). Seller holds 0 XLM at
   every point — there is no step where she must buy or receive XLM.
4. **Confirm on-chain.** Poll to SUCCESS; verify account + USDC
   trustline (A) or signer registration (B); archive enrolment hash.
   Poor network: persist signed envelope + hash before submit, resubmit
   the same envelope, never rebuild until expiry + not-found (§0).
5. **Payer allowlists.** Only after on-chain confirmation and payer
   re-confirms seller name/address out-of-band. First-payment cap
   ~₦1,000 + 24h cooling before cap rises; any detail change = new
   seller, re-verify + cooling (§3). Spender can request, never add.
6. **First payment + receipt.** Small approved payment lands; seller
   sees exact amount, naira-equivalent beneath, receipt number + hash,
   explorer link. Enrolment elapsed time + stuck points logged.

Invariant: money is never sent to an address before its key exists on
the seller's phone, never to a platform-generated key, and never
allowlisted before enrolment confirms. A claim link alone moves no
money — it only binds a fresh seller key to an invited slot.

## Platform cannot move principal — how it is proven, not just claimed

- **Construction:** every platform-built tx touching a claim account
  passes `assertPlatformClaimTxSafe` — allowlist of op kinds only
  (begin/end sponsoring, createAccount at 0 XLM, seller-sourced
  add-USDC-trustline, fee-bump wrapper). `payment` from seller,
  `setOptions` (add signer / lower threshold), `accountMerge`,
  trustline removal, host-function balance moves: refused in app code,
  unit-tested.
- **Protocol:** sponsorship is reserve liability, not signing
  authority. Sponsor is never a signer on the claim account; no
  platform recovery signer exists. Fee-bump cannot alter the
  seller-signed inner tx. Relayer can delay/refuse submission
  (liveness), never redirect principal — seller can always take her
  signed tx elsewhere; copy and runbook must keep that path real
  (export address + signed-envelope retry), or the claim is theatre.
- **Spike proof (§7A gate):** attempt, on testnet, with sponsor +
  relayer + deployer keys: pay out of a claim balance, add platform
  signer, merge account, remove trustline with balance, invoke SAC
  transfer as platform. Every attempt must fail on-chain; archive the
  failed hashes. "Claim sequencing proven: platform cannot move claim
  principal under any admin/recovery path" (§7 Phase 0) is a gate
  line, not a README assertion.
- **Honest limit:** seller key compromise/loss is seller-side risk.
  Platform cannot rescue a lost-key claim balance and must say so
  before balances grow: backup prompt at enrolment, accumulate-then-
  exit guidance, small caps until the route is proven (§8).

## Seller-facing copy rules (§3)

Naira primary, dollar equivalent beneath; exact amounts; "receipt
number" for hash with hash shown; no crypto jargon ("balance", not
"wallet/trustline/XLM"); dignity framing; public-on-chain disclosure
before consent (amounts/destinations are public — never imply
privacy the mechanism does not give). Exit screen shows gross, rate,
each cost, exact net, expiry, destination — or refuses to quote
(`docs/EXIT-QUOTE.md`). Never "naira sent to your OPay" for a claim-
balance credit.

## Real-phone test checklist / matrix (fill from roster; no assumed phones)

Gate requires claim enrolment on 2–3 real tester phones including the
lowest-end roster phone, through the WhatsApp→Chrome handoff, seller
at 0 XLM (§7 Phase 0, §7A matrix). Roster values are Austin TODO —
every cell below is recorded at test time, not pre-filled.

| # | Check | Seller 1 | Seller 2 | Lowest-end roster phone |
|---|---|---|---|---|
| 1 | Phone model / Android version / browser + version | record | record | record |
| 2 | Entry: WhatsApp link → webview detected → Chrome handoff succeeds unaided? taps + seconds | record | record | record |
| 3 | Capability probe result (passkey? platform authenticator? Ed25519 WebCrypto?) | record | record | record |
| 4 | Route taken (smart-passkey / classic-ed25519) and why | record | record | record |
| 5 | Enrolment wall-clock, link-tap → balance-ready (target ~30s, hard ~60s) | record | record | record |
| 6 | Attempts needed; stuck points verbatim | record | record | record |
| 7 | Seller XLM balance after enrolment (must be 0); sponsor reserves/fees actual | record | record | record |
| 8 | First payment: exact amount visible + receipt/explorer opens on her phone | record | record | record |
| 9 | Sign-to-exit-keep/wallet path rehearsed (testnet) without XLM | record | record | record |
| 10 | Poor-network drill: airplane-mode mid-submit → retry, no double anything | record | record | record |
| 11 | PIN/passkey failure drill: wrong PIN backoff message understood? | record | record | record |
| 12 | Seller teach-back: "where is your money, how do you get naira, what does it cost?" in her words | record | record | record |
| 13 | Accept-again answer + would she install anything? (must be no) | record | record | record |

Also per §7A matrix: payer passkey row and spender device-key row on
their roster phones, same columns. Support minutes per seller logged
(>~15 min/family/month erases the ₦1,500 contribution, §8).

**Pass:** all rows enrol ≤~60s unaided-or-light-touch, 0 XLM held,
first payment receipted, teach-back correct on claim-vs-bank.
**Kill/downgrade:** setup >~1 min on lowest-end phone, handoff fails,
seller must install a wallet/gateway, or platform-principal proof
fails → stop, report in §0 format, Austin decides. Do not recruit
more sellers on a flow the gate phone cannot complete.

## Failure modes and plain-language handling

- **Expired/reused link:** "Ask for a new link — your money is not
  lost." Payer re-issues; old token stays dead.
- **Wrong person enrolled (link forwarded):** payer out-of-band
  confirm + cooling + first-payment cap bound the loss; completed
  payments stand, copy never promises reversal (§8).
- **Phone lost / PIN forgotten:** claim balance unreachable by anyone,
  including platform — stated at enrolment, backup prompt, small caps.
  Payer stops future payments by removing seller; past balance is the
  honest cost of no platform custody.
- **Sponsor drained:** enrolments/exits pause with plain status;
  balances untouched; sponsor balance alerts + separate demo sponsor
  (§8). Seller money never depends on sponsor solvency for ownership,
  only for fee-paid movement.
- **Venue exit unavailable:** keep/own-wallet remain; never substitute
  a manual float payout (rejected, §2A).
