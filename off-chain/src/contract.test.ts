import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  customNetwork, DEFAULT_PROTOCOL_PARAMETERS, DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST, deserializeDatum, mPubKeyAddress, serializeAddressObj, serializeData,
  TxBuilder, type BuiltTx, type Provider, type TxWallet, type UTxO,
} from "@meshsdk/core";
import {
  ASSET_ACTIONS, bundledBlueprint, decodeOffer, deriveScripts, hasBundledBlueprint, LISTING_ACTIONS,
  addressData, markerFor, offerData, PAYMENT_ROLES, refData, shareFor, stateAction, STATE_ACTIONS,
  STATE_OUTPUT_WITH_OVERHEAD_BYTES, unit, type Deployment, type Offer,
} from "./abi.js";
import { publicTransactionError, RiverseatContract } from "./contract.js";
import { fee, formatMockStablecoin, fundingUnit, principal, prizeUnit } from "./economics.js";
import { createProvider, resolveEnv, resolveNetwork } from "./node.js";
import { finiteWindow, tradeWindow } from "./windows.js";

const time = 1_800_000_000_000;
const network = customNetwork({ name: "devnet", systemStart: time, slotLengthMs: 1000, epochLength: 432000 });
const hashes = {
  player: "11".repeat(28), holder: "22".repeat(28), operator: "33".repeat(28), buyer: "44".repeat(28),
};
const address = (key: string) => serializeAddressObj(deserializeDatum(serializeData(mPubKeyAddress(key))));
const deployment: Deployment = {
  operator: hashes.operator,
  treasury: address(hashes.player), // Deliberate address collision with principal/payout.
  payment: { policy: "aa".repeat(28), name: "555344" },
  coinsPerUtxoByte: BigInt(DEFAULT_PROTOCOL_PARAMETERS.coinsPerUtxoSize),
  primaryBps: 100n,
  secondaryBps: 50n,
};
const schedule = {
  fundingClose: BigInt(time + 30_000),
  tournamentStart: BigInt(time + 60_000),
  breakStart: BigInt(time + 90_000),
  breakEnd: BigInt(time + 120_000),
  certification: BigInt(time + 180_000),
};
const publishTerms = { buyIn: 1_000_000n, markupBps: 12_500n, offered: 10n, schedule };
const provider = {
  fetchProtocolParameters: vi.fn(async () => DEFAULT_PROTOCOL_PARAMETERS),
  fetchCostModels: vi.fn(async () => [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST]),
} as unknown as Provider;
const utxo = (key: string, id: number, index: number, entries: Record<string, bigint>): UTxO => ({
  input: { txHash: id.toString(16).padStart(64, "0"), outputIndex: index },
  output: { address: address(key), amount: Object.entries(entries).map(([unit, quantity]) => ({ unit, quantity: String(quantity) })) },
});
function wallet(key: string, id: number, extra: Record<string, bigint> = {}, stable = 10_000_000n) {
  const funds = utxo(key, id, 0, { lovelace: 100_000_000n, ...extra, ...(stable ? { [unit(deployment.payment)]: stable } : {}) });
  const ada = utxo(key, id, 1, { lovelace: 10_000_000n });
  const seed = utxo(key, id, 2, { lovelace: 30_000_000n });
  const value: TxWallet = { getChangeAddress: async () => address(key), getUtxos: async () => [funds, ada, seed] };
  return { value, seed };
}
function open(key: string, id: number, at: number, extra?: Record<string, bigint>, stable?: bigint) {
  const { value, seed } = wallet(key, id, extra, stable);
  return { contract: new RiverseatContract({ provider, network, wallet: value, deployment, now: () => time + at }), seed };
}
function find(tx: BuiltTx, label: string) {
  const result = tx.outputs.find((o) => o.label === label);
  if (!result) throw new Error(`Missing expected output ${label}`);
  return result;
}

