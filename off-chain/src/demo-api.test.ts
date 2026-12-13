import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_PROTOCOL_PARAMETERS, DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST,
  deserializeAddress, MeshWallet, type UTxO,
} from "@meshsdk/core";
import { amount, DemoApi, demoConfig } from "./demo-api.js";
import { hasBundledBlueprint, keyHash } from "./index.js";
import type { ChainProvider } from "./node.js";

const issuer = await (async () => {
  const words = MeshWallet.brew();
  const wallet = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words } });
  await wallet.init();
  return { wallet, address: await wallet.getChangeAddress() };
})();
const base = {
  STATE_COINS_PER_UTXO_BYTE: String(DEFAULT_PROTOCOL_PARAMETERS.coinsPerUtxoSize),
  PAYMENT_POLICY_ID: "ab".repeat(28), PAYMENT_ASSET_NAME: "555344", PAYMENT_DECIMALS: "6",
  TREASURY_ADDRESS: issuer.address, OPERATOR_KEY_HASH: keyHash(issuer.address),
  BLOCKFROST_PROJECT_ID: "preprodSyntheticTestCredential",
};

describe("frontend API configuration", () => {
  it("reports missing configuration and blueprint without leaking provider credentials", async () => {
    const config = demoConfig({ DEMETER_API_KEY: "sample-test-secret" });
    const api = new DemoApi(config, false);
    expect(api.status().ready).toBe(false);
    expect(api.status().blueprint).toBe(false);
    expect(JSON.stringify(api.status(), (_key, value) => typeof value === "bigint" ? String(value) : value))
      .not.toContain("sample-test-secret");
    await expect(api.catalog()).rejects.toMatchObject({ status: 503 });
  });

  it("accepts both public providers and respects the loopback seam", () => {
    expect(demoConfig(base).provider?.kind).toBe("blockfrost");
    expect(demoConfig({ ...base, DEMETER_API_KEY: "test-key" }).provider?.kind).toBe("demeter");
    expect(demoConfig({ ...base, DEMETER_BLOCKFROST_URL: "https://example.test/api/v0" }).provider?.kind).toBe("demeter");
    expect(demoConfig({ ...base, INDEXER_URL: "http://127.0.0.1:8080/api/v1/" }).provider?.kind).toBe("yaci");
    expect(demoConfig({ ...base, CARDANO_NETWORK: "mainnet" }).deployment).toBeUndefined();
    expect(demoConfig({ ...base, BLOCKFROST_PROJECT_ID: "mainnetWrongChain" }).deployment).toBeUndefined();
  });

  it("rejects a provider reporting mainnet genesis even when its settings look like Preprod", async () => {
    const provider = { get: vi.fn(async () => ({ network_magic: 764824073 })) } as unknown as ChainProvider;
    const api = new DemoApi(demoConfig(base), true, () => provider);
    await expect(api.catalog()).rejects.toMatchObject({ status: 503 });
  });

  it("parses exact integer quantities and rejects extra decimal places", () => {
    expect(amount("1650.123456", 6)).toBe(1_650_123_456n);
    expect(amount("1.15", 4)).toBe(11_500n);
    expect(() => amount("0.0000001", 6)).toThrow(/decimal places/);
    expect(() => amount("1e3", 6)).toThrow(/decimal/);
  });
});

it.runIf(hasBundledBlueprint())("prepares real publication CBOR from verified CIP-30 inputs and submits only wallet witnesses", async () => {
  const { pubKeyHash, stakeCredentialHash } = deserializeAddress(issuer.address);
  const rawAddress = "00" + pubKeyHash + stakeCredentialHash;
  const assetValue = 200_000_000;
  const index = 0;
  const hashes = ["11".repeat(32), "22".repeat(32)];
  const utxos: UTxO[] = hashes.map((txHash) => ({
    input: { txHash, outputIndex: index },
    output: { address: issuer.address, amount: [{ unit: "lovelace", quantity: String(assetValue) }] },
  }));
  const rawUtxos = hashes.map((hash) => "82825820" + hash + "00825839" + rawAddress + "1a" + assetValue.toString(16).padStart(8, "0"));
  const submit = vi.fn(async () => "accepted");
  const provider = {
    get: vi.fn(async () => ({ network_magic: 1 })),
    fetchProtocolParameters: vi.fn(async () => DEFAULT_PROTOCOL_PARAMETERS),
    fetchCostModels: vi.fn(async () => [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST]),
    fetchAddressUTxOs: vi.fn(async (address) => address === issuer.address ? utxos : []),
    fetchUTxOs: vi.fn(async () => []),
    submitTx: submit,
    fetchTxInfo: vi.fn(async (hash) => ({ hash, block: "verified-block", validContract: true })),
  } as unknown as ChainProvider;
  const api = new DemoApi(demoConfig(base), true, () => provider);
  const wallet = { address: rawAddress, utxos: rawUtxos };
  const portfolio = await api.portfolio(wallet);
  expect(portfolio.assets.lovelace).toBe(400_000_000n);
  await expect(api.portfolio({ ...wallet, utxos: [] })).rejects.toThrow(/No confirmed wallet inputs/);
  const date = (mins: number) => new Date(Date.now() + 60_000 * mins).toISOString();
  const prepared = await api.prepare({
    action: "publish", wallet, buyIn: "1650.00", markup: "1.15", quantity: "3000",
    schedule: { fundingClose: date(5), tournamentStart: date(10), breakStart: date(15), breakEnd: date(20), certification: date(30) },
  });
  expect(prepared.tx).toMatch(/^[0-9a-f]+$/);
  expect(prepared.fee).toBeGreaterThan(0n);
  expect(prepared.collateral).toBeGreaterThan(0n);
  expect(prepared.outputs.some((output) => output.label === "offer" && output.ada > 0n)).toBe(true);
  await expect(api.submit({ id: prepared.id, witness: "a0" })).rejects.toThrow(/witness/);
  expect(submit).not.toHaveBeenCalled();
  const witness = await issuer.wallet.signTx(prepared.tx, true);
  const submitted = await api.submit({ id: prepared.id, witness });
  expect(submitted.status).toBe("submitted");
  expect(submit).toHaveBeenCalledOnce();
  expect(await api.transaction(submitted.hash)).toEqual({ status: "confirmed" });
  await expect(api.submit({ id: prepared.id, witness })).rejects.toMatchObject({ status: 409 });
}, 30_000);

it.each([
  ["blockfrost", base],
  ["demeter", { ...base, DEMETER_BLOCKFROST_URL: "https://example.test/api/v0" }],
  ["yaci", { ...base, INDEXER_URL: "http://127.0.0.1:8080/api/v1/" }],
])("requires positive execution evidence for %s", async (_kind, env) => {
  const hash = "de".repeat(32);
  const fetchTxInfo = vi.fn();
  const provider = {
    get: vi.fn(async (path) => path === "genesis"
      ? { network_magic: 1, slot_length: 1 } : { slot: 10, time: 100 }),
    fetchTxInfo,
  } as unknown as ChainProvider;
  const api = new DemoApi(demoConfig(env), true, () => provider);
  fetchTxInfo.mockResolvedValueOnce({ hash, validContract: true })
    .mockResolvedValueOnce({ hash, block: "indexed" })
    .mockResolvedValueOnce({ hash, block: "indexed", validContract: false })
    .mockResolvedValueOnce({ hash, block: "indexed", validContract: true });
  for (const status of ["pending", "included-unverified", "failed", "confirmed"]) {
    await expect(api.transaction(hash)).resolves.toEqual({ status });
  }
});
