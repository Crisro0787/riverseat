import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { TxBuilder, toUtxo } from "@meshsdk/core";
import { keyHash, STATE_OUTPUT_WITH_OVERHEAD_BYTES } from "../dist/abi.js";
import { prepare, preprodProvider, requireCondition, verifyBalances, WorkflowError } from "./rs-usd-preprod.mjs";

const ref = ({ txHash, outputIndex }) => `${txHash}#${outputIndex}`;
const refPattern = /^[a-f0-9]{64}#\d+$/;

export function selectFundingInputs(confirmed, address, walletInputs, excludedRefs) {
  const owned = new Set(walletInputs.map((utxo) => ref(toUtxo(utxo))));
  const excluded = new Set(excludedRefs);
  return confirmed.filter((utxo) => utxo.output.address === address &&
    owned.has(ref(utxo.input)) && !excluded.has(ref(utxo.input)) &&
    utxo.output.amount.length === 1 && utxo.output.amount[0].unit === "lovelace" &&
    BigInt(utxo.output.amount[0].quantity) > 0n)
    .sort((a, b) => {
      const difference = BigInt(b.output.amount[0].quantity) - BigInt(a.output.amount[0].quantity);
      return difference > 0n ? 1 : difference < 0n ? -1 : 0;
    });
}

async function bodyOf(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    requireCondition(body.length <= 600_000, "Wallet request is too large for this helper.");
  }
  return JSON.parse(body);
}