describe("CIP-57 and value encoding", () => {
  it("handles a build without an on-chain artifact", () => {
    expect(() => deriveScripts(network, deployment, null)).toThrow(/blueprint/);
  });

  it.runIf(hasBundledBlueprint())("binds the exact CIP-57 constructors and ordered parameters", () => {
    const scripts = deriveScripts(network, deployment);
    expect(scripts.policy).toMatch(/^[\da-f]{56}$/);
    expect(scripts.stateAddress).not.toBe(scripts.listingAddress);
    expect(deriveScripts(network, { ...deployment, primaryBps: 200n }).policy).not.toBe(scripts.policy);
    for (const [name, constructors] of Object.entries({ StateAction: STATE_ACTIONS, AssetAction: ASSET_ACTIONS, ListingAction: LISTING_ACTIONS })) {
      const definition = bundledBlueprint?.definitions?.[`riverseat/types/${name}`] as { anyOf: { title: string; index: number }[] };
      expect(definition.anyOf.map(({ title, index }) => [title, index])).toEqual(constructors.map((title, index) => [title, index]));
    }
    const bad = { ...bundledBlueprint!, validators: bundledBlueprint!.validators.map((v) => ({
      ...v, parameters: v.parameters ? [...v.parameters].reverse() : undefined,
    })) };
    expect(() => deriveScripts(network, deployment, bad)).toThrow(/ABI/);
  });

  it.runIf(hasBundledBlueprint())("pins the applied deployment identity and the Aiken encoding fixture", () => {
    const player = "22".repeat(28);
    const payout = address(player);
    const applied: Deployment = {
      operator: "33".repeat(28), treasury: payout, payment: { policy: "66".repeat(28), name: "555344" },
      primaryBps: 100n, secondaryBps: 50n, coinsPerUtxoByte: 4310n,
    };
    const { policy, stateAddress, listingAddress } = deriveScripts("preprod", applied);
    expect({ policy, stateAddress, listingAddress }).toEqual({
      policy: "04666ae838e593fb6c1aa11b0f02ae3b00f7f6721f880e67bf09762b",
      stateAddress: "addr_test1wzxe9j4txslg9lvgmams3vwftyzlk5fggztp9t7z7xdf3eqpwg9cn",
      listingAddress: "addr_test1wrqtsa2lmt22jcnrdv90nsjles36ffzrtnfcjtwhzex565cq8wxlw",
    });
    expect(deriveScripts("preprod", { ...applied, coinsPerUtxoByte: 4311n }).policy).not.toBe(policy);
    const marker = markerFor("11".repeat(28), { txHash: "cc".repeat(32), outputIndex: 0 });
    const offer: Offer = {
      terms: {
        ...publishTerms, version: 1n, marker, player, playerPayout: payout, deployment: applied, deposit: 5_516_800n,
        schedule: { fundingClose: 100n, tournamentStart: 200n, breakStart: 300n, breakEnd: 400n, certification: 500n },
      },
      phase: { kind: "Funding" }, outstanding: 0n,
    };
    const hash = (cbor: string) => createHash("sha256").update(cbor, "hex").digest("hex");
    expect(hash(serializeData(offerData(offer)))).toBe("cbe3da16dd84ced1b73e08f05c93e9da6278009a694a2be918ff25d854758dd6");
    expect(hash(serializeData(stateAction("Fund", 2n, addressData(payout))))).toBe("eedadae49059a24e5d2c91874c007b27b06472952f5e262488002aa13b602eb6");
  });

  it("encodes the seed reference in the Aiken constructor representation", () => {
    const ref = { txHash: "00".repeat(32), outputIndex: 0 };
    expect(serializeData(refData(ref))).toBe("d8799f5820" + "00".repeat(32) + "00ff");
    expect(markerFor(deployment.payment.policy, ref).name).toMatch(/^00[0-9a-f]{56}$/);
    expect(shareFor(markerFor(deployment.payment.policy, ref)).name).toMatch(/^01[0-9a-f]{56}$/);
  });

  it("uses integer rounding and six-decimal display without float conversion", () => {
    const terms = { ...publishTerms, deployment } as Parameters<typeof principal>[0];
    expect(principal(terms)).toBe(125n);
    expect(fundingUnit(terms)).toBe(127n);
    expect(fee(501n, 50n)).toBe(3n);
    expect(fee(501n, 0n)).toBe(0n);
    expect(prizeUnit(120_019n)).toBe(12n);
    expect(formatMockStablecoin(9_007_199_254_740_993n)).toBe("9007199254.740993");
  });
});

