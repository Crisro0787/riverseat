import {
  collateral, guard, minCoin, mint, output, referenceInput, serializeData, spend, TxBuilder,
  type BuiltTx, type Data, type NetworkInput, type OutputPart, type Protocol, type Provider,
  type TxPart, type TxWallet, type Utxo, type UtxoInput, toUtxo,
} from "@meshsdk/core";
import {
  addressData, assetAction, decodeListing, decodeOffer, deploymentData, deriveScripts, hex,
  MAX_STATE_DATUM_BYTES, STATE_OUTPUT_WITH_OVERHEAD_BYTES, keyHash, listingAction, listingData, markerFor, offerData, paymentTag, refData, shareFor,
  stateAction, unit, type AssetId, type Blueprint, type Deployment, type Listing, type Offer, type OfferTerms,
  type OutRef, type PaymentRole, type Schedule,
} from "./abi.js";
import { BPS, fee, fundingUnit, listingValue, MAX_ASSET_QUANTITY, offerValue, primaryFee, principal, prizeUnit } from "./economics.js";
import { finiteWindow, tradeWindow } from "./windows.js";

export type PublishTerms = Pick<OfferTerms, "buyIn" | "markupBps" | "offered" | "schedule"> & {
  playerPayout?: string;
  deposit?: bigint;
};

export type ContractOptions = {
  provider: Provider;
  network: NetworkInput;
  wallet: TxWallet;
  deployment: Deployment;
  blueprint?: Blueprint | null;
  /** Use the target chain's current clock. Tests can inject an isolated clock. */
  now?: () => number;
};

function assert(check: unknown, message: string): asserts check {
  if (!check) throw new Error(message);
}

function sameRef(a: OutRef, b: OutRef): boolean {
  return a.txHash === b.txHash && a.outputIndex === b.outputIndex;
}

function amount(utxo: Utxo, asset: string): bigint {
  return BigInt(utxo.value[asset] ?? 0);
}

function exactValue(utxo: Utxo, value: Record<string, bigint>): boolean {
  return Object.keys(utxo.value).length === Object.keys(value).length &&
    Object.entries(value).every(([asset, quantity]) => amount(utxo, asset) === quantity);
}

function inlineDatum(utxo: Utxo): string {
  assert(utxo.datum?.type === "inline", "The UTxO must carry a RIVERSEAT inline datum.");
  return utxo.datum.data.content;
}

function inline(data: Data) {
  return { type: "inline", data } as const;
}

function stateOutput(address: string, offer: Offer) {
  return output({ address, value: offerValue(offer), datum: inline(offerData(offer)), label: "offer" });
}

function listingOutput(address: string, lot: Listing) {
  return output({ address, value: listingValue(lot), datum: inline(listingData(lot)), label: "listing" });
}

function tagged(source: OutRef, role: PaymentRole, address: string, asset: string, quantity: bigint): OutputPart[] {
  return quantity === 0n ? [] : [
    output({ address, value: { [asset]: quantity }, datum: inline(paymentTag(source, role)), label: role }),
  ];
}

function validateSchedule(s: Schedule) {
  assert(s.fundingClose >= 0n && s.fundingClose < s.tournamentStart &&
    s.tournamentStart < s.breakStart && s.breakStart < s.breakEnd &&
    s.breakEnd <= s.certification && s.certification <= BigInt(Number.MAX_SAFE_INTEGER), "Invalid offer schedule.");
}

export function publicTransactionError(stage: "wallet" | "provider" | "build" | "submit", error: unknown): Error {
  // Never include a provider response, URL, auth header, transaction bytes or error cause.
  const code = error && typeof error === "object" ? Reflect.get(error, "code") : undefined;
  switch (code) {
    case "UTXO_NOT_FOUND": return new Error("A transaction input is unavailable. Refresh the offer, listing and wallet UTxOs.");
    case "INSUFFICIENT_FUNDS": {
      const details = Reflect.get(error as object, "details") as { unit?: unknown } | undefined;
      return new Error(details?.unit === "lovelace"
        ? "Insufficient ADA for output top-ups, deposits or network fees."
        : "Insufficient wallet assets for this transaction.");
    }
    case "INSUFFICIENT_COLLATERAL": return new Error("Insufficient separate ADA collateral.");
    case "OUTPUT_BELOW_MIN_COIN": return new Error("An output is below the current minimum ADA requirement.");
    case "EVALUATION_FAILED": return new Error("Script evaluation failed. Refresh chain state and check the validity window and required signers.");
    default: return new Error({
      wallet: "Could not read or authorize the test wallet.",
      provider: "Could not read chain protocol parameters.",
      build: "Could not build or evaluate the transaction. Check chain state and wallet balances.",
      submit: "Transaction submission failed. Check whether it was accepted before retrying.",
    }[stage]);
  }
}

