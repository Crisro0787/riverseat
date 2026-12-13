import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { config as load } from "dotenv";
import { mint, output, resolveNativeScriptHash, spend, stringToHex, TxBuilder, validity } from "@meshsdk/core";
import { keyHash, unit } from "../dist/abi.js";
import { demoConfig } from "../dist/demo-api.js";
import { createProvider } from "../dist/node.js";

export const assetName = stringToHex("RS-USD");
const allocation = { player: 10_000n, backer: 10_000n, trader: 10_000n, operator: 100_000n };
const scale = 1_000_000n;
const ref = ({ input }) => `${input.txHash}#${input.outputIndex}`;
const amount = (utxo, asset) => BigInt(utxo.output.amount.find((item) => item.unit === asset)?.quantity ?? "0");

export class WorkflowError extends Error {}
export function requireCondition(condition, message) {
  if (!condition) throw new WorkflowError(message);
}

export async function requirePreprod(provider) {
  const genesis = await provider.get("genesis");
  requireCondition(Number(genesis?.network_magic) === 1, "Provider genesis must identify Cardano Preprod (magic 1).");
}

export async function prepare(builder, provider, addresses, fundingRef, now = Date.now()) {
  const recipients = Object.entries(allocation).map(([role, tokens]) => ({
    role, address: addresses[role], quantity: tokens * scale,
  }));
  for (const { role, address } of recipients) {
    try { keyHash(address); } catch { throw new WorkflowError(`Invalid testnet payment-key address for ${role}.`); }
  }
  requireCondition(new Set(recipients.map(({ address }) => address)).size === 4, "Use four distinct receiving addresses.");
  requireCondition(/^[a-f0-9]{64}#\d+$/.test(fundingRef ?? ""), "Supply the player's non-collateral funding UTxO as txHash#index.");
  const payer = addresses.player;
  const inputs = await provider.fetchAddressUTxOs(payer);
  const seed = inputs.find((utxo) => ref(utxo) === fundingRef && utxo.output.address === payer);
  requireCondition(seed && seed.output.amount.length === 1 && amount(seed, "lovelace") > 0n,
    "The selected funding input must be an unspent ADA-only UTxO at the player address on Preprod.");
  const end = now + 30 * 60_000;
  const expiry = builder.slotAt(end);
  const script = { type: "all", scripts: [
    { type: "sig", keyHash: keyHash(payer) },
    { type: "before", slot: String(expiry) },
  ] };
  const payment = { policy: resolveNativeScriptHash(script), name: assetName };
  const total = recipients.reduce((sum, { quantity }) => sum + quantity, 0n);
  const built = await builder.build([
    spend.pubKey({ utxo: seed }),
    validity({ invalidHereafter: expiry }),
    mint.native({ script, assets: { [assetName]: total } }),
    ...recipients.map(({ role, address, quantity }) => output({ address, value: { [unit(payment)]: quantity }, label: role })),
  ], { payer: { changeAddress: payer, utxos: [seed] }, canSelect: () => false });
  return { built, manifest: {
    hash: built.txHash, expiresAt: builder.timeAt(expiry), payment,
    recipients: recipients.map(({ role, address, quantity }) => ({ role, address, quantity: String(quantity) })),
  } };
}

export async function preprodProvider({ demeterOnly = false } = {}) {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  load({ path: ["frontend/.env.local", "frontend/.env", ".env"].map((file) => resolve(root, file)), override: false, quiet: true });
  requireCondition(process.env.CARDANO_NETWORK === "preprod", "Set CARDANO_NETWORK=preprod explicitly.");
  const { provider: settings } = demoConfig(process.env);
  requireCondition(settings && (demeterOnly ? settings.kind === "demeter" : settings.kind !== "yaci"),
    "Configure the permitted public Preprod provider and leave INDEXER_URL empty.");
  const provider = createProvider(settings);
  await requirePreprod(provider);
  return provider;
}

export async function verifyBalances(provider, { hash, payment, recipients }) {
  const tx = await provider.fetchTxInfo(hash).catch(() => null);
  requireCondition(tx?.hash === hash && tx.block, "The original transaction is not indexed in a Preprod block yet.");
  requireCondition(tx.validContract !== false, "The indexed transaction is marked failed.");
  const asset = unit(payment);
  const received = await provider.fetchUTxOs(hash);
  return Promise.all(recipients.map(async ({ role, address, quantity }) => {
    const atAddress = (utxos) => utxos.filter(({ output }) => output.address === address)
      .reduce((sum, utxo) => sum + amount(utxo, asset), 0n);
    requireCondition(atAddress(received) === BigInt(quantity), `Confirmed output does not match the expected allocation for ${role}.`);
    const balance = atAddress(await provider.fetchAddressUTxOs(address));
    return { role, balance: `${balance / scale}.${String(balance % scale).padStart(6, "0")}` };
  }));
}

async function main() {
  const [command, filename, fundingRef] = process.argv.slice(2);
  requireCondition(["prepare", "submit", "verify"].includes(command) && filename,
    "Usage: prepare <addresses.json> <funding-tx#index> | submit <draft.json> <witness-file> | verify <draft.json>");
  const provider = await preprodProvider();
  const builder = new TxBuilder({ network: "preprod", provider });

  const input = JSON.parse(await readFile(filename, "utf8"));
  if (command === "prepare") {
    const { built, manifest } = await prepare(builder, provider, input, fundingRef);
    const draft = filename + ".draft.json";
    await writeFile(draft, JSON.stringify({ ...manifest, tx: built.toJSON() }, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    await writeFile(draft + ".cbor", built.tx + "\n", { mode: 0o600, flag: "wx" });
    console.log("Unsigned Preprod draft. RS-USD is a valueless mock asset.");
    console.log(JSON.stringify({ ...manifest, feeLovelace: String(built.fee), cborFile: draft + ".cbor" }, null, 2));
    return;
  }
  const { hash, payment, recipients } = input;
  if (command === "submit") {
    requireCondition(fundingRef, "Pass the file containing the Eternl witness set.");
    requireCondition(Date.now() < input.expiresAt, "The draft expired. Check the existing hash before preparing another.");
    const built = await builder.restore(input.tx);
    requireCondition(built.txHash === hash && built.validity?.until === input.expiresAt, "Draft hash or expiry does not match.");
    await built.addWitnesses((await readFile(fundingRef, "utf8")).trim());
    requireCondition(built.signedTx, "Eternl must provide the player's valid signature for this draft.");
    await writeFile(filename + ".attempted", hash + "\n", { mode: 0o600, flag: "wx" }).catch(() => {
      throw new WorkflowError("This draft already has a submission marker. Verify the original hash before any further action.");
    });
    try { await built.submit(); } catch {
      throw new WorkflowError(`Submission status uncertain. Verify the original hash ${hash}. Do not prepare a replacement yet.`);
    }
    console.log("Submitted to Preprod. Verify before using RS-USD:", hash);
    return;
  }

  for (const { role, balance } of await verifyBalances(provider, { hash, payment, recipients })) {
    console.log(`${role}: ${balance} RS-USD at the configured address`);
  }
  console.log(`PAYMENT_POLICY_ID=${payment.policy}\nPAYMENT_ASSET_NAME=${payment.name}\nPAYMENT_DECIMALS=6`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof WorkflowError ? error.message : "RS-USD operation failed. Check the local files, Preprod provider and selected ADA input.");
    process.exitCode = 1;
  });
}
