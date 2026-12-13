import { existsSync } from "node:fs";
import { config as loadDotenv } from "dotenv";
import { BlockfrostProvider, customNetwork, MeshWallet, YaciProvider, type NetworkInput } from "@meshsdk/core";
import type { Deployment } from "./abi.js";
import { publicTransactionError, RiverseatContract } from "./contract.js";

export type Network = "preview" | "preprod";
export type ChainProvider = BlockfrostProvider | YaciProvider;
export type ProviderConfig =
  | { kind: "yaci"; url: string; adminUrl?: string }
  | { kind: "demeter"; url: string }
  | { kind: "blockfrost"; projectId: string };
export type RiverseatEnv = { network: Network; provider: ProviderConfig; mnemonic: string[] };
export type EnvResult = { ok: true; env: RiverseatEnv } | { ok: false; missing: string[] };

export function resolveEnv(values: NodeJS.ProcessEnv): EnvResult {
  const network = (values.CARDANO_NETWORK ?? "preview").trim();
  if (network !== "preview" && network !== "preprod") {
    return { ok: false, missing: ["CARDANO_NETWORK (preview or preprod)"] };
  }
  const indexer = values.INDEXER_URL?.trim();
  const admin = values.YACI_ADMIN_URL?.trim();
  const demeter = values.DEMETER_API_KEY?.trim();
  const projectId = values.BLOCKFROST_PROJECT_ID?.trim();
  const mnemonic = values.MNEMONIC?.trim();
  const missing: string[] = [];
  if (!mnemonic) missing.push("MNEMONIC");
  let provider: ProviderConfig | undefined;
  if (indexer) {
    provider = { kind: "yaci", url: indexer, adminUrl: admin || undefined };
  } else if (demeter) {
    if (!/^[a-z0-9-]+$/i.test(demeter)) missing.push("DEMETER_API_KEY (invalid format)");
    else provider = { kind: "demeter", url: `https://${demeter}.cardano-${network}.blockfrost-m1.demeter.run/api/v0` };
  } else if (projectId) {
    if (!projectId.startsWith(network) || !/^[a-z0-9]+$/i.test(projectId)) {
      missing.push("BLOCKFROST_PROJECT_ID (must match CARDANO_NETWORK)");
    } else provider = { kind: "blockfrost", projectId };
  } else {
    missing.push("INDEXER_URL, DEMETER_API_KEY or BLOCKFROST_PROJECT_ID");
  }
  return provider && mnemonic && missing.length === 0
    ? { ok: true, env: { network, provider, mnemonic: mnemonic.split(/\s+/) } }
    : { ok: false, missing };
}

export function loadEnv(envFiles = ["../.env", ".env.local", ".env"]): EnvResult {
  for (const path of envFiles) {
    if (existsSync(path)) loadDotenv({ path, override: false });
  }
  return resolveEnv(process.env);
}

export function createProvider(config: ProviderConfig): ChainProvider {
  try {
    switch (config.kind) {
      case "yaci": return new YaciProvider(config.url, config.adminUrl);
      case "demeter": return new BlockfrostProvider(config.url);
      case "blockfrost": return new BlockfrostProvider(config.projectId);
    }
  } catch {
    throw new Error("Could not initialize the configured testnet provider.");
  }
}

export async function resolveNetwork(env: Pick<RiverseatEnv, "network" | "provider">, provider: ChainProvider): Promise<NetworkInput> {
  if (env.provider.kind !== "yaci") return env.network;
  let slotLengthMs = 1000;
  let epochLength = 432000;
  let magic: number | undefined;
  try {
    const genesis = await provider.get("genesis");
    if (Number(genesis?.slot_length) > 0) slotLengthMs = Number(genesis.slot_length) * 1000;
    if (Number(genesis?.epoch_length) > 0) epochLength = Number(genesis.epoch_length);
    if (Number.isSafeInteger(genesis?.network_magic)) magic = Number(genesis.network_magic);
  } catch {
    // Yaci Store can omit genesis. Use the scaffold's standard slot length.
  }
  try {
    const block = await provider.get("blocks/latest");
    const slot = Number(block?.slot);
    const time = Number(block?.time);
    if (!Number.isSafeInteger(slot) || slot < 0 || !Number.isSafeInteger(time) || time <= 0) {
      throw new Error("The indexer did not report slot timing.");
    }
    return customNetwork({
      name: "devnet", magic, systemStart: time * 1000 - slot * slotLengthMs, slotLengthMs, epochLength,
    });
  } catch {
    throw new Error("Could not resolve the local devnet slot clock.");
  }
}

export async function createRiverseatFromEnv(env: RiverseatEnv, deployment: Deployment) {
  const provider = createProvider(env.provider);
  const network = await resolveNetwork(env, provider);
  const contractWallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words: env.mnemonic },
  });
  try { await contractWallet.init(); }
  catch (error) { throw publicTransactionError("wallet", error); }
  return {
    contract: new RiverseatContract({ provider, wallet: contractWallet, network, deployment }),
    wallet: contractWallet,
    provider,
  };
}

export async function topupOnDevnet(provider: ChainProvider, address: string, ada: string): Promise<boolean> {
  if (!(provider instanceof YaciProvider)) return false;
  try { await provider.addressTopup(address, ada); }
  catch { throw new Error("The local test faucet could not fund the wallet."); }
  return true;
}

export { yaciStablecoinFixture } from "./yaci-fixture.js";
