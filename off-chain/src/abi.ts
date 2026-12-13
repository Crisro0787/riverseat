import {
  applyParamsToScript, deserializeAddress, deserializeDatum, mConStr, mPubKeyAddress,
  mScriptAddress, resolveScriptHash, serializeAddressObj, serializeData, TxBuilder,
  type Data, type NetworkInput, type PlutusScript,
} from "@meshsdk/core";
import blake from "blakejs";
import { bundledBlueprint } from "./blueprint.generated.js";

export type AssetId = { policy: string; name: string };
export type OutRef = { txHash: string; outputIndex: number };
type DeploymentTerms = {
  operator: string; treasury: string; payment: AssetId; primaryBps: bigint; secondaryBps: bigint;
};
export type Deployment = DeploymentTerms & { coinsPerUtxoByte: bigint };
export const MAX_STATE_DATUM_BYTES = 768;
export const STATE_OUTPUT_WITH_OVERHEAD_BYTES = 1280n;
export type Schedule = {
  fundingClose: bigint; tournamentStart: bigint; breakStart: bigint; breakEnd: bigint; certification: bigint;
};
export type OfferTerms = {
  version: bigint; marker: AssetId; player: string; playerPayout: string; deployment: DeploymentTerms;
  buyIn: bigint; markupBps: bigint; offered: bigint; schedule: Schedule; deposit: bigint;
};
export type Phase =
  | { kind: "Funding" | "Active" | "Cancelled" }
  | { kind: "Certified"; grossPrize: bigint; unitPrize: bigint };
export type Offer = { terms: OfferTerms; phase: Phase; outstanding: bigint };
export type Listing = {
  marker: AssetId; seller: string; sellerPayout: string; quantity: bigint; price: bigint; deposit: bigint;
};

type Validator = { title: string; compiledCode: string; parameters?: { title: string; schema: unknown }[]; [key: string]: unknown };
export type Blueprint = { validators: Validator[]; definitions?: Record<string, unknown>; [key: string]: unknown };
export { bundledBlueprint };
export const hasBundledBlueprint = () => bundledBlueprint !== null;
export const LANGUAGE_VERSION = "V3" as const;

export const STATE_ACTIONS = ["Fund", "Activate", "Cancel", "Certify", "Refund", "Claim", "Close"] as const;
export const ASSET_ACTIONS = ["Publish", "MintShares", "BurnShares", "BurnMarker"] as const;
export const LISTING_ACTIONS = ["Fill", "Withdraw"] as const;
export const PAYMENT_ROLES = [
  "FundedShares", "Principal", "PrimaryFee", "PlayerPrize", "RefundPayment", "ClaimPayment",
  "ShareChange", "StateDeposit", "BoughtShares", "SalePrice", "SecondaryFee", "ListingDeposit", "WithdrawnShares",
] as const;
const PHASES = ["Funding", "Active", "Cancelled", "Certified"] as const;
export type PaymentRole = typeof PAYMENT_ROLES[number];

export function hex(value: string, min: number, max = min): string {
  if (!/^(?:[0-9a-f]{2})*$/i.test(value) || value.length < min * 2 || value.length > max * 2) {
    throw new Error("Invalid hexadecimal identifier.");
  }
  return value.toLowerCase();
}

export function unit(asset: AssetId): string {
  return hex(asset.policy, 28) + hex(asset.name, 0, 32);
}

export function refData(ref: OutRef): Data {
  if (!Number.isSafeInteger(ref.outputIndex) || ref.outputIndex < 0 || ref.outputIndex > 65_535) {
    throw new Error("Invalid output index.");
  }
  return mConStr(0, [hex(ref.txHash, 32), ref.outputIndex]);
}

export function markerFor(policy: string, seed: OutRef): AssetId {
  // Aiken serialise_data emits an indefinite constructor field array. Mesh's
  // serializer preserves that canonical representation for this data shape.
  const cbor = serializeData(refData(seed));
  const bytes = Uint8Array.from(cbor.match(/../g)!, (byte) => Number.parseInt(byte, 16));
  return { policy: hex(policy, 28), name: "00" + blake.blake2bHex(bytes, undefined, 28) };
}

