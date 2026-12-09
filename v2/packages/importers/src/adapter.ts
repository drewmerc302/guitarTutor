/**
 * The alphaTab adapter: the only module that imports alphaTab or knows its types
 * (02 section 3 rule 2, 03 section 4). It parses bytes with alphaTab and maps alphaTab's
 * model to the canonical {@link Score}.
 *
 * Where the adapter interprets alphaTab behaviour, the choice is documented at the mapping.
 * The main one (judgment call J17): beat `tick` and `duration` come from alphaTab's written
 * (display) start and duration, not from `playbackStart`/`playbackDuration` as the 03
 * section 4 table says. alphaTab's playback timing already steals 120 ticks from the previous
 * beat for a before-the-beat grace, and the compiler applies the spec's own 30-tick grace
 * steal, so playback values would apply a steal twice. For non-grace beats without feel the
 * two are equal; swing and triplet feel are recorded on {@link MasterBar} only and never baked
 * into ticks. A grace beat therefore arrives at its main beat's tick with duration 0.
 */

import * as alphaTab from "@coderline/alphatab";
import type {
  Bar,
  Beat,
  Fretted,
  Harmonic,
  ImportOptions,
  ImportResult,
  Instrument,
  Key,
  MasterBar,
  Note,
  NoteRef,
  RepeatInfo,
  RepeatJump,
  RepeatMarker,
  Score,
  ScoreFormat,
  TempoChange,
  Track,
  VibratoDepth,
} from "@gt/contracts";
import { parseChord } from "@gt/theory";
import { decodeUtf8Text } from "./detect.js";
import { MAX_NOTES, MAX_TEXT_CODE_POINTS, checkShape, positiveOr, prescanAlphaTex, prescanMusicXml, sanitiseText, tooComplex } from "./limits.js";
import type { CapFailure } from "./limits.js";
import { createSearchBudget, createStringAssigner, keyFromSignature, normaliseBend } from "./normalise.js";
import type { PitchToPlace, SearchBudget } from "./normalise.js";
import { buildReport } from "./report.js";
import type { TrackFacts } from "./report.js";
import { MAX_UNCOMPRESSED_BYTES, readZipDirectory } from "./zip.js";

type AtScore = alphaTab.model.Score;
type AtMasterBar = alphaTab.model.MasterBar;
type AtStaff = alphaTab.model.Staff;
type AtBeat = alphaTab.model.Beat;
type AtNote = alphaTab.model.Note;

const {
  AccentuationType,
  BrushType,
  Direction,
  Fingers,
  GraceType,
  HarmonicType,
  KeySignatureType,
  PickStroke,
  SlideInType,
  SlideOutType,
  TripletFeel,
  VibratoType,
} = alphaTab.model;

/** Ticks per quarter note (alphaTab's resolution and ours). */
const PPQ = 960;
/** Highest fret an instrument may have (contracts: at most 24). */
const MAX_FRETS = 24;
/** Tuning used when a stave carries none (notation-only MusicXML, percussion). */
const STANDARD_TUNING: readonly number[] = [64, 59, 55, 50, 45, 40];
/** Default time budget in milliseconds (03 section 4 rule 5). */
export const DEFAULT_TIME_BUDGET_MS = 5_000;

/** Raised inside conversion when the clock says the time budget is spent. */
class BudgetExceeded {
  readonly budgetExceeded = true;
}

const silentLogger: alphaTab.ILogger = {
  debug: () => undefined,
  warning: () => undefined,
  info: () => undefined,
  error: () => undefined,
};

/**
 * Runs `fn` with alphaTab's logging switched off (rule 4: alphaTab writes a stack trace per
 * failed file). Uses alphaTab's own logging configuration (`Logger.logLevel` and
 * `Logger.log`), never the global console, and restores both afterwards. alphaTab's logger
 * is module-global, so this is not re-entrant across threads; JavaScript runs one import at
 * a time, so that is safe.
 */
