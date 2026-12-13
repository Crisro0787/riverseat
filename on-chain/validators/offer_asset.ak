use aiken/builtin.{serialise_data, sha2_256}
use aiken/collection/list
use aiken/collection/pairs
use aiken/interval
use aiken/primitive/bytearray
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{PolicyId}
use cardano/transaction.{InlineDatum, OutputReference, Spend, Transaction}
use riverseat/fixtures as f
use riverseat/rules
use riverseat/types.{
  AssetAction, BurnMarker, BurnShares, Cancelled, Certified, Claim, Close,
  Deployment, Fund, Funding, MintShares, Offer, Publish, Refund, StateAction,
}

// The output allowance includes the ledger's 160-byte UTxO overhead,
// address, value (ADA + marker + payment), and CBOR framing.
const max_state_datum_bytes = 768

const state_output_allowance = 512

validator offer_asset(
  state_address: Address,
  deployment: Deployment,
  coins_per_utxo_byte: Int,
) {
  mint(action: AssetAction, policy: PolicyId, tx: Transaction) {
    let own_mint = assets.restricted_to(tx.mint, [policy])
    expect rules.units(tx.mint, deployment.payment) == 0
    when action is {
      Publish { seed } ->
        publish(
          tx,
          state_address,
          deployment,
          coins_per_utxo_byte,
          policy,
          seed,
          own_mint,
        )
      _ -> {
        expect [candidate] = list.filter(
          tx.inputs,
          fn(input) { input.output.address == state_address },
        )
        let source = candidate.output_reference
        let input = rules.only_script_input(tx, source)
        expect InlineDatum(raw) = input.output.datum
        expect offer: Offer = raw
        let marker = offer.terms.marker
        expect marker.policy == policy
        expect rules.marker_name_valid(marker)
        expect offer.terms.deployment == deployment
        expect input.output.value == rules.state_value(offer)
        expect Some(raw_action) = pairs.get_first(tx.redeemers, Spend(source))
        expect state_action: StateAction = raw_action
        let share = rules.share_for(marker)
        // The pinned spending script checks the transition and all payouts.
        when (action, state_action) is {
          (MintShares, Fund { quantity, .. }) ->
            offer.phase == Funding && quantity > 0 && offer.outstanding + quantity <= offer.terms.offered && own_mint == rules.asset_value(
              share,
              quantity,
            )
          (BurnShares, Refund { quantity, .. }) ->
            offer.phase == Cancelled && burn_matches(own_mint, offer, quantity)
          (BurnShares, Claim { quantity, .. }) -> {
            expect Certified { .. } = offer.phase
            burn_matches(own_mint, offer, quantity)
          }
          (BurnMarker, Close) ->
            offer.phase == Cancelled && offer.outstanding == 0 && own_mint == rules.asset_value(
              marker,
              -1,
            )
          _ -> False
        }
      }
    }
  }

  else(_) {
    fail
  }
}

fn publish(
  tx: Transaction,
  state_address: Address,
  deployment: Deployment,
  coins_per_utxo_byte: Int,
  policy: PolicyId,
  seed: OutputReference,
  own_mint: assets.Assets,
) -> Bool {
  expect Script(_) = state_address.payment_credential
  expect Some(input) = transaction.find_input(tx.inputs, seed)
  expect VerificationKey(player) = input.output.address.payment_credential
  expect [output] = list.filter(
    tx.outputs,
    fn(output) { output.address == state_address },
  )
  expect InlineDatum(raw) = output.datum
  expect offer: Offer = raw
  let terms = offer.terms
  let marker = rules.marker_for(policy, seed)
  let schedule = terms.schedule
  and {
    rules.key_signed(tx, player),
    terms.player == player,
    terms.player_payout.payment_credential == VerificationKey(player),
    terms.marker == marker,
    own_mint == rules.asset_value(marker, 1),
    terms.deployment == deployment,
    bytearray.length(deployment.operator) == 28,
    bytearray.length(deployment.payment.policy) == 28,
    deployment.payment.policy != policy,
    bytearray.length(deployment.payment.name) <= 32,
    deployment.primary_bps >= 0,
    deployment.primary_bps <= rules.basis_points,
    deployment.secondary_bps >= 0,
    deployment.secondary_bps <= rules.basis_points,
    terms.version == 1,
    terms.buy_in > 0,
    terms.markup_bps > 0,
    terms.offered > 0,
    terms.offered <= rules.basis_points,
    terms.offered * rules.funding_per_share(terms) <= rules.max_asset_quantity,
    coins_per_utxo_byte > 0,
    terms.deposit >= coins_per_utxo_byte * (
      max_state_datum_bytes + state_output_allowance
    ),
    terms.deposit <= rules.max_asset_quantity,
    bytearray.length(
      serialise_data(
        Offer {
          ..offer,
          outstanding: terms.offered,
          phase: Certified {
            gross_prize: rules.max_asset_quantity,
            unit_prize: rules.max_asset_quantity / rules.basis_points,
          },
        },
      ),
    ) <= max_state_datum_bytes,
    schedule.funding_close >= 0,
    schedule.certification <= 9_007_199_254_740_991,
    schedule.funding_close < schedule.tournament_start,
    schedule.tournament_start < schedule.break_start,
    schedule.break_start < schedule.break_end,
    schedule.break_end <= schedule.certification,
    rules.within(tx.validity_range, None, Some(schedule.funding_close)),
    offer.phase == Funding,
    offer.outstanding == 0,
    output.value == rules.state_value(offer),
    // Publication may consume key inputs, including the seed, but no offer or listing spend.
    list.all(
      tx.inputs,
      fn(input) {
        when input.output.address.payment_credential is {
          VerificationKey(_) -> True
          Script(_) -> False
        }
      },
    ),
  }
}