export function shareFor(marker: AssetId): AssetId {
  const name = hex(marker.name, 29);
  if (!name.startsWith("00")) throw new Error("Invalid offer marker name.");
  return { policy: hex(marker.policy, 28), name: "01" + name.slice(2) };
}

type JsonData = { constructor: bigint; fields: JsonData[] } | { bytes: string } | { int: bigint };

export function addressData(address: string): Data {
  if (!address.startsWith("addr_test1")) throw new Error("A testnet payment address is required.");
  const parts = deserializeAddress(address);
  const stake = parts.stakeCredentialHash || parts.stakeScriptCredentialHash;
  const scriptStake = Boolean(parts.stakeScriptCredentialHash);
  const data = parts.pubKeyHash
    ? mPubKeyAddress(parts.pubKeyHash, stake, scriptStake)
    : mScriptAddress(hex(parts.scriptHash, 28), stake, scriptStake);
  if (decodeAddress(deserializeDatum<JsonData>(serializeData(data))) !== address) {
    throw new Error("Unsupported payment address encoding.");
  }
  return data;
}

export function keyHash(address: string): string {
  addressData(address);
  return hex(deserializeAddress(address).pubKeyHash, 28);
}

function decodeAddress(data: JsonData): string {
  return serializeAddressObj(data as unknown as Parameters<typeof serializeAddressObj>[0], 0);
}

function assetData(asset: AssetId): Data {
  return mConStr(0, [hex(asset.policy, 28), hex(asset.name, 0, 32)]);
}

export function deploymentData(deployment: DeploymentTerms): Data {
  return mConStr(0, [
    hex(deployment.operator, 28), addressData(deployment.treasury), assetData(deployment.payment),
    deployment.primaryBps, deployment.secondaryBps,
  ]);
}

export function offerData(offer: Offer): Data {
  const t = offer.terms;
  const s = t.schedule;
  const phase = offer.phase;
  return mConStr(0, [
    mConStr(0, [
      t.version, assetData(t.marker), hex(t.player, 28), addressData(t.playerPayout),
      deploymentData(t.deployment), t.buyIn, t.markupBps, t.offered,
      mConStr(0, [s.fundingClose, s.tournamentStart, s.breakStart, s.breakEnd, s.certification]), t.deposit,
    ]),
    variant(PHASES, phase.kind, phase.kind === "Certified" ? [phase.grossPrize, phase.unitPrize] : []),
    offer.outstanding,
  ]);
}

export function listingData(lot: Listing): Data {
  return mConStr(0, [
    assetData(lot.marker), hex(lot.seller, 28), addressData(lot.sellerPayout), lot.quantity, lot.price, lot.deposit,
  ]);
}

function fields(data: JsonData, index: number, arity: number): JsonData[] {
  if (!("fields" in data) || data.constructor !== BigInt(index) || data.fields.length !== arity) {
    throw new Error("Datum does not match the RIVERSEAT ABI.");
  }
  return data.fields;
}
function integer(data: JsonData): bigint {
  if (!("int" in data)) throw new Error("Expected an integer in datum.");
  return data.int;
}
function bytes(data: JsonData, min: number, max = min): string {
  if (!("bytes" in data)) throw new Error("Expected bytes in datum.");
  return hex(data.bytes, min, max);
}
function decodeAsset(data: JsonData): AssetId {
  const [policy, name] = fields(data, 0, 2);
  return { policy: bytes(policy, 28), name: bytes(name, 0, 32) };
}

