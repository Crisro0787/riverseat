import { mint, output, resolveNativeScriptHash, stringToHex, TxBuilder, YaciProvider, type NetworkInput, type TxWallet } from "@meshsdk/core";
import { keyHash, unit } from "./abi.js";
import { MAX_ASSET_QUANTITY } from "./economics.js";
import { publicTransactionError } from "./contract.js";

/** Fixture issuance is a separate transaction signed by a fresh local test issuer. */
export async function yaciStablecoinFixture(provider: YaciProvider, network: NetworkInput, issuer: TxWallet) {
  if (!(provider instanceof YaciProvider) || typeof network === "string" || network.name !== "devnet" || network.networkId !== 0) {
    throw new Error("Mock stablecoin issuance is available on a local Yaci devnet only.");
  }
  const builder = new TxBuilder({ provider, network });
  const payer = await builder.readPayer(issuer).catch((error: unknown) => { throw publicTransactionError("wallet", error); });
  const script = { type: "sig" as const, keyHash: keyHash(payer.changeAddress) };
  const payment = { policy: resolveNativeScriptHash(script), name: stringToHex("RIVERSEAT_MOCK_USDCX") };
  return {
    payment,
    decimals: 6,
    async issue(recipients: readonly { address: string; amount: bigint }[]) {
      const total = recipients.reduce((sum, recipient) => sum + recipient.amount, 0n);
      if (total <= 0n || total > MAX_ASSET_QUANTITY || recipients.some((recipient) => recipient.amount <= 0n)) {
        throw new Error("Invalid test stablecoin fixture quantity.");
      }
      recipients.forEach((recipient) => keyHash(recipient.address));
      try {
        return await builder.build([
          mint.native({ script, assets: { [payment.name]: total } }),
          ...recipients.map(({ address, amount }) => output({ address, value: { [unit(payment)]: amount } })),
        ], { payer: issuer });
      } catch (error) { throw publicTransactionError("build", error); }
    },
  };
}
