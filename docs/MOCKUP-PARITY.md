# Mockup parity audit (2026-12-16)

Reference: approved `houserules-mockup` artifact (visual bar per handoff §0:
real UI must match or beat it, seller section especially). Compared against
live https://houserules-pay.vercel.app and `main` at `9317f97`.

## Mockup system

- Five tabs: Home / Rules / Pay / Seller / Proof. Pricing off-tab.
- Palette: mint page, ink `#0b2e21`, pine `#0b5c3f`→`#073d2a`, lime
  `#c8f169`, amber `#ffb43a`, red `#c0392b`, pale-green ok panels.
- Type: Bricolage Grotesque headings/amounts, Manrope UI, mono for hashes.
- Hierarchy per screen: context line → title → dominant balance/list →
  stacked white cards → one full-width primary action → reassurance copy.
- Plain naira household language; no crypto/PIN/passkey jargon; ownership
  and consequences stated before and after every action.

## Gaps found and fixed in this PR

| Screen | Gap vs mockup | Fix |
| --- | --- | --- |
| Shell | Cream palette, system font, 6-item nav incl. Enrol/Testnet, no active state | Mockup palette + lime/amber, Bricolage/Manrope, five mockup tabs with active dot on demo/product surfaces; route-aware header badge, and plain Home/Household/Proof/Demo nav on real `/testnet` + `/enrol` routes (UX-cleanup reconciliation) |
| Home | No balance hero, three competing CTAs, enrol equal weight | Pine gradient balance hero with cap progress (labelled example), lime headline highlight, enrol/about demoted to text links |
| Pricing | No who-pays breakdown, generic badge | "Who pays what", lime FOR FAMILIES tag, everyone-else breakdown (spender/seller free, percentage none, seller cash-out upfront) |
| Payer home | Fund/invite before sellers/feed; no avatars; no plan teaser | Mockup order: balance → spender/pause → sellers → activity → fund/invite/sweep → family-plan teaser; pastel initial avatars; "you own this money" copy |
| Spender controls | Pause small inline button | Full-width red "Pause {name} now", green "Turn {name} back on", avatar row |
| Set rules | Numeric cap input + select window | ₦1,000 stepper with big display amount, expiry chips, avatar seller rows, "apply straight away" save copy |
| Spender home | Request-a-seller before history | History before request; avatar seller rows |
| Spender pay | Small amount input, inline result cards | Big display amount, mockup quick chips, avatar picker rows, centred approved/refused result panels with disc, amount, plain reason, proof link |
| Seller | Payments before exit, no destination choice, green CTA | Exact-net exit second, OPay/bank destination selector, mockup breakdown labels, lime "Send ₦X to OPay/bank" CTA, centred success panel, no-install copy |
| Proof | Share card second, receipt framed as explainer | Receipt first with status/amount/seller/rule-checked/public-reference rows, proves vs does-not-prove, share card last |

## Remaining gaps (not in this PR)

- `/testnet` real flow has no mockup counterpart for PIN/passkey, invites,
  role switching, trustlines, addresses, or testnet badges — drift
  concentrates there. The merged UX-cleanup PR owns `testnet-flow.tsx`
  (next-step state machine, invite-link exposure, banner scope); this PR
  deliberately does not touch that file to avoid conflicts. Parity follow-up
  after it lands: pine balance hero per role, naira-equivalent beside
  testnet USDC, centred result panels (shared `ResultPanel` now exists),
  avatar people rows, plain-language headings.
- Demo figures (₦20,000 hero, ₦10,000 claim, ₦9,800 net) remain labelled
  examples; never live results. Busha exact-net rehearsal still gates any
  bank-payout claim.
- Mockup expiry chips are presentation-only in the artifact; the demo rules
  screen keeps the honest rolling-window wording. Real expiry enforcement
  is a contract/product item, UNVERIFIED in UI copy.
- Dark mode exists in the mockup source only; live app is light-only.

<!-- Preview retriggered 2026-12-16 after Neon preview-branch cleanup. -->

## Second parity pass — logo branch (2026-12-16 evening)

Austin chose the bottom-right premium logo concept: bold deep-pine house
frame, lime check inside, lime coin with money sign overlapping lower
right. It is recreated as clean vector geometry and placed in the header,
favicon, Apple touch icon, PWA manifest/icons, Open Graph/share image,
proof share card, and README.

This pass applies the mockup system more exactly across demo, testnet, and
phone-setup screens:

- Exact light palette tokens (`#dcefe2`, `#c9e6d3`, `#0b2e21`, `#3d5c4d`,
  `#ffffff`, `#f2f8f3`, `#cfe0d4`, pine `#0b5c3f`→`#073d2a`, lime
  `#c8f169`, amber `#ffb43a`) and dark-mode token overrides.
- Flat white cards: 20px radius, 1.5px line border, 16px padding, 14px
  block gaps; pine gradient balance heroes at 24px radius/20px padding.
- Typography: Bricolage Grotesque headings/money, Manrope UI with minimum
  semibold weight, IBM Plex Mono for public references; 27px screen titles,
  44px balances, 17px card headings/buttons, 15px context lines, tight
  1.05 heading line-height.
- Navigation: five mockup tabs with line icons and mint active pill on
  product/demo surfaces; flat Home/Household/Proof/Demo nav on testnet and
  phone-setup routes.
- Motion: 0.25s screen fade/rise, 0.3s result reveal, 0.4s cap-bar width,
  instant 0.985 press scale, reduced-motion disables animation.
- Wording: plain premium fintech language. User-facing crypto/dev terms
  such as trustline, smart account, relayer, claim balance, passkey
  enrolment, hashless, and downstream were replaced with ready to receive,
  household money, network fee covered, money waiting for you, fingerprint
  setup, no public receipt, and plain consequence copy.
- Honest labels retained until mainnet: demo/testnet/no-real-money wording
  remains as a subtle header badge and pill, including that example
  refusals have no public receipt and test dollars are not naira bank/OPay
  credit.
- Testnet adaptation: role-specific plain titles, pine house-money/seller
  balance hero, seller → amount → PIN → confirm order preserved, centred
  result styling, and role-scoped receipts unchanged.

Verification in this pass: mobile screenshots at 390×844 for home, payer,
rules, pay, seller, proof, testnet, about, and demo before/after; unit
tests, typecheck, lint, and production build run locally. Remaining honest
gaps: real-phone visual check of this branch, dark-mode screenshot proof,
seller cash-out exact-net rehearsal, tester proof, and willingness to pay
remain UNVERIFIED. Demo figures remain examples, not live results.