export function decodeOffer(cbor: string): Offer {
  const [terms, phase, outstanding] = fields(deserializeDatum<JsonData>(cbor), 0, 3);
  const [version, marker, player, payout, deployment, buyIn, markup, offered, schedule, deposit] = fields(terms, 0, 10);
  const [operator, treasury, payment, primary, secondary] = fields(deployment, 0, 5);
  const [fundingClose, tournamentStart, breakStart, breakEnd, certification] = fields(schedule, 0, 5);
  if (!("fields" in phase)) throw new Error("Expected an offer phase.");
  const kind = PHASES[Number(phase.constructor)];
  if (!kind) throw new Error("Unknown offer phase.");
  const result: Phase = kind === "Certified"
    ? { kind, grossPrize: integer(fields(phase, 3, 2)[0]), unitPrize: integer(phase.fields[1]) }
    : (fields(phase, PHASES.indexOf(kind), 0), { kind });
  return {
    terms: {
      version: integer(version), marker: decodeAsset(marker), player: bytes(player, 28), playerPayout: decodeAddress(payout),
      deployment: {
        operator: bytes(operator, 28), treasury: decodeAddress(treasury), payment: decodeAsset(payment),
        primaryBps: integer(primary), secondaryBps: integer(secondary),
      },
      buyIn: integer(buyIn), markupBps: integer(markup), offered: integer(offered), deposit: integer(deposit),
      schedule: {
        fundingClose: integer(fundingClose), tournamentStart: integer(tournamentStart),
        breakStart: integer(breakStart), breakEnd: integer(breakEnd), certification: integer(certification),
      },
    },
    phase: result,
    outstanding: integer(outstanding),
  };
}

export function decodeListing(cbor: string): Listing {
  const [marker, seller, payout, quantity, price, deposit] = fields(deserializeDatum<JsonData>(cbor), 0, 6);
  return {
    marker: decodeAsset(marker), seller: bytes(seller, 28), sellerPayout: decodeAddress(payout),
    quantity: integer(quantity), price: integer(price), deposit: integer(deposit),
  };
}

function variant<T extends string>(options: readonly T[], name: T, args: Data[]): Data {
  return mConStr(options.indexOf(name), args);
}
export const stateAction = (name: typeof STATE_ACTIONS[number], ...args: Data[]) => variant(STATE_ACTIONS, name, args);
export const assetAction = (name: typeof ASSET_ACTIONS[number], ...args: Data[]) => variant(ASSET_ACTIONS, name, args);
export const listingAction = (name: typeof LISTING_ACTIONS[number], ...args: Data[]) => variant(LISTING_ACTIONS, name, args);
export const paymentTag = (source: OutRef, role: PaymentRole) => mConStr(0, [refData(source), variant(PAYMENT_ROLES, role, [])]);

export type Scripts = {
  state: PlutusScript; asset: PlutusScript; listing: PlutusScript;
  stateAddress: string; listingAddress: string; policy: string;
};

export function deriveScripts(network: NetworkInput, deployment: Deployment, blueprint: Blueprint | null = bundledBlueprint): Scripts {
  if (!blueprint) throw new Error("RIVERSEAT transactions require the CIP-57 blueprint. Run just build-on-chain, then rebuild off-chain.");
  const builder = new TxBuilder({ network });
  if (builder.network.networkId !== 0) throw new Error("RIVERSEAT supports test networks only.");
  const read = (title: string, parameters: string[]) => {
    const entry = blueprint.validators.find((validator) => validator.title === title);
    if (!entry || (entry.parameters ?? []).map((p) => p.title).join(",") !== parameters.join(",")) {
      throw new Error("The RIVERSEAT blueprint does not match the expected validator ABI.");
    }
    return entry.compiledCode;
  };
  if (deployment.coinsPerUtxoByte <= 0n ||
      deployment.coinsPerUtxoByte > 9_223_372_036_854_775_807n / STATE_OUTPUT_WITH_OVERHEAD_BYTES) {
    throw new Error("Invalid deployment coins-per-UTxO-byte ceiling.");
  }
  const state = { version: LANGUAGE_VERSION, code: read("offer_state.offer_state.spend", []) };
  const stateAddress = builder.scriptAddress(state);
  const asset = {
    version: LANGUAGE_VERSION,
    code: applyParamsToScript(
      read("offer_asset.offer_asset.mint", ["state_address", "deployment", "coins_per_utxo_byte"]),
      [addressData(stateAddress), deploymentData(deployment), deployment.coinsPerUtxoByte],
    ),
  };
  const policy = resolveScriptHash(asset.code, LANGUAGE_VERSION);
  const listing = {
    version: LANGUAGE_VERSION,
    code: applyParamsToScript(
      read("fixed_price_listing.fixed_price_listing.spend", ["state_address", "policy"]),
      [addressData(stateAddress), policy],
    ),
  };
  return { state, asset, listing, stateAddress, listingAddress: builder.scriptAddress(listing), policy };
}
