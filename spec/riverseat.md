# RIVERSEAT

> The on-chain market for poker action.

This is the proposed MVP for the Cardano DevX Hackathon 2026. This specification defines the intended RIVERSEAT protocol and its acceptance criteria.

## Product overview

RIVERSEAT funds, trades, and settles tokenized poker tournament shares on Cardano. Its mission is to connect external demand for capital from the poker industry with on-chain liquidity. Its differentiator is a fixed-price secondary market where backers can sell tournament exposure before and during a tournament while the original payout agreement stays attached to the shares.

PokerStake is the commercial reference, Jupiter Poker on Solana is the blockchain reference, and Pendle and Pulse on Cardano are financial design references. The MVP demonstrates the lifecycle with simulated single-entry tournaments and test assets on a local devnet and Cardano Preprod.

## Actors and trust

| Actor | Responsibilities and authority |
| --- | --- |
| Player | Publishes the offer, supplies its state minimum-UTxO ADA deposit, can cancel before activation, and receives funded principal at activation and the retained prize allocation at certification. |
| Backer or holder | Funds an offer, holds or transfers shares, and burns shares for an eligible refund or prize. Refund and prize rights follow current possession. |
| Seller and buyer | Seller escrows shares and can withdraw an unfilled listing. Buyer pays the stated price plus the secondary fee and receives the whole lot atomically. |
| Simulated operator | The configured signing key certifies one result per activated offer after the trading windows close and the certification time is reached. It submits the result transaction and supplies the prize in the configured test stablecoin. |
| Treasury | Receives protocol fees. Its address carries no protocol authority. |
| Wallet and provider | Wallet authorizes transactions. Provider supplies chain data, evaluation, and submission. The ledger is authoritative for transaction validity. |

The operator is trusted for the truth and availability of simulated results. A signature and matching funds prove authorization and funding of the declared result. They give no independent evidence of tournament entry, placement, or the true prize. A compromised operator can certify a false result, including zero. After activation, an absent operator can leave shares unresolved indefinitely. The player is trusted to honor the simulated tournament commitment once paid. Display metadata and provider data can be stale or misleading; the frontend must verify actionable terms against authenticated chain state.

## Assets and economics

- USDCx is the protocol's economic asset for buy-ins, funding principal, secondary prices, prizes, refunds and protocol fees. Each deployment configures one payment asset by its full policy ID and asset name. Use a six-decimal mock stablecoin on Yaci and test USDCx on Preprod, subject to availability. Payment quantities are integers in the asset's smallest unit. One unit of the Yaci mock represents one millionth of a token. Verify the Preprod asset's precision for display before the demo.
- ADA is reserved for network fees, collateral and minimum UTxO requirements. Track lovelace separately from payment-asset units. State and listing ADA deposits and output top-ups satisfy minimum UTxO requirements and carry no share, fee or prize entitlement.
- An offer uses one state marker and one fungible share asset under the deployment's minting policy. Use distinct one-byte role prefixes followed by the same fixed-length digest of the canonically encoded publication seed UTxO reference. Both names must fit the ledger asset-name limit. The offer identity is the marker's full asset ID.
- One share represents one basis point of the entire gross tournament prize. Supply starts at zero and grows only through funding up to the immutable offered quantity `N`, where `1 <= N <= 10_000`. Activation requires all `N` shares to have been funded. Shares can move between wallets and listing escrow. Refunds and claims irreversibly burn them. The marker remains in the state UTxO until final closure and is then burned.
- Offer terms give the buy-in `B > 0` in payment-asset units, markup multiplier `M > 0` in basis points (10,000 means 1×), and `N`. Compute unit principal `U = ceil(B × M / 100_000_000)`. Display this unit price and the actual total before funding. Rounding occurs per share so splitting a buy leaves its principal unchanged.
- The deployment configures one primary and one secondary fee rate. Each offer snapshots those exact rates at publication. A player cannot override them. Rates of 100 bps (1%) primary and 50 bps (0.5%) secondary are illustrative test parameters with no final commercial commitment. Primary fee per unit is `ceil(U × primaryBps / 10_000)`. A backer buying `q` shares escrows `q × U` principal plus `q × primaryFeePerUnit`. Secondary fee is `ceil(lotPrice × secondaryBps / 10_000)`, paid by the buyer on top of the full lot price.
- Protocol fees use the same payment asset as principal and resale prices. Network fees, collateral, and minimum-UTxO deposits and top-ups are accounted for in lovelace. Treasury receives primary fees at activation and secondary fees on a filled sale. Cancellation before activation refunds primary fees in full. Earlier completed sales keep their realized fees. Wallet transfers have no protocol fee. Zero rates produce zero fees. Round using integer arithmetic and omit zero-value payment obligations.

