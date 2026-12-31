/** My part against the band in a song with more than one track: 0 is only my part, 100 only the band. Kept on this device (kept.ts). */

import type { Balance } from "../audio";
import { createKept } from "./kept";
import { volumeGain } from "./volume";

/** Both in full. */
const EVEN = 50;
export const BALANCE_STEP = 5;

/** The levels of a balance: from the middle to an end one side stays as it is and the other goes down to nothing. */
export const balanceGains = (balance: number): Balance => ({ mine: volumeGain(Math.min(100, 2 * (100 - balance))), others: volumeGain(Math.min(100, 2 * balance)) });

/** A kept text as a balance; what makes no sense is even. */
export function balanceFrom(text: string | null): number {
  if (text === null || !/^\d{1,3}$/.test(text)) return EVEN;
  const value = Number(text);
  return value <= 100 && value % BALANCE_STEP === 0 ? value : EVEN;
}

/** A balance as it is read out. */
export function balanceWords(balance: number): string {
  if (balance === 0) return "Only my part";
  if (balance === 100) return "Only the band";
  if (balance === EVEN) return "Even";
  return balance < EVEN ? `Band at ${String(2 * balance)}%` : `My part at ${String(2 * (100 - balance))}%`;
}

export const balance = createKept(balanceFrom);
export const setBalance = balance.set;
export const useBalance = balance.use;
