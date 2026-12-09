import type { FretNumber, Instrument } from "@gt/contracts";
import { type ChordInfo, mod12 } from "./chord.js";
import { type Scored, evaluate, maxSpan } from "./evaluate.js";

/** Limits of one finder run. */
export interface FinderBudget {
  maxCandidates: number;
  budgetMs: number;
  clock?: () => number;
}

/** Neck regions for spreading results: frets 0 to 4, 5 to 9, 10 and up. */
export function regionOf(position: number): 0 | 1 | 2 {
  return position <= 4 ? 0 : position <= 9 ? 1 : 2;
}

/**
 * Fewest strings a generated voicing must sound. Instruments with 6 or more
 * strings: at least `max(required tones, min(4, strings - 2))`; smaller
 * instruments: at least the number of required tones. Power chords (quality
 * `5`) are exempt down to 2 strings.
 */
export function minSounded(info: ChordInfo, stringCount: number): number {
  if (info.symbol.quality === "5") return 2;
  const need = info.required.length;
  return stringCount >= 6 ? Math.max(need, Math.min(4, stringCount - 2)) : need;
}

/**
 * Window starts in search order: the all-open window (0) first, then the
 * fretted windows taking one from each neck region in turn, so a budget cut
 * leaves every region searched about equally.
 */
function windowOrder(frets: number): number[] {
  const regions: number[][] = [[], [], []];
  for (let w = 1; w <= frets; w++) (regions[regionOf(w)] as number[]).push(w);
  const out = [0];
  for (let k = 0; out.length <= frets; k++) {
    for (const r of regions) {
      const w = r[k];
      if (w !== undefined) out.push(w);
    }
  }
  return out;
}

/**
 * Constraint search for voicings (03 section 2.3). Each window is a lowest
 * fretted fret `w` (0 means nothing fretted); every voicing belongs to
 * exactly one window, so none is generated twice. Inside a window strings are
 * decided from the lowest-pitched (highest number) to string 1, each muted,
 * open, or fretted at a chord tone in `w` to `w + span - 1`, and a branch is
 * cut as soon as a rule fails: a muted string between sounded ones, too few
 * strings left for the missing required tones, more than four fingers even
 * with a barre, no note at `w`, or a lowest note that is not the bass and
 * cannot be undercut by the strings left.
 *
 * Minimum sounded strings (lead decision J21): see `minSounded`. Applied to
 * complete voicings only, so the budget counts the same leaves either way.
 *
 * Budget: the search stops after `maxCandidates` leaves, where a leaf is
 * either a complete assignment of every string (evaluated in full) or a
 * partial assignment cut by a rule. With a `clock` it also stops once
 * `budgetMs` has passed, checked at every leaf. Without a clock the run is
 * deterministic.
 */
export function find(inst: Instrument, info: ChordInfo, budget: FinderBudget): Scored[] {
  const n = inst.tuning.length;
  const open = inst.tuning.map((t) => t + inst.capo);
  const out: Scored[] = [];
  const frets: (FretNumber | null)[] = Array.from({ length: n }, () => null);
  const counts = Array.from({ length: 12 }, () => 0);
  const minStrings = minSounded(info, n);
  const start = budget.clock?.();
  let leaves = 0;
  let stopped = false;

  const leaf = (): boolean => {
    leaves++;
    if (leaves >= budget.maxCandidates) stopped = true;
    if (!stopped && budget.clock !== undefined && start !== undefined) {
      if (budget.clock() - start >= budget.budgetMs) stopped = true;
    }
    return stopped;
  };

  for (const w of windowOrder(inst.frets)) {
    if (stopped) break;
    const hiFret = w === 0 ? 0 : Math.min(inst.frets, w + maxSpan(inst, w) - 1);
    // Options per string: fretted chord tones in the window, then open, then muted.
    const options: (number | null)[][] = open.map((o) => {
      const list: (number | null)[] = [];
      if (w > 0) for (let f = w; f <= hiFret; f++) if (info.allowed[mod12(o + f)]) list.push(f);
      if (info.allowed[mod12(o)]) list.push(0);
      list.push(null);
      return list;
    });
    // Lowest pitch each run of remaining strings can reach.
    const floor: number[] = Array.from({ length: n + 1 }, () => Infinity);
    for (let i = 0; i < n; i++) {
      const o = open[i] as number;
      const low = info.allowed[mod12(o)] ? o : o + Math.max(w, 1);
      floor[i + 1] = Math.min(floor[i] as number, low);
    }

    // phase 0: nothing sounded yet; 1: sounding; 2: muted after sounding.
    const dfs = (i: number, phase: number, missing: number, atW: number, above: number, low: number): void => {
      if (stopped) return;
      if (i < 0) {
        if (atW === 0 && w > 0) {
          leaf();
          return;
        }
        const s = evaluate(inst, info, frets);
        if (s !== null && frets.filter((f) => f !== null).length >= minStrings) out.push(s);
        leaf();
        return;
      }
      for (const f of options[i] as (number | null)[]) {
        if (stopped) return;
        if (f === null) {
          frets[i] = null;
          const next = phase === 1 ? 2 : phase;
          if (missing > i || (next === 2 && (missing > 0 || (atW === 0 && w > 0)))) {
            if (leaf()) return;
            continue;
          }
          dfs(i - 1, next, missing, atW, above, low);
          continue;
        }
        if (phase === 2) continue;
        const m = (open[i] as number) + f;
        const p = mod12(m);
        const isNew = counts[p] === 0;
        const nMissing = missing - (isNew && info.required.includes(p) ? 1 : 0);
        const nAtW = atW + (f === w && w > 0 ? 1 : 0);
        const nAbove = above + (f > w ? 1 : 0);
        const nLow = Math.min(low, m);
        const cut =
          nMissing > i ||
          nAbove + (nAtW > 0 ? 1 : 0) > 4 ||
          (nLow <= (floor[i] as number) && mod12(nLow) !== info.bassPc);
        if (cut) {
          if (leaf()) return;
          continue;
        }
        frets[i] = f;
        counts[p] = (counts[p] ?? 0) + 1;
        dfs(i - 1, 1, nMissing, nAtW, nAbove, nLow);
        counts[p] = (counts[p] ?? 0) - 1;
        frets[i] = null;
      }
    };
    dfs(n - 1, 0, info.required.length, 0, 0, Infinity);
  }
  return out;
}