export class RiverseatContract {
  readonly scripts;
  private readonly builder: TxBuilder;
  private readonly payment: string;
  private readonly deployment: Deployment;
  private readonly stateDepositFloor: bigint;
  private readonly now: () => number;

  constructor(private readonly options: ContractOptions) {
    const deployment = options.deployment;
    this.deployment = { ...deployment, operator: hex(deployment.operator, 28), payment: {
      policy: hex(deployment.payment.policy, 28), name: hex(deployment.payment.name, 0, 32),
    } };
    this.payment = unit(this.deployment.payment);
    assert([deployment.primaryBps, deployment.secondaryBps].every((rate) => rate >= 0n && rate <= BPS), "Invalid deployment fee rate.");
    this.scripts = deriveScripts(options.network, this.deployment, options.blueprint);
    this.stateDepositFloor = STATE_OUTPUT_WITH_OVERHEAD_BYTES * deployment.coinsPerUtxoByte;
    assert(this.deployment.payment.policy !== this.scripts.policy, "Payment asset must have a separate policy.");
    this.builder = new TxBuilder({ network: options.network, provider: options.provider });
    this.now = options.now ?? Date.now;
  }

  readOffer(input: UtxoInput): Offer {
    const utxo = toUtxo(input);
    assert(utxo.address === this.scripts.stateAddress, "Wrong offer state address.");
    const offer = decodeOffer(inlineDatum(utxo));
    const t = offer.terms;
    shareFor(t.marker);
    assert(t.marker.policy === this.scripts.policy && t.version === 1n &&
      serializeData(deploymentData(t.deployment)) === serializeData(deploymentData(this.deployment)) &&
      exactValue(utxo, offerValue(offer)), "The offer marker, reserve or deployment is invalid.");
    this.validateStateDeposit(t);
    return offer;
  }

  readListing(input: UtxoInput): Listing {
    const utxo = toUtxo(input);
    assert(utxo.address === this.scripts.listingAddress, "Wrong listing address.");
    const listing = decodeListing(inlineDatum(utxo));
    assert(listing.marker.policy === this.scripts.policy && listing.quantity > 0n &&
      listing.deposit > 0n && keyHash(listing.sellerPayout) === listing.seller &&
      exactValue(utxo, listingValue(listing)), "The listing asset, deposit or seller is invalid.");
    return listing;
  }

  async publish(seed: UtxoInput, input: PublishTerms): Promise<BuiltTx> {
    const payer = await this.payer();
    const seedRef = toUtxo(seed);
    const payerKey = keyHash(payer.changeAddress);
    assert(keyHash(seedRef.address) === payerKey && payer.utxos.some((utxo) => sameRef(utxo, seedRef)), "The publishing wallet must own the seed UTxO.");
    const playerPayout = input.playerPayout ?? payer.changeAddress;
    assert(keyHash(playerPayout) === payerKey, "Player payout must use the seed owner's payment key.");
    validateSchedule(input.schedule);
    const marker = markerFor(this.scripts.policy, seedRef);
    const terms: OfferTerms = {
      version: 1n, marker, player: payerKey, playerPayout, deployment: this.deployment,
      buyIn: input.buyIn, markupBps: input.markupBps, offered: input.offered, schedule: input.schedule, deposit: 0n,
    };
    assert(terms.offered > 0n && terms.offered <= BPS && terms.buyIn > 0n && terms.markupBps > 0n &&
      terms.offered * fundingUnit(terms) <= MAX_ASSET_QUANTITY, "Invalid offer economic terms.");
    const params = await this.parameters();
    this.checkUtxoCalibration(params);
    terms.deposit = input.deposit ?? this.stateDepositFloor;
    this.validateStateDeposit(terms);
    assert(terms.deposit >= minimumStateDeposit(this.scripts.stateAddress, terms, params),
      "State deposit is below the current minimum for the offer lifecycle.");
    const offer: Offer = { terms, phase: { kind: "Funding" }, outstanding: 0n };
    return this.build([
      spend.pubKey({ utxo: seedRef }),
      guard.pubKey({ keyHash: payerKey }),
      this.mint(assetAction("Publish", refData(seedRef)), { [marker.name]: 1n }),
      finiteWindow(this.builder, this.now(), undefined, terms.schedule.fundingClose),
      stateOutput(this.scripts.stateAddress, offer),
    ], [seedRef]);
  }

