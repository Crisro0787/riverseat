use aiken/collection/list
use aiken/interval
use cardano/address.{Address, VerificationKey}
use cardano/assets.{PolicyId}
use cardano/transaction.{InlineDatum, OutputReference, Transaction}
use riverseat/fixtures as f
use riverseat/rules
use riverseat/types.{
  Active, BoughtShares, Fill, Listing, ListingAction, ListingDeposit, Offer,
  SalePrice, SecondaryFee, Withdraw, WithdrawnShares,
}

validator fixed_price_listing(state_address: Address, policy: PolicyId) {
  spend(
    datum: Option<Listing>,
    action: ListingAction,
    source: OutputReference,
    tx: Transaction,
  ) {
    expect Some(listing) = datum
    let input = rules.only_script_input(tx, source)
    let raw: Data = listing
    let shares = rules.asset_value(
      rules.share_for(listing.marker),
      listing.quantity,
    )

    expect input.output.datum == InlineDatum(raw)
    expect listing.marker.policy == policy
    expect rules.marker_name_valid(listing.marker)
    expect assets.is_zero(tx.mint)
    expect listing.quantity > 0
    expect listing.deposit > 0
    expect
      listing.seller_payout.payment_credential == VerificationKey(
        listing.seller,
      )
    expect
      input.output.value == assets.merge(
        shares,
        assets.from_lovelace(listing.deposit),
      )
    expect
      rules.payment(
        tx,
        source,
        ListingDeposit,
        listing.seller_payout,
        assets.zero,
        listing.deposit,
      )

    when action is {
      Withdraw ->
        rules.key_signed(tx, listing.seller) && rules.payment(
          tx,
          source,
          WithdrawnShares,
          listing.seller_payout,
          shares,
          0,
        )
      Fill { buyer } -> {
        expect [reference] = list.filter(
          tx.reference_inputs,
          fn(reference) {
            reference.output.address == state_address && rules.units(
              reference.output.value,
              listing.marker,
            ) == 1
          },
        )
        expect InlineDatum(raw_offer) = reference.output.datum
        expect offer: Offer = raw_offer
        let terms = offer.terms
        let schedule = terms.schedule
        let payment = terms.deployment.payment
        let rate = terms.deployment.secondary_bps
        and {
          terms.marker == listing.marker,
          offer.phase == Active,
          reference.output.value == rules.state_value(offer),
          listing.quantity <= offer.outstanding,
          listing.price > 0,
          rules.within(
            tx.validity_range,
            Some(schedule.funding_close),
            Some(schedule.tournament_start),
          ) || rules.within(
            tx.validity_range,
            Some(schedule.break_start),
            Some(schedule.break_end),
          ),
          rules.address_signed(tx, buyer),
          rules.payment(tx, source, BoughtShares, buyer, shares, 0),
          rules.payment(
            tx,
            source,
            SalePrice,
            listing.seller_payout,
            rules.asset_value(payment, listing.price),
            0,
          ),
          rules.payment(
            tx,
            source,
            SecondaryFee,
            terms.deployment.treasury,
            rules.asset_value(payment, rules.protocol_fee(listing.price, rate)),
            0,
          ),
        }
      }
    }
  }

  else(_) {
    fail
  }
}

fn check(lot: Listing, action: ListingAction, tx: Transaction) -> Bool {
  fixed_price_listing.spend(
    f.state_address(),
    f.policy,
    Some(lot),
    action,
    f.reference(2),
    tx,
  )
}

fn fill_tx(state: Offer, lot: Listing) -> Transaction {
  let source = f.reference(2)
  Transaction {
    ..transaction.placeholder,
    inputs: [f.listing_input(lot)],
    reference_inputs: [f.state_input(state)],
    outputs: [
      f.tagged(source, BoughtShares, f.holder, f.shares(state, lot.quantity)),
      f.tagged(source, SalePrice, f.seller, rules.asset_value(f.stable, 501)),
      f.tagged(source, SecondaryFee, f.player, rules.asset_value(f.stable, 3)),
      f.tagged(
        source,
        ListingDeposit,
        f.seller,
        assets.from_lovelace(lot.deposit),
      ),
    ],
    extra_signatories: [f.holder],
    validity_range: interval.between(100, 199),
  }
}

fn buy() -> ListingAction {
  Fill(address.from_verification_key(f.holder))
}

test fill_pre_tournament_window() {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  check(lot, buy(), fill_tx(state, lot))
}

test fill_break_window() {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  check(
    lot,
    buy(),
    Transaction { ..tx, validity_range: interval.between(300, 399) },
  )
}

test fill_rejects_interval_spanning_gap() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  check(
    lot,
    buy(),
    Transaction { ..tx, validity_range: interval.between(199, 301) },
  )
}

test fill_rejects_play_before_break() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  check(
    lot,
    buy(),
    Transaction { ..tx, validity_range: interval.between(200, 201) },
  )
}

test fill_rejects_break_end() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  check(
    lot,
    buy(),
    Transaction { ..tx, validity_range: interval.between(399, 400) },
  )
}

test fill_rejects_unbounded_interval() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  check(lot, buy(), Transaction { ..tx, validity_range: interval.before(199) })
}

test fill_rejects_missing_offer_reference() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  check(lot, buy(), Transaction { ..tx, reference_inputs: [] })
}

test fill_rejects_inactive_offer() fail {
  let state = f.offer(types.Funding, 10)
  let lot = f.listing(state)
  check(lot, buy(), fill_tx(state, lot))
}

