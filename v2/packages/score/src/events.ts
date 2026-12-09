import type {
  Beat,
  MasterBar,
  Note,
  Result,
  Score,
  ScoreEvent,
  ScoreFromEventsFailure,
  ScoreFromEventsMeta,
  Track,
} from "@gt/contracts";
import { makeInstrument } from "@gt/fretboard";
import { MAX_BARS, MAX_FRET, barTicks, clone, intIn } from "./common.js";

type Failure = { ok: false; reason: ScoreFromEventsFailure; message: string };

function fail(reason: ScoreFromEventsFailure, message: string): Failure {
  return { ok: false, reason, message };
}

const BEAT_UNITS = [1, 2, 4, 8, 16, 32, 64];

/** One beat of the output together with the piece of the same event before it, when tied. */
interface Entry {
  bar: number;
  beat: Beat;
  prev?: Entry;
}

/**
 * Build a single-track score from beats placed at absolute ticks, the way generators produce them.
 *
 * - Events may come in any order; they are sorted by tick. Events with no notes become rests.
 * - An event that crosses a bar line is split at each bar line, and every piece after the first
 *   carries `tieFrom` for each note (same string and fret as the piece before it). Chord, text,
 *   strum, pick, bend and slide-in stay on the first piece; `link` and slide-out move to the last;
 *   accents are not repeated on tied pieces. A `tieFrom` already on an input note is dropped (it
 *   cannot refer to bars that do not exist yet).
 * - Gaps are filled with rests, per bar, so every bar is exactly full. Grace events (`grace` set)
 *   take no bar time, may sit anywhere (even inside another event) and are placed in front of the
 *   beat at their tick.
 * - The bar count is `meta.bars`, or what the events need (at least 1), and may not exceed
 *   10,000 bars (the same cap as `unroll`); a larger `meta.bars` or events reaching past that
 *   fail with `invalid-meta` (the contract has no dedicated code) before anything is allocated. The track is
 *   `isPercussion: false`, one voice, id `track-1`.
 *
 * Fails with `invalid-meta` (bad time signature, tempo, instrument or bar count, events that do
 * not fit in `meta.bars`, or a malformed tick or duration; the contract has no separate code for
 * a malformed event, or a note whose `midi` is not `tuning[string - 1] + capo + fret`: the contract
 * says validation checks pitch rather than deriving it, so it is rejected here instead of
 * producing a score `validate` flags with `pitch-mismatch`), `events-overlap` (two events, or two notes of one event on one string,
 * sounding together) and `fret-out-of-range` (a fret outside 0 to the instrument's frets, or a
 * string the instrument does not have).
 * @public
 */