  async fund(input: UtxoInput, quantity: bigint): Promise<BuiltTx> {
    const utxo = toUtxo(input);
    const offer = this.readOffer(utxo);
    const backer = (await this.payer()).changeAddress;
    const outstanding = offer.outstanding + quantity;
    assert(offer.phase.kind === "Funding" && quantity > 0n && outstanding <= offer.terms.offered, "The funding quantity or offer phase is invalid.");
    const share = shareFor(offer.terms.marker);
    return this.build([
      this.stateSpend(utxo, stateAction("Fund", quantity, addressData(backer))),
      guard.pubKey({ address: backer }),
      this.mint(assetAction("MintShares"), { [share.name]: quantity }),
      finiteWindow(this.builder, this.now(), undefined, offer.terms.schedule.fundingClose),
      stateOutput(this.scripts.stateAddress, { ...offer, outstanding }),
      ...tagged(utxo, "FundedShares", backer, unit(share), quantity),
    ], [utxo], quantity * fundingUnit(offer.terms), true, undefined, true);
  }

  async activate(input: UtxoInput): Promise<BuiltTx> {
    const utxo = toUtxo(input);
    const offer = this.readOffer(utxo);
    const t = offer.terms;
    assert(offer.phase.kind === "Funding" && offer.outstanding === t.offered, "Only fully funded offers can activate.");
    return this.build([
      this.stateSpend(utxo, stateAction("Activate")),
      finiteWindow(this.builder, this.now(), t.schedule.fundingClose, t.schedule.tournamentStart),
      stateOutput(this.scripts.stateAddress, { ...offer, phase: { kind: "Active" } }),
      ...tagged(utxo, "Principal", t.playerPayout, this.payment, t.offered * principal(t)),
      ...tagged(utxo, "PrimaryFee", t.deployment.treasury, this.payment, t.offered * primaryFee(t)),
    ], [utxo], 0n, true, undefined, true);
  }

  async cancel(input: UtxoInput): Promise<BuiltTx> {
    const utxo = toUtxo(input);
    const offer = this.readOffer(utxo);
    assert(offer.phase.kind === "Funding", "Only a funding offer can be cancelled.");
    const now = this.now();
    const start = offer.terms.schedule.tournamentStart;
    const byPlayer = BigInt(now) < start;
    if (byPlayer) await this.requirePayerKey(offer.terms.player);
    return this.build([
      this.stateSpend(utxo, stateAction("Cancel")),
      byPlayer ? guard.pubKey({ keyHash: offer.terms.player }) : finiteWindow(this.builder, now, start),
      stateOutput(this.scripts.stateAddress, { ...offer, phase: { kind: "Cancelled" } }),
    ], [utxo]);
  }

  async list(input: UtxoInput, quantity: bigint, price: bigint, deposit?: bigint): Promise<BuiltTx> {
    const offerUtxo = toUtxo(input);
    const offer = this.readOffer(offerUtxo);
    assert(offer.phase.kind === "Active" && quantity > 0n && quantity <= offer.outstanding &&
      price > 0n && price <= MAX_ASSET_QUANTITY, "Invalid listing price, quantity or offer phase.");
    const payer = await this.payer();
    const lot: Listing = {
      marker: offer.terms.marker, quantity, price, deposit: 0n,
      seller: keyHash(payer.changeAddress), sellerPayout: payer.changeAddress,
    };
    const slot = tradeWindow(this.builder, this.now(), offer.terms.schedule);
    const params = await this.parameters();
    lot.deposit = deposit ?? depositFloor((value) => listingOutput(this.scripts.listingAddress, { ...lot, deposit: value }), params);
    assert(lot.deposit > 0n, "Listing deposit must be positive.");
    const share = unit(shareFor(lot.marker));
    assert(payer.utxos.reduce((total, utxo) => total + amount(utxo, share), 0n) >= quantity, "Insufficient tournament shares.");
    return this.build([slot, referenceInput({ utxo: offerUtxo }), listingOutput(this.scripts.listingAddress, lot)], [], 0n, false, undefined, true);
  }

