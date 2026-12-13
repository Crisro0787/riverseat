use aiken/interval
use cardano/address
use cardano/assets.{Assets}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Spend, Transaction,
  placeholder,
}
use riverseat/rules
use riverseat/types.{
  AssetId, Deployment, Listing, Offer, PaymentRole, PaymentTag, Phase, Schedule,
  StateAction, Terms,
}

pub const policy = #"11111111111111111111111111111111111111111111111111111111"

pub const player = #"22222222222222222222222222222222222222222222222222222222"

pub const operator = #"33333333333333333333333333333333333333333333333333333333"

pub const holder = #"44444444444444444444444444444444444444444444444444444444"

pub const seller = #"55555555555555555555555555555555555555555555555555555555"

pub const stable =
  AssetId {
    policy: #"66666666666666666666666666666666666666666666666666666666",
    name: "USD",
  }

pub const fake_stable =
  AssetId {
    ..stable,
    policy: #"77777777777777777777777777777777777777777777777777777777",
  }

pub fn reference(index: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
    output_index: index,
  }
}

pub fn state_address() -> address.Address {
  address.from_script(
    #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  )
}

pub fn listing_address() -> address.Address {
  address.from_script(
    #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  )
}

pub fn deployment() -> Deployment {
  Deployment {
    operator,
    treasury: address.from_verification_key(player),
    payment: stable,
    primary_bps: 100,
    secondary_bps: 50,
  }
}

pub fn offer(phase: Phase, outstanding: Int) -> Offer {
  Offer {
    terms: Terms {
      version: 1,
      marker: rules.marker_for(policy, reference(0)),
      player,
      player_payout: address.from_verification_key(player),
      deployment: deployment(),
      buy_in: 1_000_000,
      markup_bps: 12_500,
      offered: 10,
      schedule: Schedule {
        funding_close: 100,
        tournament_start: 200,
        break_start: 300,
        break_end: 400,
        certification: 500,
      },
      deposit: 5_000_000,
    },
    phase,
    outstanding,
  }
}

pub fn state_output(state: Offer) -> Output {
  Output {
    address: state_address(),
    value: rules.state_value(state),
    datum: InlineDatum(state),
    reference_script: None,
  }
}

pub fn state_input(state: Offer) -> Input {
  Input { output_reference: reference(1), output: state_output(state) }
}

pub fn wallet_input(index: Int, owner: ByteArray, value: Assets) -> Input {
  Input {
    output_reference: reference(index),
    output: Output {
      address: address.from_verification_key(owner),
      value,
      datum: NoDatum,
      reference_script: None,
    },
  }
}

pub fn shares(state: Offer, quantity: Int) -> Assets {
  rules.asset_value(rules.share_for(state.terms.marker), quantity)
}

pub fn marker(state: Offer, quantity: Int) -> Assets {
  rules.asset_value(state.terms.marker, quantity)
}

pub fn payment(role: PaymentRole, owner: ByteArray, value: Assets) -> Output {
  tagged(reference(1), role, owner, value)
}

pub fn tagged(
  ref: OutputReference,
  role: PaymentRole,
  owner: ByteArray,
  value: Assets,
) -> Output {
  Output {
    address: address.from_verification_key(owner),
    value,
    datum: InlineDatum(PaymentTag { source: ref, role }),
    reference_script: None,
  }
}

pub fn spend(state: Offer, action: StateAction) -> Transaction {
  let raw: Data = action
  Transaction {
    ..placeholder,
    inputs: [state_input(state)],
    redeemers: [Pair(Spend(reference(1)), raw)],
    validity_range: interval.between(0, 99),
  }
}

pub fn listing(state: Offer) -> Listing {
  Listing {
    marker: state.terms.marker,
    seller,
    seller_payout: address.from_verification_key(seller),
    quantity: 3,
    price: 501,
    deposit: 2_000_000,
  }
}

pub fn listing_input(lot: Listing) -> Input {
  Input {
    output_reference: reference(2),
    output: Output {
      address: listing_address(),
      value: assets.merge(
        rules.asset_value(rules.share_for(lot.marker), lot.quantity),
        assets.from_lovelace(lot.deposit),
      ),
      datum: InlineDatum(lot),
      reference_script: None,
    },
  }
}
