import { TxBuilder, validity } from "@meshsdk/core";
import type { Schedule } from "./abi.js";

type SlotClock = Pick<TxBuilder, "slotAt" | "timeAt">;

export function finiteWindow(clock: SlotClock, now: number, start?: bigint, end?: bigint) {
  const slot = clock.slotAt(now);
  const first = start === undefined ? slot : Math.max(slot, clock.slotAt(start, "up"));
  const expiry = clock.slotAt(now + 120_000);
  const last = end === undefined ? expiry : Math.min(expiry, clock.slotAt(end));
  if (first < 0 || first >= last || (end !== undefined && BigInt(now) >= end)) {
    throw new Error("No complete transaction slot remains in the requested validity window.");
  }
  return validity({ invalidBefore: first, invalidHereafter: last });
}

export function tradeWindow(clock: SlotClock, now: number, s: Schedule) {
  const time = BigInt(now);
  if (time >= s.fundingClose && time < s.tournamentStart) {
    return finiteWindow(clock, now, s.fundingClose, s.tournamentStart);
  }
  if (time >= s.breakStart && time < s.breakEnd) {
    return finiteWindow(clock, now, s.breakStart, s.breakEnd);
  }
  throw new Error("Both marketplace trading windows are closed.");
}