## States and time windows

The inline state datum holds immutable terms, a phase, the outstanding share count, and a result in the certified phase. Times are POSIX milliseconds interpreted via the ledger validity interval. Every time-gated action requires a finite validity interval wholly contained in the permitted range, with an upper bound before the next disallowed instant. The builder converts these times using the selected network's slot configuration.

Let `F` be funding close, `S` tournament start, `B_start` and `B_end` the scheduled break bounds, and `E` the earliest certification time. Require `F < S < B_start < B_end <= E`. Funding happens before `F` and activation happens in `[F, S)`. The two marketplace fill windows are `[F, S)` before the tournament and `[B_start, B_end)` during the scheduled break. A fill requires Active state and a validity interval contained in a single window. Fills are closed from `S` to `B_start` and from `B_end` onward. Wallet transfers follow the native asset rules at any time.

| From | Action and condition | To |
| --- | --- | --- |
| Absent | Player publishes before `F` using a player-controlled seed input. | Funding, zero shares |
| Funding | Before `F`, backer buys a positive quantity within the remaining cap. | Funding, increased outstanding |
| Funding | Player signs cancellation, or anyone cancels at or after `S` if activation was missed. | Cancelled |
| Funding | Anyone activates a fully funded offer in `[F, S)`. | Active |
| Active | Operator certifies at or after `E` and funds the declared result. | Certified |
| Cancelled | Holder burns shares for a refund. | Cancelled, or Closed on the last burn |
| Certified | Holder burns shares for a prize or retires shares for a zero payout. | Certified, or Closed on the last burn |
| Cancelled with zero shares | Anyone closes the empty offer and returns the state deposit to the player. | Closed |

Active state covers both trading windows and the period awaiting certification. Marketplace fills read state without changing it. Closed means the state UTxO is consumed and its marker burned. Listing UTxOs independently move from open to filled or withdrawn by spending them. Creating a listing is a normal deposit to a script address. The frontend only lists authenticated active offers during the supported windows, and the on-chain time gate applies at fill. Sellers can withdraw any time, including after the offer closes.

## Proposed Aiken scripts and data

Use two spending validators and one minting policy. Apply deployment parameters in dependency order from the CIP-57 blueprint.

| Script | Parameters | Inline datum | Redeemers |
| --- | --- | --- | --- |
| Offer state validator | None | Version, marker asset ID, player payment key and payout address, operator key, treasury address, payment policy ID and asset name, buy-in, markup, offered quantity, deployment primary and secondary rates, `F/S/B_start/B_end/E`, state minimum-UTxO ADA deposit in lovelace, phase, outstanding, and optional certified result (`grossPrize`, `unitPrize`). Share asset name is derived from the marker name. | `Fund(quantity, backerAddress)`, `Activate`, `Cancel`, `Certify(grossPrize)`, `Refund(quantity, holderAddress)`, `Claim(quantity, holderAddress)`, `Close`. |
| Offer asset policy | Full state address, operator key, treasury address, payment policy ID and asset name, deployment primary and secondary fee rates, and calibrated coins-per-UTxO-byte ceiling | Reads the state inline datum | `Publish(seedRef)`, `MintShares`, `BurnShares`, `BurnMarker`. `BurnShares` also burns the marker on final refund or claim. Each branch checks the complete mint map under this policy. |
| Fixed-price listing validator | Full state address and deployment policy ID | Offer marker ID, seller payment key and payout address, lot quantity, positive lot price in payment-asset units, and listing minimum-UTxO ADA deposit in lovelace | `Fill(buyerAddress)`, `Withdraw`. |