function withSilentLogging<T>(fn: () => T): T {
  const level = alphaTab.Logger.logLevel;
  const log = alphaTab.Logger.log;
  alphaTab.Logger.logLevel = alphaTab.LogLevel.None;
  alphaTab.Logger.log = silentLogger;
  try {
    return fn();
  } finally {
    alphaTab.Logger.logLevel = level;
    alphaTab.Logger.log = log;
  }
}

/**
 * alphaTab settings for untrusted input: logging off, and alphaTab's own decoding limit
 * (`importer.maxDecodingBufferSize`, which bounds each inflated zip entry by its real
 * output, a GPX container and each binary string) lowered from 128 MB to the 64 MB
 * decompression cap.
 */
function parserSettings(): alphaTab.Settings {
  const settings = new alphaTab.Settings();
  settings.core.logLevel = alphaTab.LogLevel.None;
  settings.importer.maxDecodingBufferSize = MAX_UNCOMPRESSED_BYTES;
  return settings;
}

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04] as const;
const BCFZ_MAGIC = [0x42, 0x43, 0x46, 0x5a] as const;

function hasMagic(bytes: Uint8Array, magic: readonly number[]): boolean {
  return magic.every((b, i) => bytes[i] === b);
}

/**
 * Caps checked on the raw bytes before alphaTab sees them (all bounded, linear at worst):
 * - a zip (GP7 and later, compressed MusicXML): its central directory, through
 *   `readZipDirectory` (a missing or damaged directory is `corrupt-file`, past the caps
 *   `too-complex`);
 * - a GPX `BCFZ` container: its declared decompressed size against the 64 MB cap;
 * - alphaTex and uncompressed MusicXML: the token pre-scans of bars and tracks.
 * Binary GP3 to GP5 have no cheap pre-scan; alphaTab's reader has its own loop limits, and
 * the model check after parsing applies ours.
 */
function precheck(bytes: Uint8Array, format: ScoreFormat, text: string | null): ImportResult | null {
  if (hasMagic(bytes, ZIP_MAGIC)) {
    const dir = readZipDirectory(bytes);
    if (dir.kind === "corrupt") return { ok: false, reason: "corrupt-file", message: "the zip has no readable central directory" };
    if (dir.kind === "too-complex") return { ok: false, reason: "too-complex", message: dir.message };
    return null;
  }
  if (format === "gpx" && hasMagic(bytes, BCFZ_MAGIC) && bytes.length >= 8) {
    const declared = ((bytes[4] ?? 0) | ((bytes[5] ?? 0) << 8) | ((bytes[6] ?? 0) << 16) | ((bytes[7] ?? 0) << 24)) >>> 0;
    if (declared > MAX_UNCOMPRESSED_BYTES) {
      return { ok: false, reason: "too-complex", message: `the GPX container declares more than ${MAX_UNCOMPRESSED_BYTES} bytes once decompressed` };
    }
    return null;
  }
  const cap = format === "alphatex" && text !== null ? prescanAlphaTex(text) : format === "musicxml" ? prescanMusicXml(bytes) : null;
  return cap === null ? null : { ok: false, ...cap };
}

/**
 * Parses bytes of a detected format with alphaTab, then converts. The structural pre-checks
 * run first (see `precheck`). alphaTab's parsing is synchronous and cannot be interrupted,
 * so the time budget is checked around it: before parsing (by the caller), after parsing,
 * and then throughout conversion. An alphaTab overflow error (its own decoding limit) becomes
 * `too-complex`; any other exception from alphaTab (truncated or damaged data) becomes
 * `corrupt-file`. Failure messages are fixed text and never carry file content.
 */
export function importBytes(bytes: Uint8Array, format: ScoreFormat, opts: ImportOptions, startedAt?: number): ImportResult {
  const text = format === "alphatex" ? decodeUtf8Text(bytes) : null;
  if (format === "alphatex" && text === null) {
    return { ok: false, reason: "corrupt-file", message: "the alphatex parser rejected the file as truncated or damaged" };
  }
  const early = precheck(bytes, format, text);
  if (early !== null) return early;
  let model: AtScore;
  try {
    model = withSilentLogging(() => {
      const settings = parserSettings();
      if (text !== null) return alphaTab.importer.ScoreLoader.loadAlphaTex(text, settings);
      return alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, settings);
    });
  } catch (e) {
    if (e instanceof alphaTab.io.OverflowError) {
      return { ok: false, reason: "too-complex", message: `the ${format} file exceeds the parser's decoding limit` };
    }
    return { ok: false, reason: "corrupt-file", message: `the ${format} parser rejected the file as truncated or damaged` };
  }
  return importModel(model, format, opts, startedAt);
}

