import type {
  HandResult,
  HandSlot,
  ParsePatternOptions,
  Result,
  StrumChar,
  StrumParseFailure,
  StrumPattern,
  StrumStrike,
  StrumWarning,
  TimeSignature,
} from "@gt/contracts";

const CHARS: ReadonlySet<string> = new Set(["D", "U", "d", "u", "x", "p", "b", "s", "."]);

const STRIKES: Readonly<Record<StrumChar, StrumStrike>> = {
  D: "full",
  U: "full",
  d: "light",
  u: "light",
  x: "chuck",
  p: "palm",
  b: "bass",
  s: "staccato",
  ".": "none",
};

const TICKS_PER_QUARTER = 960;

function isCompound(meter: TimeSignature): boolean {
  return meter[1] === 8 && meter[0] > 3 && meter[0] % 3 === 0;
}

/** Beats per bar: in compound meters (6/8, 9/8, 12/8) a beat is a dotted quarter. */
function beatsPerBar(meter: TimeSignature): number {
  return isCompound(meter) ? meter[0] / 3 : meter[0];
}

/** Ticks in one beat. */
function beatTicks(meter: TimeSignature): number {
  return isCompound(meter) ? (TICKS_PER_QUARTER * 3) / 2 : (TICKS_PER_QUARTER * 4) / meter[1];
}

/** Ticks in one bar. */
export function barTicks(meter: TimeSignature): number {
  return beatsPerBar(meter) * beatTicks(meter);
}

/** Slots in one bar. */
export function slotsPerBar(p: Pick<StrumPattern, "meter" | "slotsPerBeat">): number {
  return beatsPerBar(p.meter) * p.slotsPerBeat;
}

function clampSwing(swing: number): number {
  if (!Number.isFinite(swing)) return 50;
  return Math.min(75, Math.max(50, swing));
}

/** Swing as a fraction; 66.5 to 66.9 snaps to exactly 2/3 so triplet swing lands on whole ticks. */
function swingFraction(swing: number): number {
  const s = clampSwing(swing);
  return s >= 66.5 && s <= 66.9 ? 2 / 3 : s / 100;
}

/**
 * Parse pattern text. Bars are separated by `|` or whitespace; each bar must
 * have exactly one character per slot.
 *
 * Options are validated at runtime: `slotsPerBeat` must be 2, 3 or 4, the
 * meter numerator a positive integer up to 32 and the denominator one of
 * 1, 2, 4, 8, 16, 32. Anything else returns the typed failure
 * `wrong-slot-count` (the closest existing parse failure code: the meter and
 * slot grid do not give a supported slot count). A pattern returned by this
 * function never makes `slotTicks` or `countLabels` throw.
 * @public
 */
export function parsePattern(
  text: string,
  opts: ParsePatternOptions,
): Result<StrumPattern, StrumParseFailure> {
  const [num, den] = opts.meter;
  if (
    ![2, 3, 4].includes(opts.slotsPerBeat) ||
    !Number.isInteger(num) ||
    num < 1 ||
    num > 32 ||
    ![1, 2, 4, 8, 16, 32].includes(den)
  ) {
    return { ok: false, reason: "wrong-slot-count", message: "unsupported meter or slotsPerBeat" };
  }
  const bars = text.split(/[|\s]+/).filter((b) => b.length > 0);
  if (bars.length === 0) return { ok: false, reason: "empty-pattern" };
  for (const bar of bars) {
    for (const ch of bar) {
      if (!CHARS.has(ch)) {
        return { ok: false, reason: "unknown-symbol", message: `unknown symbol "${ch}"` };
      }
    }
  }
  const expected = slotsPerBar(opts);
  if (!Number.isInteger(expected) || expected < 1) {
    return { ok: false, reason: "wrong-slot-count", message: "meter has no whole slot count" };
  }
  for (const bar of bars) {
    if (bar.length !== expected) {
      return {
        ok: false,
        reason: "wrong-slot-count",
        message: `bar "${bar}" has ${bar.length} slots, expected ${expected}`,
      };
    }
  }
  return {
    ok: true,
    value: {
      meter: [opts.meter[0], opts.meter[1]],
      slotsPerBeat: opts.slotsPerBeat,
      swing: clampSwing(opts.swing ?? 50),
      bars,
      tripletHand: opts.tripletHand ?? "alternate",
    },
  };
}