test fill_rejects_wrong_offer() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  let terms = types.Terms {
    ..state.terms,
    marker: rules.marker_for(f.policy, f.reference(7)),
  }
  check(
    lot,
    buy(),
    Transaction {
      ..tx,
      reference_inputs: [f.state_input(Offer { ..state, terms })],
    },
  )
}

test fill_rejects_wrong_buyer_signer() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  check(lot, buy(), Transaction { ..tx, extra_signatories: [f.seller] })
}

test fill_rejects_partial_lot() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  expect [shares, ..rest] = tx.outputs
  check(
    lot,
    buy(),
    Transaction {
      ..tx,
      outputs: [
        transaction.Output { ..shares, value: f.shares(state, 1) },
        ..rest
      ],
    },
  )
}

test fill_rejects_redirected_shares() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  expect [shares, ..rest] = tx.outputs
  check(
    lot,
    buy(),
    Transaction {
      ..tx,
      outputs: [
        transaction.Output { ..shares, address: lot.seller_payout },
        ..rest
      ],
    },
  )
}

test fill_rejects_wrong_payment_policy() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  expect [shares, price, ..rest] = tx.outputs
  check(
    lot,
    buy(),
    Transaction {
      ..tx,
      outputs: [
        shares,
        transaction.Output {
          ..price,
          value: rules.asset_value(f.fake_stable, 501),
        },
        ..rest
      ],
    },
  )
}

test fill_rejects_underpaid_fee() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  expect [shares, price, fee, deposit] = tx.outputs
  check(
    lot,
    buy(),
    Transaction {
      ..tx,
      outputs: [
        shares,
        price,
        transaction.Output { ..fee, value: rules.asset_value(f.stable, 2) },
        deposit,
      ],
    },
  )
}

test fill_rejects_missing_ada_deposit_return() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  expect [shares, price, fee, _] = tx.outputs
  check(lot, buy(), Transaction { ..tx, outputs: [shares, price, fee] })
}

test multiple_listings_cannot_share_payments() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  let second = f.listing_input(lot)
  check(
    lot,
    buy(),
    Transaction {
      ..tx,
      inputs: [
        transaction.Input { ..second, output_reference: f.reference(8) },
        ..tx.inputs
      ],
    },
  )
}

test listing_fill_cannot_spend_state() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  check(
    lot,
    buy(),
    Transaction { ..tx, inputs: [f.state_input(state), ..tx.inputs] },
  )
}

fn withdrawal_tx(state: Offer, lot: Listing) -> Transaction {
  let source = f.reference(2)
  Transaction {
    ..transaction.placeholder,
    inputs: [f.listing_input(lot)],
    outputs: [
      f.tagged(source, WithdrawnShares, f.seller, f.shares(state, lot.quantity)),
      f.tagged(
        source,
        ListingDeposit,
        f.seller,
        assets.from_lovelace(lot.deposit),
      ),
    ],
    extra_signatories: [f.seller],
    validity_range: interval.between(0, 99),
  }
}

test seller_withdraws_before_windows_without_offer() {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  check(lot, Withdraw, withdrawal_tx(state, lot))
}

test seller_withdraws_after_windows_without_offer() {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = withdrawal_tx(state, lot)
  check(
    lot,
    Withdraw,
    Transaction { ..tx, validity_range: interval.between(700, 710) },
  )
}

test unrelated_signer_cannot_withdraw() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = withdrawal_tx(state, lot)
  check(lot, Withdraw, Transaction { ..tx, extra_signatories: [f.holder] })
}

test fill_with_zero_secondary_fee() {
  let base = f.offer(Active, 10)
  let deployment = types.Deployment {
    ..base.terms.deployment,
    secondary_bps: 0,
  }
  let state = Offer { ..base, terms: types.Terms { ..base.terms, deployment } }
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  expect [shares, price, _, deposit] = tx.outputs
  check(lot, buy(), Transaction { ..tx, outputs: [shares, price, deposit] })
}

test withdrawal_cannot_mint_payment_asset() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = withdrawal_tx(state, lot)
  check(
    lot,
    Withdraw,
    Transaction { ..tx, mint: rules.asset_value(f.stable, 1) },
  )
}

test fill_rejects_reference_at_wrong_full_address() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  let reference = f.state_input(state)
  let output = reference.output
  let changed_address = Address {
    ..output.address,
    stake_credential: Some(address.Inline(VerificationKey(f.seller))),
  }
  check(
    lot,
    buy(),
    Transaction {
      ..tx,
      reference_inputs: [
        transaction.Input {
          ..reference,
          output: transaction.Output { ..output, address: changed_address },
        },
      ],
    },
  )
}

test fill_rejects_payment_tag_from_wrong_source() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  expect [shares, _, fee, deposit] = tx.outputs
  let price = f.tagged(
    f.reference(9),
    SalePrice,
    f.seller,
    rules.asset_value(f.stable, 501),
  )
  check(
    lot,
    buy(),
    Transaction { ..tx, outputs: [shares, price, fee, deposit] },
  )
}

test fill_rejects_duplicate_source_and_role() fail {
  let state = f.offer(Active, 10)
  let lot = f.listing(state)
  let tx = fill_tx(state, lot)
  expect [shares, price, fee, deposit] = tx.outputs
  check(
    lot,
    buy(),
    Transaction { ..tx, outputs: [shares, price, price, fee, deposit] },
  )
}