fn burn_matches(mint: assets.Assets, offer: Offer, quantity: Int) -> Bool {
  let marker = offer.terms.marker
  let share = rules.asset_value(rules.share_for(marker), -quantity)
  quantity > 0 && quantity <= offer.outstanding && mint == if quantity == offer.outstanding {
    assets.merge(share, rules.asset_value(marker, -1))
  } else {
    share
  }
}

fn publication_tx(state: Offer) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs: [f.wallet_input(0, f.player, assets.from_lovelace(10_000_000))],
    outputs: [f.state_output(state)],
    mint: f.marker(state, 1),
    validity_range: interval.between(1, 99),
    extra_signatories: [f.player],
  }
}

fn check(action: AssetAction, tx: Transaction) -> Bool {
  offer_asset.mint(
    f.state_address(),
    f.deployment(),
    4_310,
    action,
    f.policy,
    tx,
  )
}

test publish_consumes_signed_seed() {
  check(Publish(f.reference(0)), publication_tx(f.offer(Funding, 0)))
}

test publish_requires_unspent_seed_as_spending_input() fail {
  let tx = publication_tx(f.offer(Funding, 0))
  check(
    Publish(f.reference(0)),
    Transaction { ..tx, inputs: [], reference_inputs: tx.inputs },
  )
}

test publish_rejects_omitted_player_signer() fail {
  let tx = publication_tx(f.offer(Funding, 0))
  check(Publish(f.reference(0)), Transaction { ..tx, extra_signatories: [] })
}

test publish_rejects_unrelated_signer_and_withdrawal() fail {
  let tx = publication_tx(f.offer(Funding, 0))
  check(
    Publish(f.reference(0)),
    Transaction {
      ..tx,
      extra_signatories: [f.operator],
      withdrawals: [Pair(Script(f.player), 0)],
    },
  )
}

test publish_rejects_player_different_from_seed() fail {
  let state = f.offer(Funding, 0)
  let terms = types.Terms {
    ..state.terms,
    player: f.holder,
    player_payout: address.from_verification_key(f.holder),
  }
  check(Publish(f.reference(0)), publication_tx(Offer { ..state, terms }))
}

test publish_rejects_initial_shares_in_datum() fail {
  check(Publish(f.reference(0)), publication_tx(f.offer(Funding, 1)))
}

test publish_rejects_wrong_marker() fail {
  let state = f.offer(Funding, 0)
  let tx = publication_tx(state)
  check(Publish(f.reference(0)), Transaction { ..tx, mint: f.shares(state, 1) })
}

test publish_rejects_wrong_full_state_address() fail {
  let state = f.offer(Funding, 0)
  let tx = publication_tx(state)
  let output = f.state_output(state)
  check(
    Publish(f.reference(0)),
    Transaction {
      ..tx,
      outputs: [transaction.Output { ..output, address: f.listing_address() }],
    },
  )
}

test publish_rejects_overridden_payment_asset() fail {
  let state = f.offer(Funding, 0)
  let deployment = Deployment { ..f.deployment(), payment: f.fake_stable }
  let terms = types.Terms { ..state.terms, deployment }
  check(Publish(f.reference(0)), publication_tx(Offer { ..state, terms }))
}

