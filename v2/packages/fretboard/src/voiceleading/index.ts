import type {
  ChordSymbol,
  VoiceLeadingFailure,
  VoiceLeadingFailureDetail,
  VoiceLeadingOptions,
  VoiceLeadingOutcome,
  Voicing,
  VoicingLock,
} from "@gt/contracts";

/** Cost per fret the hand position travels. */
const W_DISTANCE = 1.0;
/** Cost per string whose fretted note changes. */
const W_CHANGE = 0.5;
/** Credit per string that keeps the same fretted note (a pivot finger). */
const W_PIVOT = 1.0;
/** `base(c)` spans 0 (easiest candidate of its chord) to this (hardest). */
const BASE_MAX = 2;
/** Costs closer than this are equal; ties then break deterministically. */
const EPS = 1e-9;

/**
 * Hand position of a voicing: its lowest fretted fret (open and muted strings
 * do not place the hand), or `null` when no string is fretted.
 */
function handPosition(v: Voicing): number | null {
  let lo: number | null = null;
  for (const f of v.frets) if (f !== null && f > 0 && (lo === null || f < lo)) lo = f;
  return lo;
}

/**
 * Cost of changing from voicing `p` to voicing `c`:
 * 1.0 x frets between the hand positions (0 when either voicing frets
 * nothing, since open strings do not move the hand)
 * + 0.5 x strings whose fretted note changes (fretted on at least one side,
 * different fret or muted/open on the other)
 * - 1.0 x strings fretted at the same fret in both (pivot fingers).
 * Symmetric in `p` and `c`; can be negative.
 */
function move(p: Voicing, c: Voicing): number {
  const pp = handPosition(p);
  const cp = handPosition(c);
  const distance = pp === null || cp === null ? 0 : Math.abs(pp - cp);
  let changed = 0;
  let pivots = 0;
  const n = Math.max(p.frets.length, c.frets.length);
  for (let i = 0; i < n; i++) {
    const a = p.frets[i] ?? null;
    const b = c.frets[i] ?? null;
    const aFretted = a !== null && a > 0;
    const bFretted = b !== null && b > 0;
    if (aFretted && bFretted && a === b) pivots++;
    else if ((aFretted || bFretted) && a !== b) changed++;
  }
  return W_DISTANCE * distance + W_CHANGE * changed - W_PIVOT * pivots;
}

/**
 * The finder's rank score of each candidate, scaled linearly within its chord
 * to 0..BASE_MAX (all 0 when they tie). A non-finite difficulty (NaN or
 * infinite) counts as the worst finite difficulty in the layer, or 0 when none
 * is finite, before scaling.
 */
function baseCosts(layer: readonly Voicing[]): number[] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of layer) {
    if (!Number.isFinite(v.difficulty)) continue;
    if (v.difficulty < lo) lo = v.difficulty;
    if (v.difficulty > hi) hi = v.difficulty;
  }
  if (hi === -Infinity) return layer.map(() => 0);
  return layer.map((v) => {
    const d = Number.isFinite(v.difficulty) ? v.difficulty : hi;
    return hi > lo ? (BASE_MAX * (d - lo)) / (hi - lo) : 0;
  });
}

function cloneVoicing(v: Voicing): Voicing {
  return {
    ...v,
    frets: [...v.frets],
    fingers: [...v.fingers],
    barres: v.barres.map((b) => ({ ...b })),
    toneRoles: [...v.toneRoles],
    omitted: [...v.omitted],
  };
}

function fail(
  reason: VoiceLeadingFailure,
  message: string,
  detail?: VoiceLeadingFailureDetail,
): VoiceLeadingOutcome {
  return detail === undefined ? { ok: false, reason, message } : { ok: false, reason, message, detail };
}

const isIndex = (x: number, length: number): boolean => Number.isInteger(x) && x >= 0 && x < length;

interface Path {
  cost: number;
  picks: number[];
  /** Some move on the path is at least the threshold. */
  reached: boolean;
}

/**
 * Shortest path through the layered graph:
 * `cost[i][c] = base(c) + min over p of (cost[i-1][p] + move(p, c))`.
 * `first` and `last` pin the end layers. With a `threshold` each node carries
 * two states, whether a move of at least `threshold` has been taken yet; at
 * equal cost the path that took one is preferred. Ties otherwise go to the
 * lowest predecessor index, then the lowest final index.
 */