/**
 * Applies the structural caps to a parsed alphaTab model before any conversion: tracks
 * (staves), master bars and their product (`checkShape`), then the total note count
 * (`maxNotes`, default {@link MAX_NOTES}; stops counting at the first note over it).
 * Exported for the adapter tests; not part of the public API.
 */
export function modelCapFailure(model: AtScore, maxNotes = MAX_NOTES): CapFailure {
  let staves = 0;
  for (const track of model.tracks) staves += track.staves.length;
  const shape = checkShape(staves, model.masterBars.length, "the file has");
  if (shape !== null) return shape;
  let notes = 0;
  for (const track of model.tracks) {
    for (const staff of track.staves) {
      for (const bar of staff.bars) {
        for (const voice of bar.voices) {
          for (const beat of voice.beats) {
            notes += beat.notes.length;
            if (notes > maxNotes) return tooComplex(`the file has more than ${maxNotes} notes (the note cap)`);
          }
        }
      }
    }
  }
  return null;
}

/**
 * Converts an alphaTab score model to a {@link Score} and its report. Exported for the
 * adapter tests, which build alphaTab models directly (IM-12); not part of the public API.
 * `timeBudgetMs` is validated as in `importScore`; a clock that returns a non-finite value
 * counts as a spent budget.
 */
export function importModel(model: AtScore, format: ScoreFormat, opts: ImportOptions, startedAt?: number): ImportResult {
  const clock = opts.clock;
  const budget = positiveOr(opts.timeBudgetMs, DEFAULT_TIME_BUDGET_MS);
  const start = startedAt ?? clock?.();
  const checkBudget = (): void => {
    if (clock === undefined) return;
    const now = clock();
    if (start === undefined || !Number.isFinite(start) || !Number.isFinite(now) || now - start > budget) throw new BudgetExceeded();
  };
  try {
    checkBudget();
    const cap = modelCapFailure(model);
    if (cap !== null) return { ok: false, ...cap };
    return convert(model, format, opts.filename, checkBudget);
  } catch (e) {
    if (e instanceof BudgetExceeded) {
      return { ok: false, reason: "import-timeout", message: `the import ran past its ${budget} ms budget` };
    }
    return { ok: false, reason: "corrupt-file", message: `the ${format} file could not be converted` };
  }
}

function convert(model: AtScore, format: ScoreFormat, filename: string | undefined, checkBudget: () => void): ImportResult {
  const staves: { staff: AtStaff; ti: number; si: number; count: number }[] = [];
  model.tracks.forEach((track, ti) => {
    track.staves.forEach((staff, si) => staves.push({ staff, ti, si, count: track.staves.length }));
  });
  if (staves.length === 0) return { ok: false, reason: "no-tracks", message: "the file contains no tracks" };

  checkBudget();
  const masterBars = convertMasterBars(model);
  const shared: SharedState = { rescaled: false, search: createSearchBudget(), checkBudget };
  const tracks: Track[] = [];
  const facts: TrackFacts[] = [];
  for (const { staff, ti, si, count } of staves) {
    checkBudget();
    const converted = convertStaff(staff, ti, si, count, masterBars, shared);
    tracks.push(converted.track);
    facts.push(converted.facts);
  }

  const score: Score = {
    title: sanitiseText(model.title),
    tracks,
    masterBars,
    source: filename === undefined ? { kind: "file", format } : { kind: "file", format, filename },
  };
  const artist = sanitiseText(model.artist);
  if (artist) score.artist = artist;
  checkBudget();
  const report = buildReport(score, format, facts, { bendUnitsRescaled: shared.rescaled }, checkBudget);
  return { ok: true, value: { score, report } };
}

