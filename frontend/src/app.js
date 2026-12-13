const view = document.querySelector("#view");
const notice = document.querySelector("#notice");
const dialog = document.querySelector("#dialog");
const title = document.querySelector("#dialog-title");
const content = document.querySelector("#dialog-content");
const walletButton = document.querySelector("#wallet");
const labels = {
  fund: "Fund", trade: "Trade", portfolio: "Portfolio", settle: "Settle",
  publish: "Publish offer", activate: "Activate offer", cancel: "Cancel offer",
  list: "List shares", fill: "Buy lot", withdraw: "Withdraw listing", claim: "Claim payout",
  refund: "Claim refund", certify: "Certify result", close: "Close empty offer", transfer: "Transfer shares",
};
const state = {
  status: { network: "Preprod", ready: false, missing: [], decimals: 6, primaryBps: "100", secondaryBps: "50" },
  mode: "demo", catalog: { offers: [], listings: [] }, portfolio: null, api: null, name: "", filter: "all",
};
const usdScale = 1_000_000n;
const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (item) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[item]);
const integer = (value) => BigInt(value ?? 0);
export function decimal(value, decimals, minimum = 2) {
  const raw = integer(value);
  const negative = raw < 0n;
  const abs = negative ? -raw : raw;
  const scale = 10n ** BigInt(decimals);
  const fraction = (abs % scale).toString().padStart(decimals, "0").replace(/0+$/, "").padEnd(Math.min(decimals, minimum), "0");
  return (negative ? "−" : "") + (abs / scale).toLocaleString("en-US") + (fraction ? "." + fraction : "");
}
const stable = (value) => "$" + decimal(value, state.mode === "demo" ? 6 : state.status.decimals);
const ada = (value) => decimal(value, 6) + " ADA";
const bps = (value) => decimal(value, 2, 0) + "%";
const markup = (value) => decimal(value, 4) + "×";
const count = (value) => integer(value).toLocaleString("en-US");
const trim = (value, width = 10) => value.length <= width * 2 ? value : value.slice(0, width) + "…" + value.slice(-6);
const date = (value) => new Date(Number(value)).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
const page = () => ["fund", "trade", "portfolio", "settle"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "fund";
const owned = (offer) => integer(state.portfolio?.assets[offer.share]);
const current = Object.freeze({ now: Date.now() });
const time = (mins) => String(current.now + mins * 60_000);

function sample(ref, name, venue, buyIn, multiple, offered, shares, phase, minutes) {
  const base = BigInt(buyIn) * usdScale;
  const round = (a, b) => (a + b - 1n) / b;
  const unitPrice = round(base * BigInt(multiple), 100_000_000n);
  const s = { fundingClose: time(minutes), tournamentStart: time(minutes + 30),
    breakStart: time(minutes + 90), breakEnd: time(minutes + 105), certification: time(minutes + 300) };
  return { ref, marker: ref, name, venue, outstanding: shares, unitPrice, unitFee: round(unitPrice * 100n, 10_000n),
    terms: { buyIn: base, markupBps: multiple, offered, schedule: s }, phase: { kind: phase } };
}
const demoOffers = [
  sample("austin", "Austin Championship", "Austin, TX · Single entry", 1650, 11500, 3000, 2040, "Funding", 2900),
  sample("vegas", "Vegas High Roller", "Las Vegas, NV · Single entry", 5000, 11000, 4000, 1680, "Funding", 4300),
  sample("barcelona", "Barcelona Main Event", "Barcelona, ES · Single entry", 2200, 12000, 2500, 2050, "Funding", 6400),
];
const demoTrading = [
  sample("riviera", "Riviera Open", "Nice, FR · Single entry", 3300, 11000, 3000, 3000, "Active", -15),
  sample("pacific", "Pacific Championship", "San Diego, CA · Single entry", 2800, 10500, 2200, 2200, "Active", -95),
];
demoTrading[1].terms.schedule.breakEnd = time(20);
const demoLots = [
  { ref: "lot-riviera", marker: "riviera", quantity: 500, price: 205n * usdScale, deposit: 1_750_000n },
  { ref: "lot-pacific", marker: "pacific", quantity: 350, price: 116n * usdScale, deposit: 1_750_000n },
];
const demoSettled = sample("london", "London Invitational", "London, UK · Single entry", 2500, 11000, 3000, 1500, "Certified", -400);
demoSettled.phase = { kind: "Certified", grossPrize: 18500n * usdScale, unitPrize: 1_850_000n };

function result(text, error = false) {
  notice.textContent = text;
  notice.classList.toggle("error", error);
  notice.hidden = !text;
}
async function request(path, body) {
  let response;
  try {
    response = await fetch(path, body === undefined ? undefined : {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
  } catch { throw new Error("The local demo server is unavailable."); }
  let data;
  try { data = await response.json(); } catch { throw new Error("The local demo server returned an unexpected response."); }
  if (!response.ok) throw new Error(data.error || "The request could not be completed.");
  return data;
}

function action(name, data = "", label = labels[name], primary = false, enabled = true) {
  return '<button type="button" class="' + (primary ? "primary" : "outline") + '" data-action="' + name +
    '" data-ref="' + escape(data) + '"' + (enabled ? "" : " disabled") + ">" + escape(label) + "</button>";
}
function chip(text, tone = "") { return '<span class="chip ' + tone + '">' + escape(text) + "</span>"; }
function stats(items) {
  return '<div class="stats">' + items.map(([label, value, sub]) => '<div class="stat"><span>' + escape(label) + "</span><strong>" +
    escape(value) + "</strong>" + (sub ? "<small>" + escape(sub) + "</small>" : "") + "</div>").join("") + "</div>";
}
function hero(heading, description, actions = "", small = false) {
  return '<section class="hero' + (small ? " short" : "") + '"><div class="hero-grid" aria-hidden="true"></div>' +
    '<div class="eyebrow"><span class="dot"></span> Cardano testnet marketplace</div><h1>' + escape(heading) +
    "</h1><p>" + escape(description) + "</p>" + (actions ? '<div class="hero-actions">' + actions + "</div>" : "") + "</section>";
}
function controls() {
  const selected = state.mode;
  return '<div class="controls"><div class="segment" aria-label="Data source">' +
    [["demo", "Demo"], ["chain", "On-chain"]].map(([mode, text]) => '<button type="button" aria-pressed="' +
      String(selected === mode) + '" data-action="mode" data-ref="' + mode + '">' + text + "</button>").join("") +
    '</div><button title="Refresh confirmed data" aria-label="Refresh confirmed data" class="outline" type="button" data-action="refresh">↻</button></div>';
}
function head(text, description) {
  return '<div class="section-head"><div><h2>' + escape(text) + "</h2><p>" + escape(description) +
    "</p></div>" + controls() + "</div>";
}
const empty = (a, b) => '<div class="empty"><strong>' + escape(a) + "</strong>" + escape(b) + "</div>";
function offerName(offer) { return offer.name || "Tournament " + trim(offer.marker.slice(56), 8); }
const originLabel = () => state.mode === "demo" ? "Illustrative data · No ledger activity" : "Confirmed UTxOs · Test assets only";
const isReady = () => state.mode === "chain" && state.status.ready && Boolean(state.api && state.portfolio);
const isActor = (key) => isReady() && state.portfolio.key === key;
const tradeOpen = (s) => (Date.now() >= Number(s.fundingClose) && Date.now() < Number(s.tournamentStart)) ||
  (Date.now() >= Number(s.breakStart) && Date.now() < Number(s.breakEnd));
const lotStatus = (offer) => !offer || offer.phase.kind !== "Active" ? "Unavailable" :
  Date.now() >= Number(offer.terms.schedule.breakStart) && Date.now() < Number(offer.terms.schedule.breakEnd) ? "Scheduled break" :
    tradeOpen(offer.terms.schedule) ? "Pre-tournament" : "Window closed";
function cards(items, render) { return items.length ? '<div class="cards">' + items.map(render).join("") + "</div>" : ""; }
function frame(symbol, tag, heading, subtitle, body, foot) {
  return '<article class="card"><div class="card-body"><div class="card-head"><div class="card-symbol" aria-hidden="true">' +
    escape(symbol) + "</div>" + tag + "</div><h3>" + escape(heading) + "</h3><p>" + escape(subtitle) + "</p>" + body +
    '</div><div class="card-foot">' + foot + "</div></article>";
}
function terms(items) {
  return "<dl>" + items.map(([key, value]) => "<div><dt>" + escape(key) + "</dt><dd>" + escape(value) + "</dd></div>").join("") + "</dl>";
}
function renderFund() {
  const list = state.mode === "demo" ? demoOffers : state.catalog.offers.filter((offer) => offer.phase.kind === "Funding");
  const goal = list.reduce((sum, item) => sum + integer(item.unitPrice) * integer(item.terms.offered), 0n);
  const backers = list.reduce((sum, item) => sum + integer(item.unitPrice) * integer(item.outstanding), 0n);
  return hero("The on-chain market for poker action.", "Back simulated tournament entries, trade shares at fixed prices, and settle payouts on Cardano.",
    action("publish", "", "Publish offer", true) + '<a class="outline" href="#trade">Explore secondary market <span class="arrow" aria-hidden="true">↗</span></a>') +
    stats([["Funding offers", String(list.length).padStart(2, "0"), state.mode === "demo" ? "Illustrative tournaments" : "Confirmed offers"],
      ["Capital committed", stable(backers), "Funding principal"], ["Funding target", stable(goal), "Funding principal"], ["Primary fee", bps(state.status.primaryBps), "Paid by the backer"]]) +
    head("Funding offers", originLabel()) + (cards(list, (offer, index) => {
      const t = offer.terms;
      const ratio = Number(integer(offer.outstanding) * 100n / integer(t.offered));
      const ready = integer(offer.outstanding) === integer(t.offered);
      const before = Date.now() < Number(t.schedule.fundingClose);
      const activate = ready && !before && Date.now() < Number(t.schedule.tournamentStart);
      const cancel = isActor(t.player) || (isReady() && Date.now() >= Number(t.schedule.tournamentStart));
      return frame(["AC", "VH", "BM"][index % 3], chip(ready ? "Fully funded" : before ? "Funding open" : "Funding closed", before ? "" : "neutral"),
        offerName(offer), offer.venue || "Simulated Cardano tournament · Single entry",
        terms([["Buy-in", stable(t.buyIn)], ["Markup", markup(t.markupBps)], ["Action offered", bps(t.offered)]]) +
        '<div class="progress-line"><span>' + stable(integer(offer.outstanding) * integer(offer.unitPrice)) + ' funded</span><strong>' + ratio +
        '%</strong></div><progress aria-label="Funding progress" max="100" value="' + ratio + '"></progress>',
        "<span>Closes " + escape(date(t.schedule.fundingClose)) + '</span><div class="actions">' +
        (state.mode === "demo" ? action("preview", offer.ref, "View offer") :
          action(activate ? "activate" : "fund", offer.ref, activate ? "Activate" : "Fund offer", true, activate ? isReady() : before && !ready && isReady()) +
          (cancel ? action("cancel", offer.ref, "Cancel") : "")) + "</div>");
    }) || empty("No funding offers", state.status.ready ? "Publish a simulated offer with a connected test wallet." : "Configure the testnet provider and deployment to view confirmed offers."));
}
function renderTrade() {
  const lots = state.mode === "demo" ? demoLots : state.catalog.listings;
  const offers = state.mode === "demo" ? demoTrading : state.catalog.offers;
  return hero("Secondary market", "Buy or sell existing tournament shares at a fixed price. Fills are available before the tournament and during its scheduled break.",
    state.mode === "chain" ? '<a class="outline" href="#portfolio">Manage your shares <span class="arrow" aria-hidden="true">↗</span></a>' : "", true) +
    stats([["Fixed-price listings", count(lots.length), state.mode === "demo" ? "Illustrative listings" : "Confirmed escrow"],
      ["Available action", bps(lots.reduce((sum, item) => sum + integer(item.quantity), 0n)), "Total listed shares"],
      ["Secondary fee", bps(state.status.secondaryBps), "Added to the lot price"], ["Settlement asset", state.mode === "demo" ? "Mock USDCx" : "Test stablecoin", "Separate from ADA"]]) +
    head("Fixed-price listings", originLabel()) +
    (cards(lots, (lot) => {
      const offer = offers.find((item) => item.marker === lot.marker);
      const seller = isActor(lot.seller);
      const status = lotStatus(offer);
      return frame("↔", chip(status, offer && tradeOpen(offer.terms.schedule) ? "" : "neutral"),
        offer ? offerName(offer) : "Inactive tournament", offer?.venue || "Fixed-price escrow · Simulated tournament",
        terms([["Lot price", stable(lot.price)], ["Action", bps(lot.quantity)], ["ADA deposit", ada(lot.deposit)]]) +
        (offer ? '<p>Break: ' + escape(date(offer.terms.schedule.breakStart)) + " → " + escape(date(offer.terms.schedule.breakEnd)) + "</p>" : ""),
        '<span>Whole lot only</span><div class="actions">' + (state.mode === "demo" ? action("previewLot", lot.ref, "View listing") :
          action("fill", lot.ref, "Buy lot", true, isReady() && offer?.phase.kind === "Active" && tradeOpen(offer.terms.schedule)) +
          (seller ? action("withdraw", lot.ref, "Withdraw") : "")) + "</div>");
    }) || empty("No fixed-price listings", "Listings appear here after confirmation. Eligible holders can list shares from Portfolio.")) +
    '<p class="note">Trading windows and marketplace fees apply to marketplace fills. Direct native-token transfers carry the same economic rights and can occur outside those windows.</p>';
}
function renderPortfolio() {
  const p = state.portfolio;
  const positions = state.mode === "demo" ? [demoTrading[0], demoSettled] : state.catalog.offers.filter((offer) => owned(offer) > 0n);
  return hero("Portfolio", "Track wallet-held action and your listing escrow. ADA for network fees, collateral, and minimum outputs is accounted for separately.", "", true) +
    stats([["Test stablecoin", state.mode === "demo" ? "$1,240.50" : p ? stable(p.assets[state.status.payment]) : "—", "Funding and settlement"],
      ["Wallet ADA", state.mode === "demo" ? "42.80 ADA" : p ? ada(p.assets.lovelace) : "—", "Fees and output minimums"],
      ["ADA-only input", state.mode === "demo" ? "10.00 ADA" : p ? ada(p.collateral) : "—", "Largest collateral candidate"],
      ["Positions", count(positions.length), "Wallet-held tournament shares"]]) +
    head("Your positions", originLabel()) + (cards(positions, (offer, index) => {
      const sampleQty = index === 0 ? 500n : 250n;
      const quantity = state.mode === "demo" ? sampleQty : owned(offer);
      const phase = offer.phase.kind;
      const canList = phase === "Active" && tradeOpen(offer.terms.schedule);
      const payout = offer.phase.kind === "Certified" ? stable(integer(offer.phase.unitPrize) * quantity) :
        phase === "Cancelled" ? stable((integer(offer.unitPrice) + integer(offer.unitFee)) * quantity) : "—";
      return frame("≡", chip(phase), offerName(offer), "Wallet-held economic rights",
        terms([["Shares", count(quantity)], ["Gross prize share", bps(quantity)], ["Available payout", payout]]),
        '<span>' + (state.mode === "demo" ? "Demo holding" : escape(trim(offer.share, 16))) + '</span><div class="actions">' +
        (state.mode === "demo" ? action("preview", offer.ref, "View position") :
          action("list", offer.ref, "List", true, isReady() && canList) +
          action("transfer", offer.ref, "Transfer") +
          (phase === "Cancelled" ? action("refund", offer.ref, "Refund", true) : phase === "Certified" ? action("claim", offer.ref, "Claim", true) : "")) + "</div>");
    }) || empty(p ? "No wallet-held shares" : "Connect a test wallet", p ? "Confirmed share balances appear after funding or buying a lot." : "Connect a CIP-30 wallet to verify balances on the configured test network.")) +
    (state.mode === "chain" && p ? renderEscrow() : "");
}
function renderEscrow() {
  const lots = state.catalog.listings.filter((lot) => lot.seller === state.portfolio.key);
  return '<div class="section-head"><div><h2>Listing escrow</h2><p>Shares held by the marketplace script</p></div></div>' +
    (cards(lots, (lot) => frame("↔", chip("Escrowed", "neutral"),
      state.catalog.offers.find((offer) => offer.marker === lot.marker)?.name || "Your fixed-price lot",
      "Withdrawable by your wallet", terms([["Shares", count(lot.quantity)], ["Price", stable(lot.price)], ["Deposit", ada(lot.deposit)]]),
      "<span>Seller-authorized</span>" + action("withdraw", lot.ref, "Withdraw", false, isReady()))) ||
      empty("No shares in listing escrow", "Your confirmed listings will appear here."));
}
function renderSettle() {
  const offers = state.mode === "demo" ? [demoSettled, ...demoTrading] :
    state.catalog.offers.filter((offer) => offer.phase.kind !== "Funding");
  return hero("Tournament settlement", "The configured simulated operator certifies results and funds the prize. Current share holders can claim their payout.", "", true) +
    stats([["Certified results", count(offers.filter((item) => item.phase.kind === "Certified").length), "Operator-certified"],
      ["Awaiting result", count(offers.filter((item) => item.phase.kind === "Active").length), "Active offers"],
      ["Settled prize amount", stable(offers.reduce((total, offer) => total + integer(offer.phase.grossPrize), 0n)), "Gross declared prizes"],
      ["Payment", state.mode === "demo" ? "Mock USDCx" : "Test stablecoin", "Zero prizes supported"]]) +
    head("Results and claims", originLabel()) + (cards(offers, (offer) => {
      const phase = offer.phase.kind;
      const certified = phase === "Certified";
      return frame("✓", chip(certified ? "Certified" : phase, certified ? "" : "neutral"), offerName(offer),
        offer.venue || "Simulated operator settlement",
        terms([["Gross prize", certified ? stable(offer.phase.grossPrize) : "—"],
          ["Payout / share", certified ? stable(offer.phase.unitPrize) : "—"], ["Shares outstanding", count(offer.outstanding)]]) +
        "<p>Certification from " + escape(date(offer.terms.schedule.certification)) + "</p>",
        '<span>' + (certified && integer(offer.phase.grossPrize) === 0n ? "Zero-prize retirement" : "Test-only result") + '</span><div class="actions">' +
        (state.mode === "demo" ? action("preview", offer.ref, "View result") : phase === "Active"
          ? action("certify", offer.ref, "Certify", true, isActor(state.status.operator) && Date.now() >= Number(offer.terms.schedule.certification))
          : certified ? action("claim", offer.ref, integer(offer.phase.unitPrize) === 0n ? "Retire shares" : "Claim", true, isReady() && owned(offer) > 0n)
            : integer(offer.outstanding) === 0n ? action("close", offer.ref, "Close offer", false, isReady())
              : action("refund", offer.ref, "Refund", true, isReady() && owned(offer) > 0n)) + "</div>");
    }) || empty("No offers to settle", "Active, cancelled and certified offers appear after confirmation.")) +
    '<p class="note">The simulated operator is trusted for the declared result and its availability. An active offer stays unresolved until the operator certifies it.</p>';
}

function render() {
  const id = page();
  document.querySelectorAll("nav a").forEach((item) => {
    if (item.hash === "#" + id) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
  document.querySelector("#network").lastChild.textContent = " " + state.status.network;
  walletButton.lastChild.textContent = state.name || "Connect wallet";
  view.innerHTML = { fund: renderFund, trade: renderTrade, portfolio: renderPortfolio, settle: renderSettle }[id]() +
    (state.mode === "chain" && state.status.payment ? '<details class="asset-details"><summary>Test payment asset</summary><code>' +
      escape(state.status.payment) + '</code><p>Policy ID followed by the hex asset name · ' + escape(state.status.decimals) + ' decimals</p></details>' : "");
}
async function refresh(show = false) {
  const next = await request("/api/status");
  state.status = next;
  if (state.mode === "chain" && next.ready) {
    state.catalog = { offers: [], listings: [] };
    state.portfolio = null;
    const outcomes = await Promise.allSettled([
      request("/api/catalog"),
      state.api ? snapshot(state.api).then((wallet) => request("/api/portfolio", wallet)) : Promise.resolve(null),
    ]);
    if (outcomes[0].status === "fulfilled") state.catalog = outcomes[0].value;
    if (outcomes[1].status === "fulfilled") state.portfolio = outcomes[1].value;
    const failure = outcomes.find((outcome) => outcome.status === "rejected");
    if (failure) result(failure.reason.message, true);
    else if (show) result("Confirmed chain data refreshed.");
  } else if (show) {
    if (state.mode === "chain") result("Chain mode needs " + [...next.missing, ...(!next.blueprint ? ["the CIP-57 blueprint"] : [])].join(", ") + ".", true);
    else result("Demo examples use illustrative amounts and create no transactions.");
  }
  render();
}

function open(heading, html) {
  title.textContent = heading;
  content.innerHTML = html;
  if (!dialog.open) dialog.showModal();
}
document.querySelector("#dialog-close").addEventListener("click", () => dialog.close());
async function snapshot(api) {
  try {
    if (await api.getNetworkId() !== 0) throw new Error("testnet");
    const [address, utxos] = await Promise.all([api.getChangeAddress(), api.getUtxos()]);
    return { address, utxos: utxos || [] };
  } catch { throw new Error("Select a Preprod-compatible test wallet and approve access to its inputs."); }
}
function wallets() {
  const available = Object.entries(window.cardano || {}).filter(([, value]) => typeof value?.enable === "function");
  open(state.api ? "Wallet connection" : "Connect a test wallet",
    "<p>Select a CIP-30 wallet configured for " + escape(state.status.network) + ".</p>" +
    (available.length ? '<div class="wallet-list">' + available.map(([key, api]) => action("connect", key, api.name || key)).join("") + "</div>" :
      "<p>No CIP-30 wallet extension was found. Open this page in a browser with a supported Cardano wallet.</p>") +
    (state.api ? '<div class="dialog-actions">' + action("disconnect", "", "Disconnect") + "</div>" : ""));
}

const field = (name, text, value = "", type = "text", wide = false) => '<label' + (wide ? ' class="wide"' : "") + ">" +
  escape(text) + '<input name="' + name + '" type="' + type + '" value="' + escape(value) + '" required></label>';
function localDate(minutes) {
  const dt = new Date(Date.now() + minutes * 60000);
  return new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function preview(actionName, target) {
  const offer = [...demoOffers, ...demoTrading, demoSettled].find((item) => item.ref === target);
  const lot = demoLots.find((item) => item.ref === target);
  if (actionName === "previewLot" && lot) {
    const related = demoTrading.find((item) => item.marker === lot.marker);
    return open("Illustrative listing", "<p>" + escape(offerName(related)) + " · Demo data</p>" +
      terms([["Lot price", stable(lot.price)], ["Shares", count(lot.quantity)], ["ADA deposit", ada(lot.deposit)]]) +
      "<p>Fill availability follows the pre-tournament and scheduled break windows. Use chain mode to trade a confirmed lot.</p>");
  }
  if (!offer) return;
  open(offerName(offer), "<p>Illustrative offer · No ledger activity</p>" +
    terms([["Buy-in", stable(offer.terms.buyIn)], ["Markup", markup(offer.terms.markupBps)], ["Action offered", bps(offer.terms.offered)]]) +
    terms([["Principal / share", stable(offer.unitPrice)], ["Primary fee / share", stable(offer.unitFee)],
      ["Funded principal", stable(integer(offer.outstanding) * integer(offer.unitPrice))]]) +
    "<p>One share represents 0.01% of the original gross prize. Protocol amounts use test stablecoin base units, and ADA requirements are shown separately.</p>");
}

function transactionForm(name, target) {
  if (!isReady()) {
    open("Testnet transaction setup", "<p>Connect a CIP-30 test wallet and switch to On-chain to prepare a transaction.</p>" +
      (state.status.ready ? "" : "<p>Server configuration required: " + escape(state.status.missing.join(", ") || "CIP-57 blueprint") + ".</p>") +
      '<div class="dialog-actions">' + action("wallet", "", "Wallet options") + action("mode", "chain", "Switch to On-chain", true) + "</div>");
    return;
  }
  const lot = state.catalog.listings.find((item) => item.ref === target);
  const offer = state.catalog.offers.find((item) => item.ref === target || (lot && item.marker === lot.marker));
  let inputs = "";
  let details = offer ? "<p>" + escape(offerName(offer)) + "</p>" : "<p>Use test assets and a simulated tournament.</p>";
  if (name === "publish") {
    inputs = field("buyIn", "Buy-in · USD equivalent", "1650.00") + field("markup", "Markup multiplier", "1.15") +
      field("quantity", "Shares offered · 100 = 1%", "3000", "number", true) +
      field("fundingClose", "Funding close · local time", localDate(15), "datetime-local") +
      field("tournamentStart", "Tournament start", localDate(30), "datetime-local") +
      field("breakStart", "Scheduled break starts", localDate(60), "datetime-local") +
      field("breakEnd", "Scheduled break ends", localDate(75), "datetime-local") +
      field("certification", "Earliest certification", localDate(120), "datetime-local", true);
  }
  if (["fund", "list", "refund", "claim", "transfer"].includes(name)) {
    inputs += field("quantity", "Share quantity · 100 = 1%", ["refund", "claim"].includes(name) ? owned(offer).toString() : "100", "number");
  }
  if (name === "list") inputs += field("price", "Total lot price · USD equivalent", "175.00");
  if (name === "certify") inputs += field("prize", "Gross simulated prize · USD equivalent", "0.00");
  if (name === "transfer") inputs += field("recipient", "Recipient testnet address", "", "text", true);
  if (name === "fund") details += "<p>" + stable(offer.unitPrice) + " principal plus " + stable(offer.unitFee) + " primary fee per share.</p>";
  if (name === "fill") details += "<p>Buy the entire lot for " + stable(lot.price) + " plus the " + bps(state.status.secondaryBps) + " secondary fee.</p>";
  if (name === "certify") details += "<p>Operator action. A zero prize lets holders retire shares with zero payout.</p>";
  open(labels[name], details + '<form><div class="fields">' + inputs + '</div><p class="form-error" role="alert" hidden></p><div class="dialog-actions">' +
    '<button type="submit" class="primary">Prepare transaction</button></div></form>');
  content.querySelector("form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button");
    const errorLine = form.querySelector(".form-error");
    button.disabled = true;
    errorLine.hidden = true;
    const params = Object.fromEntries(new FormData(form));
    const wallet = state.api;
    try {
      const schedule = name === "publish" ? Object.fromEntries(
        ["fundingClose", "tournamentStart", "breakStart", "breakEnd", "certification"].map((key) => [key, new Date(params[key]).toISOString()])
      ) : undefined;
      const draft = await request("/api/draft", {
        ...params, schedule, action: name, wallet: await snapshot(wallet), offer: offer?.ref, listing: lot?.ref,
      });
      if (dialog.open && form.isConnected) confirmDraft(name, draft, wallet);
    } catch (error) {
      errorLine.textContent = error.message;
      errorLine.hidden = false;
      button.disabled = false;
    }
  });
}
const outputLabels = {
  offer: "State output", listing: "Listing escrow", FundedShares: "Share delivery", Principal: "Principal to player",
  PrimaryFee: "Primary protocol fee", PlayerPrize: "Player prize", BoughtShares: "Share delivery",
  SalePrice: "Payment to seller", SecondaryFee: "Secondary protocol fee", StateDeposit: "State deposit return",
  ListingDeposit: "Listing deposit return", ClaimPayment: "Prize claim", RefundPayment: "Refund",
  WithdrawnShares: "Returned shares", ShareChange: "Share change", shareTransfer: "Share transfer",
};
function confirmDraft(name, draft, wallet) {
  const line = (label, value) => "<span>" + escape(label) + "</span><span>" + escape(value) + "</span>";
  const outputs = draft.outputs.map((item) => line(outputLabels[item.label] || "Protocol output",
    [integer(item.stable) ? stable(item.stable) + " test stablecoin" : "", integer(item.ada) ? ada(item.ada) : ""].filter(Boolean).join(" · ") || "Shares")).join("");
  open("Review " + labels[name].toLowerCase(), "<p>Review the amounts before approving this " + escape(state.status.network) + " transaction in your wallet.</p>" +
    '<div class="breakdown">' + line("Network fee", ada(draft.fee)) + line("Collateral at risk if script fails", ada(draft.collateral)) +
    outputs + '</div><p class="form-error" role="alert" hidden></p><div class="dialog-actions"><button type="button" class="primary" id="sign">Sign and submit</button></div>');
  const button = content.querySelector("#sign");
  const errorLine = content.querySelector(".form-error");
  button.addEventListener("click", async () => {
    button.disabled = true;
    errorLine.hidden = true;
    try {
      if (await wallet.getNetworkId() !== 0 || wallet !== state.api) throw new Error("wallet");
      const witness = await wallet.signTx(draft.tx, true);
      const resultData = await request("/api/submit", { id: draft.id, witness });
      dialog.close();
      track(resultData);
    } catch (error) {
      errorLine.textContent = error instanceof Error && /^(This draft|The wallet did|The local demo)/.test(error.message)
        ? error.message : "Wallet signature was declined, unavailable, or could not be verified.";
      errorLine.hidden = false;
      button.disabled = false;
    }
  });
}
async function track({ hash, status }) {
  const text = () => status === "unknown" ? "Submission status unknown. Checking " + trim(hash, 12) + "…" :
    "Submitted " + trim(hash, 12) + " · Awaiting confirmation";
  result(text());
  for (let i = 0; i < 30; i++) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    try {
      const tx = await request("/api/tx/" + hash);
      if (tx.status === "confirmed") {
        await refresh().catch(() => {});
        result("Confirmed " + trim(hash, 12));
        return;
      }
      if (tx.status === "failed") {
        result("The ledger reported a failed script transaction " + trim(hash, 12) + ".", true);
        return;
      }
    } catch { /* Pending state remains visible during indexer outages. */ }
  }
  result("Still awaiting confirmation for " + trim(hash, 12) + ". Check this hash in a testnet explorer before retrying.");
}

document.addEventListener("click", async (event) => {
  const button = event.target.closest?.("[data-action]");
  if (!button) return;
  const { action: name, ref: target } = button.dataset;
  try {
    switch (name) {
      case "mode":
        if (dialog.open) dialog.close();
        state.mode = target;
        result("");
        await refresh(true);
        break;
      case "refresh": await refresh(true); break;
      case "wallet": wallets(); break;
      case "preview":
      case "previewLot": preview(name, target); break;
      case "disconnect":
        state.api = null;
        state.portfolio = null;
        state.name = "";
        dialog.close();
        render();
        break;
      case "connect": {
        const source = window.cardano[target];
        let api;
        try { api = await source.enable(); } catch { throw new Error("Wallet connection was declined or unavailable."); }
        await snapshot(api);
        state.api = api;
        state.name = source.name || target;
        dialog.close();
        if (state.status.ready) state.mode = "chain";
        await refresh();
        if (!state.status.ready) result("Wallet connected. Testnet transactions need server configuration.");
        break;
      }
      default: transactionForm(name, target);
    }
  } catch (error) { result(error.message || "The action could not be completed.", true); }
});
walletButton.addEventListener("click", wallets);
window.addEventListener("hashchange", render);
render();
request("/api/status").then(async (status) => {
  state.status = status;
  if (status.ready) {
    state.mode = "chain";
    await refresh();
  }
  render();
}).catch((error) => result(error.message, true));
