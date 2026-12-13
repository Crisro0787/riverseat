use aiken/builtin.{serialise_data}
use aiken/collection/list
use aiken/crypto.{VerificationKeyHash, blake2b_224}
use aiken/interval.{Finite, Interval}
use aiken/primitive/bytearray
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{Assets, PolicyId}
use cardano/transaction.{InlineDatum, Input, OutputReference, Transaction}
use contracts_library/authorization
use riverseat/types.{
  AssetId, Cancelled, Certified, Funding, Offer, PaymentRole, PaymentTag, Terms,
}

pub const basis_points = 10_000

pub const max_asset_quantity = 9_223_372_036_854_775_807

pub fn marker_for(policy: PolicyId, seed: OutputReference) -> AssetId {
  AssetId { policy, name: bytearray.push(blake2b_224(serialise_data(seed)), 0) }
}

pub fn marker_name_valid(marker: AssetId) -> Bool {
  bytearray.length(marker.policy) == 28 && bytearray.length(marker.name) == 29 && bytearray.at(
    marker.name,
    0,
  ) == 0
}

pub fn share_for(marker: AssetId) -> AssetId {
  AssetId { ..marker, name: bytearray.push(bytearray.drop(marker.name, 1), 1) }
}

pub fn units(value: Assets, asset: AssetId) -> Int {
  assets.quantity_of(value, asset.policy, asset.name)
}

pub fn asset_value(asset: AssetId, quantity: Int) -> Assets {
  assets.from_asset(asset.policy, asset.name, quantity)
}

pub fn principal_per_share(terms: Terms) -> Int {
  fee(terms.buy_in * terms.markup_bps, 1, basis_points * basis_points)
}

pub fn protocol_fee(amount: Int, rate: Int) -> Int {
  fee(amount, rate, basis_points)
}

fn fee(amount: Int, rate: Int, denominator: Int) -> Int {
  ( amount * rate + denominator - 1 ) / denominator
}

pub fn funding_per_share(terms: Terms) -> Int {
  let principal = principal_per_share(terms)
  principal + protocol_fee(principal, terms.deployment.primary_bps)
}

pub fn state_value(offer: Offer) -> Assets {
  let reserve = when offer.phase is {
    Funding | Cancelled -> offer.outstanding * funding_per_share(offer.terms)
    Certified { unit_prize, .. } -> offer.outstanding * unit_prize
    _ -> 0
  }
  assets.from_lovelace(offer.terms.deposit)
    |> assets.merge(asset_value(offer.terms.marker, 1))
    |> assets.merge(asset_value(offer.terms.deployment.payment, reserve))
}

pub fn key_signed(tx: Transaction, key: VerificationKeyHash) -> Bool {
  authorization.is_authorized(
    VerificationKey(key),
    tx.extra_signatories,
    tx.withdrawals,
  )
}

pub fn address_signed(tx: Transaction, destination: Address) -> Bool {
  expect VerificationKey(key) = destination.payment_credential
  key_signed(tx, key)
}

pub fn within(range: Interval, start: Option<Int>, end: Option<Int>) -> Bool {
  expect Finite(_) = range.lower_bound.bound_type
  expect Finite(_) = range.upper_bound.bound_type
  and {
    !interval.is_empty(range),
    when start is {
      None -> True
      Some(time) -> interval.is_entirely_after(range, time - 1)
    },
    when end is {
      None -> True
      Some(time) -> interval.is_entirely_before(range, time)
    },
  }
}

// Both spending scripts have a single script input, independently of the
// other validator's hash. Key-controlled inputs remain available for balancing.
pub fn only_script_input(tx: Transaction, reference: OutputReference) -> Input {
  expect [input] = list.filter(
    tx.inputs,
    fn(input) {
      when input.output.address.payment_credential is {
        Script(_) -> True
        VerificationKey(_) -> False
      }
    },
  )
  expect input.output_reference == reference
  input
}

pub fn payment(
  tx: Transaction,
  source: OutputReference,
  role: PaymentRole,
  destination: Address,
  required_assets: Assets,
  minimum_lovelace: Int,
) -> Bool {
  if assets.is_zero(required_assets) && minimum_lovelace == 0 {
    True
  } else {
    let tag: Data = PaymentTag { source, role }
    expect [output] = list.filter(
      tx.outputs,
      fn(output) { output.datum == InlineDatum(tag) },
    )
    and {
      output.address == destination,
      assets.without_lovelace(output.value) == required_assets,
      assets.lovelace_of(output.value) >= minimum_lovelace,
    }
  }
}