/** State shared by every stave of one file. */
interface SharedState {
  /** At least one bend value went through the value guard. */
  rescaled: boolean;
  /** The file-level node budget of the string-assignment search (M2). */
  search: SearchBudget;
  /** Throws when the time budget is spent. */
  checkBudget: () => void;
}

// ---------------------------------------------------------------------------
// Master bars
// ---------------------------------------------------------------------------

/** Bar length in ticks from a time signature, as `validate` computes it. */
function barLength(num: number, den: number): number {
  return (num * 4 * PPQ) / den;
}

function convertMasterBars(model: AtScore): MasterBar[] {
  let prevKey: string | undefined;
  return model.masterBars.map((mb, i) => {
    const timeSig: [number, number] = [mb.timeSignatureNumerator, mb.timeSignatureDenominator];
    const out: MasterBar = { timeSig, tempoChanges: tempoChanges(mb, i === 0 ? model.tempo : undefined, barLength(...timeSig)) };
    const repeat = repeatInfo(mb);
    if (repeat) out.repeat = repeat;
    const section = sanitiseText(mb.section?.text) || sanitiseText(mb.section?.marker);
    if (section) out.section = section;
    // Key: bar-level key signature of the first stave (alphaTab's master-bar key is
    // deprecated). Set on bar 0 when it is not alphaTab's default C major (a file that sets
    // nothing reads as C major), and on any later bar where it changes.
    const { fifths, minor } = keySignatureAt(model, mb, i);
    const keyId = `${fifths}/${minor}`;
    const isDefault = fifths === 0 && !minor;
    if ((i === 0 && !isDefault) || (i > 0 && keyId !== prevKey)) {
      const key: Key | undefined = keyFromSignature(fifths, minor);
      if (key) out.key = key;
    }
    prevKey = keyId;
    const feel = tripletFeel(mb.tripletFeel);
    if (feel) out.tripletFeel = feel;
    return out;
  });
}

function keySignatureAt(model: AtScore, mb: AtMasterBar, i: number): { fifths: number; minor: boolean } {
  const bar = model.tracks[0]?.staves[0]?.bars[i];
  if (bar) return { fifths: bar.keySignature, minor: bar.keySignatureType === KeySignatureType.Minor };
  return { fifths: mb.keySignature, minor: mb.keySignatureType === KeySignatureType.Minor };
}

/**
 * Tempo automations at `ratioPosition` across the bar become ticks from the bar start.
 * Bar 0 always gets a tempo at tick 0: the score's initial tempo when no automation sits there.
 */
function tempoChanges(mb: AtMasterBar, initialBpm: number | undefined, length: number): TempoChange[] {
  const changes: TempoChange[] = (mb.tempoAutomations ?? [])
    .map((a) => ({ tick: Math.round(a.ratioPosition * length), bpm: a.value }))
    .filter((c) => Number.isFinite(c.tick) && Number.isFinite(c.bpm) && c.bpm > 0)
    .sort((a, b) => a.tick - b.tick);
  if (initialBpm !== undefined && (changes[0]?.tick ?? 1) !== 0) {
    changes.unshift({ tick: 0, bpm: initialBpm > 0 ? initialBpm : 120 });
  }
  return changes;
}

function repeatInfo(mb: AtMasterBar): RepeatInfo | undefined {
  const r: RepeatInfo = {};
  if (mb.isRepeatStart) r.open = true;
  // alphaTab's repeatCount is the total number of plays (alphaTex `\rc 2` plays twice).
  if (mb.repeatCount > 0) r.close = mb.repeatCount;
  const endings: number[] = [];
  for (let bit = 0; bit < 31; bit++) if ((mb.alternateEndings >> bit) & 1) endings.push(bit + 1);
  if (endings.length > 0) r.endings = endings;
  for (const d of mb.directions ?? []) {
    const marker = MARKERS.get(d);
    if (marker !== undefined && r.marker === undefined) r.marker = marker;
    const jump = JUMPS.get(d);
    if (jump !== undefined && r.jump === undefined) r.jump = jump;
  }
  return Object.keys(r).length > 0 ? r : undefined;
}