Publication requires a state deposit of at least `1,280 × coins_per_utxo_byte` lovelace. The network calibration is an applied minting-policy parameter. The policy bounds the canonical serialized datum of the largest lifecycle shape (maximum supported result and fully issued share count) to 768 bytes. The remaining 512 bytes conservatively cover the 160-byte ledger UTxO overhead, address, value (ADA plus the marker and configured payment asset), and output framing. Publication bounds the deposit to the supported asset quantity and the schedule to nonnegative safe integer milliseconds. MeshJS checks the same floor and datum bound at discovery and funding, verifies exact output minima, and rejects new exposure when the live coins-per-UTxO-byte exceeds the calibrated ceiling. The lovelace deposit remains fixed through all transitions and returns to the player on closure. An increase in the network price beyond the ceiling can still make some existing offers unspendable. Recheck before opening or increasing exposure and use a newly calibrated deployment if required.

Publication validates the complete initial state at the parameterized address, the actual player seed and signer, all term bounds, deployment roles, exact payment asset and fee parameters, and the marker name and quantity. The state validator verifies the marker identity from its own input and datum and requires the same marker at its exact address in a unique continuing output, or an authorized terminal burn. It can be compiled before the asset policy. RIVERSEAT consumers authenticate an offer with both the configured policy ID and full state address. A self-declared marker under another policy identifies no RIVERSEAT offer. The listing validator and asset policy independently pin the authentic state address and asset identity for their respective operations. The state tracks the exact lovelace deposit and the exact stablecoin reserve separately, and requires the corresponding amounts and asset IDs in each transition. The listing input holds the exact share lot and lovelace deposit. Listing fills read the payment asset and fee rates from the authenticated offer reference. RIVERSEAT actions use existing payment tokens and neither mint nor burn them. Yaci fixture issuance is separate from protocol transactions.

Owner destinations are payment-key addresses bound to the corresponding signer for funding, fill, refund, claim and seller withdrawal. Player and treasury destinations are committed at publication. A redeemer's address, quantity or result is a proposed value checked against the transaction. Public tournament labels and scenario metadata can be carried off-chain and keyed to the offer ID. They confer no authority or economic rights.

## Official ContractsLibrary authorization