  async fill(listingInput: UtxoInput, offerInput: UtxoInput): Promise<BuiltTx> {
    const utxo = toUtxo(listingInput);
    const ref = toUtxo(offerInput);
    const lot = this.readListing(utxo);
    const offer = this.readOffer(ref);
    assert(offer.phase.kind === "Active" && unit(offer.terms.marker) === unit(lot.marker) &&
      lot.quantity <= offer.outstanding && lot.price > 0n, "Listing and active offer do not match.");
    const buyer = (await this.payer()).changeAddress;
    const secondary = fee(lot.price, offer.terms.deployment.secondaryBps);
    return this.build([
      this.listingSpend(utxo, listingAction("Fill", addressData(buyer))),
      guard.pubKey({ address: buyer }),
      referenceInput({ utxo: ref }),
      tradeWindow(this.builder, this.now(), offer.terms.schedule),
      ...tagged(utxo, "BoughtShares", buyer, unit(shareFor(lot.marker)), lot.quantity),
      ...tagged(utxo, "SalePrice", lot.sellerPayout, this.payment, lot.price),
      ...tagged(utxo, "SecondaryFee", offer.terms.deployment.treasury, this.payment, secondary),
      ...tagged(utxo, "ListingDeposit", lot.sellerPayout, "lovelace", lot.deposit),
    ], [utxo], lot.price + secondary, true, undefined, true);
  }

  async withdraw(input: UtxoInput): Promise<BuiltTx> {
    const utxo = toUtxo(input);
    const lot = this.readListing(utxo);
    await this.requirePayerKey(lot.seller);
    return this.build([
      this.listingSpend(utxo, listingAction("Withdraw")),
      guard.pubKey({ keyHash: lot.seller }),
      ...tagged(utxo, "WithdrawnShares", lot.sellerPayout, unit(shareFor(lot.marker)), lot.quantity),
      ...tagged(utxo, "ListingDeposit", lot.sellerPayout, "lovelace", lot.deposit),
    ], [utxo]);
  }

  /** A native transfer carries the bearer rights and uses no marketplace window or fee. */
  async transferShares(marker: AssetId, recipient: string, quantity: bigint): Promise<BuiltTx> {
    assert(hex(marker.policy, 28) === this.scripts.policy && quantity > 0n && quantity <= BPS, "Invalid share transfer.");
    keyHash(recipient);
    const share = unit(shareFor(marker));
    const payer = await this.payer();
    assert(payer.utxos.reduce((sum, utxo) => sum + amount(utxo, share), 0n) >= quantity, "Insufficient tournament shares.");
    return this.build([output({ address: recipient, value: { [share]: quantity }, label: "shareTransfer" })], [], 0n, false);
  }

  async certify(input: UtxoInput, grossPrize: bigint): Promise<BuiltTx> {
    const utxo = toUtxo(input);
    const offer = this.readOffer(utxo);
    assert(offer.phase.kind === "Active" && grossPrize >= 0n && grossPrize <= MAX_ASSET_QUANTITY, "Invalid certification phase or prize.");
    await this.requirePayerKey(offer.terms.deployment.operator);
    const unitPrize = prizeUnit(grossPrize);
    return this.build([
      this.stateSpend(utxo, stateAction("Certify", grossPrize)),
      guard.pubKey({ keyHash: offer.terms.deployment.operator }),
      finiteWindow(this.builder, this.now(), offer.terms.schedule.certification),
      stateOutput(this.scripts.stateAddress, { ...offer, phase: { kind: "Certified", grossPrize, unitPrize } }),
      ...tagged(utxo, "PlayerPrize", offer.terms.playerPayout, this.payment, grossPrize - offer.outstanding * unitPrize),
    ], [utxo], grossPrize);
  }

  refund(input: UtxoInput, quantity: bigint): Promise<BuiltTx> {
    return this.redeem(input, "Refund", quantity);
  }

  claim(input: UtxoInput, quantity: bigint): Promise<BuiltTx> {
    return this.redeem(input, "Claim", quantity);
  }