const MARKERS = new Map<alphaTab.model.Direction, RepeatMarker>([
  [Direction.TargetFine, "fine"],
  [Direction.TargetSegno, "segno"],
  [Direction.TargetSegnoSegno, "segno-segno"],
  [Direction.TargetCoda, "coda"],
  [Direction.TargetDoubleCoda, "double-coda"],
]);

const JUMPS = new Map<alphaTab.model.Direction, RepeatJump>([
  [Direction.JumpDaCapo, "da-capo"],
  [Direction.JumpDaCapoAlCoda, "da-capo-al-coda"],
  [Direction.JumpDaCapoAlDoubleCoda, "da-capo-al-double-coda"],
  [Direction.JumpDaCapoAlFine, "da-capo-al-fine"],
  [Direction.JumpDalSegno, "dal-segno"],
  [Direction.JumpDalSegnoAlCoda, "dal-segno-al-coda"],
  [Direction.JumpDalSegnoAlDoubleCoda, "dal-segno-al-double-coda"],
  [Direction.JumpDalSegnoAlFine, "dal-segno-al-fine"],
  [Direction.JumpDalSegnoSegno, "dal-segno-segno"],
  [Direction.JumpDalSegnoSegnoAlCoda, "dal-segno-segno-al-coda"],
  [Direction.JumpDalSegnoSegnoAlDoubleCoda, "dal-segno-segno-al-double-coda"],
  [Direction.JumpDalSegnoSegnoAlFine, "dal-segno-segno-al-fine"],
  // "Da Coda" / "Da Double Coda" are the to-coda jumps.
  [Direction.JumpDaCoda, "to-coda"],
  [Direction.JumpDaDoubleCoda, "to-double-coda"],
]);

function tripletFeel(feel: alphaTab.model.TripletFeel): MasterBar["tripletFeel"] {
  switch (feel) {
    case TripletFeel.Triplet8th:
      return "triplet-8th";
    case TripletFeel.Triplet16th:
      return "triplet-16th";
    case TripletFeel.Dotted8th:
      return "dotted-8th";
    case TripletFeel.Dotted16th:
      return "dotted-16th";
    case TripletFeel.Scottish8th:
      return "scottish-8th";
    case TripletFeel.Scottish16th:
      return "scottish-16th";
    default:
      return undefined;
  }
}

// ---------------------------------------------------------------------------
// Staves, bars, beats, notes
// ---------------------------------------------------------------------------

interface StaffContext {
  inst: Instrument;
  isPercussion: boolean;
  /** Where each converted alphaTab beat landed, for tie and bend origins. */
  beatRefs: Map<AtBeat, { bar: number; voice: number; beat: number }>;
  /** Position given to each notation-only note, so a tie destination can keep it. */
  placed: Map<AtNote, Fretted>;
  assign: ReturnType<typeof createStringAssigner>;
  facts: TrackFacts;
  state: SharedState;
}

/**
 * One alphaTab stave becomes one {@link Track} with id `t<track>s<staff>` (stable across
 * re-imports of the same file). A track with several staves gets the stave number appended
 * to its name. The name is sanitised (`sanitiseText`); one that is empty afterwards falls
 * back to the short name, then to `Track <n>`. The time budget is checked before each bar.
 */