/** Tick offset of slot `j` from the start of its bar. */
function slotOffset(p: StrumPattern, j: number): number {
  const bt = beatTicks(p.meter);
  const spb = p.slotsPerBeat;
  const beat = Math.floor(j / spb);
  const k = j % spb;
  const f = swingFraction(p.swing);
  let within: number;
  if (spb === 2) within = k === 0 ? 0 : bt * f;
  else if (spb === 3) within = (bt * k) / 3;
  else {
    const half = bt / 2;
    within = Math.floor(k / 2) * half + (k % 2 === 1 ? half * f : 0);
  }
  return beat * bt + Math.round(within);
}

/**
 * Tick of every slot across all bars of the pattern, from the start of the
 * pattern, at 960 ppq. Swing applies to 2 and 4 slots per beat (the second
 * slot of each eighth or sixteenth pair); triplet slots are evenly spaced.
 * @public
 */
export function slotTicks(pattern: StrumPattern): number[] {
  const bt = barTicks(pattern.meter);
  const out: number[] = [];
  pattern.bars.forEach((bar, b) => {
    for (let j = 0; j < bar.length; j++) out.push(b * bt + slotOffset(pattern, j));
  });
  return out;
}

/** Start tick within the bar and length in ticks of every slot of one bar. */
export function slotSpans(pattern: StrumPattern, slots: number): { offset: number; length: number }[] {
  const bt = barTicks(pattern.meter);
  const offsets = Array.from({ length: slots }, (_, j) => slotOffset(pattern, j));
  return offsets.map((offset, j) => ({ offset, length: (offsets[j + 1] ?? bt) - offset }));
}

function isChar(c: string | undefined): c is StrumChar {
  return c !== undefined && CHARS.has(c);
}

/**
 * The strumming hand: per slot, the pendulum direction and whether the hand
 * touches the strings. The hand swings down on even slots of a bar and up on
 * odd ones (it restarts down on every bar line). With three slots per beat
 * and `tripletHand: "reset"` every beat starts with a down swing instead.
 * A written `D`/`d` on an up swing, or `U`/`u` on a down swing, is a warning.
 * @public
 */
export function hand(pattern: StrumPattern): HandResult {
  const slots: HandSlot[] = [];
  const warnings: StrumWarning[] = [];
  const accents = new Set(pattern.accents ?? []);
  let index = 0;
  pattern.bars.forEach((bar, b) => {
    for (let j = 0; j < bar.length; j++) {
      const ch = bar[j];
      const symbol: StrumChar = isChar(ch) ? ch : ".";
      const phase = pattern.slotsPerBeat === 3 && pattern.tripletHand === "reset" ? j % 3 : j;
      const dir = phase % 2 === 0 ? "down" : "up";
      if ((symbol === "D" || symbol === "d") && dir === "up") {
        warnings.push({
          code: "direction-contradicts-pendulum",
          slot: index,
          message: `slot ${index}: down strum written on an up swing`,
        });
      } else if ((symbol === "U" || symbol === "u") && dir === "down") {
        warnings.push({
          code: "direction-contradicts-pendulum",
          slot: index,
          message: `slot ${index}: up strum written on a down swing`,
        });
      }
      slots.push({
        index,
        bar: b,
        dir,
        contact: symbol !== ".",
        symbol,
        strike: STRIKES[symbol],
        accent: accents.has(index),
      });
      index++;
    }
  });
  return { slots, warnings };
}

/**
 * Count label of every slot across all bars: "1 + 2 +" for eighths,
 * "1 e + a" for sixteenths and "1 + a" for triplets.
 * @public
 */
export function countLabels(pattern: StrumPattern): string[] {
  const subs: Record<2 | 3 | 4, string[]> = {
    2: ["", "+"],
    3: ["", "+", "a"],
    4: ["", "e", "+", "a"],
  };
  const sub = subs[pattern.slotsPerBeat];
  const out: string[] = [];
  for (const bar of pattern.bars) {
    for (let j = 0; j < bar.length; j++) {
      const k = j % pattern.slotsPerBeat;
      out.push(k === 0 ? String(Math.floor(j / pattern.slotsPerBeat) + 1) : (sub[k] ?? ""));
    }
  }
  return out;
}
