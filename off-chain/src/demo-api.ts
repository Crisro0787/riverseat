import { randomUUID } from "node:crypto";
import { TxBuilder, type BuiltTx, type NetworkInput, type UTxO, type Utxo } from "@meshsdk/core";
import {
  hex, keyHash, principal, primaryFee, RiverseatContract, shareFor, unit, type Deployment,
} from "./index.js";
import { createProvider, resolveNetwork, type ChainProvider, type ProviderConfig } from "./node.js";

type Fields = Record<string, unknown>;
export class RequestError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}
export type DemoConfig = {
  provider: ProviderConfig | undefined; deployment: Deployment | undefined; missing: string[];
  network: "Preprod" | "Local testnet"; decimals: number;
};

export function demoConfig(env: NodeJS.ProcessEnv): DemoConfig {
  const read = (key: string) => env[key]?.trim() ?? "";
  const missing: string[] = [];
  let provider: ProviderConfig | undefined;
  const local = read("INDEXER_URL");
  const project = read("BLOCKFROST_PROJECT_ID");
  const demeterKey = read("DEMETER_API_KEY");
  const demeterEndpoint = read("DEMETER_BLOCKFROST_URL");
  const localUrl = parseUrl(local);
  const demeterUrl = parseUrl(demeterEndpoint);
  if (read("CARDANO_NETWORK") === "mainnet") {
    missing.push("Select a test network");
  } else if (local) {
    if (localUrl && ["http:", "https:"].includes(localUrl.protocol) &&
        ["localhost", "127.0.0.1", "[::1]"].includes(localUrl.hostname) && !localUrl.username && !localUrl.password) {
      provider = { kind: "yaci", url: local };
    } else missing.push("Local INDEXER_URL");
  } else if (demeterEndpoint) {
    if (demeterUrl?.protocol === "https:" && !demeterUrl.username && !demeterUrl.password) {
      provider = { kind: "demeter", url: demeterEndpoint };
    } else missing.push("HTTPS DEMETER_BLOCKFROST_URL");
  } else if (demeterKey) {
    if (/^[a-z0-9-]+$/i.test(demeterKey)) {
      provider = { kind: "demeter", url: `https://${demeterKey}.cardano-preprod.blockfrost-m1.demeter.run/api/v0` };
    } else missing.push("Valid DEMETER_API_KEY");
  } else if (/^preprod[a-z0-9]+$/i.test(project)) {
    provider = { kind: "blockfrost", projectId: project };
  } else missing.push("Preprod provider credentials");

  const payment = { policy: read("PAYMENT_POLICY_ID").toLowerCase(), name: read("PAYMENT_ASSET_NAME").toLowerCase() };
  const operator = read("OPERATOR_KEY_HASH").toLowerCase();
  const treasury = read("TREASURY_ADDRESS");
  if (!/^[0-9a-f]{56}$/.test(payment.policy)) missing.push("PAYMENT_POLICY_ID");
  if (!Object.hasOwn(env, "PAYMENT_ASSET_NAME") || !/^(?:[0-9a-f]{2}){0,32}$/.test(payment.name)) missing.push("PAYMENT_ASSET_NAME");
  if (!/^[0-9a-f]{56}$/.test(operator)) missing.push("OPERATOR_KEY_HASH");
  try { keyHash(treasury); } catch { missing.push("Testnet TREASURY_ADDRESS"); }
  const decimals = Number(read("PAYMENT_DECIMALS") || "6");
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 12) missing.push("PAYMENT_DECIMALS");
  const coinsPerByte = read("STATE_COINS_PER_UTXO_BYTE");
  if (!/^[0-9]{1,10}$/.test(coinsPerByte) || BigInt(coinsPerByte) === 0n) missing.push("STATE_COINS_PER_UTXO_BYTE");
  const primary = read("PRIMARY_FEE_BPS") || "100";
  const secondary = read("SECONDARY_FEE_BPS") || "50";
  const rate = (v: string) => /^\d{1,5}$/.test(v) && BigInt(v) <= 10_000n;
  if (!rate(primary) || !rate(secondary)) missing.push("Deployment fee rates");
  return {
    provider, missing, network: provider?.kind === "yaci" ? "Local testnet" : "Preprod",
    decimals: Number.isInteger(decimals) && decimals >= 0 && decimals <= 12 ? decimals : 6,
    deployment: missing.length ? undefined : { operator, treasury, payment, primaryBps: BigInt(primary), secondaryBps: BigInt(secondary), coinsPerUtxoByte: BigInt(coinsPerByte) },
  };
}