function convertStaff(
  staff: AtStaff,
  ti: number,
  si: number,
  staffCount: number,
  masterBars: readonly MasterBar[],
  state: SharedState,
): { track: Track; facts: TrackFacts } {
  const suffix = staffCount > 1 ? ` (${si + 1})` : "";
  const room = MAX_TEXT_CODE_POINTS - suffix.length;
  const baseName = sanitiseText(staff.track.name, room) || sanitiseText(staff.track.shortName, room) || `Track ${ti + 1}`;
  const name = `${baseName}${suffix}`;
  const inst = instrumentOf(staff);
  const facts: TrackFacts = { notationOnly: false, droppedNotes: 0, openStringBends: [], unparsedChords: [] };
  const ctx: StaffContext = {
    inst,
    isPercussion: staff.isPercussion,
    beatRefs: new Map(),
    placed: new Map(),
    assign: createStringAssigner(inst, state.search),
    facts,
    state,
  };
  const bars: Bar[] = masterBars.map((mb, b) => {
    state.checkBudget();
    const atBar = staff.bars[b];
    return atBar ? convertBar(atBar, b, mb, ctx) : { voices: [[wholeBarRest(mb)]] };
  });
  return { track: { id: `t${ti}s${si}`, name, instrument: inst, bars, isPercussion: staff.isPercussion }, facts };
}

/**
 * `staff.tuning` is listed from the highest string, the same order as ours. alphaTab has no
 * fret count (alphaTex cannot express one), so frets are 24 minus the capo. A stave without
 * tuning (notation-only MusicXML, percussion) gets standard six-string tuning.
 */
function instrumentOf(staff: AtStaff): Instrument {
  const tuning = staff.tuning.length > 0 ? [...staff.tuning] : [...STANDARD_TUNING];
  const capo = Number.isInteger(staff.capo) && staff.capo > 0 && staff.capo <= MAX_FRETS ? staff.capo : 0;
  return { tuning, capo, frets: MAX_FRETS - capo };
}

function wholeBarRest(mb: MasterBar): Beat {
  return { tick: 0, duration: barLength(...mb.timeSig), notes: [], rest: true };
}

/**
 * Voice 0 is always kept; a later voice only when alphaTab does not mark it empty. alphaTab
 * fills an empty bar with one placeholder beat; that becomes one rest across the whole bar.
 */
function convertBar(atBar: alphaTab.model.Bar, b: number, mb: MasterBar, ctx: StaffContext): Bar {
  const voices: Beat[][] = [];
  atBar.voices.forEach((voice, vi) => {
    if (vi > 0 && voice.isEmpty) return;
    const v = voices.length;
    const beats: Beat[] = [];
    for (const atBeat of voice.beats) {
      if (atBeat.isEmpty) continue;
      ctx.beatRefs.set(atBeat, { bar: b, voice: v, beat: beats.length });
      beats.push(convertBeat(atBeat, b, ctx));
    }
    if (beats.length === 0 && v === 0) beats.push(wholeBarRest(mb));
    if (beats.length > 0) voices.push(beats);
  });
  if (voices.length === 0) voices.push([wholeBarRest(mb)]);
  return { voices };
}

function convertBeat(atBeat: AtBeat, b: number, ctx: StaffContext): Beat {
  const notes = ctx.isPercussion ? percussionNotes(atBeat) : pitchedNotes(atBeat, b, ctx);
  const beat: Beat = {
    tick: Math.round(atBeat.displayStart),
    duration: Math.round(atBeat.displayDuration),
    notes,
    rest: notes.length === 0,
  };
  // BendGrace (a grace leading into a bend) is played before the beat.
  if (atBeat.graceType === GraceType.OnBeat) beat.grace = "on";
  else if (atBeat.graceType === GraceType.BeforeBeat || atBeat.graceType === GraceType.BendGrace) beat.grace = "before";
  // Brush and arpeggio both spread the chord; brushDuration (midi ticks) is the spread as written.
  if (atBeat.brushType === BrushType.BrushDown || atBeat.brushType === BrushType.ArpeggioDown) {
    beat.strum = { dir: "down", spread: Math.max(0, Math.round(atBeat.brushDuration)) };
  } else if (atBeat.brushType === BrushType.BrushUp || atBeat.brushType === BrushType.ArpeggioUp) {
    beat.strum = { dir: "up", spread: Math.max(0, Math.round(atBeat.brushDuration)) };
  }
  if (atBeat.pickStroke === PickStroke.Down) beat.pick = "down";
  else if (atBeat.pickStroke === PickStroke.Up) beat.pick = "up";
  if (atBeat.hasWhammyBar && ctx.facts.whammyBar === undefined) ctx.facts.whammyBar = b;
  // Chord name: parsed into a ChordSymbol; a name the parser rejects raises a
  // `chord-unparsed` info issue and is kept as the beat's text when the beat has none. Beat
  // text and chord names are sanitised first.
  const text = sanitiseText(atBeat.text);
  const chordName = sanitiseText(atBeat.chord?.name);
  let fallbackText: string | undefined;
  if (chordName) {
    const parsed = parseChord(chordName);
    if (parsed.ok) beat.chord = parsed.value;
    else {
      fallbackText = chordName;
      ctx.facts.unparsedChords.push({ bar: b, name: chordName, kept: !text });
    }
  }
  if (text) beat.text = text;
  else if (fallbackText !== undefined) beat.text = fallbackText;
  return beat;
}

