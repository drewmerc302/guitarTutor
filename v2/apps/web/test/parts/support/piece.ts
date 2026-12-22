/**
 * A short piece that uses every technique the tab ribbon can draw, through the
 * real import and compile, and its ribbon view-models. For the unit tests and,
 * in the browser, for e2e/parts.spec.ts.
 */
import type { Key, TabRibbonVM } from "@gt/contracts";
import { tabRibbonVM } from "@gt/viewmodels";
import { prepare, type Prepared } from "../../../../cli/src/pipeline";
import type { LoopBars, RibbonSpan } from "../../../src/parts";

const SOURCE = `
\\title "Every technique"
\\tempo 120
\\track "Guitar"
\\staff {tabs}
\\tuning (E4 B3 G3 D3 A2 E2)
\\ks bminor
9.3{be bendRelease (0 0 20 4 40 4 60 0)}.2 7.2{h}.8 10.2.8 10.1{h}.8 7.1.8 |
7.3{sl}.8 9.3.8 9.4{v}.4 (7.6 9.5 9.4 7.3 7.2 7.1).2 |
7.6{pm}.8 7.6{pm}.8 10.6{pm}.8 7.6{pm}.8 7.5{x}.8 9.3{g}.8 12.1{nh}.4 |
14.1{h}.8{tt} 7.1{h}.8 10.1.8 7.1.8 7.6{lr}.8 9.4{lr}.8 7.3{lr}.8 7.1{lr}.8 |
7.2.4 (10.2{be bend (0 0 30 4 60 4)} 10.1{be bend (0 0 30 4 60 4)}).2 7.1.4 |
9.3{be bend (0 0 30 2 60 2)}.4 7.3.4 9.4{sl}.8 7.4.8 9.5{vw}.4 |
10.1{h}.16 7.1.16 10.2.16 7.2.16 9.3.16 7.3.16 9.4.16 7.4.16 9.5.4 7.6.4 |
7.6.1
`;
const KEY: Key = { tonic: { letter: "B", accidental: 0 }, mode: "aeolian" };

let prepared: Prepared | undefined;
export function piece(): Prepared {
  return (prepared ??= prepare(new TextEncoder().encode(SOURCE), "every-technique.atex", 0, KEY));
}

/** The window from bar `from` (0-based) for `count` bars; the piece's bars are all four beats. */
export function spanOf(from: number, count: number): RibbonSpan {
  const { bars } = piece().timeline;
  const last = Math.min(bars.length, from + count) - 1;
  return { startTick: bars[from]?.startTick ?? 0, endTick: bars[last]?.endTick ?? 0 };
}

/** The view-model for a window, with a loop of whole bars (from 1, both included) drawn in it. */
export function ribbonOf(span: RibbonSpan, tick: number, loop: LoopBars | null = null): TabRibbonVM {
  const { bars } = piece().timeline;
  const ends = loop === null ? null : { a: bars[loop.fromBar - 1]?.startTick ?? 0, b: bars[loop.toBar - 1]?.endTick ?? bars[bars.length - 1]?.endTick ?? 0 };
  return tabRibbonVM(piece().timeline, { ...span, tick }, ends);
}