function parseUrl(value: string): URL | undefined {
  try { return new URL(value); } catch { return undefined; }
}

function object(input: unknown): Fields {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new RequestError("Invalid request.");
  return input as Fields;
}
function string(value: unknown, limit = 160): string {
  if (typeof value !== "string" || !value.length || value.length > limit) throw new RequestError("A required field is missing or invalid.");
  return value;
}
export function amount(value: unknown, decimals: number): bigint {
  const raw = string(value, 32);
  if (!/^\d+(?:\.\d+)?$/.test(raw)) throw new RequestError("Enter a non-negative decimal amount.");
  const [whole, fraction = ""] = raw.split(".");
  if (fraction.length > decimals) throw new RequestError(`Use at most ${decimals} decimal places.`);
  return BigInt(whole) * (10n ** BigInt(decimals)) + BigInt(fraction.padEnd(decimals, "0") || "0");
}

const ref = (utxo: UTxO) => `${utxo.input.txHash}#${utxo.input.outputIndex}`;
const valueOf = (utxo: UTxO, asset: string) => BigInt(utxo.output.amount.find((item) => item.unit === asset)?.quantity ?? "0");
const publicMessage = /^(Only |Invalid |Insufficient |Both marketplace|A separate ADA|The (publishing|offer|listing|fixed script|funding|state|UTxO|configured)|This action|State deposit|Listing deposit|No complete transaction|Player payout|Wrong (offer|listing)|Could not build)/;

export class DemoApi {
  private chain?: Promise<{ provider: ChainProvider; network: NetworkInput }>;
  private readonly drafts = new Map<string, { tx: BuiltTx; expires: number; locked?: boolean }>();
  constructor(
    readonly config: DemoConfig,
    readonly blueprintAvailable: boolean,
    private readonly providerFactory: typeof createProvider = createProvider,
  ) {}

  status() {
    return {
      network: this.config.network, ready: Boolean(this.config.provider && this.config.deployment && this.blueprintAvailable),
      provider: this.config.provider?.kind, missing: this.config.missing,
      blueprint: this.blueprintAvailable, decimals: this.config.decimals,
      payment: this.config.deployment ? unit(this.config.deployment.payment) : undefined,
      operator: this.config.deployment?.operator, primaryBps: this.config.deployment?.primaryBps ?? 100n,
      secondaryBps: this.config.deployment?.secondaryBps ?? 50n,
    };
  }

  private async connection() {
    const { provider: settings, deployment } = this.config;
    if (!settings || !deployment || !this.blueprintAvailable) throw new RequestError("Chain transactions need a configured provider, deployment and blueprint.", 503);
    this.chain ??= (async () => {
      const provider = this.providerFactory(settings);
      if (settings.kind !== "yaci") {
        const genesis = await provider.get("genesis");
        if (Number(genesis?.network_magic) !== 1) throw new Error("Expected Preprod genesis.");
      }
      const network = await resolveNetwork({ network: "preprod", provider: settings }, provider);
      return { provider, network };
    })().catch(() => {
      this.chain = undefined;
      throw new RequestError("The testnet provider is unavailable.", 503);
    });
    return { ...await this.chain, deployment };
  }

