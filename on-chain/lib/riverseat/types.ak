use aiken/crypto.{VerificationKeyHash}
use cardano/address.{Address}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference}

pub type AssetId {
  policy: PolicyId,
  name: AssetName,
}

pub type Deployment {
  operator: VerificationKeyHash,
  treasury: Address,
  payment: AssetId,
  primary_bps: Int,
  secondary_bps: Int,
}

pub type Schedule {
  funding_close: Int,
  tournament_start: Int,
  break_start: Int,
  break_end: Int,
  certification: Int,
}

pub type Terms {
  version: Int,
  marker: AssetId,
  player: VerificationKeyHash,
  player_payout: Address,
  deployment: Deployment,
  buy_in: Int,
  markup_bps: Int,
  offered: Int,
  schedule: Schedule,
  deposit: Int,
}

pub type Phase {
  Funding
  Active
  Cancelled
  Certified { gross_prize: Int, unit_prize: Int }
}

pub type Offer {
  terms: Terms,
  phase: Phase,
  outstanding: Int,
}

pub type StateAction {
  Fund { quantity: Int, backer: Address }
  Activate
  Cancel
  Certify { gross_prize: Int }
  Refund { quantity: Int, holder: Address }
  Claim { quantity: Int, holder: Address }
  Close
}

pub type AssetAction {
  Publish { seed: OutputReference }
  MintShares
  BurnShares
  BurnMarker
}

pub type Listing {
  marker: AssetId,
  seller: VerificationKeyHash,
  seller_payout: Address,
  quantity: Int,
  price: Int,
  deposit: Int,
}

pub type ListingAction {
  Fill { buyer: Address }
  Withdraw
}

pub type PaymentRole {
  FundedShares
  Principal
  PrimaryFee
  PlayerPrize
  RefundPayment
  ClaimPayment
  ShareChange
  StateDeposit
  BoughtShares
  SalePrice
  SecondaryFee
  ListingDeposit
  WithdrawnShares
}

pub type PaymentTag {
  source: OutputReference,
  role: PaymentRole,
}