describe("clock, provider and error boundaries", () => {
  it("rounds inward and rejects a slot that crosses a window boundary", () => {
    const clock = new TxBuilder({ network });
    expect(finiteWindow(clock, time + 900, BigInt(time + 100), BigInt(time + 2_500))).toMatchObject({
      invalidBefore: "1", invalidHereafter: "2",
    });
    expect(() => finiteWindow(clock, time + 900, BigInt(time + 100), BigInt(time + 1500))).toThrow(/slot/);
    expect(() => tradeWindow(clock, time + 60_000, schedule)).toThrow(/closed/);
    expect(() => tradeWindow(clock, time + 120_000, schedule)).toThrow(/closed/);
  });

  it("uses local, then Demeter, then standard Blockfrost configuration and rejects mainnet", () => {
    const settings = { CARDANO_NETWORK: "preprod", MNEMONIC: "fixture words", DEMETER_API_KEY: "demeter-key", BLOCKFROST_PROJECT_ID: "preprodFixture" };
    const values = [{ ...settings, INDEXER_URL: "http://127.0.0.1:8080/api/v1/" }, settings, { ...settings, DEMETER_API_KEY: "" }];
    for (const [index, kind] of ["yaci", "demeter", "blockfrost"].entries()) {
      const result = resolveEnv(values[index]);
      if (!result.ok) throw new Error("Expected configured test provider");
      expect(result.env.provider.kind).toBe(kind);
      expect(typeof createProvider(result.env.provider).fetchProtocolParameters).toBe("function");
    }
    expect(resolveEnv({ ...settings, CARDANO_NETWORK: "mainnet" }).ok).toBe(false);
    expect(resolveEnv({ ...settings, DEMETER_API_KEY: "", BLOCKFROST_PROJECT_ID: "previewFixture" }).ok).toBe(false);
  });

  it("resolves slot timing from a local chain clock", async () => {
    const local = { kind: "yaci", url: "http://localhost" } as const;
    const stub = { get: async (path: string) => path === "genesis" ? { slot_length: 2 } : { slot: 10, time: 100 } };
    const resolved = await resolveNetwork({ network: "preview", provider: local }, stub as never);
    expect(new TxBuilder({ network: resolved }).timeAt(10)).toBe(100_000);
  });

  it("drops credential-bearing errors and original causes", () => {
    const result = publicTransactionError("provider", { message: "https://secret.example", cause: { apiKey: "secret" } });
    expect(result.message).not.toContain("secret");
    expect(result.cause).toBeUndefined();
  });
});