  async catalog() {
    const ctx = await this.connection();
    const contract = new RiverseatContract({ ...ctx, wallet: { getChangeAddress: async () => ctx.deployment.treasury } });
    const [states, lots] = await Promise.all([
      ctx.provider.fetchAddressUTxOs(contract.scripts.stateAddress),
      ctx.provider.fetchAddressUTxOs(contract.scripts.listingAddress),
    ]);
    const offers = states.flatMap((utxo) => {
      try {
        const offer = contract.readOffer(utxo);
        return [{ ...offer, ref: ref(utxo), marker: unit(offer.terms.marker), share: unit(shareFor(offer.terms.marker)),
          unitPrice: principal(offer.terms), unitFee: primaryFee(offer.terms) }];
      } catch { return []; }
    });
    const listings = lots.flatMap((utxo) => {
      try {
        const listing = contract.readListing(utxo);
        return [{ ...listing, ref: ref(utxo), marker: unit(listing.marker) }];
      } catch { return []; }
    });
    return { offers, listings };
  }

  private async wallet(snapshot: unknown, ctx: Awaited<ReturnType<DemoApi["connection"]>>) {
    const input = object(snapshot);
    const rawAddress = string(input.address);
    if (!Array.isArray(input.utxos) || input.utxos.length > 160 ||
        input.utxos.some((entry) => typeof entry !== "string" || entry.length > 24_000)) {
      throw new RequestError("Wallet has too many inputs for this demo or returned invalid data.");
    }
    const normalizer = new TxBuilder({ network: ctx.network });
    const normalized = await normalizer.readPayer({ changeAddress: rawAddress, utxos: input.utxos }).catch(() => {
      throw new RequestError("Select a wallet on the configured Cardano test network.");
    });
    const address = normalized.changeAddress;
    const key = keyHash(address);
    const addresses = [...new Set([address, ...normalized.utxos.map((utxo) => utxo.address)])];
    if (addresses.length > 16 || normalized.utxos.some((utxo) => !utxo.address.startsWith("addr_test1"))) {
      throw new RequestError("Use a dedicated test wallet for this demo.");
    }
    const actual = (await Promise.all(addresses.map((item) => ctx.provider.fetchAddressUTxOs(item)))).flat();
    const keys = new Set(normalized.utxos.map((item: Utxo) => `${item.txHash}#${item.outputIndex}`));
    const confirmed = actual.filter((utxo) => keys.has(ref(utxo)));
    if (!confirmed.length) throw new RequestError(`No confirmed wallet inputs on ${this.config.network}. Check the wallet network and test ADA balance.`);
    return { address, key, confirmed, wallet: { getChangeAddress: async () => address, getUtxos: async () => confirmed } };
  }

  async portfolio(input: unknown) {
    const ctx = await this.connection();
    const wallet = await this.wallet(input, ctx);
    const assets: Record<string, bigint> = Object.create(null);
    for (const utxo of wallet.confirmed) {
      for (const { unit: id, quantity } of utxo.output.amount) assets[id] = (assets[id] ?? 0n) + BigInt(quantity);
    }
    return { address: wallet.address, key: wallet.key, assets,
      collateral: wallet.confirmed.filter((utxo) => utxo.output.amount.length === 1)
        .reduce((max, utxo) => valueOf(utxo, "lovelace") > max ? valueOf(utxo, "lovelace") : max, 0n) };
  }