  async close(input: UtxoInput): Promise<BuiltTx> {
    const utxo = toUtxo(input);
    const offer = this.readOffer(utxo);
    assert(offer.phase.kind === "Cancelled" && offer.outstanding === 0n, "Only empty cancelled offers can close directly.");
    return this.build([
      this.stateSpend(utxo, stateAction("Close")),
      this.mint(assetAction("BurnMarker"), { [offer.terms.marker.name]: -1n }),
      ...tagged(utxo, "StateDeposit", offer.terms.playerPayout, "lovelace", offer.terms.deposit),
    ], [utxo]);
  }

  async signAndSubmit(tx: BuiltTx): Promise<string> {
    try {
      const wallet = this.options.wallet;
      assert(typeof wallet.signTx === "function", "Wallet cannot sign.");
      await tx.sign({ signers: { signTx: wallet.signTx.bind(wallet) } });
    }
    catch (error) { throw publicTransactionError("wallet", error); }
    try { await tx.submit(); return tx.txHash; }
    catch (error) { throw publicTransactionError("submit", error); }
  }

  private async redeem(input: UtxoInput, action: "Refund" | "Claim", quantity: bigint): Promise<BuiltTx> {
    const utxo = toUtxo(input);
    const offer = this.readOffer(utxo);
    const remaining = offer.outstanding - quantity;
    const phase = offer.phase;
    assert(quantity > 0n && remaining >= 0n &&
      (action === "Refund" ? phase.kind === "Cancelled" : phase.kind === "Certified"), "Invalid redemption quantity or offer phase.");
    const payer = await this.payer();
    const holder = payer.changeAddress;
    const holderKey = keyHash(holder);
    const share = shareFor(offer.terms.marker);
    const shareUnit = unit(share);
    const held: Utxo[] = [];
    let total = 0n;
    for (const candidate of payer.utxos) {
      if (amount(candidate, shareUnit) === 0n || keyHash(candidate.address) !== holderKey) continue;
      held.push(candidate);
      total += amount(candidate, shareUnit);
      if (total >= quantity) break;
    }
    assert(total >= quantity, "Insufficient wallet-held tournament shares.");
    const terminal = remaining === 0n;
    const perShare = phase.kind === "Certified" ? phase.unitPrize : fundingUnit(offer.terms);
    return this.build([
      this.stateSpend(utxo, stateAction(action, quantity, addressData(holder))),
      ...held.map((input) => spend.pubKey({ utxo: input })),
      guard.pubKey({ keyHash: holderKey }),
      this.mint(assetAction("BurnShares"), {
        [share.name]: -quantity, ...(terminal ? { [offer.terms.marker.name]: -1n } : {}),
      }),
      ...(terminal
        ? tagged(utxo, "StateDeposit", offer.terms.playerPayout, "lovelace", offer.terms.deposit)
        : [stateOutput(this.scripts.stateAddress, { ...offer, outstanding: remaining })]),
      ...tagged(utxo, action === "Refund" ? "RefundPayment" : "ClaimPayment", holder, this.payment, quantity * perShare),
      ...tagged(utxo, "ShareChange", holder, shareUnit, total - quantity),
    ], [utxo, ...held], 0n, true, shareUnit);
  }

  private stateSpend(utxo: Utxo, data: Data) {
    return spend.plutus({ utxo, script: this.scripts.state, datum: "inline", redeemer: { data } });
  }

  private listingSpend(utxo: Utxo, data: Data) {
    return spend.plutus({ utxo, script: this.scripts.listing, datum: "inline", redeemer: { data } });
  }

  private mint(data: Data, assets: Record<string, bigint>) {
    return mint.plutus({ script: this.scripts.asset, redeemer: { data }, assets });
  }

  private async requirePayerKey(expected: string) {
    assert(keyHash((await this.payer()).changeAddress) === expected, "This action requires the authorized role wallet.");
  }

  private async payer() {
    try { return await this.builder.readPayer(this.options.wallet); }
    catch (error) { throw publicTransactionError("wallet", error); }
  }

  private async parameters() {
    try { return (await this.builder.chain()).params; }
    catch (error) { throw publicTransactionError("provider", error); }
  }

  private validateStateDeposit(terms: OfferTerms) {
    assert(terms.deposit >= this.stateDepositFloor && terms.deposit <= MAX_ASSET_QUANTITY,
      "State deposit is outside the supported lifecycle bounds (minimum or maximum).");
    const largestDatum = offerData({ terms, outstanding: terms.offered, phase: {
      kind: "Certified", grossPrize: MAX_ASSET_QUANTITY, unitPrize: prizeUnit(MAX_ASSET_QUANTITY),
    } });
    assert(serializeData(largestDatum).length <= 2 * MAX_STATE_DATUM_BYTES,
      "The offer datum exceeds the supported lifecycle size.");
  }

