use aiken/collection/list
use aiken/interval
use cardano/address.{Address, VerificationKey}
use cardano/assets
use cardano/transaction.{InlineDatum, OutputReference, Transaction}
use riverseat/fixtures as f
use riverseat/rules
use riverseat/types.{
  Activate, Active, Cancel, Cancelled, Certified, Certify, Claim, ClaimPayment,
  Close, Fund, FundedShares, Funding, Offer, PlayerPrize, PrimaryFee, Principal,
  Refund, RefundPayment, ShareChange, StateAction, StateDeposit,
}

validator offer_state {
  spend(
    datum: Option<Offer>,
    action: StateAction,
    source: OutputReference,
    tx: Transaction,
  ) {
    expect Some(offer) = datum
    let input = rules.only_script_input(tx, source)
    let raw: Data = offer
    let terms = offer.terms
    let marker = terms.marker
    let payment_asset = terms.deployment.payment
    let schedule = terms.schedule
    let address = input.output.address

    expect input.output.datum == InlineDatum(raw)
    expect rules.marker_name_valid(marker)
    expect input.output.value == rules.state_value(offer)
    expect rules.units(tx.mint, payment_asset) == 0

    let own_mint = assets.restricted_to(tx.mint, [marker.policy])
    when action is {
      Fund { quantity, backer } -> {
        let outstanding = offer.outstanding + quantity
        let minted = rules.asset_value(rules.share_for(marker), quantity)
        and {
          offer.phase == Funding,
          quantity > 0,
          outstanding <= terms.offered,
          rules.within(tx.validity_range, None, Some(schedule.funding_close)),
          rules.address_signed(tx, backer),
          own_mint == minted,
          rules.payment(tx, source, FundedShares, backer, minted, 0),
          continues(tx, address, Offer { ..offer, outstanding }),
        }
      }
      Activate -> {
        let unit = rules.principal_per_share(terms)
        let primary_fee = rules.protocol_fee(unit, terms.deployment.primary_bps)
        and {
          offer.phase == Funding,
          offer.outstanding == terms.offered,
          rules.within(
            tx.validity_range,
            Some(schedule.funding_close),
            Some(schedule.tournament_start),
          ),
          assets.is_zero(own_mint),
          rules.payment(
            tx,
            source,
            Principal,
            terms.player_payout,
            rules.asset_value(payment_asset, offer.outstanding * unit),
            0,
          ),
          rules.payment(
            tx,
            source,
            PrimaryFee,
            terms.deployment.treasury,
            rules.asset_value(payment_asset, offer.outstanding * primary_fee),
            0,
          ),
          continues(tx, address, Offer { ..offer, phase: Active }),
        }
      }
      Cancel -> and {
          offer.phase == Funding,
          rules.key_signed(tx, terms.player) || rules.within(
            tx.validity_range,
            Some(schedule.tournament_start),
            None,
          ),
          assets.is_zero(own_mint),
          continues(tx, address, Offer { ..offer, phase: Cancelled }),
        }
      Certify { gross_prize } -> {
        let unit_prize = gross_prize / rules.basis_points
        let player_prize = gross_prize - offer.outstanding * unit_prize
        and {
          offer.phase == Active,
          gross_prize >= 0,
          gross_prize <= rules.max_asset_quantity,
          rules.within(tx.validity_range, Some(schedule.certification), None),
          rules.key_signed(tx, terms.deployment.operator),
          assets.is_zero(own_mint),
          rules.payment(
            tx,
            source,
            PlayerPrize,
            terms.player_payout,
            rules.asset_value(payment_asset, player_prize),
            0,
          ),
          continues(
            tx,
            address,
            Offer { ..offer, phase: Certified { gross_prize, unit_prize } },
          ),
        }
      }
      Refund { quantity, holder } ->
        offer.phase == Cancelled && redeem(
          tx,
          source,
          address,
          offer,
          quantity,
          holder,
          RefundPayment,
          rules.funding_per_share(terms),
        )
      Claim { quantity, holder } -> {
        expect Certified { unit_prize, .. } = offer.phase
        redeem(
          tx,
          source,
          address,
          offer,
          quantity,
          holder,
          ClaimPayment,
          unit_prize,
        )
      }
      Close -> and {
          offer.phase == Cancelled,
          offer.outstanding == 0,
          own_mint == rules.asset_value(marker, -1),
          closes(tx, source, address, offer),
        }
    }
  }

  else(_) {
    fail
  }
}