Pin the on-chain GitHub dependency `input-output-hk/contracts-library-aiken` to `v0.2.0` at implementation time. The tagged release declares Aiken `v1.1.24`, Plutus `v3` and `aiken-lang/stdlib` `v4.0.0`. These match the installed compiler and the RIVERSEAT manifest and lockfile. An isolated Aiken project using those exact pins compiled the official package and passed three checks covering the expected signer, an unrelated signer, and a withdrawal without the expected signer. Keep the direct stdlib dependency. The tagged package also declares `aiken-lang/fuzz` `v3.0.0`. [Official dependency instructions](https://github.com/input-output-hk/contracts-library#packages) · [Tagged Aiken manifest](https://github.com/input-output-hk/contracts-library-aiken/blob/v0.2.0/aiken.toml)

Use `contracts_library/authorization.is_authorized(authorizer: Credential, extra_signatories: List<VerificationKeyHash>, withdrawals: Pairs<Credential, Lovelace>) -> Bool`. This is the module's sole public function in v0.2.0. Build the credential with `cardano/address.VerificationKey(expectedKeyHash)` and pass the actual transaction's `extra_signatories` and `withdrawals`. MeshJS must add the expected key as a required signer and obtain its signature for these actions. [Tagged authorization source](https://github.com/input-output-hk/contracts-library-aiken/blob/v0.2.0/lib/contracts_library/authorization.ak)

| Script and action | Expected key and security responsibility |
| --- | --- |
| Offer asset policy, `Publish` | The player payment key must match the actual consumed seed input's payment credential and the initial datum. The predicate requires that key in the transaction's required signers. Publication also checks seed identity, output shape and the pinned deployment parameters. |
| Offer state validator, player-authorized `Cancel` | The immutable player payment key in the state datum must authorize the spend. Permissionless missed-activation cancellation still uses the separate time condition at or after `S`. |
| Offer state validator, `Certify` | The operator payment key pinned at publication and preserved in authenticated state must authorize certification. The state validator separately enforces phase, timing, single certification and exact prize funding. |

RIVERSEAT exposes only verification-key authorization for these roles. Store key hashes and construct `VerificationKey` internally, so a datum, redeemer or withdrawal cannot select the library's script-credential branch. The predicate checks required-signer membership. State authenticity, payout destinations, deadlines, asset quantities and the truth of the simulated tournament result have their own validation or trust rules.

## Transaction flows

1. **Publish.** The player signs and spends their seed. Mint one marker and lock it with the exact state deposit and initialized inline datum. A second publication needs a new seed. No shares are minted.
2. **Fund.** Consume the authenticated Funding UTxO. The signed backer transaction increases the stablecoin reserve by the prescribed principal and fee, recreates the state with its new count, and mints exactly the purchased shares to that backer. No pre-activation refund is available until cancellation.
3. **Cancel or activate.** Cancellation changes phase without paying the player or treasury from the escrow. Activation pays all escrowed stablecoin principal to the player and all stablecoin primary fees to the treasury, with only the minimum-UTxO ADA deposit and marker continuing. No share supply change. Player cancellation and activation compete for the same state input.
4. **List and fill.** Seller deposits the exact share lot and listing ADA at the listing script. Buyer fills the whole lot by consuming it, referencing authenticated Active state for the same offer, and satisfying the applicable window. The buyer signs and receives the exact lot, the seller receives the stablecoin lot price and the listing ADA deposit, and treasury receives the stablecoin secondary fee in the same transaction. Account for the returned deposit in lovelace separately from the lot price. No minting, burning or state spend. Seller can withdraw the whole lot and deposit with their signature without needing the offer reference, even when the buyer path is unavailable.
5. **Certify.** At or after `E`, the operator signs a state spend declaring `P >= 0` in payment-asset units. Compute `R = floor(P / 10_000)`. The certified state holds `N × R` payment-asset units as a claim reserve alongside its minimum-UTxO ADA deposit. Pay `P - N × R` to the player, including the player's retained economic fraction and all rounding residue. The full declared amount is accounted for in this transaction using added funds in the configured stablecoin, and the state deposit remains intact. No share supply change. A zero result is explicit and signed, with no prize payment and no claim reserve. A positive result below 10,000 payment-asset units also has a zero unit payout under this rounding rule.
6. **Refund or claim.** The signed holder consumes wallet inputs providing positive `q` shares and burns exactly `q`, where `q` is at most outstanding. Require the claimant's wallet inputs to supply those shares and account for any share change to that holder. In the configured stablecoin, pay `q × (U + primaryFeePerUnit)` for refunds and `q × R` for claims, including the zero-payout retirement path. Reduce outstanding and the reserve accordingly. If shares are in a listing, the seller withdraws them first. Refund and payout amounts therefore follow the current holder even after a direct transfer.
7. **Close.** The final refund or claim pays any stablecoin due to the holder, burns the marker, and returns the state minimum-UTxO ADA deposit to the player. An empty cancelled offer has a standalone close. Require zero remaining liability and no continuing state output. The final transaction can still require external ADA for network fees and output top-ups.

For positive obligations, use separate outputs identified by the action's consumed UTxO reference and payment role, including when roles share an address. No single output can satisfy two obligations. The configured stablecoin must satisfy each economic payment. Wallet-funded lovelace may accompany payment tokens to meet minimum UTxO requirements without changing the stablecoin amount or reducing reserves. Return ADA deposits in lovelace and account for any wallet-funded top-up separately. Permit one RIVERSEAT state spend or listing spend per action transaction and one offer per policy action. The policy and spending validators check their paired action and value changes. Do not compose listing fills with state spends or batch multiple settlements in the MVP.

## Security invariants and failure scenarios

| Invariant or failure scenario | Required behavior |
| --- | --- |
| Counterfeit marker, share, datum, or deployment | Authenticate the full asset ID and full address. Only the publication path introduces a marker, with a unique seed and exactly one valid initial state. Reject unrelated mint entries under the deployment policy, incorrect continuation quantities, and incompatible script actions. |
| Share inflation, duplicate refund or duplicate claim | Issuance matches incremental escrow, supply never exceeds the cap, and each refund or claim burns the matching shares and spends the current state UTxO. Reserve and outstanding decrease by exactly the redeemed liability. |
| Payment asset substitution or mixed accounting | Check the full configured policy ID and asset name for every economic input obligation, reserve and payout. Reject look-alike tokens, lovelace used in place of stablecoin, and payment-asset minting or burning in protocol actions. Minimum-UTxO ADA, network fees and collateral have separate lovelace accounting. |
| Repricing or unauthorized withdrawal | Continuing state preserves immutable terms. Activation, refunds, certification and listing fills pay only their defined recipients and obligations. Reject missing signatures, wrong addresses or credentials, short payments, unrelated reserve changes and reused payment outputs. |
| Out-of-window or stale trade | Reject validity intervals that extend outside either window, including attempts to span the gap between them, missing bounds, missing or stale reference inputs, and mismatched offers. Re-query and rebuild after a conflicting spend; request a fresh signature after rebuilding. |
| Direct native-token transfer | Ordinary wallet transfers remain possible outside marketplace windows and carry rights with the asset. Marketplace restrictions and fees apply to RIVERSEAT listing fills. Warn users that external transfers or trades can bypass those marketplace terms. |
| Underfunding or missed activation | At or after `S`, anyone can start cancellation. The player may cancel sooner while still in Funding. Once cancelled, holders reclaim principal and the primary fee. |
| Missing, unauthorized or conflicting result | Reject unauthorized, early, underfunded and repeat certifications. The operator can retry a failed submission while Active. The MVP has no timeout or post-activation refund if certification never arrives. |
| Small payments, insufficient stablecoin or ADA, or provider and wallet failure | Keep stablecoin reserves separate from minimum-UTxO ADA, network fees and collateral. Distinguish insufficient stablecoin from insufficient ADA and show actionable status for pending confirmation, stale inputs, provider errors, missing configuration or wallet refusal. Refresh state after rollbacks. Report pending, included with execution unverified, successful, and failed separately. Require positive provider execution evidence to report success; a block hash alone establishes inclusion. |
| Unclaimed shares, lost keys, or indexer lag | Reserves remain available for eligible shares indefinitely. There is no sweep or key recovery. Marketplace escrow can be withdrawn by its seller even when the offer is no longer tradeable. |

## Acceptance tests

Write Aiken unit tests for each custom script and check both acceptance and rejection. Use MeshJS transaction tests to verify the blueprint ABI and environment/provider selection.

| Target | Minimum unit coverage |
| --- | --- |
| Asset policy | Valid publication, funding and burn paths, including terminal marker burn. Reject wrong or reused seed, invalid initial datum, wrong marker or destination, payment assets or fee rates that differ from deployment parameters, unexpected same-policy assets, excess or unbacked share mint, mismatched state action, and premature or missing marker burn. |
| State validator | Funding cap and timing, activation amounts, cancellation authorization and timeout boundaries, both refund and claim with partial and final burns, authorized prize certification including zero and rounding, and empty close. Reject a missing or mismatched state marker, invalid phases, changed terms, wrong signer or destination, wrong amount, duplicate payment accounting, invalid ranges, wrong-token or lovelace substitutions for stablecoin, and incorrect stablecoin reserves or ADA deposit accounting. |
| Listing validator | Fills in both windows, seller withdrawal before and after the windows, exact lot, stablecoin price and fee, and separate ADA deposit accounting. Reject stale or wrong offer state, wrong buyer or seller, validity outside either window or spanning both, partial fills, wrong payment assets, underpayment, redirected shares, missing deposit return, and multiple listing inputs sharing a payment. |
| Off-chain | Integer rounding parity with Aiken in payment-asset units, six-decimal mock display, separate stablecoin and ADA balance checks, role collisions and output tagging, datum/redeemer and parameter encoding, slot boundary translation, absent blueprint handling, configuration precedence, both public provider modes, and safe error redaction. |

Authorization acceptance tests must exercise the actual script branches using the imported predicate.

- `Publish` accepts the seed owner's required signer and rejects an omitted or unrelated signer and a datum player key that differs from the seed credential.
- Before `S`, player `Cancel` accepts the authenticated player's required signer and rejects a missing or unrelated signer. At or after `S`, a missed-activation cancellation succeeds without the player signature.
- `Certify` accepts the configured operator's required signer with a valid funded result. It rejects a missing signer, an unrelated signer, and a player signature without the distinct operator signature. An unrelated withdrawal cannot stand in for a missing key on any protected branch.
- On Yaci, confirm publish, player cancellation and certification with the appropriate role witnesses. Check that omitting the role from required signers fails script evaluation even if a wallet signs for an input. Check that a transaction declaring that role but missing its witness fails ledger validation.

Yaci DevKit end-to-end tests use isolated wallets funded with the configured six-decimal mock stablecoin and test ADA. Check confirmed UTxOs, share supply changes, and stablecoin and lovelace balance deltas independently. Verify the illustrative deployment fee rates, stablecoin refunds and fee receipts, and lovelace deposit returns. Include a rejection where sufficient ADA accompanies insufficient stablecoin or a token with the right asset name but the wrong policy ID.

- Publish and partially fund from multiple backers, cancel and refund every share, including one transferred before cancellation. Cover player cancellation, permissionless missed activation, and an empty cancellation.
- Fully fund and activate a separate offer. Check player and treasury receipts, then fill fixed-price listings before tournament start and during the scheduled break. Verify rejection during play before the break, at and after the break close, and for a validity interval spanning the gap. Show that the seller can still withdraw.
- Certify a funded nonzero stablecoin prize, verify proceeds against post-trade holdings, claim in multiple transactions, and verify final marker burn and deposit return. Attempt unauthorized settlement and duplicate redemption and confirm no prohibited state change.
- Run the zero-prize path to closure. Confirm shares burn and no prize is paid. Exercise a direct native-token transfer outside a window and confirm that the receiving wallet can claim the associated payout after certification.
- Exercise competing state spends or listing fills and verify that at most one confirms for the contested UTxO. Confirm the frontend or transaction layer can report the stale input and reload current state.

Keep `just test-integration` as the isolated Yaci lifecycle entry point with teardown on failure as well as success. Acceptance requires `just build` and `just test` from the root, with `just test` building the blueprint and including Aiken, off-chain and end-to-end checks. Preserve standalone component `build`, `test`, and `clean` recipes and the component-level rule for long-running commands.

## Frontend and configuration

- Provide Fund, Trade and Settle views with exact asset identifiers, actionable phases, both trading windows and their closed periods, stablecoin amounts and protocol fees, separate ADA estimates for network fees, collateral and minimum UTxO requirements, holdings, listing custody, refund eligibility, and confirmed or pending state. Identify simulated roles and test assets throughout. Show the native-transfer distinction in the trade flow.
- Use MeshJS to build, evaluate and submit the actual protocol transactions. Use an external browser wallet for user signatures. Operator signing must use separately controlled test credentials. Keep wallet mnemonics and private keys outside tracked source, examples, browser bundles and logs.
- Use the official ContractsLibrary authorization predicate on chain as specified above. MeshJS builds the RIVERSEAT transactions and supplies the required signer declarations for the wallet to authorize.
- Preserve `blueprint/plutus.json` as the CIP-57 interface produced by the Aiken build. Off-chain and frontend bind to its compiled scripts and schemas. Missing blueprint yields a usable startup and clear disabled transaction features. Components never import each other's source.
- Preserve the root `.env` connection seam. A populated `INDEXER_URL` selects the compatible local endpoint regardless of which tool wrote it. Preserve standard keys such as `OGMIOS_URL` and `NODE_SOCKET_PATH` for components that use them. The frontend must accept externally supplied runtime provider configuration and credentials. With local endpoint keys blank, choose the configured public provider for the selected network.
- Support the Demeter Blockfrost-compatible endpoint with `DEMETER_API_KEY` or a supplied compatible endpoint and a standard Blockfrost mode with an externally supplied project ID. Support fetch, evaluate and submit in both modes. Keep provider secrets in server-side runtime configuration and redact authenticated URLs, headers, and IDs from logs and errors. Missing or invalid configuration disables signing/submission with actionable feedback. Never silently fall back to mainnet.
- Deliver a sanitized frontend `.env.example` and document one startup command from a prepared checkout with configuration in place. Use a component-level entry point, preserving the root task conventions. Document provider selection and precedence, network, required versus optional values, and how to configure each public provider without modifying code.

## Preprod release requirements

Preserve the existing cardano-init repository and Git history. Measure the target network coins-per-UTxO-byte, configure `STATE_COINS_PER_UTXO_BYTE` at or above it, and verify both provider adapters supply explicit transaction validity before relying on their confirmations. Build script artifacts from Aiken and publish deployment identifiers for the chosen Preprod configuration, including blueprint version or commit, applied parameters and calibrated deposit floor, RIVERSEAT minting policy ID, payment asset policy ID and asset name, deployment fee rates, full script addresses, operator and treasury public identities, and test fixture offer IDs. Verify wallet, provider, slot mapping and deployment all target the same Preprod chain. Verify availability of test USDCx on Preprod, including its exact asset ID, precision and a source for demo balances. Fund demo wallets with test USDCx for economic flows and separate test ADA for network fees, collateral and minimum UTxO requirements. If test USDCx is unavailable, record the blocker in the Preprod acceptance results. Use only test assets and keep credentials and private keys out of commits. Record confirmed Preprod smoke transactions for publish, fund, activate, fills in both trading windows, and certify/claim, and validate both provider configurations against Preprod before the demo.

### Preprod acceptance evidence

Partial acceptance on Cardano Preprod includes RS-USD test issuance and distribution, offer publication, and [Offer cancellation](https://preprod.cardanoscan.io/transaction/198542c28ee079e2e526add24d69513a00a86c4c305691396cc932de007e12d1). The latter was submitted through the frontend with Eternl and Demeter. Independent indexer evidence shows successful execution of the state spending validator in block 5,525,191 and a continuing output in `Cancelled` with zero outstanding shares, the original marker and 5,516,800 lovelace.

Funding, activation, listing fills, certification, claims and terminal closure remain unverified on Preprod. The complete lifecycle validation ran on isolated Yaci with two required scenarios and 31 confirmed protocol transactions. See the [release evidence](../README.md#confirmed-preprod-operations).

## Approved design and remaining checks

The approved design uses a configurable USDCx-compatible asset, separate ADA accounting, two distinct marketplace trading windows, a trusted simulated operator with the documented availability limitation, deployment-wide configurable fees, and two spending validators plus one minting policy. ContractsLibrary integration uses the pinned on-chain authorization predicate described above.

### Implementation checks

- Resolve the pinned release in the on-chain build, verify the resulting lockfile and CIP-57 blueprint, and run the authorization acceptance tests with the real validator branches.
- Set parameter bounds and verify the specified rounding, allocation of prize residue, and display of small or zero payouts. Finalize parameter encoding, asset names, datum versions and payment-output tags before stabilizing the blueprint ABI. Check output sizes, execution budgets and minimum ADA across state transitions.
- Verify Mesh transaction construction and provider evaluation and submission on Yaci and Preprod. Document the startup command, provider configuration and the standard Blockfrost project ID variable.

### Deployment checks

- Confirm test USDCx availability, asset ID, precision and source on Preprod. Record the applied fee parameters, fixture times and results, deployment identifiers and the confirmation threshold.
- Run the Yaci lifecycle suite and record confirmed Preprod smoke transactions as specified above.

## Out of scope

Real-money operations, production poker room integration, independent result oracles or disputes, direct tournament registration, universal bankroll wallets, multi-entry tournaments, re-entries and bounties, variable-price orders, partial fills, AMMs, cross-chain bridges, governance tokens, and protocol-enforced restrictions on direct token transfers. Operator revenue sharing is a future commercial opportunity and has no MVP transaction or fee dependency.

## Cardano references used

- `explain-eutxo`, `write-validator` and `review-contract` for state authentication, phase validation, and transaction-level value accounting.
- `build-transaction` and `setup-devnet` for blueprint consumption, transaction construction and local-to-testnet acceptance.
- Bundled `docs/sources/cips/CIP-0031/README.md` and `docs/sources/cips/CIP-0057/README.md` for reference inputs and the contract blueprint.
