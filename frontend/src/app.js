const view = document.querySelector("#view");
const notice = document.querySelector("#notice");
const dialog = document.querySelector("#dialog");
const title = document.querySelector("#dialog-title");
const content = document.querySelector("#dialog-content");
const walletButton = document.querySelector("#wallet");
document.querySelector(".skip")?.addEventListener("click", (event) => {
  event.preventDefault();
  const main = document.querySelector("#main");
  main.focus();
  main.scrollIntoView({ block: "start" });
});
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

function result(text, error = false, tone = "") {
  notice.textContent = text;
  notice.classList.toggle("error", error);
  notice.classList.toggle("pending", tone === "pending");
  notice.classList.toggle("confirmed", tone === "confirmed");
  notice.hidden = !text;
}
async function request(path, body) {
  let response;
  try {
    response = await fetch(path, body === undefined ? undefined : {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
  } catch (error) { throw new Error("The local demo server is unavailable.", { cause: error }); }
  let data;
  try { data = await response.json(); } catch (error) { throw new Error("The local demo server returned an unexpected response.", { cause: error }); }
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
const fundPortraits = {
  austin: { name: "Alex Morgan", image: "player-01.webp" },
  vegas: { name: "Maya Chen", image: "player-02.webp" },
  barcelona: { name: "Daniel Cross", image: "player-03.webp" },
};
const fundRisk = "Tournament returns are not guaranteed. This demonstration uses test assets only.";
const fundRemaining = (offer) => integer(offer.terms.offered) - integer(offer.outstanding);
const fundIsOpen = (offer) => offer.phase.kind === "Funding" && Date.now() < Number(offer.terms.schedule.fundingClose) && fundRemaining(offer) > 0n;
const fundingToken = () => state.mode === "demo" ? "Mock USDCx" : "Test stablecoin";

function renderActionCard(offer) {
  const t = offer.terms;
  const remaining = fundRemaining(offer);
  const funded = integer(offer.outstanding);
  const offered = integer(t.offered);
  const full = remaining === 0n;
  const now = Date.now();
  const beforeClose = now < Number(t.schedule.fundingClose);
  const canActivate = full && !beforeClose && now < Number(t.schedule.tournamentStart);
  const demo = state.mode === "demo";
  const portrait = demo ? fundPortraits[offer.ref] : undefined;
  const media = portrait
    ? '<img src="/assets/editorial/' + portrait.image + '" alt="" width="800" height="600">'
    : '<span class="action-placeholder" aria-hidden="true"></span>';
  const identity = portrait ? portrait.name : "Simulated tournament";
  const offerId = demo ? "Illustrative offer" : "Offer " + trim(offer.marker, 12);
  return '<article class="card action-card"><div class="action-media">' + media +
    '</div><div class="card-body"><div class="action-card-meta"><p class="action-identity">' + escape(identity) + "</p>" +
    chip(full ? "Fully funded" : beforeClose ? "Funding open" : "Funding closed", beforeClose ? "" : "neutral") +
    "</div><h3>" + escape(offerName(offer)) + "</h3><p>" +
    escape((portrait ? "Fictional demo player · " : "") + (offer.venue || offerId)) + "</p>" +
    terms([["Buy-in", stable(t.buyIn)], ["Markup", markup(t.markupBps)], ["Action offered", bps(t.offered)]]) +
    '<div class="progress-line"><span>Offer funded</span><strong>' + (funded * 100n / offered) +
    '%</strong></div><progress aria-label="Offer funded" max="' + offered + '" value="' + funded + '"></progress>' +
    '<div class="action-progress"><span>' + count(funded) + " of " + count(offered) + ' shares</span><strong>' +
    (beforeClose ? bps(remaining) + " action available" : bps(remaining) + " action unfunded") + "</strong></div>" +
    '<p class="action-market-price"><strong>' + stable(integer(offer.unitPrice) * 100n) + '</strong> principal / 1% · ' + fundingToken() + "</p>" +
    '</div><div class="card-foot"><span>Closes ' + escape(date(t.schedule.fundingClose)) + '</span><div class="actions">' +
    action("fundDetails", offer.ref, "View action", true) +
    (!demo && canActivate ? action("activate", offer.ref, "Activate", false, isReady()) : "") +
    (!demo && (isActor(t.player) || (isReady() && now >= Number(t.schedule.tournamentStart))) ? action("cancel", offer.ref, "Cancel") : "") +
    "</div></div></article>";
}

function renderFund() {
  const list = state.mode === "demo" ? demoOffers : state.catalog.offers.filter((offer) => offer.phase.kind === "Funding");
  const goal = list.reduce((sum, item) => sum + integer(item.unitPrice) * integer(item.terms.offered), 0n);
  const backers = list.reduce((sum, item) => sum + integer(item.unitPrice) * integer(item.outstanding), 0n);
  return '<div class="fund-page"><section class="fund-hero" aria-labelledby="fund-heading"><div class="fund-hero-copy">' +
    '<p class="fund-kicker">01 — Primary Market</p><h1 id="fund-heading">A new market.<br>A new kind of position.</h1>' +
    '<p class="fund-intro">Discover tournament action. Fund competitive players. Own tokenized economic rights.</p>' +
    '<p class="fund-tagline">The on-chain market for poker action.</p></div>' +
    '<div class="fund-hero-art"><img src="/assets/editorial/fund-hero.webp" alt="" width="1680" height="720" fetchpriority="high"></div></section>' +
    stats([["Funding offers", count(list.length), state.mode === "demo" ? "Illustrative tournaments" : "Confirmed offers"],
      ["Capital committed", stable(backers), "Funding principal"], ["Funding target", stable(goal), "Funding principal"],
      ["Primary fee", bps(state.mode === "demo" ? 100n : state.status.primaryBps), "Paid by the backer"]]) +
    '<section id="discover-action" aria-labelledby="discover-heading"><div class="section-head"><div>' +
    '<h2 id="discover-heading">Discover action</h2><p>' + escape(originLabel()) + "</p></div>" +
    '<div class="fund-controls">' + controls() + action("publish", "", "Create offer", true) + "</div></div>" +
    (cards(list, renderActionCard) || empty("No funding offers", state.status.ready ? "Publish a simulated offer with a connected test wallet." : "Configure the testnet provider and deployment to view confirmed offers.")) +
    '<p class="note">' + fundRisk + "</p></section></div>";
}

function fundOfferDetails(offer) {
  const t = offer.terms;
  const portrait = state.mode === "demo" ? fundPortraits[offer.ref] : undefined;
  return '<div class="fund-detail"><p class="fund-kicker">' +
    (portrait ? escape(portrait.name) + " · Fictional demo player" : "Confirmed offer") + "</p>" +
    terms([["Buy-in", stable(t.buyIn) + " · " + fundingToken()], ["Markup", markup(t.markupBps)],
      ["Action offered", bps(t.offered)], [fundIsOpen(offer) ? "Action available" : "Action unfunded", bps(fundRemaining(offer))],
      ["Principal / 1%", stable(integer(offer.unitPrice) * 100n)], ["Primary fee / share", stable(offer.unitFee)],
      ["Principal funded", stable(integer(offer.outstanding) * integer(offer.unitPrice))]]) +
    "<p>Funding closes " + escape(date(t.schedule.fundingClose)) + " · Tournament starts " + escape(date(t.schedule.tournamentStart)) +
    "</p>" + (state.mode === "chain" ? '<details><summary>Offer asset ID</summary><code>' + escape(offer.marker) + "</code></details>" : "") +
    "</div>";
}

function viewFundOffer(target) {
  const offers = state.mode === "demo" ? demoOffers : state.catalog.offers;
  const offer = offers.find((item) => item.ref === target);
  if (!offer) return;
  if (isReady() && fundIsOpen(offer)) return transactionForm("fund", target);
  const message = state.mode === "demo" ? "Illustrative offer · No ledger activity." :
    fundIsOpen(offer) ? "Connect a test wallet to fund this offer." : "This offer is no longer accepting funding.";
  open(offerName(offer), fundOfferDetails(offer) + "<p>" + message + "</p><p>" + fundRisk + "</p>" +
    (state.mode === "chain" && fundIsOpen(offer) ? '<div class="dialog-actions">' + action("fund", offer.ref, "Funding setup", true) + "</div>" : ""), true);
}

function fundingSummary(offer, quantity) {
  const principal = integer(offer.unitPrice) * quantity;
  const commission = integer(offer.unitFee) * quantity;
  return terms([["Prize rights", bps(quantity)], ["Funding principal", stable(principal)], ["Primary fee", stable(commission)],
    ["Total before network fees", stable(principal + commission) + " · " + fundingToken()]]);
}

const lotEligible = (offer) => offer?.phase.kind === "Active" && tradeOpen(offer.terms.schedule);
const tradeTitle = (offer) => offer ? offerName(offer) : "Original offer unavailable";

function exchangeDiagram() {
  return '<div class="trade-exchange"><div class="trade-exchange-party">Seller</div>' +
    '<div class="trade-exchange-path"><span>Position <b aria-hidden="true">⟶</b></span>' +
    '<span><b aria-hidden="true">⟵</b> Stablecoin payment</span></div>' +
    '<div class="trade-exchange-party">Buyer</div></div><p class="trade-atomic">One atomic transaction</p>';
}

function tradeExecution(lot, offer, demo) {
  if (!lot) return empty("Select a listing", "Execution details appear here when a lot is available.");
  const quantity = integer(lot.quantity);
  const price = integer(lot.price);
  const original = offer ? quantity * integer(offer.unitPrice) : null;
  const difference = original === null ? null : price - original;
  const schedule = offer?.terms.schedule;
  const canBuy = isReady() && lotEligible(offer);
  const canWithdraw = isActor(lot.seller);
  return '<h3>' + escape(tradeTitle(offer)) + '</h3><p class="trade-window">' +
    chip(lotStatus(offer), lotEligible(offer) ? "" : "neutral") + " " +
    escape(offer ? "Offer state · " + offer.phase.kind : "Offer state unavailable") + '</p>' +
    terms([["Complete lot", count(quantity) + " shares"], ["Gross prize rights", bps(quantity)],
      ["Seller’s ask", stable(price) + " · " + fundingToken()],
      ["Secondary fee", bps(state.status.secondaryBps) + " · exact amount in review"],
      ...(quantity > 0n && price * 100n % quantity === 0n ? [["Ask per 1% action", stable(price * 100n / quantity)]] : [])]) +
    (offer ? '<details class="trade-terms"><summary>Original terms &amp; schedule</summary>' +
      terms([["Buy-in", stable(offer.terms.buyIn)], ["Markup", markup(offer.terms.markupBps)],
        ["Originally offered", bps(offer.terms.offered)], ["Original funding principal", stable(original)],
        [difference === 0n ? "Ask at original principal" : difference > 0n ? "Ask premium to original principal" : "Ask discount to original principal",
          stable(difference < 0n ? -difference : difference)],
        ["Pre-tournament window", date(schedule.fundingClose) + " → " + date(schedule.tournamentStart)],
        ["Scheduled break", date(schedule.breakStart) + " → " + date(schedule.breakEnd)]]) +
      "<p>Original terms carry forward. The funding principal does not establish the seller’s acquisition cost.</p></details>" : "") +
    '<div class="trade-ada">' + terms([["ADA in listing escrow", ada(lot.deposit)]]) +
    '<p>Network fee, collateral and output ADA appear in transaction review.</p></div>' +
    '<div class="trade-actions">' + (demo ? action("previewLot", lot.ref, "View listing") :
      action("fill", lot.ref, "Review purchase", true, canBuy) +
      (canWithdraw ? action("withdraw", lot.ref, "Withdraw listing") : "")) + '</div>' +
    '<p class="trade-risk">' + (demo ? "Illustrative listing. Switch to On-chain to trade confirmed lots. " :
      !isReady() ? "Connect a test wallet and configure the network to trade. " :
      !canBuy ? "Purchases require an active offer and an open trading window. " : "") +
    'Purchasing a position does not guarantee a tournament return. Test assets only.</p>';
}

function renderTrade() {
  const demo = state.mode === "demo";
  const lots = demo ? demoLots : state.catalog.listings;
  const offers = demo ? demoTrading : state.catalog.offers;
  const rows = lots.map((lot) => ({ lot, offer: offers.find((item) => item.marker === lot.marker) }));
  const tradable = rows.filter(({ offer }) => lotEligible(offer));
  const visible = rows.filter(({ offer }) => state.tradeFilter === "Pre-tournament" || state.tradeFilter === "Scheduled break"
    ? lotStatus(offer) === state.tradeFilter : true);
  const selected = visible.find(({ lot }) => lot.ref === state.tradeSelection) || visible[0];
  const confirmation = !demo && state.tradeConfirmation;
  const positionCard = '<div class="trade-hero-position"><span>Position</span><strong>2.00%</strong></div>';
  return '<div class="trade-view"><section class="trade-hero"><div><div class="eyebrow">Secondary market</div>' +
    '<h1>The market for action.</h1><p>Trade existing tournament positions. Transfer ownership on-chain.</p></div>' +
    '<div class="trade-hero-art" aria-hidden="true">' + positionCard +
    '<span class="trade-hero-arrows">⟶<br>⟵</span>' + positionCard + '</div></section>' +
    stats([["Tradable listings", count(tradable.length), count(lots.length) + " total listings"],
      ["Listed ask total", stable(tradable.reduce((sum, { lot }) => sum + integer(lot.price), 0n)), fundingToken() + " · tradable listings"],
      ["Market type", "Fixed price", "Atomic exchange"], ["Secondary fee", bps(state.status.secondaryBps), "Added to the seller’s ask"]]) +
    (confirmation ? '<section class="trade-confirmation" aria-labelledby="trade-confirmation-title">' +
      '<h2 id="trade-confirmation-title">Purchase transaction confirmed</h2><p>The provider reported confirmation of this atomic purchase transaction.</p>' +
      '<details><summary>View transaction hash</summary><code>' + escape(confirmation) +
      '</code></details><a class="outline" href="#portfolio">View portfolio</a></section>' : "") +
    head("Market listings", originLabel()) +
    (!demo && !state.status.ready ? '<p class="trade-market-note">Preprod configuration is required to load listings.</p>' : "") +
    '<div class="trade-layout"><section class="trade-market" aria-label="Fixed-price market">' +
    '<div class="trade-toolbar"><div class="trade-filters segment" aria-label="Trading window filters">' +
    [["all", "All listings"], ["Pre-tournament", "Pre-tournament"], ["Scheduled break", "Scheduled break"]].map(([id, label]) =>
      '<button type="button" data-action="tradeFilter" data-ref="' + id + '" aria-pressed="' +
      String((state.tradeFilter || "all") === id) + '">' + label + '</button>').join("") +
    '</div>' + (!demo ? '<a class="outline" href="#portfolio">List position</a>' : "") + '</div>' +
    (visible.length ? '<div class="trade-scroll" tabindex="0" role="region" aria-label="Market listings table"><table>' +
      '<thead><tr><th scope="col">Tournament / Listing</th><th scope="col" class="trade-number">Action</th>' +
      '<th scope="col" class="trade-number">Seller’s ask</th><th scope="col">Trading window</th></tr></thead><tbody>' +
      visible.map(({ lot, offer }) => {
        const active = lot === selected?.lot;
        const portrait = demo && offer ? fundPortraits[offer.ref] : null;
        return '<tr' + (active ? ' class="trade-selected"' : "") + '><th scope="row"><button type="button" class="trade-lot" ' +
          'data-action="tradeSelect" data-ref="' + escape(lot.ref) + '" aria-controls="trade-execution" aria-pressed="' + active + '">' +
          (portrait ? '<img src="/assets/editorial/' + portrait.image + '" alt="" width="32" height="32">' : "") +
          '<span><strong>' + escape(portrait?.name || tradeTitle(offer)) + '</strong>' +
          (portrait ? '<small>' + escape(tradeTitle(offer)) + '</small>' : "") +
          '<small class="trade-ref" title="' + escape(lot.ref) + '">' + escape(trim(lot.ref)) + '</small></span></button></th>' +
          '<td class="trade-number">' + bps(lot.quantity) + '<small>' + count(lot.quantity) + ' shares</small></td>' +
          '<td class="trade-number">' + stable(lot.price) + '</td><td>' +
          chip(lotStatus(offer), lotEligible(offer) ? "" : "neutral") + '</td></tr>';
      }).join("") + '</tbody></table></div>' :
      empty("No fixed-price listings", lots.length ? "Select All listings to see other trading states and available withdrawals." :
        "Listings appear here after confirmation. Eligible holders can list shares from Portfolio.")) +
    '<p class="trade-market-note">Marketplace fills follow the two trading windows. Direct native-token transfers can occur outside those windows and carry the same economic rights.</p></section>' +
    '<aside class="trade-execution" id="trade-execution" aria-label="Execution panel"><h2>Execution</h2>' +
    tradeExecution(selected?.lot, selected?.offer, demo) + '</aside></div></div>';
}
function portfolioCertificate({ offer, lot, quantity }, demo) {
  const heading = offer ? offerName(offer) : "Fixed-price lot";
  const ref = demo ? null : lot?.ref || offer?.share;
  return '<section class="position-certificate" aria-label="Position Certificate">' +
    '<div class="position-certificate-brand"><img src="/assets/brand/riverseat-logo-horizontal.svg" alt="RIVERSEAT" width="135" height="36">' +
    chip(demo ? "Illustrative test asset" : "Test asset", "neutral") + '</div>' +
    '<div class="position-certificate-body"><div class="eyebrow">Position Certificate</div>' +
    '<strong class="position-rights">' + bps(quantity) + '</strong><span>Gross prize rights</span>' +
    '<h3>' + escape(heading) + '</h3><p>' + count(quantity) + ' shares · ' +
    escape(demo ? "Illustrative holding" : lot ? "Marketplace script custody" : "Confirmed wallet balance") + '</p></div>' +
    '<div class="position-certificate-network"><span>' + escape(state.status.network) + ' · Cardano</span>' +
    (ref ? '<code title="' + escape(ref) + '">' + (lot ? "Escrow " : "Share asset ") + escape(trim(ref, 8)) + '</code>' : "") +
    '</div></section>';
}

function portfolioDetails(position, demo) {
  const { offer, lot, quantity } = position;
  const phase = offer?.phase.kind;
  const canList = phase === "Active" && tradeOpen(offer.terms.schedule);
  const entitlement = phase === "Certified" ? ["Calculated payout", stable(integer(offer.phase.unitPrize) * quantity)] :
    phase === "Cancelled" ? ["Calculated refund", stable((integer(offer.unitPrice) + integer(offer.unitFee)) * quantity)] : null;
  const facts = [
    ...(offer ? [["Offer state", phase], ["Scheduled start", date(offer.terms.schedule.tournamentStart)],
      ["Buy-in", stable(offer.terms.buyIn)], ["Markup", markup(offer.terms.markupBps)],
      ["Original funding principal", stable(integer(offer.unitPrice) * quantity)]] : [["Offer state", "Unavailable"]]),
    ...(lot ? [["Seller’s ask", stable(lot.price)], ["ADA in listing escrow", ada(lot.deposit)]] : []),
    ...(entitlement ? [entitlement] : []),
  ];
  const operations = demo ? action("preview", offer.ref, "View illustrative offer") :
    lot ? action("withdraw", lot.ref, "Withdraw listing", false, isReady()) :
      action("list", offer.ref, "List for sale", true, isReady() && canList) +
      action("transfer", offer.ref, "Transfer") +
      (phase === "Cancelled" ? action("refund", offer.ref, "Refund", true) :
        phase === "Certified" ? action("claim", offer.ref, integer(offer.phase.unitPrize) === 0n ? "Retire shares" : "Claim payout", true) : "");
  const evidence = demo ? [] : [
    ...(offer?.share ? [["Share asset ID", offer.share]] : []),
    ...(offer ? [["Offer state UTxO", offer.ref]] : []),
    ...(lot ? [["Listing escrow UTxO", lot.ref]] : []),
  ];
  return portfolioCertificate(position, demo) +
    '<div class="portfolio-details-body"><h3>Position details</h3>' + terms(facts) +
    (entitlement ? '<p class="portfolio-note">' + (lot ? "Withdraw the lot to access wallet-held claim or refund actions. " : "") +
      'This amount is a calculated entitlement. Received payments are unavailable in Portfolio.</p>' : "") +
    '<p class="portfolio-note">Acquisition cost and source unavailable.</p>' +
    (evidence.length ? '<details class="portfolio-evidence"><summary>Asset and UTxO references</summary><dl>' +
      evidence.map(([label, value]) => '<div><dt>' + escape(label) + '</dt><dd><code>' + escape(value) + '</code></dd></div>').join("") +
      '</dl></details>' : "") +
    '<div class="actions portfolio-actions">' + operations + '</div>' +
    (!demo && !lot && !canList ? '<p class="portfolio-note">Listing requires an active offer and an open trading window.</p>' : "") +
    '<div class="portfolio-links"><a href="#trade">Go to Trade</a><a href="#settle">Go to Settle</a></div></div>';
}

function renderPortfolio() {
  const demo = state.mode === "demo";
  const wallet = state.portfolio;
  const holdings = demo ? [demoTrading[0], demoSettled].map((offer, index) => ({ offer, quantity: index === 0 ? 500n : 250n })) :
    state.catalog.offers.filter((offer) => owned(offer) > 0n).map((offer) => ({ offer, quantity: owned(offer) }));
  const escrow = !demo && wallet ? state.catalog.listings.filter((lot) => lot.seller === wallet.key).map((lot) => ({
    lot, offer: state.catalog.offers.find((offer) => offer.marker === lot.marker), quantity: integer(lot.quantity),
  })) : [];
  const positions = [...holdings, ...escrow].map((position) => ({
    ...position, key: position.lot ? "escrow:" + position.lot.ref : demo ? "demo:" + position.offer.ref : "wallet:" + position.offer.share,
  }));
  const selected = positions.find((position) => position.key === state.portfolioSelection) || positions[0];
  return '<div class="portfolio-view"><section class="portfolio-hero" aria-label="Portfolio overview"><div class="eyebrow">Asset management</div>' +
    '<h1>Your action. Your ownership.</h1><p>Manage your tournament positions and track your economic rights.</p></section>' +
    stats([[fundingToken(), demo ? "$1,240.50" : wallet ? stable(wallet.assets[state.status.payment]) : "—", "Wallet payment balance"],
      ["Wallet ADA", demo ? "42.80 ADA" : wallet ? ada(wallet.assets.lovelace) : "—", "Fees and output minimums"],
      ["ADA-only input", demo ? "10.00 ADA" : wallet ? ada(wallet.collateral) : "—", "Largest collateral candidate"],
      ["Wallet holdings", demo || wallet ? count(holdings.length) : "—", "Tournament share assets"],
      ["Escrow lots", demo || wallet ? count(escrow.length) : "—", "Lots held by the marketplace script"]]) +
    head("Your positions", originLabel()) +
    (positions.length ? '<div class="portfolio-layout"><div class="portfolio-table-wrap" tabindex="0" role="region" aria-label="Position holdings table"><table>' +
      '<thead><tr><th scope="col">Tournament</th><th scope="col" class="portfolio-number">Shares</th>' +
      '<th scope="col" class="portfolio-number">Prize rights</th><th scope="col">Custody / Offer state</th></tr></thead><tbody>' +
      positions.map((position) => {
        const { offer, lot, quantity, key } = position;
        const active = position === selected;
        const reference = demo ? "Illustrative holding" : lot ? trim(lot.ref, 12) : trim(offer.share, 12);
        return '<tr' + (active ? ' class="portfolio-selected"' : "") + '><th scope="row"><button type="button" class="portfolio-position" ' +
          'data-action="portfolioSelect" data-ref="' + escape(key) + '" aria-controls="portfolio-details" aria-pressed="' + active + '">' +
          '<strong>' + escape(offer ? offerName(offer) : "Fixed-price lot") + '</strong><small>' + escape(reference) +
          '</small></button></th><td class="portfolio-number">' + count(quantity) + '</td><td class="portfolio-number">' +
          bps(quantity) + '</td><td>' + chip(lot ? "Listing escrow" : demo ? "Demo holding" : "In wallet", lot ? "warn" : "") +
          '<small>' + escape(offer?.phase.kind || "Offer unavailable") + '</small></td></tr>';
      }).join("") + '</tbody></table></div>' +
      '<aside class="portfolio-details" id="portfolio-details" aria-label="Selected position">' + portfolioDetails(selected, demo) + '</aside></div>' :
      empty(wallet ? "No positions" : "Connect a test wallet", wallet ?
        "Confirmed wallet holdings and your listing escrows appear here." :
        "Connect a CIP-30 wallet on the configured test network to verify your balances.")) +
    '<p class="portfolio-note portfolio-footnote">One share represents 0.01% of the gross tournament prize.</p></div>';
}
const settlementActions = ["certify", "claim", "refund", "close"];

function settlementEntitlement(offer, quantity) {
  if (offer.phase.kind === "Certified") return integer(offer.phase.unitPrize) * quantity;
  if (offer.phase.kind === "Cancelled") return (integer(offer.unitPrice) + integer(offer.unitFee)) * quantity;
  return null;
}

function settlementStatus(offer, quantity) {
  if (offer.phase.kind === "Active") return "Awaiting result";
  if (offer.phase.kind === "Certified") {
    if (quantity === 0n) return "Result certified";
    return integer(offer.phase.unitPrize) === 0n ? "Shares ready to retire" : "Payout claimable";
  }
  return quantity > 0n ? "Refund claimable" : "Offer cancelled";
}

function settlementBreakdown(offer, quantity) {
  const certified = offer.phase.kind === "Certified";
  const entitlement = settlementEntitlement(offer, quantity);
  return '<section class="settle-breakdown" aria-label="Settlement Breakdown"><h3>Settlement Breakdown</h3>' +
    terms([
      ["Gross simulated prize", certified ? stable(offer.phase.grossPrize) + " · " + fundingToken() : "—"],
      ["Certified payout per share", certified ? stable(offer.phase.unitPrize) : "—"],
      ["Shares held", count(quantity)],
      ["Gross prize rights", bps(quantity)],
      ...(quantity > 0n ? [["Original funding principal", stable(quantity * integer(offer.unitPrice))]] : []),
      ["Shares outstanding", count(offer.outstanding)],
    ]) +
    (quantity > 0n && entitlement !== null ? '<div class="settle-entitlement"><span>Calculated ' +
      (certified ? "payout" : "refund") + '</span><strong>' + stable(entitlement) + '</strong><small>' +
      (certified && entitlement === 0n ? "Retire shares with zero payout" : fundingToken()) + '</small></div>' : "") +
    '</section>';
}

function settlementExecution(offer, quantity, demo) {
  const phase = offer.phase.kind;
  const eligibleTime = Date.now() >= Number(offer.terms.schedule.certification);
  const certified = phase === "Certified";
  const canClaim = isReady() && quantity > 0n;
  const operations = demo ? action("preview", offer.ref, "View illustrative result") : phase === "Active"
    ? action("certify", offer.ref, "Certify result", true, isActor(state.status.operator) && eligibleTime)
    : certified ? action("claim", offer.ref, integer(offer.phase.unitPrize) === 0n ? "Retire shares" : "Review payout claim", true, canClaim)
    : integer(offer.outstanding) === 0n ? action("close", offer.ref, "Close offer", false, isReady())
    : action("refund", offer.ref, "Review refund", true, canClaim);
  return '<h2>Execution</h2><h3>' + escape(offerName(offer)) + '</h3>' +
    '<p class="settle-context">' + escape(settlementStatus(offer, quantity)) +
    (phase === "Active" ? ' · Certification from ' + escape(date(offer.terms.schedule.certification)) : "") + '</p>' +
    settlementBreakdown(offer, quantity) +
    '<div class="actions settle-actions">' + operations + '<a class="outline" href="#portfolio">View portfolio</a></div>' +
    '<p class="settle-context">' + (demo ? "Illustrative results and test assets." :
      !isReady() ? "Connect a test wallet on the configured network to prepare a transaction." :
      phase === "Active" ? "Certification and prize funding require the configured simulated operator." :
      "Claims and refunds use shares held in the connected wallet.") + '</p>';
}

function settlementReceipt(receipt) {
  const { hash, offer, name, quantity, network, calculated, isZeroClaim } = receipt;
  const certifiedOffer = name === "certify"
    ? state.catalog.offers.find((item) => item.marker === offer.marker && item.ref.startsWith(hash + "#") && item.phase.kind === "Certified")
    : offer;
  const certified = certifiedOffer?.phase.kind === "Certified";
  const heading = { certify: "Result certification", claim: isZeroClaim ? "Share retirement" : "Payout claim",
    refund: "Refund", close: "Offer closure" }[name];
  return '<section class="settle-receipt" aria-labelledby="settle-receipt-title">' +
    '<div class="settle-receipt-brand"><img src="/assets/brand/riverseat-logo-horizontal.svg" alt="RIVERSEAT" width="135" height="36">' +
    chip("Test asset", "neutral") + '</div><h2 id="settle-receipt-title">Transaction confirmed</h2>' +
    '<p>' + escape(heading + " · " + offerName(offer)) + '</p>' +
    terms([["Network", network], ["Status", "Confirmed on-chain"],
      ...(certified ? [["Certified gross simulated prize", stable(certifiedOffer.phase.grossPrize) + " · " + fundingToken()]] : []),
      ...(quantity !== null ? [["Shares", count(quantity)], ["Gross prize rights", bps(quantity)]] : []),
      ...(calculated !== null ? [[name === "refund" ? "Calculated refund" : "Calculated payout", stable(calculated) + " · " + fundingToken()]] : [])]) +
    (calculated !== null ? '<p class="settle-context">The receipt confirms transaction status. Received payment amounts are unavailable.</p>' : "") +
    '<details><summary>View transaction hash</summary><code>' + escape(hash) + '</code></details>' +
    '<a class="outline" href="#portfolio">Return to portfolio</a></section>';
}

function renderSettle() {
  const demo = state.mode === "demo";
  const offers = demo ? [demoSettled, ...demoTrading] : state.catalog.offers.filter((offer) => offer.phase.kind !== "Funding");
  const rows = offers.map((offer) => ({
    offer, quantity: demo ? offer === demoSettled ? 250n : offer === demoTrading[0] ? 500n : 0n : owned(offer),
  }));
  const selected = rows.find(({ offer }) => offer.marker === state.settleSelection) || rows[0];
  const receipt = !demo && state.settleReceipt?.wallet === state.api && state.settleReceipt?.network === state.status.network ? state.settleReceipt : null;
  return '<div class="settle-view"><section class="settle-hero" aria-label="Tournament settlement">' +
    '<div><div class="eyebrow">On-chain settlement</div><h1>Every position. Every outcome.</h1>' +
    '<p>Resolve tournament positions and verify their economic settlement on-chain.</p></div>' +
    '<div class="settle-hero-art" aria-hidden="true"><span>✓</span></div></section>' +
    stats([["Pending results", count(rows.filter(({ offer }) => offer.phase.kind === "Active").length), "Active offers"],
      ["Certified results", count(rows.filter(({ offer }) => offer.phase.kind === "Certified").length), "Simulated operator results"],
      ["Positions ready for action", demo || state.portfolio ? count(rows.filter(({ offer, quantity }) =>
        quantity > 0n && ["Certified", "Cancelled"].includes(offer.phase.kind)).length) : "—",
      "Wallet claims, retirements and refunds"]]) +
    head("Settlement center", originLabel()) +
    (receipt ? settlementReceipt(receipt) : "") +
    (rows.length ? '<div class="settle-layout"><div class="settle-table" tabindex="0" role="region" aria-label="Settlement results table"><table>' +
      '<thead><tr><th scope="col">Tournament</th><th scope="col" class="settle-number">Prize rights</th>' +
      '<th scope="col" class="settle-number">Gross prize</th><th scope="col">Status</th></tr></thead><tbody>' +
      rows.map(({ offer, quantity }) => {
        const active = offer === selected.offer;
        return '<tr' + (active ? ' class="settle-selected"' : "") + '><th scope="row">' +
          '<button type="button" class="settle-row" data-action="settleSelect" data-ref="' + escape(offer.marker) +
          '" aria-controls="settle-execution" aria-pressed="' + active + '"><strong>' + escape(offerName(offer)) +
          '</strong><small>' + escape(demo ? "Illustrative tournament" : trim(offer.ref, 12)) + '</small></button></th>' +
          '<td class="settle-number">' + (demo || state.portfolio ? bps(quantity) : "—") + '</td>' +
          '<td class="settle-number">' + (offer.phase.kind === "Certified" ? stable(offer.phase.grossPrize) : "—") + '</td><td>' +
          chip(settlementStatus(offer, quantity), quantity > 0n && offer.phase.kind !== "Active" ? "" : "neutral") + '</td></tr>';
      }).join("") + '</tbody></table></div><aside class="settle-execution" id="settle-execution" aria-label="Settlement execution">' +
      settlementExecution(selected.offer, selected.quantity, demo) + '</aside></div>' :
      empty("No offers to settle", "Active, cancelled and certified offers appear after confirmation.")) +
    '<p class="settle-context settle-footnote">The simulated operator certifies the result and provides test prize funds. On-chain confirmation verifies transaction execution. The declared result comes from the operator.</p></div>';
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

function open(heading, html, fundingPanel = false) {
  dialog.classList?.toggle("fund-drawer", fundingPanel);
  title.textContent = heading;
  content.innerHTML = html;
  if (!dialog.open) dialog.showModal();
  title.focus?.({ preventScroll: true });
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
  const settlement = page() === "settle" && settlementActions.includes(name);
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
  if (name === "fund") {
    const remaining = fundRemaining(offer);
    const initial = remaining < 100n ? remaining : 100n;
    inputs = '<label>Shares · 1 share = 0.01%<input name="quantity" type="number" min="1" max="' + remaining +
      '" step="1" value="' + initial + '" required></label>';
    details = fundOfferDetails(offer) + "<p>" + fundRisk + "</p>";
  }
  if (["list", "refund", "claim", "transfer"].includes(name)) {
    inputs += field("quantity", "Share quantity · 100 = 1%", ["refund", "claim"].includes(name) ? owned(offer).toString() : "100", "number");
  }
  if (name === "list") inputs += field("price", "Total lot price · USD equivalent", "175.00");
  if (name === "certify") inputs += field("prize", "Gross simulated prize · USD equivalent", "0.00");
  if (name === "transfer") inputs += field("recipient", "Recipient testnet address", "", "text", true);
  if (name === "fill") details += "<p>Buy the entire lot for " + stable(lot.price) + " plus the " + bps(state.status.secondaryBps) + " secondary fee.</p>";
  if (name === "certify") details += "<p>Operator action. A zero prize lets holders retire shares with zero payout.</p>";
  open(name === "fund" ? offerName(offer) : labels[name], details + '<form><div class="fields">' + inputs + "</div>" +
    (name === "fund" ? '<div class="fund-summary" data-funding-summary></div><p>ADA network requirements appear after preparation.</p>' : "") +
    '<p class="form-error" role="alert" hidden></p><div class="dialog-actions"><button type="submit" class="primary">' +
    (name === "fund" ? "Review funding" : "Prepare transaction") + "</button></div></form>", name === "fund");
  if (name === "fund") {
    const quantityInput = content.querySelector('input[name="quantity"]');
    const summary = content.querySelector("[data-funding-summary]");
    const update = () => {
      const valid = quantityInput.validity.valid && /^\d+$/.test(quantityInput.value);
      summary.innerHTML = valid ? fundingSummary(offer, integer(quantityInput.value)) : "";
      content.querySelector('button[type="submit"]').disabled = !valid;
    };
    quantityInput.addEventListener("input", update);
    update();
  }
  content.querySelector("form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button");
    const errorLine = form.querySelector(".form-error");
    button.disabled = true;
    errorLine.hidden = true;
    const params = Object.fromEntries(new FormData(form));
    const fundingInput = name === "fund" ? form.elements.namedItem("quantity") : null;
    if (fundingInput) fundingInput.disabled = true;
    const wallet = state.api;
    try {
      const schedule = name === "publish" ? Object.fromEntries(
        ["fundingClose", "tournamentStart", "breakStart", "breakEnd", "certification"].map((key) => [key, new Date(params[key]).toISOString()])
      ) : undefined;
      const draft = await request("/api/draft", {
        ...params, schedule, action: name, wallet: await snapshot(wallet), offer: offer?.ref, listing: lot?.ref,
      });
      if (dialog.open && form.isConnected) {
        const receipt = settlement ? settlementDraftContext(name, offer, params, draft, wallet) : null;
        confirmDraft(name, draft, wallet, name === "fund" ? { offer, quantity: integer(params.quantity) } : null, receipt);
      }
    } catch (error) {
      if (fundingInput) fundingInput.disabled = false;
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
function settlementDraftContext(name, offer, params, draft, wallet) {
  const quantity = ["claim", "refund"].includes(name) ? integer(params.quantity) : null;
  const output = name === "claim" ? "ClaimPayment" : "RefundPayment";
  const payout = draft.outputs.find((item) => item.label === output);
  const isZeroClaim = name === "claim" && integer(offer.phase.unitPrize) === 0n;
  const calculated = quantity !== null && payout ? integer(payout.stable) : isZeroClaim ? 0n : null;
  return { name, offer, wallet, quantity, calculated, network: state.status.network, isZeroClaim };
}
function confirmDraft(name, draft, wallet, funding = null, settlement = null) {
  const line = (label, value) => "<span>" + escape(label) + "</span><span>" + escape(value) + "</span>";
  const outputs = draft.outputs.map((item) => line(outputLabels[item.label] || "Protocol output",
    [!funding && name !== "fill" && integer(item.stable) ? stable(item.stable) + " test stablecoin" : "", integer(item.ada) ? ada(item.ada) : ""].filter(Boolean).join(" · ") || (funding ? "—" : "Shares"))).join("");
  const purchase = name === "fill";
  const payment = (label) => integer(draft.outputs.find((item) => item.label === label)?.stable);
  open(funding ? "Review funding" : purchase ? "Review purchase" : "Review " + labels[name].toLowerCase(),
    "<p>Review the amounts before approving this " + escape(state.status.network) + " transaction in your wallet.</p>" +
    (funding ? '<h3>' + escape(offerName(funding.offer)) + '</h3><div class="fund-summary">' +
      fundingSummary(funding.offer, funding.quantity) + '</div><h3>ADA network requirements</h3><p>Output amounts include any ADA carried forward by the transaction.</p>' : "") +
    (purchase ? '<div class="trade-review">' + exchangeDiagram() + terms([
      ["Seller’s ask", stable(payment("SalePrice")) + " · " + fundingToken()],
      ["Secondary protocol fee", stable(payment("SecondaryFee")) + " · " + fundingToken()],
      ["Total before network fees", stable(payment("SalePrice") + payment("SecondaryFee")) + " · " + fundingToken()],
    ]) + '<h3>ADA network requirements</h3><p>Output amounts include any ADA carried forward by the transaction.</p></div>' : "") +
    (settlement && settlement.quantity !== null
      ? settlementBreakdown(settlement.offer, settlement.quantity) : "") +
    '<div class="breakdown">' + line("Network fee", ada(draft.fee)) + line("Collateral at risk if script fails", ada(draft.collateral)) +
    outputs + '</div><p class="form-error" role="alert" hidden></p><p class="sign-status" role="status"></p>' +
    '<div class="dialog-actions"><button type="button" class="primary" id="sign">Sign and submit</button></div>', Boolean(funding));
  const button = content.querySelector("#sign");
  const errorLine = content.querySelector(".form-error");
  const signStatus = content.querySelector(".sign-status");
  button.addEventListener("click", async () => {
    button.disabled = true;
    errorLine.hidden = true;
    signStatus.textContent = "Awaiting wallet signature…";
    let submitting = false;
    try {
      if (await wallet.getNetworkId() !== 0 || wallet !== state.api) throw new Error("wallet");
      const witness = await wallet.signTx(draft.tx, true);
      signStatus.textContent = "Submitting signed transaction…";
      submitting = true;
      const resultData = await request("/api/submit", { id: draft.id, witness });
      if (button.isConnected) dialog.close();
      track(resultData, name, settlement);
    } catch (error) {
      signStatus.textContent = "";
      const unknown = submitting && Boolean(error?.cause);
      const message = unknown
        ? "Submission status unknown. Refresh and reconcile the testnet state before preparing another transaction."
        : submitting ? error.message : "Wallet signature was declined, unavailable, or could not be verified.";
      errorLine.textContent = message;
      errorLine.hidden = false;
      if (!button.isConnected) result(message, !unknown, unknown ? "pending" : "");
      button.disabled = unknown;
    }
  });
}
async function track({ hash, status }, actionName, settlement = null) {
  const text = () => status === "unknown" ? "Submission status unknown. Checking " + trim(hash, 12) + "…" :
    "Transaction submitted · Pending confirmation · " + trim(hash, 12);
  result(text(), false, "pending");
  let included = false;
  for (let i = 0; i < 30; i++) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    try {
      const tx = await request("/api/tx/" + hash);
      if (tx.status === "confirmed") {
        if (actionName === "fill") state.tradeConfirmation = hash;
        if (settlement) state.settleReceipt = { ...settlement, hash };
        await refresh().catch(() => {
          if (state.mode === "chain" && ((actionName === "fill" && page() === "trade") ||
            (settlement && page() === "settle"))) render();
        });
        result("Transaction confirmed · " + hash, false, "confirmed");
        if (actionName === "fund" || (actionName === "fill" && state.mode === "chain")) {
          const portfolio = document.createElement("a");
          portfolio.href = "#portfolio";
          portfolio.className = "outline";
          portfolio.textContent = "View portfolio";
          notice.append(portfolio);
        }
        return;
      }
      if (tx.status === "included-unverified" && !included) {
        included = true;
        result("Included in a block · Execution unverified · " + trim(hash, 12), false, "pending");
      }
      if (tx.status === "failed") {
        result("The ledger reported a failed script transaction " + trim(hash, 12) + ".", true);
        return;
      }
    } catch { /* Pending state remains visible during indexer outages. */ }
  }
  result((included ? "Included in a block · Execution remains unverified" :
    status === "unknown" ? "Submission status remains unknown" : "Confirmation is still pending") +
    " · " + hash + ". Check the transaction on the configured test network before retrying.", false, "pending");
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
        if (target === "chain") result("Loading testnet data…");
        await refresh(true);
        break;
      case "refresh":
        if (state.mode === "chain") result("Refreshing testnet data…");
        await refresh(true);
        break;
      case "tradeFilter":
      case "tradeSelect":
      case "portfolioSelect":
      case "settleSelect": {
        const selection = { tradeFilter: "tradeFilter", tradeSelect: "tradeSelection", portfolioSelect: "portfolioSelection", settleSelect: "settleSelection" };
        state[selection[name]] = target;
        const controls = '[data-action="' + name + '"]';
        const index = [...view.querySelectorAll(controls)].indexOf(button);
        render();
        view.querySelectorAll(controls)[index]?.focus({ preventScroll: true });
        break;
      }
      case "wallet": wallets(); break;
      case "fundDetails": viewFundOffer(target); break;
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
