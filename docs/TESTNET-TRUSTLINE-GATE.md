# Seller trustline gate

Diagnosis 2026-12-16: spender payment failed
`HostError: Error(Contract, #13)`. Stellar documents #13 as
"trustline entry is missing for account" for a classic asset/SAC.
Horizon showed seller claim
`GD3CBTKDDLEV2MRX2S3B2PLUEPMPWVWUK4JWR6FZCJORPNXJPKASTVZJ`
with 2 testnet XLM, subentry count 0, and no USDC balance/trustline.
The ruled account was active and funded; payment simulation failed
before submission, so no payment/proof row was created.

Fix:

- Household bundle dedupes sellers: approved claim row wins over a
  duplicate cooling invite with the same name.
- New seller invites for an existing invited/approved name are refused
  with a plain duplicate message.
- Bundle sellers carry live Horizon `trustlineReady`.
- Next-step guidance sends the user to seller trustline signing before
  deploy/payment when the approved seller is not ready.
- Activation deploys only trustline-ready approved sellers and refuses
  plainly when none is ready.
- Payment API blocks seller-address payments/probes before relay when
  trustline is missing; unapproved probe to relayer still reaches guard.
- Contract #13 is mapped to: switch to seller, enter seller PIN, tap
  "Sign USDC trustline with PIN", switch back to spender, pay again.

Austin tap after merge/deploy: refresh `/testnet`, switch to seller
(Mama Ebuka Store), enter seller PIN, tap **Sign USDC trustline with
PIN**, wait success, switch to spender, pay 1 testnet USDC again.