async function main() {
  const provider = await preprodProvider({ demeterOnly: true });
  const builder = new TxBuilder({ network: "preprod", provider });
  const runDir = resolve(process.env.RS_USD_RUN_DIR || `${tmpdir()}/riverseat-rs-usd-${process.getuid()}`);
  await mkdir(runDir, { mode: 0o700, recursive: true });
  const dir = await lstat(runDir);
  requireCondition(dir.isDirectory() && dir.uid === process.getuid() && (dir.mode & 0o077) === 0,
    "The issuance directory must be private and owned by this user.");
  const receipt = resolve(runDir, "submission.json");
  const readSubmission = async () => {
    try { return JSON.parse(await readFile(receipt, "utf8")); }
    catch (error) { if (error.code === "ENOENT") return null; throw error; }
  };
  const port = 4174;
  const origin = `http://127.0.0.1:${port}`;
  const [html, js] = await Promise.all(["html", "js"].map(ext =>
    readFile(new URL(`./rs-usd-browser.${ext}`, import.meta.url))));
  let draft;
  const server = createServer(async (req, res) => {
    const send = (status, type, data) => {
      res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'" });
      res.end(data);
    };
    const json = (data, status = 200) => send(status, "application/json; charset=utf-8", JSON.stringify(data));
    try {
      requireCondition(req.headers.host === `127.0.0.1:${port}`, "Open the exact local URL shown in the terminal.");
      if (req.method === "GET" && req.url === "/") return send(200, "text/html; charset=utf-8", html);
      if (req.method === "GET" && req.url === "/sign.js") return send(200, "text/javascript; charset=utf-8", js);
      if (req.method === "GET" && req.url === "/status") {
        const saved = await readSubmission();
        return json({ hash: saved?.manifest.hash ?? null });
      }
      requireCondition(req.method === "POST" && req.headers.origin === origin &&
        req.headers["content-type"] === "application/json", "Only local JSON requests from this page are accepted.");
      const body = await bodyOf(req);
      if (req.url === "/prepare") {
        requireCondition(!await readSubmission(), "An issuance was already attempted. Verify its hash.");
        const { addresses, utxos, collateral, reported } = body;
        requireCondition(addresses && Array.isArray(utxos) && utxos.length <= 160 &&
          Array.isArray(collateral) && collateral.every((value) => refPattern.test(value)) &&
          Array.isArray(reported) && reported.length <= 160 && (collateral.length > 0 || reported.length > 0),
        "Supply the Player wallet inputs and at least one collateral reference.");
        for (const role of ["player", "backer", "trader", "operator"]) keyHash(addresses[role]);
        const confirmed = await provider.fetchAddressUTxOs(addresses.player);
        const excluded = [...collateral, ...reported.map((utxo) => ref(toUtxo(utxo)))];
        const candidates = selectFundingInputs(confirmed, addresses.player, utxos, excluded);
        requireCondition(candidates.length, "Demeter found no Player ADA-only wallet input outside the excluded collateral.");
        const selected = ref(candidates[0].input);
        const { built, manifest } = await prepare(builder, provider, addresses, selected);
        draft = { built, manifest, id: randomUUID(), signed: false };
        return json({ ...manifest, id: draft.id, feeLovelace: String(built.fee), cbor: built.tx, fundingRef: selected, excludedCollateral: [...new Set(excluded)] });
      }
      if (req.url === "/sign" || req.url === "/submit") {
        const current = draft;
        requireCondition(current && body.id === current.id && Date.now() < current.manifest.expiresAt,
          "This draft is missing, stale or expired.");
        if (req.url === "/sign") {
          requireCondition(typeof body.witness === "string" && /^[0-9a-f]{2,100000}$/i.test(body.witness), "Invalid Eternl witness.");
          await current.built.addWitnesses(body.witness);
          requireCondition(current.built.signedTx, "The draft requires the Player signature.");
          current.signed = true;
          return json({ signed: true });
        }
        requireCondition(current.signed && body.approve === true, "Sign the draft and explicitly approve submission.");
        try {
          await writeFile(receipt, JSON.stringify({ manifest: current.manifest }), { mode: 0o600, flag: "wx" });
        } catch (error) {
          if (error.code === "EEXIST") throw new WorkflowError("An issuance was already attempted. Verify the saved hash.");
          throw error;
        }
        try { await current.built.submit(); }
        catch { return json({ hash: current.manifest.hash, status: "unknown" }); }
        return json({ hash: current.manifest.hash, status: "submitted" });
      }
      if (req.url === "/verify") {
        const saved = await readSubmission();
        requireCondition(saved, "Submit an approved draft before checking its balances.");
        const { manifest } = saved;
        const balances = await verifyBalances(provider, manifest);
        const { params } = await builder.chain();
        const coins = BigInt(params.coinsPerUtxoSize);
        requireCondition(coins > 0n, "Demeter did not return a positive coins-per-UTxO-byte value.");
        return json({ balances, hash: manifest.hash, depositFloor: String(coins * STATE_OUTPUT_WITH_OVERHEAD_BYTES),
          deployment: {
            CARDANO_NETWORK: "preprod", INDEXER_URL: "", PAYMENT_POLICY_ID: manifest.payment.policy,
            PAYMENT_ASSET_NAME: manifest.payment.name, PAYMENT_DECIMALS: "6",
            OPERATOR_KEY_HASH: keyHash(manifest.recipients.find(({ role }) => role === "operator").address),
            TREASURY_ADDRESS: manifest.recipients.find(({ role }) => role === "player").address,
            STATE_COINS_PER_UTXO_BYTE: String(coins), PRIMARY_FEE_BPS: "100", SECONDARY_FEE_BPS: "50",
          },
        });
      }
      json({ error: "Unknown local action." }, 404);
    } catch (error) {
      json({ error: error instanceof WorkflowError ? error.message :
        "Local request failed. Check the public addresses, Player UTxOs, wallet witness and Demeter configuration." }, 400);
    }
  });
  server.on("error", () => { console.error("Could not bind the local issuance port 4174."); process.exitCode = 1; });
  server.listen(port, "127.0.0.1", () => console.log(`RS-USD issuance helper at ${origin}`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof WorkflowError ? error.message : "Could not start the helper with the configured Demeter Preprod provider.");
    process.exitCode = 1;
  });
}
