import {
  MeshWallet, minCoin, output, TxBuilder, validity, YaciProvider, type BuiltTx, type TxPart, type UTxO,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import { hasBundledBlueprint, keyHash, shareFor, STATE_OUTPUT_WITH_OVERHEAD_BYTES, unit, type Schedule } from "./abi.js";
import { RiverseatContract } from "./contract.js";
import { resolveNetwork, topupOnDevnet, yaciStablecoinFixture } from "./node.js";

const indexerUrl = process.env.INDEXER_URL?.trim();
const adminUrl = process.env.YACI_ADMIN_URL?.trim();
const strict = Boolean(process.env.CARDANO_INIT_REQUIRE_DEVNET?.trim());
const configured = Boolean(indexerUrl && adminUrl && hasBundledBlueprint());

if (strict && !configured) {
  it("requires the blueprint, INDEXER_URL and YACI_ADMIN_URL for Yaci integration", () => {
    throw new Error("Missing local Yaci configuration or RIVERSEAT blueprint.");
  });
}

async function poll<T>(fetch: () => Promise<T>, ready: (value: T) => boolean, reason: string): Promise<T> {
  for (let n = 0; n < 75; n++) {
    const value = await fetch().catch(() => undefined);
    if (value !== undefined && ready(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error(`Timed out waiting for ${reason}.`);
}

const ada = "lovelace";
const quantity = (utxo: UTxO, asset: string) =>
  BigInt(utxo.output.amount.find((item) => item.unit === asset)?.quantity ?? "0");

function ref(utxo: UTxO) {
  return `${utxo.input.txHash}#${utxo.input.outputIndex}`;
}

function findOutput(tx: BuiltTx, label: string) {
  const result = tx.outputs.find((o) => o.label === label);
  if (!result) throw new Error(`Expected output ${label}.`);
  return result;
}

async function setup() {
  const provider = new YaciProvider(indexerUrl!, adminUrl!);
  const network = await resolveNetwork({
    network: "preview", provider: { kind: "yaci", url: indexerUrl!, adminUrl },
  }, provider);
  const builder = new TxBuilder({ network, provider });
  const { params } = await builder.chain();

  async function walletRole() {
    const brewed = MeshWallet.brew();
    const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
    const wallet = new MeshWallet({
      networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words },
    });
    await wallet.init();
    return { wallet, address: await wallet.getChangeAddress() };
  }

  async function replenishCollateral(address: string) {
    const existing = new Set((await provider.fetchAddressUTxOs(address)).map(ref));
    await topupOnDevnet(provider, address, "10");
    await poll(() => provider.fetchAddressUTxOs(address),
      (inputs) => inputs.some((utxo) => !existing.has(ref(utxo)) &&
        utxo.output.amount.length === 1 && quantity(utxo, ada) === 10_000_000n),
      "a fresh ADA-only collateral input");
  }

  const roles = await Promise.all(Array.from({ length: 6 }, walletRole));
  const [issuer, player, backer, buyer, operator, outsider] = roles;
  // Yaci's faucet spends a shared wallet. Serialize its topups.
  for (const role of roles) {
    await topupOnDevnet(provider, role.address, "10");
    await topupOnDevnet(provider, role.address, "20");
    await topupOnDevnet(provider, role.address, "200");
  }
  await Promise.all(roles.map(({ address }) =>
    poll(() => provider.fetchAddressUTxOs(address), (utxos) => utxos.length >= 3, "wallet funding"),
  ));
  const mock = await yaciStablecoinFixture(provider, network, issuer.wallet);
  const issue = await mock.issue([backer, buyer, operator].map(({ address }) => ({ address, amount: 10_000_000n })));
  await issue.sign();
  await issue.submit();
  await poll(() => provider.fetchUTxOs(issue.txHash), (outputs) => outputs.length === issue.outputs.length, "mock stablecoin issuance");
  const deployment = {
    operator: keyHash(operator.address), treasury: issuer.address, payment: mock.payment,
    primaryBps: 100n, secondaryBps: 50n, coinsPerUtxoByte: BigInt(params.coinsPerUtxoSize),
  };
  const stable = unit(mock.payment);
  const contract = (role: { wallet: MeshWallet }, now?: () => number) =>
    new RiverseatContract({ provider, network, deployment, wallet: role.wallet, now });
  const contracts = {
    player: contract(player), backer: contract(backer), buyer: contract(buyer), operator: contract(operator), outsider: contract(outsider),
  };

  function record(confirmed: UTxO[], tx: BuiltTx, action: string, burns: Record<string, bigint>) {
    expect(tx.exUnits.mem).toBeLessThanOrEqual(BigInt(params.maxTxExMem));
    expect(tx.exUnits.steps).toBeLessThanOrEqual(BigInt(params.maxTxExSteps));
    if (tx.redeemers.length) {
      expect(tx.exUnits.mem).toBeGreaterThan(0n);
      expect(tx.exUnits.steps).toBeGreaterThan(0n);
      expect(tx.collateral).toBeDefined();
    }
    expect(tx.signedTx!.length / 2).toBeLessThanOrEqual(params.maxTxSize);
    const indexed = new Map(confirmed.map((utxo) => [utxo.input.outputIndex, utxo]));
    for (const expected of tx.outputs) {
      const actual = indexed.get(expected.outputIndex);
      expect(actual, `${action} output ${expected.outputIndex}`).toBeDefined();
      const { address, amount, plutusData } = actual!.output;
      expect(address).toBe(expected.address);
      expect(Object.fromEntries(amount.map(({ unit, quantity }) => [unit, BigInt(quantity)]))).toEqual(expected.value);
      const datum = plutusData ? { type: "inline" as const, data: { type: "CBOR" as const, content: plutusData } } : undefined;
      expect(quantity(actual!, ada)).toBeGreaterThanOrEqual(minCoin(output({ address, value: amount, datum }), params));
    }
    const inputAmount = (asset: string) => tx.inputs.reduce((sum, input) => sum + (input.value[asset] ?? 0n), 0n);
    const outputAmount = (asset: string) => confirmed.reduce((sum, result) => sum + quantity(result, asset), 0n);
    expect(inputAmount(ada) - outputAmount(ada)).toBe(tx.fee);
    for (const [asset, amount] of Object.entries(burns)) {
      expect(inputAmount(asset) - outputAmount(asset)).toBe(amount);
    }
    // These are allocated execution units carried by the confirmed transaction.
    console.info(`[ledger] ${action} ${tx.txHash} mem=${tx.exUnits.mem} cpu=${tx.exUnits.steps} fee=${tx.fee}`);
    return (label: string) => indexed.get(findOutput(tx, label).outputIndex)!;
  }

  async function confirm(payment: RiverseatContract, tx: BuiltTx, action: string, burns: Record<string, bigint> = {}) {
    await payment.signAndSubmit(tx);
    const confirmed = await poll(
      () => provider.fetchUTxOs(tx.txHash),
      (utxos) => utxos.length === tx.outputs.length,
      action,
    );
    return record(confirmed, tx, action, burns);
  }

  function reevaluate(tx: BuiltTx, payer: MeshWallet, omit: "guard" | "validity", extra: TxPart[] = []) {
    const parts: TxPart[] = tx.parts
      .filter((part) => part.kind !== omit && part.kind !== "collateralReturn" &&
        (part.kind !== "output" || part.label !== undefined))
      .map((part) => {
        if ((part.kind === "mint" || part.kind === "spend") && part.witness.type === "plutus") {
          // Built parts carry their previous budgets. Force evaluation of the altered body.
          const { exUnits: _previous, ...redeemer } = part.witness.redeemer;
          return { ...part, witness: { ...part.witness, redeemer } };
        }
        return part;
      });
    return builder.build([...parts, ...extra], { payer });
  }

  async function tipAt(time: bigint) {
    const at = Number(time);
    await poll(() => provider.get("blocks/latest"), (block) => Number(block?.time) * 1000 >= at, "a block at the window boundary");
  }

  async function landedAt(tx: BuiltTx): Promise<bigint> {
    const info = await poll(() => provider.fetchTxInfo(tx.txHash), (entry) => Boolean(entry?.slot), "the confirmed transaction slot");
    return BigInt(builder.timeAt(BigInt(info.slot)));
  }

  async function expectUnspent(utxo: UTxO) {
    expect((await provider.fetchAddressUTxOs(utxo.output.address)).map(ref)).toContain(ref(utxo));
  }

  async function expectLiveInputs(tx: BuiltTx) {
    const expected = [...tx.inputs, ...tx.referenceInputs, ...(tx.collateral?.inputs ?? [])];
    for (const address of new Set(expected.map((input) => input.address))) {
      const live = new Set((await provider.fetchAddressUTxOs(address)).map(ref));
      for (const input of expected.filter((item) => item.address === address)) {
        expect(live.has(`${input.txHash}#${input.outputIndex}`)).toBe(true);
      }
    }
  }

  async function rejectOnLedger(tx: BuiltTx, alreadySigned = true) {
    await expect(provider.submitTx(alreadySigned ? tx.signedTx! : tx.tx)).rejects.toBeDefined();
    const indexed = await provider.fetchUTxOs(tx.txHash).catch(() => []);
    expect(indexed).toHaveLength(0);
  }

  async function balance(address: string, asset: string) {
    return (await provider.fetchAddressUTxOs(address)).reduce((sum, utxo) => sum + quantity(utxo, asset), 0n);
  }

  async function publish(schedule: Schedule, offered = 10n, playerContract = contracts.player) {
    const seed = (await player.wallet.getUtxos()).find((utxo) => quantity(utxo, ada) > 20_000_000n);
    if (!seed) throw new Error("No suitable publication seed.");
    const deposit = deployment.coinsPerUtxoByte * STATE_OUTPUT_WITH_OVERHEAD_BYTES;
    const tx = await playerContract.publish(seed, { buyIn: 1_000_000n, markupBps: 12_500n, offered, schedule, deposit });
    expect(findOutput(tx, "offer").value[ada]).toBe(deposit);
    return tx;
  }

  return {
    roles: { issuer, player, backer, buyer, operator, outsider }, contract, contracts,
    provider, stable, confirm, tipAt, landedAt, expectUnspent, expectLiveInputs, rejectOnLedger, balance, publish, reevaluate, replenishCollateral,
  };
}

function timeline(closeIn: bigint, preDuration: bigint, gap: bigint, breakDuration: bigint): Schedule {
  const fundingClose = BigInt(Date.now()) / 1000n * 1000n + closeIn;
  const tournamentStart = fundingClose + preDuration;
  const breakStart = tournamentStart + gap;
  const breakEnd = breakStart + breakDuration;
  return { fundingClose, tournamentStart, breakStart, breakEnd, certification: breakEnd };
}

describe.skipIf(!configured)("RIVERSEAT on an isolated Yaci devnet", () => {
  it("confirms multi-backer cancellation, transfer, refunds and permissionless empty closure", async () => {
    const f = await setup();
    const { player, backer, buyer, outsider } = f.contracts;
    const schedule = timeline(90_000n, 30_000n, 10_000n, 10_000n);
    const publication = await f.publish(schedule);
    await f.rejectOnLedger(publication, false);
    const withoutGuard = f.reevaluate(publication, f.roles.player.wallet, "guard");
    await expect(withoutGuard).rejects.toMatchObject({ code: "EVALUATION_FAILED" });
    let state = (await f.confirm(player, publication, "publish-refund"))("offer");
    const marker = player.readOffer(state).terms.marker;
    const share = unit(shareFor(marker));
    expect(quantity(state, unit(marker))).toBe(1n);
    await expect(outsider.fund(state, 1n)).rejects.toThrow(/stablecoin/);
    await f.expectUnspent(state);
    state = (await f.confirm(backer, await backer.fund(state, 2n), "first-back"))("offer");
    state = (await f.confirm(buyer, await buyer.fund(state, 1n), "second-back"))("offer");
    expect(quantity(state, f.stable)).toBe(381n);
    const transfer = await backer.transferShares(marker, f.roles.outsider.address, 2n);
    const transferred = (await f.confirm(backer, transfer, "native-share-transfer"))("shareTransfer");
    expect(quantity(transferred, share)).toBe(2n);
    await expect(outsider.cancel(state)).rejects.toThrow(/authorized/);
    const cancellation = await player.cancel(state);
    await f.rejectOnLedger(cancellation, false);
    await expect(f.reevaluate(cancellation, f.roles.player.wallet, "guard"))
      .rejects.toMatchObject({ code: "EVALUATION_FAILED" });
    state = (await f.confirm(player, cancellation, "player-cancel"))("offer");
    const buyerBefore = await f.balance(f.roles.buyer.address, f.stable);
    const partial = await f.confirm(buyer, await buyer.refund(state, 1n), "partial-refund");
    expect(quantity(partial("RefundPayment"), f.stable)).toBe(127n);
    expect(await f.balance(f.roles.buyer.address, f.stable)).toBe(buyerBefore + 127n);
    const remaining = partial("offer");
    const refund = await f.confirm(outsider, await outsider.refund(remaining, 2n), "terminal-refund", { [unit(marker)]: 1n, [share]: 2n });
    expect(quantity(refund("RefundPayment"), f.stable)).toBe(254n);
    expect(quantity(refund("StateDeposit"), ada)).toBe(quantity(state, ada));
    expect(await f.balance(f.roles.outsider.address, share)).toBe(0n);

    const missedSchedule = timeline(10_000n, 6_000n, 5_000n, 5_000n);
    const empty = (await f.confirm(player, await f.publish(missedSchedule), "publish-empty"))("offer");
    await f.tipAt(missedSchedule.tournamentStart);
    const cancelled = (await f.confirm(outsider, await outsider.cancel(empty), "timeout-cancel"))("offer");
    expect(outsider.readOffer(cancelled).phase.kind).toBe("Cancelled");
    const close = await f.confirm(outsider, await outsider.close(cancelled), "empty-close", { [unit(outsider.readOffer(cancelled).terms.marker)]: 1n });
    expect(quantity(close("StateDeposit"), ada)).toBe(quantity(empty, ada));
    expect(await f.provider.fetchAddressUTxOs(player.scripts.stateAddress)).toHaveLength(0);
  }, 300_000);

  it("confirms both trading windows, competing spends, nonzero settlement and zero-prize retirement", async () => {
    const f = await setup();
    const { player, backer, buyer, operator, outsider } = f.contracts;
    const schedule = timeline(38_000n, 55_000n, 15_000n, 30_000n);

    const published = (await f.confirm(player, await f.publish(schedule), "publish-competition"))("offer");
    const zeroOffer = (await f.confirm(player, await f.publish(schedule, 2n), "publish-zero"))("offer");
    const marker = player.readOffer(published).terms.marker;
    const share = unit(shareFor(marker));
    const winningFund = await backer.fund(published, 7n);
    const competingFund = await buyer.fund(published, 3n);
    await competingFund.sign({ signers: f.roles.buyer.wallet });
    expect(competingFund.txHash).not.toBe(winningFund.txHash);
    const partial = (await f.confirm(backer, winningFund, "winning-fund"))("offer");
    await f.rejectOnLedger(competingFund);
    const live = await f.provider.fetchAddressUTxOs(player.scripts.stateAddress, unit(marker));
    expect(live.map(ref)).toEqual([ref(partial)]);
    const funded = (await f.confirm(buyer, await buyer.fund(live[0], 3n), "rebuilt-funding"))("offer");
    expect(player.readOffer(funded).outstanding).toBe(10n);
    expect(quantity(funded, f.stable)).toBe(1270n);
    const zeroFunded = (await f.confirm(backer, await backer.fund(zeroOffer, 2n), "fund-zero"))("offer");

    await f.tipAt(schedule.fundingClose);
    const playerStable = await f.balance(f.roles.player.address, f.stable);
    const treasuryStable = await f.balance(f.roles.issuer.address, f.stable);
    const activation = await f.confirm(outsider, await outsider.activate(funded), "activate");
    const active = activation("offer");
    expect(quantity(activation("Principal"), f.stable)).toBe(1250n);
    expect(quantity(activation("PrimaryFee"), f.stable)).toBe(20n);
    expect(quantity(active, f.stable)).toBe(0n);
    expect(quantity(active, ada)).toBe(quantity(funded, ada));
    expect(await f.balance(f.roles.player.address, f.stable)).toBe(playerStable + 1250n);
    expect(await f.balance(f.roles.issuer.address, f.stable)).toBe(treasuryStable + 20n);
    const zeroActive = (await f.confirm(outsider, await outsider.activate(zeroFunded), "activate-zero"))("offer");

    const lot = (await f.confirm(backer, await backer.list(active, 2n, 501n), "list-pre"))("listing");
    const competing = await f.confirm(backer, await backer.list(active, 1n, 501n), "list-for-break");
    const breakLot = competing("listing");
    const expiringLot = (await f.confirm(backer, await backer.list(active, 1n, 501n), "list-expiry"))("listing");
    const preExpiry = await operator.fill(expiringLot, active);
    await preExpiry.sign({ signers: f.roles.operator.wallet });
    const fill = await buyer.fill(lot, active);
    await expect(f.reevaluate(fill, f.roles.buyer.wallet, "validity", [
      validity({ from: schedule.tournamentStart - 1_000n, until: schedule.breakStart + 1_000n }),
    ])).rejects.toMatchObject({ code: "EVALUATION_FAILED" });
    const secondBuyer = await operator.fill(lot, active);
    await secondBuyer.sign({ signers: f.roles.operator.wallet });
    const beforeBuyer = await f.balance(f.roles.buyer.address, f.stable);
    const beforeSeller = await f.balance(f.roles.backer.address, f.stable);
    const beforeTreasury = await f.balance(f.roles.issuer.address, f.stable);
    const beforeBuyerAda = await f.balance(f.roles.buyer.address, ada);
    const beforeSellerAda = await f.balance(f.roles.backer.address, ada);
    const beforeTreasuryAda = await f.balance(f.roles.issuer.address, ada);
    const pre = await f.confirm(buyer, fill, "fill-pre");
    const preTime = await f.landedAt(fill);
    expect(preTime).toBeGreaterThanOrEqual(schedule.fundingClose);
    expect(preTime).toBeLessThan(schedule.tournamentStart);
    expect(quantity(pre("BoughtShares"), share)).toBe(2n);
    expect(quantity(pre("ListingDeposit"), ada)).toBe(quantity(lot, ada));
    expect(quantity(pre("ListingDeposit"), f.stable)).toBe(0n);
    expect(await f.balance(f.roles.buyer.address, f.stable)).toBe(beforeBuyer - 504n);
    expect(await f.balance(f.roles.backer.address, f.stable)).toBe(beforeSeller + 501n);
    expect(await f.balance(f.roles.issuer.address, f.stable)).toBe(beforeTreasury + 3n);
    const saleTopup = quantity(pre("SalePrice"), ada);
    const feeTopup = quantity(pre("SecondaryFee"), ada);
    expect(await f.balance(f.roles.buyer.address, ada))
      .toBe(beforeBuyerAda - fill.fee - saleTopup - feeTopup);
    expect(await f.balance(f.roles.backer.address, ada))
      .toBe(beforeSellerAda + quantity(lot, ada) + saleTopup);
    expect(await f.balance(f.roles.issuer.address, ada)).toBe(beforeTreasuryAda + feeTopup);
    await f.rejectOnLedger(secondBuyer);
    await f.expectUnspent(active);

    await f.tipAt(schedule.tournamentStart);
    await expect(buyer.fill(expiringLot, active)).rejects.toThrow(/closed/);
    await f.expectLiveInputs(preExpiry);
    await f.rejectOnLedger(preExpiry);
    await f.expectUnspent(expiringLot);
    const gapTransfer = await buyer.transferShares(marker, f.roles.outsider.address, 1n);
    const transferred = await f.confirm(buyer, gapTransfer, "transfer-in-gap");
    const transferTime = await f.landedAt(gapTransfer);
    expect(transferTime).toBeGreaterThanOrEqual(schedule.tournamentStart);
    expect(transferTime).toBeLessThan(schedule.breakStart);
    expect(quantity(transferred("shareTransfer"), share)).toBe(1n);
    // A native transfer can spend an ADA-only input that the earlier Plutus
    // transaction used as collateral. Keep a fresh, dedicated input for fill.
    await f.replenishCollateral(f.roles.buyer.address);

    await f.tipAt(schedule.breakStart);
    const breakPurchase = await buyer.fill(breakLot, active);
    const breakFill = await f.confirm(buyer, breakPurchase, "fill-break");
    const breakTime = await f.landedAt(breakPurchase);
    expect(breakTime).toBeGreaterThanOrEqual(schedule.breakStart);
    expect(breakTime).toBeLessThan(schedule.breakEnd);
    expect(quantity(breakFill("BoughtShares"), share)).toBe(1n);
    expect(quantity(breakFill("SalePrice"), f.stable)).toBe(501n);
    expect(quantity(breakFill("SecondaryFee"), f.stable)).toBe(3n);
    const breakExpiry = await buyer.fill(expiringLot, active);
    await breakExpiry.sign({ signers: f.roles.buyer.wallet });
    await f.tipAt(schedule.breakEnd);
    await expect(f.contract(f.roles.buyer, () => Number(schedule.breakEnd)).fill(expiringLot, active)).rejects.toThrow(/closed/);
    await expect(buyer.fill(expiringLot, active)).rejects.toThrow(/closed/);
    await f.expectLiveInputs(breakExpiry);
    await f.rejectOnLedger(breakExpiry);
    await f.expectUnspent(expiringLot);
    await f.replenishCollateral(f.roles.backer.address);
    const withdrew = await f.confirm(backer, await backer.withdraw(expiringLot), "withdraw-after-break");
    expect(quantity(withdrew("WithdrawnShares"), share)).toBe(1n);
    expect(quantity(withdrew("ListingDeposit"), ada)).toBe(quantity(expiringLot, ada));

    await expect(player.certify(active, 120_019n)).rejects.toThrow(/authorized/);
    const certification = await operator.certify(active, 120_019n);
    await f.rejectOnLedger(certification, false);
    await expect(f.reevaluate(certification, f.roles.operator.wallet, "guard"))
      .rejects.toMatchObject({ code: "EVALUATION_FAILED" });
    await f.expectUnspent(active);
    const certified = await f.confirm(operator, certification, "certify-prize");
    let state = certified("offer");
    expect(quantity(certified("PlayerPrize"), f.stable)).toBe(119_899n);
    expect(quantity(state, f.stable)).toBe(120n);

    const first = await buyer.claim(state, 2n);
    const duplicate = await buyer.claim(state, 1n);
    await duplicate.sign({ signers: f.roles.buyer.wallet });
    const firstClaim = await f.confirm(buyer, first, "claim-current-buyer");
    expect(quantity(firstClaim("ClaimPayment"), f.stable)).toBe(24n);
    await f.rejectOnLedger(duplicate);
    state = firstClaim("offer");
    const transferredClaim = await f.confirm(outsider, await outsider.claim(state, 1n), "claim-after-transfer");
    expect(quantity(transferredClaim("ClaimPayment"), f.stable)).toBe(12n);
    const rest = await buyer.claim(transferredClaim("offer"), 3n);
    state = (await f.confirm(buyer, rest, "claim-buyer-remainder"))("offer");
    const final = await f.confirm(backer, await backer.claim(state, 4n), "claim-final", { [unit(marker)]: 1n, [share]: 4n });
    expect(quantity(final("ClaimPayment"), f.stable)).toBe(48n);
    expect(quantity(final("StateDeposit"), ada)).toBe(quantity(active, ada));
    expect(await f.provider.fetchAddressUTxOs(player.scripts.stateAddress, unit(marker))).toHaveLength(0);
    for (const role of [f.roles.buyer, f.roles.backer, f.roles.outsider]) {
      expect(await f.balance(role.address, share)).toBe(0n);
    }

    const zero = (await f.confirm(operator, await operator.certify(zeroActive, 0n), "certify-zero"))("offer");
    expect(quantity(zero, f.stable)).toBe(0n);
    const zeroMarker = operator.readOffer(zero).terms.marker;
    const beforeZero = await f.balance(f.roles.backer.address, f.stable);
    const retirement = await backer.claim(zero, 2n);
    expect(retirement.outputs.some((item) => item.label === "ClaimPayment")).toBe(false);
    const retired = await f.confirm(backer, retirement, "retire-zero", { [unit(zeroMarker)]: 1n, [unit(shareFor(zeroMarker))]: 2n });
    expect(quantity(retired("StateDeposit"), ada)).toBe(quantity(zero, ada));
    expect(await f.balance(f.roles.backer.address, f.stable)).toBe(beforeZero);
    expect(await f.balance(f.roles.backer.address, unit(shareFor(zeroMarker)))).toBe(0n);
    expect(await f.provider.fetchAddressUTxOs(player.scripts.stateAddress)).toHaveLength(0);
    expect(await f.provider.fetchAddressUTxOs(player.scripts.listingAddress)).toHaveLength(0);
  }, 420_000);
});
