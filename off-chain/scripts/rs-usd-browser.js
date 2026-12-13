const get = (id) => document.getElementById(id);
const setup = get("setup");
const prepareButton = setup.querySelector("button");
const status = get("status");
let api;
let draft;

async function request(path, body) {
  const response = await fetch(path, body === undefined ? undefined : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function showAttempt(hash) {
  setup.hidden = true;
  get("review").hidden = true;
  get("verify").hidden = false;
  status.textContent = "Issuance hash: " + hash + ". Verify after Demeter indexes the transaction.";
}

setup.addEventListener("submit", async (event) => {
  event.preventDefault();
  prepareButton.disabled = true;
  get("review").hidden = true;
  get("submit").disabled = true;
  status.textContent = "Connecting Eternl and checking confirmed inputs…";
  try {
    if (!window.cardano?.eternl) throw new Error("Enable the Eternl browser wallet.");
    api = await window.cardano.eternl.enable();
    if (await api.getNetworkId() !== 0) throw new Error("Select the funded Player testnet account in Eternl.");
    const { collateral, ...addresses } = Object.fromEntries(new FormData(setup));
    for (const role of Object.keys(addresses)) addresses[role] = addresses[role].trim();
    const manual = collateral.trim().split(/[\s,]+/).filter(Boolean);
    const source = typeof api.getCollateral === "function" ? api : api.experimental;
    let reported = [];
    // CIP-30 takes an encoded Coin. Ask for 5 ADA and preserve all manually listed references.
    try { reported = await source?.getCollateral?.({ amount: "1a004c4b40" }) || []; } catch { /* manual references are required in this case */ }
    const utxos = await api.getUtxos() || [];
    draft = await request("/prepare", { addresses, utxos, collateral: manual, reported });
    get("summary").textContent = [
      "Network: Preprod",
      ...draft.recipients.map(({ role, address, quantity }) => `${role}: ${(BigInt(quantity) / 1_000_000n).toLocaleString()} RS-USD\n${address}`),
      "Funding UTxO: " + draft.fundingRef,
      "Excluded collateral:\n" + draft.excludedCollateral.join("\n"),
      "Fee: " + draft.feeLovelace + " lovelace",
      "Policy ID: " + draft.payment.policy,
      "Draft hash: " + draft.hash,
    ].join("\n\n");
    get("sign").disabled = false;
    get("review").hidden = false;
    status.textContent = "Compare the funding UTxO with your collateral in Eternl before signing.";
  } catch (error) { status.textContent = error.message || "Could not prepare the issuance."; }
  finally { prepareButton.disabled = false; }
});

get("sign").addEventListener("click", async () => {
  const button = get("sign");
  button.disabled = true;
  prepareButton.disabled = true;
  try {
    if (await api.getNetworkId() !== 0) throw new Error("Select the Player testnet account.");
    status.textContent = "Review the transaction in Eternl and approve the signature.";
    const witness = await api.signTx(draft.cbor, true);
    await request("/sign", { id: draft.id, witness });
    status.textContent = "Signature validated. Submission requires a separate approval.";
    get("submit").disabled = false;
  } catch (error) {
    button.disabled = false;
    status.textContent = error.message || "Signing did not complete.";
  } finally { prepareButton.disabled = false; }
});

get("submit").addEventListener("click", async () => {
  if (!window.confirm("Submit this signed, valueless RS-USD issuance to Cardano Preprod?")) return;
  get("submit").disabled = true;
  prepareButton.disabled = true;
  try {
    const result = await request("/submit", { id: draft.id, approve: true });
    showAttempt(result.hash);
    if (result.status === "unknown") status.textContent = "Submission status unknown. Verify the original hash: " + result.hash;
  } catch (error) {
    status.textContent = "Check issuance status before retrying: " + (error.message || draft.hash);
    get("verify").hidden = false;
  }
});

get("verify").addEventListener("click", async () => {
  get("verify").disabled = true;
  try {
    const result = await request("/verify", {});
    status.textContent = "Confirmed on Preprod: " + result.hash;
    get("verified").textContent = [
      ...result.balances.map(({ role, balance }) => `${role}: ${balance} RS-USD`),
      "State ADA floor: " + result.depositFloor + " lovelace",
      "Copy these non-secret settings into frontend/.env.local:",
      ...Object.entries(result.deployment).map(([key, value]) => `${key}=${value}`),
    ].join("\n");
  } catch (error) { status.textContent = error.message || "Could not verify balances yet."; }
  finally { get("verify").disabled = false; }
});

prepareButton.disabled = true;
request("/status").then(({ hash }) => {
  if (hash) showAttempt(hash);
  else prepareButton.disabled = false;
}).catch(() => { status.textContent = "Could not read local issuance status. Check the helper terminal."; });
