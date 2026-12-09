import type {
  Note,
  Result,
  Score,
  ScoreEvent,
  StrumChar,
  StrumPattern,
  StrumScoreFailure,
  StrumScoreOptions,
  Voicing,
} from "@gt/contracts";
import { scoreFromEvents } from "@gt/score";
import { barTicks, hand, slotSpans, slotsPerBar } from "./pattern.js";

/**
 * Target time between consecutive strings of a strum, in milliseconds. The
 * total spread is capped at half the slot, so for short slots (fast tempo or
 * fine subdivisions) the per-string gap shrinks below the 15 to 25 ms window.
 */
const STRING_GAP_MS = 20;

const TICKS_PER_QUARTER = 960;
/** Most bars `strumScore` renders; larger `opts.bars` returns `invalid-pattern`. */
const MAX_BARS = 1000;
const CHARS = "DUdupxbs.";

/**
 * How many of the sounded strings an upstroke plays, highest-pitched first:
 * all of up to 3, otherwise the top `max(3, n - 2)` (4 of 6, 3 of 5, 3 of 4).
 */
function upstrokeCount(n: number): number {
  return n <= 3 ? n : Math.max(3, n - 2);
}

function validPattern(p: StrumPattern): boolean {
  if (p.bars.length === 0) return false;
  const expected = slotsPerBar(p);
  if (!Number.isInteger(expected) || expected < 1) return false;
  return p.bars.every((bar) => bar.length === expected && [...bar].every((c) => CHARS.includes(c)));
}

/**
 * Render a pattern as a strummed Score from a voicing. Each contact slot is
 * one beat whose notes are listed in the order the pick reaches the strings:
 * a downstroke goes low to high over all sounded strings, an upstroke high to
 * low over the top few (see `upstrokeCount`), `b` plays only the lowest
 * sounded string, `x` plays dead notes. `strum.spread` is the whole strum in
 * ticks: 20 ms per string gap converted at `bpm` (about 29 ticks at 90 bpm),
 * capped at half the slot (so the per-string gap shrinks for short slots).
 * Pattern bars repeat to fill `opts.bars`, capped at 1,000; more returns
 * `invalid-pattern`.
 * @public
 */
export function strumScore(
  pattern: StrumPattern,
  voicing: Voicing,
  opts: StrumScoreOptions,
): Result<Score, StrumScoreFailure> {
  const { instrument, bpm } = opts;
  if (!validPattern(pattern)) return { ok: false, reason: "invalid-pattern" };
  if (!Number.isFinite(bpm) || bpm <= 0 || !Number.isInteger(opts.bars) || opts.bars < 1 || opts.bars > MAX_BARS) {
    return { ok: false, reason: "invalid-pattern" };
  }
  // Sounded strings, lowest-pitched (highest string number) first.
  const sounded: { string: number; fret: number }[] = [];
  voicing.frets.forEach((fret, i) => {
    if (fret !== null && i < instrument.tuning.length) sounded.push({ string: i + 1, fret });
  });
  sounded.sort((a, b) => b.string - a.string);
  if (sounded.length === 0) return { ok: false, reason: "empty-voicing" };

  const h = hand(pattern);
  const perBar = slotsPerBar(pattern);
  const spans = slotSpans(pattern, perBar);
  const bt = barTicks(pattern.meter);
  const gapTicks = Math.max(1, Math.round(STRING_GAP_MS * bpm * (TICKS_PER_QUARTER / 60000)));

  const events: ScoreEvent[] = [];
  let first = true;
  for (let b = 0; b < opts.bars; b++) {
    const patBar = b % pattern.bars.length;
    for (let j = 0; j < perBar; j++) {
      const slot = h.slots[patBar * perBar + j];
      const span = spans[j];
      if (!slot || !span || !slot.contact) continue;
      const dir = slotDir(slot.symbol, slot.dir);
      const picked = pickStrings(slot.symbol, dir, sounded);
      const notes = picked.map((s) => makeNote(s, slot.symbol, slot.accent, instrument));
      const spread = Math.min((picked.length - 1) * gapTicks, Math.floor(span.length / 2));
      const event: ScoreEvent = {
        tick: b * bt + span.offset,
        duration: span.length,
        notes,
        strum: { dir, spread: picked.length > 1 ? spread : 0 },
      };
      if (first && opts.chord) event.chord = opts.chord;
      first = false;
      events.push(event);
    }
  }

  const built = scoreFromEvents(events, {
    title: "Strumming",
    instrument,
    timeSig: pattern.meter,
    bpm,
    generator: "strum",
    bars: opts.bars,
  });
  if (!built.ok) return { ok: false, reason: "invalid-pattern", message: built.reason };
  return built;
}

function slotDir(symbol: StrumChar, pendulum: "down" | "up"): "down" | "up" {
  if (symbol === "D" || symbol === "d") return "down";
  if (symbol === "U" || symbol === "u") return "up";
  return pendulum;
}

function pickStrings(
  symbol: StrumChar,
  dir: "down" | "up",
  sounded: { string: number; fret: number }[],
): { string: number; fret: number }[] {
  if (symbol === "b") return sounded.slice(0, 1);
  if (dir === "down") return sounded;
  // Upstroke: the highest-pitched strings only, played high to low.
  return sounded.slice(sounded.length - upstrokeCount(sounded.length)).reverse();
}

function makeNote(
  s: { string: number; fret: number },
  symbol: StrumChar,
  accented: boolean,
  instrument: StrumScoreOptions["instrument"],
): Note {
  const midi = (instrument.tuning[s.string - 1] ?? 0) + instrument.capo + s.fret;
  return {
    string: s.string,
    fret: s.fret,
    midi,
    palmMute: symbol === "p",
    letRing: false,
    dead: symbol === "x",
    ghost: symbol === "d" || symbol === "u",
    staccato: symbol === "s" || symbol === "x",
    accent: accented ? 1 : 0,
    tap: false,
  };
}