  private checkUtxoCalibration(params: Pick<Protocol, "coinsPerUtxoSize">) {
    assert(BigInt(params.coinsPerUtxoSize) <= this.deployment.coinsPerUtxoByte,
      "The configured deposit calibration is below the current network coins-per-UTxO-byte.");
  }

  private async build(parts: TxPart[], explicit: Utxo[], debit = 0n, plutus = true, excludeAsset?: string, checkCalibration = false): Promise<BuiltTx> {
    const payer = await this.payer();
    const params = await this.parameters();
    if (checkCalibration) this.checkUtxoCalibration(params);
    const normalized = parts.map((part) => part.kind === "output" ? minimumChecked(part, params) : part);
    const available = payer.utxos.filter((utxo) => !explicit.some((input) => sameRef(utxo, input)));
    const adaOnly = available.filter((utxo) =>
      Object.keys(utxo.value).length === 1 && amount(utxo, "lovelace") > 0n
    );
    assert(!plutus || adaOnly.length > 0, "A separate ADA-only collateral UTxO is required.");
    const candidates: (Utxo | undefined)[] = plutus
      ? adaOnly.sort((a, b) => amount(a, "lovelace") < amount(b, "lovelace") ? -1
        : amount(a, "lovelace") > amount(b, "lovelace") ? 1 : 0)
      : [undefined];
    const eligible = available.filter((utxo) => !excludeAsset || !amount(utxo, excludeAsset));
    const explicitWalletInputs = explicit.filter((utxo) => payer.utxos.some((own) => sameRef(utxo, own)));
    const walletStable = [...eligible, ...explicitWalletInputs].reduce((sum, utxo) => sum + amount(utxo, this.payment), 0n);
    assert(walletStable >= debit, "Insufficient configured stablecoin balance.");
    for (const reserve of candidates) {
      const usable = eligible.filter((utxo) => !reserve || !sameRef(utxo, reserve));
      try {
        return await this.builder.build([...normalized, ...(reserve ? [collateral({ utxo: reserve })] : [])], {
          payer,
          topUpCollateral: false,
          canSelect: (utxo) => usable.some((candidate) => sameRef(candidate, utxo)),
        });
      } catch (error) {
        if (!reserve || !error || typeof error !== "object" || Reflect.get(error, "code") !== "INSUFFICIENT_COLLATERAL") {
          throw publicTransactionError("build", error);
        }
      }
    }
    throw new Error("Insufficient separate ADA collateral.");
  }
}

function minimumChecked(part: OutputPart, params: Pick<Protocol, "coinsPerUtxoSize">): OutputPart {
  const minimum = minCoin(part, params);
  const coin = BigInt(part.output.amount.coin ?? 0);
  if (coin >= minimum) return part;
  if (part.label === "offer" || part.label === "listing") {
    throw new Error("The fixed script deposit is below the current minimum ADA requirement.");
  }
  return { ...part, output: { ...part.output, amount: { ...part.output.amount, coin: minimum.toString() } } };
}

function depositFloor(makeOutput: (deposit: bigint) => OutputPart, params: Pick<Protocol, "coinsPerUtxoSize">): bigint {
  let deposit = 1n;
  for (;;) {
    const required = minCoin(makeOutput(deposit), params);
    if (required <= deposit) return deposit;
    deposit = required;
  }
}

export function minimumStateDeposit(address: string, terms: OfferTerms, params: Pick<Protocol, "coinsPerUtxoSize">): bigint {
  // Size both a fully funded reserve and a maximum-size certified result. The
  // same fixed deposit is carried unchanged throughout the offer lifecycle.
  const phases: Offer["phase"][] = [
    { kind: "Funding" },
    { kind: "Certified", grossPrize: MAX_ASSET_QUANTITY, unitPrize: prizeUnit(MAX_ASSET_QUANTITY) },
  ];
  return phases.reduce((largest, phase) => {
    const needed = depositFloor((deposit) => stateOutput(address, {
      terms: { ...terms, deposit }, phase, outstanding: terms.offered,
    }), params);
    return largest > needed ? largest : needed;
  }, 0n);
}