fn continues(tx: Transaction, address: Address, offer: Offer) -> Bool {
  expect [output] = list.filter(
    tx.outputs,
    fn(output) { output.address == address },
  )
  let datum: Data = offer
  output.datum == InlineDatum(datum) && output.value == rules.state_value(offer)
}

fn closes(
  tx: Transaction,
  source: OutputReference,
  address: Address,
  offer: Offer,
) -> Bool {
  !list.any(tx.outputs, fn(output) { output.address == address }) && rules.payment(
    tx,
    source,
    StateDeposit,
    offer.terms.player_payout,
    assets.zero,
    offer.terms.deposit,
  )
}

fn redeem(
  tx: Transaction,
  source: OutputReference,
  address: Address,
  offer: Offer,
  quantity: Int,
  holder: Address,
  role: types.PaymentRole,
  unit_payment: Int,
) -> Bool {
  expect VerificationKey(key) = holder.payment_credential
  let marker = offer.terms.marker
  let share = rules.share_for(marker)
  let remaining = offer.outstanding - quantity
  let holder_inputs = list.foldl(
    tx.inputs,
    0,
    fn(input, total) {
      let held = rules.units(input.output.value, share)
      expect
        held == 0 || input.output.address.payment_credential == VerificationKey(
          key,
        )
      total + held
    },
  )
  let burned_shares = rules.asset_value(share, -quantity)
  let mint = assets.restricted_to(tx.mint, [marker.policy])
  and {
    rules.key_signed(tx, key),
    quantity > 0,
    remaining >= 0,
    holder_inputs >= quantity,
    rules.payment(
      tx,
      source,
      ShareChange,
      holder,
      rules.asset_value(share, holder_inputs - quantity),
      0,
    ),
    rules.payment(
      tx,
      source,
      role,
      holder,
      rules.asset_value(offer.terms.deployment.payment, quantity * unit_payment),
      0,
    ),
    if remaining == 0 {
      mint == assets.merge(burned_shares, rules.asset_value(marker, -1)) && closes(
        tx,
        source,
        address,
        offer,
      )
    } else {
      mint == burned_shares && continues(
        tx,
        address,
        Offer { ..offer, outstanding: remaining },
      )
    },
  }
}

fn check(state: Offer, action: StateAction, tx: Transaction) -> Bool {
  offer_state.spend(Some(state), action, f.reference(1), tx)
}

fn funding_tx(state: Offer, quantity: Int) -> Transaction {
  let backer = address.from_verification_key(f.holder)
  let tx = f.spend(state, Fund { quantity, backer })
  let minted = f.shares(state, quantity)
  Transaction {
    ..tx,
    mint: minted,
    extra_signatories: [f.holder],
    outputs: [
      f.state_output(
        Offer { ..state, outstanding: state.outstanding + quantity },
      ),
      f.payment(FundedShares, f.holder, minted),
    ],
  }
}

test fund_to_cap_with_exact_stablecoin_escrow() {
  let state = f.offer(Funding, 8)
  let tx = funding_tx(state, 2)
  check(state, Fund(2, address.from_verification_key(f.holder)), tx)
}

test fund_over_cap_fails() fail {
  let state = f.offer(Funding, 8)
  check(
    state,
    Fund(3, address.from_verification_key(f.holder)),
    funding_tx(state, 3),
  )
}

test fund_at_deadline_fails() fail {
  let state = f.offer(Funding, 0)
  let tx = funding_tx(state, 1)
  check(
    state,
    Fund(1, address.from_verification_key(f.holder)),
    Transaction { ..tx, validity_range: interval.between(99, 100) },
  )
}

test fund_cannot_change_terms() fail {
  let state = f.offer(Funding, 0)
  let tx = funding_tx(state, 1)
  expect [_, share_output] = tx.outputs
  let modified = Offer {
    ..state,
    terms: types.Terms { ..state.terms, markup_bps: 1 },
    outstanding: 1,
  }
  check(
    state,
    Fund(1, address.from_verification_key(f.holder)),
    Transaction { ..tx, outputs: [f.state_output(modified), share_output] },
  )
}