export function scoreFromEvents(
  events: readonly ScoreEvent[],
  meta: ScoreFromEventsMeta,
): Result<Score, ScoreFromEventsFailure> {
  const inst = makeInstrument(meta.instrument.tuning, meta.instrument.capo, meta.instrument.frets);
  if (!inst.ok) return fail("invalid-meta", `instrument: ${inst.reason}`);
  const instrument = inst.value;
  const [beatCount, unit] = meta.timeSig;
  if (!Number.isInteger(beatCount) || beatCount < 1 || !BEAT_UNITS.includes(unit)) {
    return fail("invalid-meta", `time signature ${beatCount}/${unit} is not supported`);
  }
  if (!Number.isFinite(meta.bpm) || meta.bpm <= 0) return fail("invalid-meta", `tempo ${meta.bpm} is not positive`);
  if (meta.bars !== undefined && !(Number.isInteger(meta.bars) && meta.bars >= 1)) {
    return fail("invalid-meta", `bars ${meta.bars} is not a whole number from 1`);
  }
  if (meta.bars !== undefined && meta.bars > MAX_BARS) {
    return fail("invalid-meta", `bars ${meta.bars} is more than the ${MAX_BARS} bar limit`);
  }
  const len = barTicks([beatCount, unit]);
  const fretLimit = Math.min(instrument.frets, MAX_FRET);

  // Check events.
  for (const [i, e] of events.entries()) {
    const isGrace = e.grace !== undefined;
    if (!Number.isInteger(e.tick) || e.tick < 0) return fail("invalid-meta", `event ${i}: tick ${e.tick} is not a whole number from 0`);
    if (!Number.isInteger(e.duration) || e.duration < (isGrace ? 0 : 1)) {
      return fail("invalid-meta", `event ${i}: duration ${e.duration} is not a positive whole number`);
    }
    const strings = new Set<number>();
    for (const n of e.notes) {
      if (!intIn(n.string, 1, instrument.tuning.length)) {
        return fail("fret-out-of-range", `event ${i}: string ${n.string} does not exist on this instrument`);
      }
      if (!intIn(n.fret, 0, fretLimit)) return fail("fret-out-of-range", `event ${i}: fret ${n.fret} is outside 0 to ${fretLimit}`);
      const expected = (instrument.tuning[n.string - 1] as number) + instrument.capo + n.fret;
      if (n.midi !== expected) {
        return fail("invalid-meta", `event ${i}: string ${n.string} fret ${n.fret} sounds MIDI ${expected}, the note says ${n.midi}`);
      }
      if (strings.has(n.string)) return fail("events-overlap", `event ${i}: two notes on string ${n.string} at once`);
      strings.add(n.string);
    }
  }

  const graces = events.filter((e) => e.grace !== undefined).sort((a, b) => a.tick - b.tick);
  const mains = events.filter((e) => e.grace === undefined).sort((a, b) => a.tick - b.tick);
  for (let i = 1; i < mains.length; i++) {
    const prev = mains[i - 1] as ScoreEvent;
    const cur = mains[i] as ScoreEvent;
    if (cur.tick < prev.tick + prev.duration) {
      return fail("events-overlap", `events at ticks ${prev.tick} and ${cur.tick} overlap`);
    }
  }

  let needed = 1;
  for (const e of mains) needed = Math.max(needed, Math.ceil((e.tick + e.duration) / len));
  for (const e of graces) needed = Math.max(needed, Math.floor(e.tick / len) + 1);
  if (needed > MAX_BARS) return fail("invalid-meta", `events need ${needed} bars, more than the ${MAX_BARS} bar limit`);
  const nBars = meta.bars ?? needed;
  if (needed > nBars) return fail("invalid-meta", `events need ${needed} bars, meta.bars is ${nBars}`);

  // Cut events into bar-sized pieces.
  const perBar: Entry[][] = Array.from({ length: nBars }, () => []);
  for (const e of mains) {
    let t = e.tick;
    const end = e.tick + e.duration;
    let prev: Entry | undefined;
    while (t < end) {
      const bar = Math.floor(t / len);
      const pieceEnd = Math.min(end, (bar + 1) * len);
      const isFirst = prev === undefined;
      const isLast = pieceEnd === end;
      const beat = makePiece(e, t - bar * len, pieceEnd - t, isFirst, isLast);
      const entry: Entry = prev === undefined || e.notes.length === 0 ? { bar, beat } : { bar, beat, prev };
      perBar[bar]?.push(entry);
      prev = entry;
      t = pieceEnd;
    }
  }

  // Fill gaps with rests, merge graces, and number the beats.
  const bars: Beat[][] = [];
  const location = new Map<Beat, { bar: number; index: number }>();
  const entries: Entry[] = [];
  for (let b = 0; b < nBars; b++) {
    const list = perBar[b] as Entry[];
    const timed: Beat[] = [];
    let cursor = 0;
    for (const entry of list) {
      if (entry.beat.tick > cursor) timed.push(restBeat(cursor, entry.beat.tick - cursor));
      timed.push(entry.beat);
      cursor = entry.beat.tick + entry.beat.duration;
    }
    if (cursor < len) timed.push(restBeat(cursor, len - cursor));
    const extra: Beat[] = graces
      .filter((g) => Math.floor(g.tick / len) === b)
      .map((g) => makeGrace(g, g.tick - b * len));
    const merged = [...extra, ...timed].sort((x, y) => x.tick - y.tick || Number(y.grace !== undefined) - Number(x.grace !== undefined));
    merged.forEach((beat, index) => location.set(beat, { bar: b, index }));
    bars.push(merged);
    entries.push(...list);
  }
  for (const entry of entries) {
    const from = entry.prev === undefined ? undefined : location.get(entry.prev.beat);
    if (from === undefined) continue;
    for (const note of entry.beat.notes) note.tieFrom = { bar: from.bar, voice: 0, beat: from.index, string: note.string };
  }

  const masterBars: MasterBar[] = [];
  for (let b = 0; b < nBars; b++) {
    const mb: MasterBar = { timeSig: [beatCount, unit], tempoChanges: b === 0 ? [{ tick: 0, bpm: meta.bpm }] : [] };
    if (b === 0 && meta.key !== undefined) mb.key = clone(meta.key);
    masterBars.push(mb);
  }
  const track: Track = {
    id: "track-1",
    name: meta.trackName ?? "Track 1",
    instrument,
    bars: bars.map((beats) => ({ voices: [beats] })),
    isPercussion: false,
  };
  return {
    ok: true,
    value: { title: meta.title, tracks: [track], masterBars, source: { kind: "generated", generator: meta.generator } },
  };
}

function restBeat(tick: number, duration: number): Beat {
  return { tick, duration, notes: [], rest: true };
}

function sharedFields(e: ScoreEvent): Partial<Beat> {
  const out: Partial<Beat> = {};
  if (e.strum !== undefined) out.strum = clone(e.strum);
  if (e.pick !== undefined) out.pick = e.pick;
  if (e.chord !== undefined) out.chord = clone(e.chord);
  if (e.text !== undefined) out.text = e.text;
  return out;
}

function makePiece(e: ScoreEvent, tick: number, duration: number, isFirst: boolean, isLast: boolean): Beat {
  const notes = e.notes.map((src) => pieceNote(src, isFirst, isLast));
  return {
    tick,
    duration,
    notes,
    rest: notes.length === 0,
    ...(isFirst ? sharedFields(e) : {}),
  };
}

function pieceNote(src: Note, isFirst: boolean, isLast: boolean): Note {
  const n = clone(src);
  delete n.tieFrom;
  if (!isFirst) {
    delete n.bend;
    delete n.slideIn;
    n.accent = 0;
  }
  if (!isLast) {
    delete n.link;
    delete n.slideOut;
  }
  return n;
}

function makeGrace(e: ScoreEvent, tick: number): Beat {
  const notes = e.notes.map((src) => {
    const n = clone(src);
    delete n.tieFrom;
    return n;
  });
  return {
    tick,
    duration: e.duration,
    notes,
    rest: notes.length === 0,
    ...(e.grace === undefined ? {} : { grace: e.grace }),
    ...sharedFields(e),
  };
}