function shortestPath(
  allowed: readonly number[][],
  base: readonly number[][],
  moves: readonly number[][][],
  first: number | null,
  last: number | null,
  threshold: number | null,
): Path | null {
  const n = allowed.length;
  const states = threshold === null ? 1 : 2;
  // cost[i][c][s] and parent[i][c][s] = predecessor index * 2 + state.
  const cost: number[][][] = [];
  const parent: number[][][] = [];
  for (let i = 0; i < n; i++) {
    const k = (base[i] as number[]).length;
    cost.push(Array.from({ length: k }, () => Array.from({ length: states }, () => Infinity)));
    parent.push(Array.from({ length: k }, () => Array.from({ length: states }, () => -1)));
  }
  const cost0 = cost[0] as number[][];
  for (const c of allowed[0] as number[]) {
    if (first !== null && c !== first) continue;
    (cost0[c] as number[])[0] = (base[0] as number[])[c] as number;
  }
  for (let i = 1; i < n; i++) {
    const prev = cost[i - 1] as number[][];
    const here = cost[i] as number[][];
    const par = parent[i] as number[][];
    const m = moves[i] as number[][];
    for (const c of allowed[i] as number[]) {
      if (i === n - 1 && last !== null && c !== last) continue;
      const bc = (base[i] as number[])[c] as number;
      const hc = here[c] as number[];
      const pc = par[c] as number[];
      for (const p of allowed[i - 1] as number[]) {
        const mv = (m[p] as number[])[c] as number;
        const big = threshold !== null && mv >= threshold - EPS;
        for (let s = 0; s < states; s++) {
          const from = (prev[p] as number[])[s] as number;
          if (from === Infinity) continue;
          const to = big ? 1 : s;
          const total = from + mv + bc;
          if (total < (hc[to] as number) - EPS) {
            hc[to] = total;
            pc[to] = p * 2 + s;
          }
        }
      }
    }
  }
  let bestC = -1;
  let bestS = 0;
  let best = Infinity;
  const end = cost[n - 1] as number[][];
  for (const c of allowed[n - 1] as number[]) {
    for (let s = states - 1; s >= 0; s--) {
      const v = (end[c] as number[])[s] as number;
      if (v < best - EPS) {
        best = v;
        bestC = c;
        bestS = s;
      }
    }
  }
  if (bestC < 0) return null;
  const picks = Array.from({ length: n }, () => 0);
  let c = bestC;
  let s = bestS;
  for (let i = n - 1; i >= 0; i--) {
    picks[i] = c;
    if (i === 0) break;
    const code = ((parent[i] as number[][])[c] as number[])[s] as number;
    c = Math.floor(code / 2);
    s = code % 2;
  }
  return { cost: best, picks, reached: bestS === 1 };
}

/**
 * Choose one voicing per chord across a progression so the whole sequence is
 * easiest to play: the shortest path through a layered graph (one layer per
 * chord, one node per candidate) by dynamic programming,
 * `cost[i][c] = base(c) + min over p of (cost[i-1][p] + move(p, c))`.
 *
 * `base(c)` is the candidate's `difficulty` (the finder's rank score) scaled
 * linearly within its chord to 0..2 (a non-finite difficulty counts as the
 * layer's worst finite one, or 0 if none is finite). `move(p, c)` = 1.0 x frets between the
 * two hand positions + 0.5 x strings whose fretted note changes - 1.0 x
 * strings that keep the same fret (pivot fingers). A voicing's hand position
 * is its lowest fretted fret; open strings do not place the hand, so a
 * voicing that frets nothing moves the hand 0 frets to or from anything.
 *
 * `overrides` replace a chord's candidates with the one given voicing (its
 * pick is reported as 0; a lock on an overridden chord is ignored). `locks`
 * pin a chord to one candidate. With `loop` the move from the last chord back
 * to the first is added, and is reported as `moves[0]`. Among cycles of equal
 * minimum cost, one whose closing move is not strictly the largest move of
 * the cycle is preferred (NK-VL-5). Loop cost: the DP runs once per pair of
 * first and last candidate, O(k^2 x n x k^2) for n chords of k candidates;
 * without `loop` it is O(n x k^2).
 *
 * Failures, checked in this order: `length-mismatch` when the two lists
 * differ in length or a lock or override names a chord index outside the
 * list (no detail); `no-candidates` for the first chord with no candidates
 * and no override; `invalid-lock` for a lock whose candidate index is out of
 * range or two locks pinning one chord to different candidates. Both carry
 * the chord and its index as `detail`.
 *
 * Pure: inputs are not mutated, the result holds copies of the chosen
 * voicings, and equal-cost ties break the same way every time (lowest
 * candidate index first).
 * @public
 */