test fund_cannot_redirect_minted_shares() fail {
  let state = f.offer(Funding, 0)
  let tx = funding_tx(state, 1)
  expect [next, shares] = tx.outputs
  check(
    state,
    Fund(1, address.from_verification_key(f.holder)),
    Transaction {
      ..tx,
      outputs: [
        next,
        transaction.Output {
          ..shares,
          address: address.from_verification_key(f.seller),
        },
      ],
    },
  )
}

fn activation_tx(state: Offer) -> Transaction {
  let tx = f.spend(state, Activate)
  Transaction {
    ..tx,
    validity_range: interval.between(100, 199),
    outputs: [
      f.state_output(Offer { ..state, phase: Active }),
      f.payment(Principal, f.player, rules.asset_value(f.stable, 1250)),
      f.payment(PrimaryFee, f.player, rules.asset_value(f.stable, 20)),
    ],
  }
}

test activate_pays_two_obligations_at_same_address() {
  let state = f.offer(Funding, 10)
  check(state, Activate, activation_tx(state))
}

test activate_underfunded_offer_fails() fail {
  let state = f.offer(Funding, 9)
  check(state, Activate, activation_tx(state))
}

test activate_cannot_reuse_one_payment() fail {
  let state = f.offer(Funding, 10)
  let tx = activation_tx(state)
  expect [next, principal, _] = tx.outputs
  check(
    state,
    Activate,
    Transaction { ..tx, outputs: [next, principal, principal] },
  )
}

test activate_rejects_lookalike_asset() fail {
  let state = f.offer(Funding, 10)
  let tx = activation_tx(state)
  expect [next, _, fee] = tx.outputs
  check(
    state,
    Activate,
    Transaction {
      ..tx,
      outputs: [
        next,
        f.payment(Principal, f.player, rules.asset_value(f.fake_stable, 1250)),
        fee,
      ],
    },
  )
}

test activate_rejects_ada_for_stablecoin() fail {
  let state = f.offer(Funding, 10)
  let tx = activation_tx(state)
  expect [next, _, fee] = tx.outputs
  check(
    state,
    Activate,
    Transaction {
      ..tx,
      outputs: [
        next,
        f.payment(Principal, f.player, assets.from_lovelace(2_000_000)),
        fee,
      ],
    },
  )
}

test activate_cannot_reduce_ada_deposit() fail {
  let state = f.offer(Funding, 10)
  let tx = activation_tx(state)
  expect [next, principal, fee] = tx.outputs
  check(
    state,
    Activate,
    Transaction {
      ..tx,
      outputs: [
        transaction.Output { ..next, value: f.marker(state, 1) },
        principal,
        fee,
      ],
    },
  )
}

fn cancellation_tx(state: Offer) -> Transaction {
  let tx = f.spend(state, Cancel)
  Transaction {
    ..tx,
    outputs: [f.state_output(Offer { ..state, phase: Cancelled })],
  }
}

test player_cancels_before_start() {
  let state = f.offer(Funding, 2)
  let tx = cancellation_tx(state)
  check(state, Cancel, Transaction { ..tx, extra_signatories: [f.player] })
}

test wrong_key_cannot_cancel_before_start() fail {
  let state = f.offer(Funding, 2)
  let tx = cancellation_tx(state)
  check(
    state,
    Cancel,
    Transaction {
      ..tx,
      extra_signatories: [f.operator],
      withdrawals: [Pair(address.Script(f.player), 0)],
    },
  )
}

test permissionless_cancellation_at_start() {
  let state = f.offer(Funding, 2)
  let tx = cancellation_tx(state)
  check(
    state,
    Cancel,
    Transaction { ..tx, validity_range: interval.between(200, 201) },
  )
}

test permissionless_cancellation_rejects_open_end() fail {
  let state = f.offer(Funding, 2)
  let tx = cancellation_tx(state)
  check(
    state,
    Cancel,
    Transaction { ..tx, validity_range: interval.after(200) },
  )
}

test permissionless_cancellation_rejects_overlap_at_start() fail {
  let state = f.offer(Funding, 2)
  let tx = cancellation_tx(state)
  check(
    state,
    Cancel,
    Transaction { ..tx, validity_range: interval.between(199, 200) },
  )
}

