import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const script = (await readFile(new URL("../dist/app.js", import.meta.url), "utf8"))
  .replace("export function decimal", "function decimal");

async function browser(hash, status = { network: "Preprod", ready: false, missing: ["Preprod provider credentials"], blueprint: false, decimals: 6 }) {
  const view = {};
  const listeners = new Map();
  const notice = { classList: { toggle() {} } };
  const wallet = { lastChild: {}, addEventListener(event, listener) { listeners.set("wallet:" + event, listener); } };
  const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; } };
  const content = {};
  const title = {};
  const links = new Map(["fund", "trade", "portfolio", "settle"].map((name) => [name, {
    hash: "#" + name, setAttribute() { this.current = true; }, removeAttribute() { this.current = false; },
  }]));
  const elements = { "#view": view, "#notice": notice, "#wallet": wallet, "#network": { lastChild: {} },
    "#dialog": dialog, "#dialog-title": title, "#dialog-content": content, "#dialog-close": { addEventListener() {} } };
  const document = {
    querySelector(selector) { return elements[selector]; },
    querySelectorAll() { return [...links.values()]; },
    addEventListener(name, listener) { listeners.set(name, listener); },
  };
  const context = vm.createContext({
    document, location: { hash }, window: { addEventListener() {} },
    fetch: async (path) => ({ ok: true, json: async () => path === "/api/status" ? status : { offers: [], listings: [] } }),
  });
  vm.runInContext(script, context);
  await new Promise((resolve) => setImmediate(resolve));
  return { view, notice, wallet, dialog, title, content, context, links, click: (action, ref) => listeners.get("click")({
    target: { closest: () => ({ dataset: { action, ref } }) },
  }), clickWallet: () => listeners.get("wallet:click")() };
}

test("each view renders illustrative data separately from chain state", async () => {
  for (const [name, heading, example] of [
    ["fund", "The on-chain market for poker action", "Austin Championship"],
    ["trade", "Secondary market", "Riviera Open"],
    ["portfolio", "Portfolio", "42.80 ADA"],
    ["settle", "Tournament settlement", "London Invitational"],
  ]) {
    const app = await browser("#" + name);
    assert.match(app.view.innerHTML, new RegExp(heading));
    assert.ok(app.view.innerHTML.includes(example));
    assert.match(app.view.innerHTML, /Illustrative data · No ledger activity/);
    assert.equal(app.links.get(name).current, true);
  }
});

test("missing configuration disables transaction preparation and explains wallet setup", async () => {
  const app = await browser("#fund");
  await app.click("publish", "");
  assert.equal(app.dialog.open, true);
  assert.match(app.content.innerHTML, /Server configuration required/);
  assert.doesNotMatch(app.content.innerHTML, /Prepare transaction/);
  app.clickWallet();
  assert.match(app.content.innerHTML, /No CIP-30 wallet extension/);
  await app.click("mode", "chain");
  assert.doesNotMatch(app.view.innerHTML, /Austin Championship/);
  assert.match(app.notice.textContent, /Preprod provider credentials/);
});

test("configured but empty chain data displays no illustrative offers", async () => {
  const app = await browser("#fund", { network: "Preprod", ready: true, blueprint: true, decimals: 6, payment: "aaa", primaryBps: "100" });
  assert.match(app.view.innerHTML, /No funding offers/);
  assert.doesNotMatch(app.view.innerHTML, /Austin Championship/);
  assert.match(app.view.innerHTML, /Confirmed UTxOs/);
});

test("stablecoin and ADA formatting preserves base-unit precision", async () => {
  const { context } = await browser("#fund");
  assert.equal(vm.runInContext('decimal("9007199254740993", 6)', context), "9,007,199,254.740993");
  assert.equal(vm.runInContext('decimal("1", 6)', context), "0.000001");
  assert.equal(vm.runInContext('decimal("1750000", 6)', context), "1.75");
});

test("block inclusion without verified execution never creates a settlement receipt", async () => {
  const { context, notice } = await browser("#settle");
  const hash = "a".repeat(64);
  let execution = "included-unverified";
  context.setTimeout = (resume) => resume();
  context.fetch = async (path) => ({
    ok: true,
    json: async () => path === "/api/tx/" + hash
      ? { status: execution }
      : { network: "Preprod", ready: false, decimals: 6 },
  });

  const trackResult = () => vm.runInContext(`track({ hash: "${hash}", status: "submitted" }, "claim", {
    offer: demoSettled, name: "claim", quantity: 1n, network: "Preprod", wallet: null, calculated: 1850000n,
  })`, context);
  await trackResult();
  assert.match(notice.textContent, /Execution remains unverified/);
  assert.equal(vm.runInContext("state.settleReceipt", context), undefined);

  execution = "failed";
  await trackResult();
  assert.match(notice.textContent, /failed script transaction/);
  assert.equal(vm.runInContext("state.settleReceipt", context), undefined);

  execution = "confirmed";
  await trackResult();
  assert.match(notice.textContent, /Transaction confirmed/);
  assert.equal(vm.runInContext("state.settleReceipt.hash", context), hash);
});