  async prepare(input: unknown) {
    const req = object(input);
    const ctx = await this.connection();
    const { address, confirmed, wallet } = await this.wallet(req.wallet, ctx);
    const contract = new RiverseatContract({ ...ctx, wallet });
    const action = string(req.action, 24);
    const live = async (target: unknown, address: string) => {
      const key = string(target, 80);
      const utxos = await ctx.provider.fetchAddressUTxOs(address).catch(() => {
        throw new RequestError("Confirmed inputs could not be refreshed. Retry after the provider recovers.", 503);
      });
      const utxo = utxos.find((value) => ref(value) === key);
      if (!utxo) throw new RequestError("This input is no longer available. Refresh confirmed state and rebuild.", 409);
      return utxo;
    };
    const state = () => live(req.offer, contract.scripts.stateAddress);
    const lot = () => live(req.listing, contract.scripts.listingAddress);
    const q = () => amount(req.quantity, 0);
    const usd = (val: unknown) => amount(val, this.config.decimals);
    let tx: BuiltTx;
    try {
      switch (action) {
        case "publish": {
          const schedule = object(req.schedule);
          const timestamp = (key: string) => {
            const time = Date.parse(string(schedule[key], 40));
            if (!Number.isSafeInteger(time)) throw new RequestError("Enter a valid schedule.");
            return BigInt(time);
          };
          const seed = confirmed.find((utxo) => utxo.output.address === address);
          if (!seed) throw new RequestError("The wallet change address needs a confirmed seed input.");
          tx = await contract.publish(seed, {
            buyIn: usd(req.buyIn), offered: q(), markupBps: amount(req.markup, 4),
            schedule: { fundingClose: timestamp("fundingClose"), tournamentStart: timestamp("tournamentStart"),
              breakStart: timestamp("breakStart"), breakEnd: timestamp("breakEnd"), certification: timestamp("certification") },
          });
          break;
        }
        case "fund": tx = await contract.fund(await state(), q()); break;
        case "activate": tx = await contract.activate(await state()); break;
        case "cancel": tx = await contract.cancel(await state()); break;
        case "list": tx = await contract.list(await state(), q(), usd(req.price)); break;
        case "fill": tx = await contract.fill(await lot(), await state()); break;
        case "withdraw": tx = await contract.withdraw(await lot()); break;
        case "refund": tx = await contract.refund(await state(), q()); break;
        case "claim": tx = await contract.claim(await state(), q()); break;
        case "certify": tx = await contract.certify(await state(), usd(req.prize)); break;
        case "close": tx = await contract.close(await state()); break;
        case "transfer": tx = await contract.transferShares(contract.readOffer(await state()).terms.marker, string(req.recipient), q()); break;
        default: throw new RequestError("Unknown transaction action.");
      }
    } catch (error) {
      if (error instanceof RequestError) throw error;
      throw new RequestError(error instanceof Error && publicMessage.test(error.message)
        ? error.message : "Transaction preparation failed. Refresh chain state and check wallet funds, ADA collateral and the trading window.");
    }
    const now = Date.now();
    for (const [id, draft] of this.drafts) if (draft.expires <= now) this.drafts.delete(id);
    if (this.drafts.size >= 96) throw new RequestError("Too many open transaction drafts. Try again shortly.", 429);
    const id = randomUUID();
    this.drafts.set(id, { tx, expires: Math.min(now + 90_000, tx.validity?.until ?? Infinity) });
    return {
      id, tx: tx.tx, fee: tx.fee, collateral: tx.collateral?.total ?? 0n,
      // The balance breakdown is shown independently of the stablecoin debit.
      outputs: tx.outputs.filter((output) => output.label).map(({ label, address, value }) => ({
        label, address, ada: value.lovelace ?? 0n, stable: value[unit(ctx.deployment.payment)] ?? 0n,
      })),
    };
  }

  async submit(input: unknown) {
    const req = object(input);
    const id = string(req.id, 40);
    const witness = string(req.witness, 100_000);
    try { hex(witness, 1, 50_000); } catch { throw new RequestError("The wallet returned an invalid witness."); }
    const draft = this.drafts.get(id);
    if (!draft || draft.expires <= Date.now()) throw new RequestError("This draft expired. Refresh and prepare it again.", 409);
    if (draft.locked) throw new RequestError("This draft is already being submitted.", 409);
    draft.locked = true;
    try {
      await draft.tx.addWitnesses(witness);
      if (!draft.tx.signedTx) throw new RequestError("The wallet did not provide all required signatures.");
    } catch {
      draft.locked = false;
      throw new RequestError("The wallet did not provide valid witnesses for this transaction.");
    }
    const hash = draft.tx.txHash;
    this.drafts.delete(id);
    try { await draft.tx.submit(); }
    catch { return { hash, status: "unknown" }; }
    return { hash, status: "submitted" };
  }

  async transaction(hash: string) {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new RequestError("Invalid transaction hash.");
    const { provider } = await this.connection();
    try {
      const tx = await provider.fetchTxInfo(hash);
      if (tx.hash === hash && tx.block) {
        if (tx.validContract === true) return { status: "confirmed" };
        if (tx.validContract === false) return { status: "failed" };
        return { status: "included-unverified" };
      }
    } catch { /* Indexing or a provider outage leaves the transaction pending. */ }
    return { status: "pending" };
  }
}