export function selectVoicings(
  chords: readonly ChordSymbol[],
  candidatesPerChord: readonly (readonly Voicing[])[],
  opts: VoiceLeadingOptions = {},
): VoiceLeadingOutcome {
  const n = chords.length;
  if (candidatesPerChord.length !== n) {
    return fail("length-mismatch", `${n} chords but ${candidatesPerChord.length} candidate lists`);
  }
  const locks: readonly VoicingLock[] = opts.locks ?? [];
  const overrides = opts.overrides ?? [];
  for (const x of [...locks, ...overrides]) {
    if (!isIndex(x.chord, n)) return fail("length-mismatch", `chord index ${x.chord} is outside the chord list`);
  }
  const detail = (i: number): VoiceLeadingFailureDetail => ({ chordIndex: i, chord: chords[i] as ChordSymbol });

  const overridden = new Map<number, Voicing>();
  for (const o of overrides) overridden.set(o.chord, o.voicing);
  const layers: (readonly Voicing[])[] = [];
  for (let i = 0; i < n; i++) {
    const o = overridden.get(i);
    const layer = o === undefined ? (candidatesPerChord[i] as readonly Voicing[]) : [o];
    if (layer.length === 0) return fail("no-candidates", `chord ${i} has no candidates`, detail(i));
    layers.push(layer);
  }

  const pinned = new Map<number, number>();
  for (const l of locks) {
    if (overridden.has(l.chord)) continue;
    const size = (layers[l.chord] as readonly Voicing[]).length;
    if (!isIndex(l.candidate, size)) {
      return fail("invalid-lock", `chord ${l.chord} has no candidate ${l.candidate}`, detail(l.chord));
    }
    const prior = pinned.get(l.chord);
    if (prior !== undefined && prior !== l.candidate) {
      return fail("invalid-lock", `chord ${l.chord} is locked to two candidates`, detail(l.chord));
    }
    pinned.set(l.chord, l.candidate);
  }

  if (n === 0) return { ok: true, value: { picks: [], voicings: [], cost: 0, moves: [] } };

  const allowed = layers.map((layer, i) => {
    const pin = pinned.get(i);
    return pin === undefined ? layer.map((_, c) => c) : [pin];
  });
  const base = layers.map(baseCosts);
  // moves[i][p][c]: from candidate p of chord i-1 to candidate c of chord i,
  // computed only for allowed pairs (a locked chord needs one row or column).
  const moves: number[][][] = layers.map((layer, i) => {
    if (i === 0) return [];
    const prev = layers[i - 1] as readonly Voicing[];
    const m = prev.map(() => layer.map(() => 0));
    for (const p of allowed[i - 1] as number[]) {
      for (const c of allowed[i] as number[]) (m[p] as number[])[c] = move(prev[p] as Voicing, layer[c] as Voicing);
    }
    return m;
  });

  let picks: number[];
  let cost: number;
  let closing = 0;
  if (opts.loop !== true) {
    const path = shortestPath(allowed, base, moves, null, null, null);
    if (path === null) throw new Error("unreachable: every layer has a candidate");
    picks = path.picks;
    cost = path.cost;
  } else {
    let best: { cost: number; picks: number[]; closing: number; strict: boolean } | null = null;
    const firstLayer = layers[0] as readonly Voicing[];
    const lastLayer = layers[n - 1] as readonly Voicing[];
    for (const f of allowed[0] as number[]) {
      for (const l of allowed[n - 1] as number[]) {
        if (n === 1 && l !== f) continue;
        const close = move(lastLayer[l] as Voicing, firstLayer[f] as Voicing);
        // With one chord the closing move is the only move, never strictly the largest.
        const path = shortestPath(allowed, base, moves, f, l, n === 1 ? null : close);
        if (path === null) continue;
        const total = path.cost + close;
        const strict = n > 1 && !path.reached;
        if (
          best === null ||
          total < best.cost - EPS ||
          (total <= best.cost + EPS && !strict && best.strict)
        ) {
          best = { cost: total, picks: path.picks, closing: close, strict };
        }
      }
    }
    if (best === null) throw new Error("unreachable: every layer has a candidate");
    picks = best.picks;
    cost = best.cost;
    closing = best.closing;
  }

  const outMoves = picks.map((c, i) =>
    i === 0 ? closing : (((moves[i] as number[][])[picks[i - 1] as number] as number[])[c] as number),
  );
  return {
    ok: true,
    value: {
      picks,
      voicings: picks.map((c, i) => cloneVoicing((layers[i] as readonly Voicing[])[c] as Voicing)),
      cost,
      moves: outMoves,
    },
  };
}