/**
 * Percussion notes keep their sounding MIDI key; string and fret carry no pitch data on a
 * percussion track (validation skips them), so notes take strings 1, 2, ... in order to keep
 * each note addressable by string.
 */
function percussionNotes(atBeat: AtBeat): Note[] {
  return atBeat.notes.map((n, i) => {
    const midi = Number.isFinite(n.realValue) ? n.realValue : 0;
    return { ...baseFlags(n, atBeat), string: i + 1, fret: 0, midi };
  });
}

function pitchedNotes(atBeat: AtBeat, b: number, ctx: StaffContext): Note[] {
  const count = ctx.inst.tuning.length;
  const positions: (Fretted | null)[] = atBeat.notes.map((n) =>
    n.isStringed ? { string: count + 1 - n.string, fret: n.fret } : null,
  );
  // Notation-only notes (no string and fret): the string-assignment pass places them.
  const unplaced = atBeat.notes.map((n, i) => (positions[i] === null ? i : -1)).filter((i) => i >= 0);
  if (unplaced.length > 0) {
    ctx.facts.notationOnly = true;
    const request: PitchToPlace[] = unplaced.map((i) => {
      const n = atBeat.notes[i] as AtNote;
      const origin = n.isTieDestination ? n.tieOrigin : null;
      const fixed = origin ? ctx.placed.get(origin) : undefined;
      return fixed ? { midi: n.realValue, fixed } : { midi: n.realValue };
    });
    const got = ctx.assign(request);
    unplaced.forEach((noteIndex, k) => {
      const pos = got[k] ?? null;
      positions[noteIndex] = pos;
      const n = atBeat.notes[noteIndex] as AtNote;
      if (pos) ctx.placed.set(n, pos);
      else ctx.facts.droppedNotes++;
    });
  }

  const notes: Note[] = [];
  atBeat.notes.forEach((n, i) => {
    const pos = positions[i];
    if (!pos) return;
    notes.push(pitchedNote(n, atBeat, pos, b, ctx));
  });
  return notes.sort((x, y) => x.string - y.string);
}

