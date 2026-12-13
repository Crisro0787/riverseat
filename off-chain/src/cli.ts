import { hasBundledBlueprint } from "./abi.js";
import { loadEnv } from "./node.js";

const config = loadEnv();
console.log(hasBundledBlueprint()
  ? "RIVERSEAT CIP-57 blueprint available."
  : "RIVERSEAT transactions disabled. Build on-chain, then rebuild off-chain.");
console.log(config.ok
  ? `Test provider configured (${config.env.provider.kind}).`
  : `Test environment needs ${config.missing.join(", ")}.`);