test publish_rejects_overridden_fee_rate() fail {
  let state = f.offer(Funding, 0)
  let deployment = Deployment { ..f.deployment(), primary_bps: 0 }
  let terms = types.Terms { ..state.terms, deployment }
  check(Publish(f.reference(0)), publication_tx(Offer { ..state, terms }))
}

test publish_rejects_unexpected_assets_under_own_policy() fail {
  let state = f.offer(Funding, 0)
  let tx = publication_tx(state)
  check(
    Publish(f.reference(0)),
    Transaction { ..tx, mint: assets.merge(tx.mint, f.shares(state, 1)) },
  )
}

test shares_mint_pairs_with_funding_input() {
  let state = f.offer(Funding, 8)
  let tx = f.spend(state, Fund(2, address.from_verification_key(f.holder)))
  check(MintShares, Transaction { ..tx, mint: f.shares(state, 2) })
}

test shares_mint_rejects_unbacked_mint() fail {
  let state = f.offer(Funding, 8)
  let tx = f.spend(state, Fund(2, address.from_verification_key(f.holder)))
  check(MintShares, Transaction { ..tx, mint: f.shares(state, 2), inputs: [] })
}

test shares_mint_rejects_wrong_state_redeemer() fail {
  let state = f.offer(Funding, 8)
  let tx = f.spend(state, types.Activate)
  check(MintShares, Transaction { ..tx, mint: f.shares(state, 2) })
}

test shares_mint_rejects_excess_quantity() fail {
  let state = f.offer(Funding, 8)
  let tx = f.spend(state, Fund(3, address.from_verification_key(f.holder)))
  check(MintShares, Transaction { ..tx, mint: f.shares(state, 3) })
}

test partial_refund_burn_policy() {
  let state = f.offer(Cancelled, 2)
  let tx = f.spend(state, Refund(1, address.from_verification_key(f.holder)))
  check(BurnShares, Transaction { ..tx, mint: f.shares(state, -1) })
}

test terminal_claim_burn_policy() {
  let state = f.offer(types.Certified(0, 0), 2)
  let tx = f.spend(state, Claim(2, address.from_verification_key(f.holder)))
  check(
    BurnShares,
    Transaction {
      ..tx,
      mint: assets.merge(f.shares(state, -2), f.marker(state, -1)),
    },
  )
}

test terminal_refund_requires_marker_burn() fail {
  let state = f.offer(Cancelled, 2)
  let tx = f.spend(state, Refund(2, address.from_verification_key(f.holder)))
  check(BurnShares, Transaction { ..tx, mint: f.shares(state, -2) })
}

test partial_refund_rejects_marker_burn() fail {
  let state = f.offer(Cancelled, 2)
  let tx = f.spend(state, Refund(1, address.from_verification_key(f.holder)))
  check(
    BurnShares,
    Transaction {
      ..tx,
      mint: assets.merge(f.shares(state, -1), f.marker(state, -1)),
    },
  )
}

test burn_closed_empty_marker() {
  let state = f.offer(Cancelled, 0)
  let tx = f.spend(state, Close)
  check(BurnMarker, Transaction { ..tx, mint: f.marker(state, -1) })
}

test cannot_burn_marker_with_refund_liability() fail {
  let state = f.offer(Cancelled, 1)
  let tx = f.spend(state, Close)
  check(BurnMarker, Transaction { ..tx, mint: f.marker(state, -1) })
}

test publish_accepts_exact_lifecycle_deposit_floor() {
  let state = f.offer(Funding, 0)
  let terms = state.terms
  let bounded = Offer {
    ..state,
    terms: types.Terms { ..terms, deposit: 5_516_800 },
  }
  check(Publish(f.reference(0)), publication_tx(bounded))
}

test publish_rejects_deposit_below_lifecycle_floor() fail {
  let state = f.offer(Funding, 0)
  let terms = state.terms
  let bounded = Offer {
    ..state,
    terms: types.Terms { ..terms, deposit: 5_516_799 },
  }
  check(Publish(f.reference(0)), publication_tx(bounded))
}

// The same two CBOR digests are asserted by the MeshJS deployment fixture.
test aiken_encoding_matches_deployment_fixture() {
  let state = f.offer(Funding, 0)
  let action = Fund {
    quantity: 2,
    backer: address.from_verification_key(f.player),
  }
  and {
    sha2_256(serialise_data(state)) == #"cbe3da16dd84ced1b73e08f05c93e9da6278009a694a2be918ff25d854758dd6",
    sha2_256(serialise_data(action)) == #"eedadae49059a24e5d2c91874c007b27b06472952f5e262488002aa13b602eb6",
  }
}