fn certification_tx(state: Offer, gross: Int) -> Transaction {
  let tx = f.spend(state, Certify(gross))
  let unit = gross / 10_000
  let player_prize = gross - state.outstanding * unit
  let next = f.state_output(Offer { ..state, phase: Certified(gross, unit) })
  let payouts = if player_prize > 0 {
    [
      f.payment(
        PlayerPrize,
        f.player,
        rules.asset_value(f.stable, player_prize),
      ),
    ]
  } else {
    []
  }
  Transaction {
    ..tx,
    extra_signatories: [f.operator],
    validity_range: interval.between(500, 510),
    outputs: [next, ..payouts],
  }
}

test certify_with_rounding() {
  let state = f.offer(Active, 10)
  check(state, Certify(120_019), certification_tx(state, 120_019))
}

test certify_zero() {
  let state = f.offer(Active, 10)
  check(state, Certify(0), certification_tx(state, 0))
}

test certify_rejects_player_and_withdrawal_as_operator() fail {
  let state = f.offer(Active, 10)
  let tx = certification_tx(state, 120_019)
  check(
    state,
    Certify(120_019),
    Transaction {
      ..tx,
      extra_signatories: [f.player],
      withdrawals: [Pair(address.Script(f.operator), 0)],
    },
  )
}

test certify_rejects_missing_operator() fail {
  let state = f.offer(Active, 10)
  let tx = certification_tx(state, 0)
  check(state, Certify(0), Transaction { ..tx, extra_signatories: [] })
}

test certify_rejects_early_validity() fail {
  let state = f.offer(Active, 10)
  let tx = certification_tx(state, 0)
  check(
    state,
    Certify(0),
    Transaction { ..tx, validity_range: interval.between(499, 510) },
  )
}

test certify_rejects_underfunded_reserve() fail {
  let state = f.offer(Active, 10)
  let tx = certification_tx(state, 120_019)
  expect [next, payout] = tx.outputs
  check(
    state,
    Certify(120_019),
    Transaction {
      ..tx,
      outputs: [
        transaction.Output {
          ..next,
          value: assets.add(next.value, f.stable.policy, f.stable.name, -1),
        },
        payout,
      ],
    },
  )
}

test certify_rejects_repeat() fail {
  let state = f.offer(Certified(0, 0), 10)
  check(state, Certify(0), certification_tx(state, 0))
}

fn redemption_tx(
  state: Offer,
  quantity: Int,
  held: Int,
  action: StateAction,
  role: types.PaymentRole,
  unit: Int,
) -> Transaction {
  let tx = f.spend(state, action)
  let remaining = state.outstanding - quantity
  let burned = f.shares(state, -quantity)
  let change = if held > quantity {
    [f.payment(ShareChange, f.holder, f.shares(state, held - quantity))]
  } else {
    []
  }
  let result = if remaining == 0 {
    [
      f.payment(
        StateDeposit,
        f.player,
        assets.from_lovelace(state.terms.deposit),
      ),
      ..change
    ]
  } else {
    [f.state_output(Offer { ..state, outstanding: remaining }), ..change]
  }
  let outputs = if unit > 0 {
    [
      f.payment(role, f.holder, rules.asset_value(f.stable, unit * quantity)),
      ..result
    ]
  } else {
    result
  }
  Transaction {
    ..tx,
    inputs: [
      f.state_input(state),
      f.wallet_input(3, f.holder, f.shares(state, held)),
    ],
    extra_signatories: [f.holder],
    mint: if remaining == 0 {
      assets.merge(burned, f.marker(state, -1))
    } else {
      burned
    },
    outputs,
  }
}

test refund_partial_returns_share_change() {
  let state = f.offer(Cancelled, 3)
  let action = Refund(1, address.from_verification_key(f.holder))
  check(state, action, redemption_tx(state, 1, 2, action, RefundPayment, 127))
}

test refund_final_burns_marker() {
  let state = f.offer(Cancelled, 3)
  let action = Refund(3, address.from_verification_key(f.holder))
  check(state, action, redemption_tx(state, 3, 3, action, RefundPayment, 127))
}