describe.skipIf(!hasBundledBlueprint())("Mesh construction with locally evaluated Aiken scripts", () => {
  it("publishes and funds with exact reserves, and distinguishes payment assets from ADA", async () => {
    const player = open(hashes.player, 1, 10_000);
    const published = await player.contract.publish(player.seed, publishTerms);
    const state = find(published, "offer");
    expect(state.value.lovelace).toBe(deployment.coinsPerUtxoByte * STATE_OUTPUT_WITH_OVERHEAD_BYTES);
    const metadata = decodeOffer(state.datum!.type === "inline" ? state.datum.data.content : "");
    expect(metadata.terms.marker).toEqual(markerFor(player.contract.scripts.policy, player.seed.input));
    expect(published.exUnits.steps).toBeGreaterThan(0n);
    const backer = open(hashes.holder, 2, 15_000);
    const funded = await backer.contract.fund(state, 10n);
    expect(find(funded, "offer").value[unit(deployment.payment)]).toBe(1270n);
    expect(find(funded, "offer").value.lovelace).toBe(state.value.lovelace);
    expect(find(funded, "FundedShares").value[unit(shareFor(metadata.terms.marker))]).toBe(10n);
    expect(funded.collateral).toBeDefined();
    const wrongAsset = { ...deployment.payment, policy: "bb".repeat(28) };
    const withoutStable = open(hashes.holder, 3, 15_000, { [unit(wrongAsset)]: 1_000_000n }, 0n);
    await expect(withoutStable.contract.fund(state, 1n)).rejects.toThrow(/stablecoin/);
    await expect(player.contract.publish(player.seed, { ...publishTerms, deposit: 1n })).rejects.toThrow(/minimum/);
  }, 30_000);

  it("rejects an exact-value offer below the deployment floor in discovery and funding", async () => {
    const player = open(hashes.player, 91, 10_000);
    const published = await player.contract.publish(player.seed, publishTerms);
    const state = find(published, "offer");
    const offer = decodeOffer(state.datum!.data.content);
    offer.terms.deposit -= 1n;
    const below = {
      ...state,
      value: { ...state.value, lovelace: offer.terms.deposit },
      datum: { type: "inline", data: { type: "CBOR", content: serializeData(offerData(offer)) } } as const,
    };
    expect(() => player.contract.readOffer(below)).toThrow(/deposit/);
    await expect(player.contract.fund(below, 1n)).rejects.toThrow(/deposit/);
  });

  it("builds and evaluates trades in both windows and operator settlement through final claim", async () => {
    const player = open(hashes.player, 11, 10_000);
    const published = await player.contract.publish(player.seed, publishTerms);
    const backer = open(hashes.holder, 12, 15_000);
    const funding = await backer.contract.fund(find(published, "offer"), 10n);
    const playerAfterFunding = open(hashes.player, 13, 35_000);
    const active = await playerAfterFunding.contract.activate(find(funding, "offer"));
    const principalOutput = find(active, "Principal");
    const feeOutput = find(active, "PrimaryFee");
    expect(principalOutput.address).toBe(feeOutput.address);
    expect(principalOutput.datum).not.toEqual(feeOutput.datum);
    expect(PAYMENT_ROLES.indexOf("PrimaryFee")).toBe(2);
    const marker = player.contract.readOffer(find(active, "offer")).terms.marker;
    const shares = unit(shareFor(marker));
    const seller = open(hashes.holder, 14, 40_000, { [shares]: 10n });
    const listing = await seller.contract.list(find(active, "offer"), 3n, 501n);
    const lot = find(listing, "listing");
    const buyer = open(hashes.buyer, 15, 45_000);
    const before = await buyer.contract.fill(lot, find(active, "offer"));
    expect(find(before, "SecondaryFee").value[unit(deployment.payment)]).toBe(3n);
    expect(find(before, "ListingDeposit").value[unit(deployment.payment)]).toBeUndefined();
    const secondListing = await open(hashes.holder, 16, 95_000, { [shares]: 7n }).contract.list(find(active, "offer"), 2n, 501n);
    const during = await open(hashes.buyer, 17, 96_000).contract.fill(find(secondListing, "listing"), find(active, "offer"));
    expect(during.referenceInputs).toHaveLength(1);
    await expect(open(hashes.buyer, 18, 70_000).contract.fill(lot, find(active, "offer"))).rejects.toThrow(/closed/);
    const recoverable = await open(hashes.holder, 38, 96_000, { [shares]: 2n }).contract.list(find(active, "offer"), 1n, 501n);
    const withdrawn = await open(hashes.holder, 39, 150_000).contract.withdraw(find(recoverable, "listing"));
    expect(find(withdrawn, "WithdrawnShares").value[shares]).toBe(1n);
    const operator = open(hashes.operator, 19, 182_000);
    await expect(player.contract.certify(find(active, "offer"), 120_019n)).rejects.toThrow(/authorized/);
    const settled = await operator.contract.certify(find(active, "offer"), 120_019n);
    const retired = await operator.contract.certify(find(active, "offer"), 0n);
    const zero = await open(hashes.holder, 40, 190_000, { [shares]: 10n }).contract.claim(find(retired, "offer"), 10n);
    expect(zero.outputs.some((o) => o.label === "ClaimPayment")).toBe(false);
    expect(find(zero, "StateDeposit")).toBeDefined();
    const first = await open(hashes.buyer, 20, 185_000, { [shares]: 5n }).contract.claim(find(settled, "offer"), 5n);
    expect(find(first, "ClaimPayment").value[unit(deployment.payment)]).toBe(60n);
    const final = await open(hashes.holder, 21, 186_000, { [shares]: 5n }).contract.claim(find(first, "offer"), 5n);
    expect(find(final, "StateDeposit").value.lovelace).toBe(find(active, "offer").value.lovelace);
    expect(final.outputs.some((o) => o.label === "offer")).toBe(false);
  }, 30_000);

  it("builds cancellation, partial and terminal refunds, empty close and seller recovery", async () => {
    const player = open(hashes.player, 31, 8_000);
    const publish = await player.contract.publish(player.seed, publishTerms);
    const holder = open(hashes.holder, 32, 10_000);
    const funded = await holder.contract.fund(find(publish, "offer"), 2n);
    const state = find(funded, "offer");
    const shareUnit = unit(shareFor(holder.contract.readOffer(state).terms.marker));
    const cancel = await player.contract.cancel(state);
    const claimant = open(hashes.holder, 33, 12_000, { [shareUnit]: 2n });
    const transfer = await open(hashes.holder, 41, 70_000, { [shareUnit]: 2n }).contract.transferShares(
      holder.contract.readOffer(state).terms.marker, address(hashes.buyer), 1n,
    );
    expect(find(transfer, "shareTransfer").value[shareUnit]).toBe(1n);
    expect(transfer.validity).toBeUndefined();

    const partial = await claimant.contract.refund(find(cancel, "offer"), 1n);
    expect(find(partial, "RefundPayment").value[unit(deployment.payment)]).toBe(127n);
    expect(find(partial, "ShareChange").value[shareUnit]).toBe(1n);
    const terminal = await open(hashes.holder, 34, 13_000, { [shareUnit]: 1n }).contract.refund(find(partial, "offer"), 1n);
    expect(find(terminal, "StateDeposit")).toBeDefined();
    const otherPlayer = open(hashes.player, 35, 9_000);
    const empty = await otherPlayer.contract.publish(otherPlayer.seed, publishTerms);
    const timeout = open(hashes.buyer, 36, 61_000);
    const cancelled = await timeout.contract.cancel(find(empty, "offer"));
    expect(find(await timeout.contract.close(find(cancelled, "offer")), "StateDeposit")).toBeDefined();
  }, 30_000);
});