/** Note `string` is ours (1 is the highest); alphaTab counts from the lowest string. */
function pitchedNote(n: AtNote, atBeat: AtBeat, pos: Fretted, b: number, ctx: StaffContext): Note {
  const open = ctx.inst.tuning[pos.string - 1];
  // Pitch from tuning, capo and fret (SC-1); for a string outside the tuning (a damaged
  // file) alphaTab's own value is kept and validation reports the bad string.
  const midi = open === undefined ? n.realValue : open + ctx.inst.capo + pos.fret;
  const note: Note = { ...baseFlags(n, atBeat), string: pos.string, fret: pos.fret, midi };

  // leftHandFinger: index..little are 1..4; thumb, unknown and no-or-dead give no finger.
  if (n.leftHandFinger >= Fingers.IndexFinger && n.leftHandFinger <= Fingers.LittleFinger) {
    note.finger = n.leftHandFinger as 1 | 2 | 3 | 4;
  }

  // Ties and continued bends both point back at their origin; the compiler merges them.
  const origin = n.isTieDestination && n.tieOrigin ? n.tieOrigin : n.isContinuedBend ? n.bendOrigin : null;
  if (origin) {
    const ref = noteRef(origin, ctx);
    if (ref) note.tieFrom = ref;
  }

  const link = linkOf(n);
  if (link) note.link = link;
  if (n.slideInType === SlideInType.IntoFromBelow) note.slideIn = "below";
  else if (n.slideInType === SlideInType.IntoFromAbove) note.slideIn = "above";
  // Pick slides are slides out of the note in the same direction.
  if (n.slideOutType === SlideOutType.OutUp || n.slideOutType === SlideOutType.PickSlideUp) note.slideOut = "up";
  else if (n.slideOutType === SlideOutType.OutDown || n.slideOutType === SlideOutType.PickSlideDown) note.slideOut = "down";

  if (n.bendPoints && n.bendPoints.length > 0) {
    const { bend, rescaled } = normaliseBend(n.bendPoints, n.isContinuedBend);
    if (rescaled) ctx.state.rescaled = true;
    if (bend) {
      note.bend = bend;
      if (pos.fret === 0) ctx.facts.openStringBends.push(b);
    }
  }

  const harmonic = harmonicOf(n);
  if (harmonic) note.harmonic = harmonic;
  return note;
}

/** Flags shared by pitched and percussion notes. Beat-level vibrato and tap apply to every note. */
function baseFlags(n: AtNote, atBeat: AtBeat): Omit<Note, "string" | "fret" | "midi"> {
  const flags: Omit<Note, "string" | "fret" | "midi"> = {
    palmMute: n.isPalmMute,
    letRing: n.isLetRing,
    dead: n.isDead,
    ghost: n.isGhost,
    staccato: n.isStaccato,
    // Tenuto is not an accent.
    accent: n.accentuated === AccentuationType.Heavy ? 2 : n.accentuated === AccentuationType.Normal ? 1 : 0,
    tap: atBeat.tap,
  };
  const vibrato = vibratoOf(n.vibrato) ?? vibratoOf(atBeat.vibrato);
  if (vibrato) flags.vibrato = vibrato;
  return flags;
}

function vibratoOf(v: alphaTab.model.VibratoType): VibratoDepth | undefined {
  if (v === VibratoType.Slight) return "slight";
  if (v === VibratoType.Wide) return "wide";
  return undefined;
}

/**
 * Slides take precedence over hammer-on/pull-off when a note has both. A hammer-pull origin
 * is a hammer-on when its destination is at the same or a higher fret, a pull-off when lower;
 * an origin with no destination note gets no link.
 */
function linkOf(n: AtNote): Note["link"] {
  if (n.slideOutType === SlideOutType.Legato) return "slideLegato";
  if (n.slideOutType === SlideOutType.Shift) return "slideShift";
  if (n.isHammerPullOrigin && n.hammerPullDestination) {
    return n.hammerPullDestination.fret >= n.fret ? "hammer" : "pull";
  }
  return undefined;
}

/**
 * Harmonic kinds map one to one; a semi harmonic is a pinch variant, and feedback is not a
 * harmonic the player can show, so it maps to none. `harmonicValue` passes through as the
 * touch point.
 */
function harmonicOf(n: AtNote): Harmonic | undefined {
  const value = Number.isFinite(n.harmonicValue) ? n.harmonicValue : 0;
  switch (n.harmonicType) {
    case HarmonicType.Natural:
      return { kind: "natural", value };
    case HarmonicType.Artificial:
      return { kind: "artificial", value };
    case HarmonicType.Pinch:
    case HarmonicType.Semi:
      return { kind: "pinch", value };
    case HarmonicType.Tap:
      return { kind: "tap", value };
    default:
      return undefined;
  }
}

function noteRef(origin: AtNote, ctx: StaffContext): NoteRef | undefined {
  const at = ctx.beatRefs.get(origin.beat);
  if (!at) return undefined;
  const placed = ctx.placed.get(origin);
  const string = placed ? placed.string : ctx.inst.tuning.length + 1 - origin.string;
  return { bar: at.bar, voice: at.voice, beat: at.beat, string };
}
