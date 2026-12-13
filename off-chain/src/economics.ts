import { shareFor, unit, type Offer, type OfferTerms, type Listing } from "./abi.js";

export const BPS = 10_000n;
export const MAX_ASSET_QUANTITY = 9_223_372_036_854_775_807n;
export const fee = (amount: bigint, rate: bigint) => (amount * rate + BPS - 1n) / BPS;
export const principal = (t: OfferTerms) => (t.buyIn * t.markupBps + BPS * BPS - 1n) / (BPS * BPS);
export const primaryFee = (t: OfferTerms) => fee(principal(t), t.deployment.primaryBps);
export const fundingUnit = (t: OfferTerms) => principal(t) + primaryFee(t);
export const prizeUnit = (gross: bigint) => gross / BPS;

export function formatMockStablecoin(amount: bigint): string {
  const absolute = amount < 0n ? -amount : amount;
  return (amount < 0n ? "-" : "") + absolute / 1_000_000n + "." + (absolute % 1_000_000n).toString().padStart(6, "0");
}

export function offerValue(offer: Offer): Record<string, bigint> {
  const t = offer.terms;
  const reserve = offer.outstanding * (
    offer.phase.kind === "Certified" ? offer.phase.unitPrize
    : offer.phase.kind === "Active" ? 0n : fundingUnit(t)
  );
  return { lovelace: t.deposit, [unit(t.marker)]: 1n, ...(reserve ? { [unit(t.deployment.payment)]: reserve } : {}) };
}

export function listingValue(lot: Listing): Record<string, bigint> {
  return { lovelace: lot.deposit, [unit(shareFor(lot.marker))]: lot.quantity };
}