test claim_partial_preserves_remaining_reserve() {
  let state = f.offer(Certified(50_007, 5), 3)
  let action = Claim(1, address.from_verification_key(f.holder))
  check(state, action, redemption_tx(state, 1, 2, action, ClaimPayment, 5))
}

test claim_final_burns_marker_and_pays_prize() {
  let state = f.offer(Certified(50_007, 5), 3)
  let action = Claim(3, address.from_verification_key(f.holder))
  check(state, action, redemption_tx(state, 3, 3, action, ClaimPayment, 5))
}

test zero_prize_final_claim_retires_shares() {
  let state = f.offer(Certified(0, 0), 3)
  let action = Claim(3, address.from_verification_key(f.holder))
  check(state, action, redemption_tx(state, 3, 3, action, ClaimPayment, 0))
}

test claim_rejects_shares_from_another_wallet() fail {
  let state = f.offer(Certified(50_007, 5), 3)
  let action = Claim(3, address.from_verification_key(f.holder))
  let tx = redemption_tx(state, 3, 3, action, ClaimPayment, 5)
  check(
    state,
    action,
    Transaction {
      ..tx,
      inputs: [
        f.state_input(state),
        f.wallet_input(3, f.seller, f.shares(state, 3)),
      ],
    },
  )
}

test claim_rejects_missing_state_marker() fail {
  let state = f.offer(Certified(50_007, 5), 3)
  let action = Claim(3, address.from_verification_key(f.holder))
  let tx = redemption_tx(state, 3, 3, action, ClaimPayment, 5)
  expect [input, wallet] = tx.inputs
  let output = transaction.Output {
    ..input.output,
    value: assets.from_lovelace(state.terms.deposit),
  }
  check(
    state,
    action,
    Transaction {
      ..tx,
      inputs: [transaction.Input { ..input, output }, wallet],
    },
  )
}

test final_refund_rejects_missing_marker_burn() fail {
  let state = f.offer(Cancelled, 3)
  let action = Refund(3, address.from_verification_key(f.holder))
  let tx = redemption_tx(state, 3, 3, action, RefundPayment, 127)
  check(state, action, Transaction { ..tx, mint: f.shares(state, -3) })
}

test close_empty_cancelled_offer() {
  let state = f.offer(Cancelled, 0)
  let tx = f.spend(state, Close)
  check(
    state,
    Close,
    Transaction {
      ..tx,
      mint: f.marker(state, -1),
      outputs: [
        f.payment(
          StateDeposit,
          f.player,
          assets.from_lovelace(state.terms.deposit),
        ),
      ],
    },
  )
}

test activation_at_tournament_start_fails() fail {
  let state = f.offer(Funding, 10)
  let tx = activation_tx(state)
  check(
    state,
    Activate,
    Transaction { ..tx, validity_range: interval.between(199, 200) },
  )
}

test activate_with_zero_primary_fee() {
  let base = f.offer(Funding, 10)
  let deployment = types.Deployment { ..base.terms.deployment, primary_bps: 0 }
  let state = Offer { ..base, terms: types.Terms { ..base.terms, deployment } }
  let tx = activation_tx(state)
  expect [next, principal, _] = tx.outputs
  check(state, Activate, Transaction { ..tx, outputs: [next, principal] })
}

test fund_rejects_short_stablecoin_reserve() fail {
  let state = f.offer(Funding, 0)
  let tx = funding_tx(state, 1)
  expect [next, shares] = tx.outputs
  let wrong_reserve = assets.add(next.value, f.stable.policy, f.stable.name, -1)
  check(
    state,
    Fund(1, address.from_verification_key(f.holder)),
    Transaction {
      ..tx,
      outputs: [transaction.Output { ..next, value: wrong_reserve }, shares],
    },
  )
}

test certification_cannot_mint_payment_asset() fail {
  let state = f.offer(Active, 10)
  let tx = certification_tx(state, 120_019)
  check(
    state,
    Certify(120_019),
    Transaction { ..tx, mint: rules.asset_value(f.stable, 120_019) },
  )
}

test cancelled_claim_branch_fails() fail {
  let state = f.offer(Cancelled, 3)
  let action = Claim(3, address.from_verification_key(f.holder))
  check(state, action, redemption_tx(state, 3, 3, action, ClaimPayment, 127))
}
