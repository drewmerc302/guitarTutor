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
import {
  MAX_ALPHATEX_BYTES,
  MAX_BARS,
  MAX_BEATS,
  MAX_BEND_POINTS,
  MAX_BEND_POINTS_PER_OBJECT,
  MAX_GP3TO5_BYTES,
  MAX_MUSICXML_BYTES,
  MAX_MUSICXML_VOICES_PER_PART,
  MAX_NOTES,
  MAX_NOTES_PER_BEAT,
  MAX_STRINGS,
  MAX_TEXT_CODE_POINTS,
  MAX_TRACK_BARS,
  MAX_TRACKS,
  checkShape,
  positiveOr,
  prescanAlphaTex,
  prescanGp3To5,
  prescanGpif,
  prescanMusicXml,
  readGp3To5Header,
  sanitiseText,
  tooComplex,
} from "./limits.js";
import type { CapFailure } from "./limits.js";
import { createSearchBudget, createStringAssigner, keyFromSignature, normaliseBend } from "./normalise.js";
import type { PitchToPlace, SearchBudget } from "./normalise.js";
import { buildReport, pushCapped } from "./report.js";
import type { TrackFacts } from "./report.js";
import { DECODE_BUFFER_BYTES, MAX_INFLATED_BYTES, MAX_ZIP_ENTRIES, inflateBound, readZipDirectory } from "./zip.js";

type AtScore = alphaTab.model.Score;
type AtMasterBar = alphaTab.model.MasterBar;
type AtStaff = alphaTab.model.Staff;
type AtBar = alphaTab.model.Bar;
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

/** Raised inside conversion when the clock says the time budget is spent, or the clock itself threw. */
class BudgetExceeded {
  readonly budgetExceeded = true;
  constructor(readonly clockThrew = false) {}
}

/**
 * The failure for a host clock that threw: `import-timeout`, the failure a clock that gives no
 * usable time already gets, with a message naming the clock, since no budget can be measured.
 */
export function clockFailure(budget: number): ImportResult {
  return { ok: false, reason: "import-timeout", message: `the clock threw; the ${budget} ms budget counts as spent` };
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
 * The text encoding label the adapter gives alphaTab for zip formats and MusicXML. It is the
 * same UTF-8 decoder as alphaTab's default `"utf-8"`, but a distinct label, so the guard can
 * tell alphaTab's decoding of a document (this label) from its decoding of zip entry names
 * and binary strings (always the literal `"utf-8"`).
 */
const CONTENT_ENCODING = "utf8";

/**
 * alphaTab settings for untrusted input: logging off, alphaTab's own decoding limit
 * (`importer.maxDecodingBufferSize`, which bounds each inflated zip entry by its real
 * output, a GPX container and each binary string) lowered from 128 MB to
 * {@link DECODE_BUFFER_BYTES} (20 MiB), and, for Guitar Pro 6 to 8 and MusicXML, the content
 * encoding label (`CONTENT_ENCODING`). Guitar Pro 3 to 5 keep the default encoding, which
 * selects their own string encoding.
 */
function parserSettings(format: ScoreFormat): alphaTab.Settings {
  const settings = new alphaTab.Settings();
  settings.core.logLevel = alphaTab.LogLevel.None;
  settings.importer.maxDecodingBufferSize = DECODE_BUFFER_BYTES;
  if (format === "gp" || format === "gpx" || format === "musicxml") settings.importer.encoding = CONTENT_ENCODING;
  return settings;
}

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04] as const;
const BCFZ_MAGIC = [0x42, 0x43, 0x46, 0x5a] as const;
const BCFS_MAGIC = [0x42, 0x43, 0x46, 0x53] as const;

function hasMagic(bytes: Uint8Array, magic: readonly number[]): boolean {
  return magic.every((b, i) => bytes[i] === b);
}

/**
 * The size cap of a detected format, checked by `importScore` before any parsing:
 * alphaTex {@link MAX_ALPHATEX_BYTES} (64 KB), uncompressed MusicXML
 * {@link MAX_MUSICXML_BYTES} (1 MB), Guitar Pro 3 to 5 {@link MAX_GP3TO5_BYTES} (2 MB).
 * Zip containers (GP7 and later, `.mxl`) and GPX have no format cap beyond `maxBytes`
 * (default 20 MB): what they decompress to is bounded by the zip caps, the decoding limit and
 * the GPX sector walk instead. `maxBytes` is therefore the only size bound on those formats,
 * and a host that raises it above the default moves them outside the measured envelope.
 * `null` when the format has no cap of its own.
 */
export function formatSizeCap(bytes: Uint8Array, format: ScoreFormat): { cap: number; label: string } | null {
  if (format === "alphatex") return { cap: MAX_ALPHATEX_BYTES, label: "alphaTex" };
  if (format === "gp3" || format === "gp4" || format === "gp5") return { cap: MAX_GP3TO5_BYTES, label: "Guitar Pro 3 to 5" };
  if (format === "musicxml" && !hasMagic(bytes, ZIP_MAGIC)) return { cap: MAX_MUSICXML_BYTES, label: "uncompressed MusicXML" };
  return null;
}

/**
 * Caps checked on the raw bytes before alphaTab sees them (all bounded, linear at worst):
 * - a zip (GP7 and later, compressed MusicXML): its central directory, through
 *   `readZipDirectory` (a missing or damaged directory is `corrupt-file`, past the caps
 *   `too-complex`);
 * - a GPX `BCFZ` container: its declared decompressed size against the 20 MiB decoding limit;
 * - a GPX container (`BCFS`, or `BCFZ` once decompressed): the sector walk alphaTab will do,
 *   replayed with a step budget (`gpxWalkSteps`);
 * - Guitar Pro 3 to 5: the header's track and bar counts (`readGp3To5Header`; a header that
 *   cannot be read to its counts is `corrupt-file`);
 * - alphaTex: the grammar-free bound (`prescanAlphaTex`).
 * MusicXML and GPIF text (plain or inside a zip or GPX) is checked by the guard when alphaTab
 * decodes it, before alphaTab builds its XML tree (`prescanMusicXml`, `prescanGpif`).
 * Returns the failure, or `null` and the bytes alphaTab is to parse: the file itself, except
 * that a `BCFZ` container the replay decompressed is handed over as the equivalent `BCFS`
 * container (see `bcfsOf`), so alphaTab does not decompress it a second time.
 */
function precheck(bytes: Uint8Array, format: ScoreFormat, text: string | null): { failure: ImportResult | null; parseBytes: Uint8Array } {
  const fail = (failure: ImportResult | null): { failure: ImportResult | null; parseBytes: Uint8Array } => ({ failure, parseBytes: bytes });
  if (hasMagic(bytes, ZIP_MAGIC)) {
    const dir = readZipDirectory(bytes);
    if (dir.kind === "corrupt") return fail({ ok: false, reason: "corrupt-file", message: "the zip has no readable central directory" });
    if (dir.kind === "too-complex") return fail({ ok: false, reason: "too-complex", message: dir.message });
    return fail(null);
  }
  if (format === "gpx" && hasMagic(bytes, BCFZ_MAGIC) && bytes.length >= 8) {
    const declared = ((bytes[4] ?? 0) | ((bytes[5] ?? 0) << 8) | ((bytes[6] ?? 0) << 16) | ((bytes[7] ?? 0) << 24)) >>> 0;
    if (declared > DECODE_BUFFER_BYTES) {
      return fail({ ok: false, reason: "too-complex", message: `the GPX container declares more than ${DECODE_BUFFER_BYTES} bytes once decompressed` });
    }
    const inner = decompressBcfz(bytes);
    // `null` is where alphaTab's own decompression throws (the same steps on the same bytes).
    if (inner === null) return fail({ ok: false, reason: "corrupt-file", message: "the gpx parser rejected the file as truncated or damaged" });
    const walk = checkGpxWalk(inner);
    if (walk !== null) return fail(walk);
    return { failure: null, parseBytes: bcfsOf(inner) };
  }
  if (format === "gpx" && hasMagic(bytes, BCFS_MAGIC)) return fail(checkGpxWalk(bytes.subarray(4)));
  if (format === "gp3" || format === "gp4" || format === "gp5") {
    const header = readGp3To5Header(bytes);
    if (header.kind === "truncated") return fail({ ok: false, reason: "corrupt-file", message: `the ${format} header is truncated or damaged` });
    if (header.kind === "too-complex") return fail({ ok: false, reason: "too-complex", message: header.message });
    const cap = prescanGp3To5(header);
    return fail(cap === null ? null : { ok: false, ...cap });
  }
  if (format === "alphatex" && text !== null) {
    const cap = prescanAlphaTex(text);
    return fail(cap === null ? null : { ok: false, ...cap });
  }
  return fail(null);
}

/**
 * The `BCFS` container holding `inner`, the replayed decompression of a `BCFZ` container.
 * alphaTab 1.9.0 reads a `BCFZ` container by decompressing everything after its header and
 * dropping the first 4 bytes of the result (`GpxFileSystem.decompress` with `skipHeader`),
 * and a `BCFS` container by reading everything after its header (`BitReader.readAll`); both
 * then walk the same bytes (`_readUncompressedBlock`). `inner` is exactly the former (the
 * replay follows alphaTab's decompression step for step, with alphaTab's own `ByteBuffer`), so
 * alphaTab given this container builds what it would from the original, without spending the
 * decompression a second time.
 */
function bcfsOf(inner: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + inner.length);
  out.set(BCFS_MAGIC);
  out.set(inner, 4);
  return out;
}

// ---------------------------------------------------------------------------
// GPX containers
// ---------------------------------------------------------------------------

/** GPX sector size (alphaTab's `GpxFileSystem`). */
const GPX_SECTOR = 4096;

/**
 * Sector pointers alphaTab may read while walking a GPX container's file entries: one per
 * 4 bytes of the container, plus 4,096. A real container lists each sector once (its pointer
 * lists total about one int per 4 KB sector), so this is about 1,000 times what a real file
 * needs; a hostile one whose pointer lists run on through later entries makes alphaTab's walk
 * quadratic in the container size (20 MiB took 38 s), and is refused at this budget.
 */
function gpxWalkBudget(dataLength: number): number {
  return Math.floor(dataLength / 4) + 4096;
}

/** End of a GPX bit stream (alphaTab's `EndOfReaderError`). */
class EndOfBits {}

/**
 * A replay of alphaTab's GPX decompression (`GpxFileSystem.decompress` over its `BitReader`,
 * alphaTab 1.9.0): a bit stream read most significant bit first from byte 4 on, a 4-byte
 * little-endian decompressed size, then items until that size is reached or the bits run out
 * (a 1 bit: a 4-bit word size and an offset and size of that many bits, read least significant
 * bit first, copying earlier output; a 0 bit: a 2-bit count of literal bytes). It uses
 * alphaTab's own `ByteBuffer` for the output, so copies from outside the written part behave
 * exactly as in alphaTab. Returns the decompressed bytes after the first 4 (alphaTab skips the
 * inner header), or `null` where alphaTab would throw before walking any sector. Linear: the
 * declared size is at most the 20 MiB decoding limit (checked before).
 */
function decompressBcfz(bytes: Uint8Array): Uint8Array | null {
  let at = 4;
  let current = 0;
  let bit = 8;
  const readBit = (): number => {
    if (bit >= 8) {
      if (at >= bytes.length) throw new EndOfBits();
      current = bytes[at++] as number;
      bit = 0;
    }
    return (current >> (7 - bit++)) & 1;
  };
  const readBits = (count: number): number => {
    let bits = 0;
    for (let i = count - 1; i >= 0; i--) bits |= readBit() << i;
    return bits;
  };
  const readBitsReversed = (count: number): number => {
    let bits = 0;
    for (let i = 0; i < count; i++) bits |= readBit() << i;
    return bits;
  };
  let expected: number;
  try {
    const b0 = readBits(8);
    const b1 = readBits(8);
    const b2 = readBits(8);
    const b3 = readBits(8);
    expected = (b3 << 24) | (b2 << 16) | (b1 << 8) | b0;
  } catch {
    return null;
  }
  const out = alphaTab.io.ByteBuffer.withCapacity(0);
  try {
    while (out.length < expected) {
      if (readBits(1) === 1) {
        const wordSize = readBits(4);
        const offset = readBitsReversed(wordSize);
        const size = readBitsReversed(wordSize);
        out.write(out.getBuffer(), out.length - offset, Math.min(offset, size));
      } else {
        const size = readBitsReversed(2);
        for (let i = 0; i < size; i++) out.writeByte(readBits(8));
      }
    }
  } catch (e) {
    if (!(e instanceof EndOfBits)) return null;
  }
  if (out.length < 4) return null;
  return out.getBuffer().subarray(4, out.length);
}

/** alphaTab's little-endian int32 read from a GPX container (bytes past the end read as 0). */
function gpxInt(data: Uint8Array, at: number): number {
  return ((data[at + 3] ?? 0) << 24) | ((data[at + 2] ?? 0) << 16) | ((data[at + 1] ?? 0) << 8) | (data[at] ?? 0);
}

/**
 * Replays alphaTab's walk over a decompressed GPX container (`GpxFileSystem._readUncompressedBlock`,
 * alphaTab 1.9.0) without copying any data: every 4,096-byte sector from the second on whose
 * first int is 2 is a file entry, whose sector-pointer list (from byte 148 of the entry) is read
 * up to a zero int, each pointer moving the walk past the sector it names. Counts the sectors
 * visited and pointers read, stopping where alphaTab would throw or once `budget` is passed.
 */
export function gpxWalkSteps(data: Uint8Array, budget: number): number {
  let steps = 0;
  let offset = GPX_SECTOR;
  while (offset + 3 < data.length) {
    steps++;
    if (gpxInt(data, offset) === 2) {
      const pointers = offset + 148;
      if (pointers + 4 > data.length) return steps;
      const fileSize = gpxInt(data, offset + 140);
      if (fileSize < 0 || fileSize > data.length) return steps;
      for (let k = 0; ; k++) {
        const at = pointers + 4 * k;
        if (at + 4 > data.length) return steps;
        if (++steps > budget) return steps;
        const sector = gpxInt(data, at);
        if (sector === 0) break;
        if (sector < 0 || sector * GPX_SECTOR >= data.length) return steps;
        offset = Math.max(offset, sector * GPX_SECTOR);
      }
    }
    if (steps > budget) return steps;
    offset += GPX_SECTOR;
  }
  return steps;
}

/** Refuses a GPX container whose sector walk passes its budget (see {@link gpxWalkBudget}); `null` data is left to alphaTab. */
function checkGpxWalk(data: Uint8Array | null): ImportResult | null {
  if (data === null) return null;
  const budget = gpxWalkBudget(data.length);
  if (gpxWalkSteps(data, budget) <= budget) return null;
  return { ok: false, reason: "too-complex", message: `the GPX container's file entries walk more than ${budget} sector pointers (the sector-walk cap)` };
}

// ---------------------------------------------------------------------------
// The parse guard
// ---------------------------------------------------------------------------

/** What the guard counts while alphaTab parses. */
type GuardCount = "masterBars" | "tracks" | "staves" | "bars" | "voices" | "beats" | "notes" | "bendPoints" | "zipEntries";

/**
 * Most characters of percussion articulation keys alphaTab may build while it parses, as
 * the guard's lookup counts them (see `indexedArticulationLookup`): 100 M, about 0.1 s of
 * hashing. Every percussion note builds one key of at most 256 characters plus its number
 * in Guitar Pro 6 to 8 (the GPIF pre-scan caps the names), so 200,000 notes at that length
 * stay under it; real keys are under 30 characters.
 */
export const MAX_LOOKUP_CHARS = 100_000_000;

/**
 * Longest percussion articulation key (`${elementType}.${id}`) the guard's lookup accepts:
 * 1,024 characters, four times the GPIF name cap. Besides bounding each key's cost, this keeps
 * keys well under 16,383 characters, past which V8 stops hashing a string's content, so long
 * keys of one length would all collide in the lookup's map.
 */
export const MAX_ARTICULATION_KEY_CHARS = 1_024;

/**
 * Most beat steps alphaTab's MusicXML link pass (ties, slurs, slides, wavy lines) may take
 * while it parses, as the guard counts them (see `boundNoteLinks`): 20 M, the same as the
 * note-finishing walk cap. A tie or slur takes one step; a wavy line one per beat it covers.
 */
export const MAX_LINK_WALK_STEPS = 20_000_000;

/**
 * Most of each object alphaTab may add while it parses before the guard stops it: the caps,
 * plus a small allowance for objects alphaTab adds and then drops (its default track, a
 * trailing empty bar). The exact caps are applied to the finished model (`modelCapFailure`).
 * Voices are capped like beats: alphaTab gives every voice at least one beat.
 */
const GUARD_LIMITS: Readonly<Record<GuardCount, number>> = {
  masterBars: MAX_BARS + 1,
  tracks: MAX_TRACKS + 1,
  staves: MAX_TRACKS + 1,
  bars: MAX_TRACK_BARS + MAX_TRACKS,
  voices: MAX_BEATS,
  beats: MAX_BEATS,
  notes: MAX_NOTES,
  bendPoints: MAX_BEND_POINTS,
  zipEntries: MAX_ZIP_ENTRIES,
};

const GUARD_WHAT: Readonly<Record<GuardCount, string>> = {
  masterBars: "master bars",
  tracks: "tracks",
  staves: "staves",
  bars: "bars across tracks",
  voices: "voices across bars",
  beats: "beats",
  notes: "notes",
  bendPoints: "bend and whammy points",
  zipEntries: "zip entries",
};

/** State of one guarded parse. */
interface Guard {
  counts: Record<GuardCount, number>;
  /** Characters of percussion articulation keys built (see {@link MAX_LOOKUP_CHARS}). */
  lookupChars: number;
  /** Steps of the MusicXML link pass (see {@link MAX_LINK_WALK_STEPS}). */
  linkSteps: number;
  /** Why the guard stopped the parse; once set, every guarded call throws again. */
  tripped: string | null;
  /** Count and bound the zip entries alphaTab reads (zip formats only). */
  zip: boolean;
  /** The file, to read each local header alphaTab reaches. */
  bytes: Uint8Array;
  /** The buffer alphaTab reads from; its position tells where alphaTab's reader is. */
  buffer: alphaTab.io.ByteBuffer;
  /** Running upper bound of the bytes alphaTab has decompressed or buffered: zip entries (`inflateBound`), GPX files (`ByteBuffer.withCapacity`). */
  inflated: number;
  /** The entry alphaTab is reading: its method, local size and where its data starts. */
  pending: { method: number; localSize: number; from: number } | null;
  /** alphaTab has decoded a document, so later `"utf-8"` decodes are not entry names. */
  contentSeen: boolean;
  /** The check applied to each document alphaTab decodes (MusicXML, GPIF), if any. */
  checkText: ((text: string) => CapFailure) | null;
}

/**
 * Adds the bound of the zip entry alphaTab has just finished (its stream ended where the
 * reader now is) to the running total; past {@link MAX_INFLATED_BYTES} the guard trips.
 */
function settleEntry(guard: Guard): void {
  const entry = guard.pending;
  if (entry === null) return;
  guard.pending = null;
  reserve(guard, inflateBound(entry.method, entry.localSize, guard.buffer.position - entry.from));
}

/**
 * Adds `bytes` to the running total of what alphaTab has decompressed or buffered from the
 * file (zip entries, GPX files); past {@link MAX_INFLATED_BYTES} the guard trips.
 */
function reserve(guard: Guard, bytes: number): void {
  if (guard.tripped !== null) throw new GuardTripped(guard.tripped);
  guard.inflated += Math.max(0, bytes);
  if (guard.inflated > MAX_INFLATED_BYTES) {
    trip(guard, `the file decompresses to more than ${MAX_INFLATED_BYTES} bytes (the decompression cap)`);
  }
}

/**
 * Notes the zip entry whose name alphaTab has just read: its local header ends at the
 * reader's position, so the header starts `nameLength + 30` bytes before it.
 */
function startEntry(guard: Guard, nameLength: number): void {
  const at = guard.buffer.position;
  const header = at - nameLength - 30;
  const b = guard.bytes;
  const method = (b[header + 8] ?? 0) | ((b[header + 9] ?? 0) << 8);
  const localSize = ((b[header + 22] ?? 0) | ((b[header + 23] ?? 0) << 8) | ((b[header + 24] ?? 0) << 16) | ((b[header + 25] ?? 0) << 24)) >>> 0;
  guard.pending = { method, localSize, from: at };
}

/** Thrown inside alphaTab's parse when the guard trips. */
class GuardTripped extends Error {}

function trip(guard: Guard, message: string): never {
  guard.tripped ??= message;
  throw new GuardTripped(message);
}

function charge(guard: Guard, what: GuardCount, amount = 1): void {
  if (guard.tripped !== null) throw new GuardTripped(guard.tripped);
  const count = (guard.counts[what] += amount);
  const limit = GUARD_LIMITS[what];
  if (count > limit) trip(guard, `alphaTab added more than ${limit} ${GUARD_WHAT[what]} while parsing (the cap)`);
}

/**
 * Why the guard stops a file that places one bar or voice object twice. alphaTab's GPIF
 * reader adds the object a file references by id, so a file that lists one bar under many
 * master bars (or one voice in many bars) yields a model whose bars and voices are aliases:
 * few objects, but alphaTab's own passes over the model then iterate the products (100 bar
 * references of 100 beat references each took 19 s for 434 bytes). Real files give every
 * bar and voice its own id.
 */
const REUSED = "the file places one bar or voice in more than one place";

/** True when a model object alphaTab is about to add already has a parent (`key`). */
function attached(child: unknown, key: "staff" | "bar"): boolean {
  if (typeof child !== "object" || child === null) return false;
  const parent = (child as Record<string, unknown>)[key];
  return parent !== undefined && parent !== null;
}

/** Replaces `target[key]` with a wrapper that runs `before` (given the first argument and the receiver) first; returns the undo. */
function wrapMethod(target: object, key: string, before: (arg: unknown, self: unknown) => void): () => void {
  const holder = target as Record<string, unknown>;
  const original = holder[key];
  if (typeof original !== "function") throw new TypeError(`alphaTab has no ${key} to guard`);
  holder[key] = function guarded(this: unknown, ...args: unknown[]): unknown {
    before(args[0], this);
    return (original as (...a: unknown[]) => unknown).apply(this, args);
  };
  return () => {
    holder[key] = original;
  };
}

/** Replaces `target[key]` (which must be a function) with `replacement`; returns the undo. */
function replaceMethod(target: object, key: string, replacement: (...args: never[]) => unknown): () => void {
  const holder = target as Record<string, unknown>;
  const original = holder[key];
  if (typeof original !== "function") throw new TypeError(`alphaTab has no ${key} to guard`);
  holder[key] = replacement;
  return () => {
    holder[key] = original;
  };
}

/** Charges one bend or whammy point about to join `points` (its owner's list); trips past the file or per-owner cap. */
function chargePoint(guard: Guard, points: readonly unknown[] | null, owner: "beat" | "note"): void {
  charge(guard, "bendPoints");
  if ((points?.length ?? 0) >= MAX_BEND_POINTS_PER_OBJECT) {
    trip(guard, `alphaTab added more than ${MAX_BEND_POINTS_PER_OBJECT} bend or whammy points to one ${owner} (the per-${owner} point cap)`);
  }
}

/** Charges one percussion articulation key to the guard; trips on a key past {@link MAX_ARTICULATION_KEY_CHARS} or past the lookup budget. */
function chargeKey(guard: Guard, key: string): void {
  if (key.length > MAX_ARTICULATION_KEY_CHARS) {
    trip(guard, `alphaTab built a percussion articulation key of more than ${MAX_ARTICULATION_KEY_CHARS} characters (the key cap)`);
  }
  spend(guard, "lookupChars", key.length);
}

/** Adds `amount` to one of the guard's work counts; past its cap the guard trips. */
function spend(guard: Guard, what: "lookupChars" | "linkSteps", amount: number): void {
  if (guard.tripped !== null) throw new GuardTripped(guard.tripped);
  guard[what] += amount;
  if (guard.lookupChars > MAX_LOOKUP_CHARS) {
    trip(guard, `alphaTab's percussion articulation lookups would build more than ${MAX_LOOKUP_CHARS} characters of keys (the lookup cap)`);
  }
  if (guard.linkSteps > MAX_LINK_WALK_STEPS) {
    trip(guard, `alphaTab's MusicXML link pass would take more than ${MAX_LINK_WALK_STEPS} steps (the link-walk cap)`);
  }
}

/** What `indexedArticulationLookup` keeps per track: the list it indexed, how far, and each key's first index. */
interface ArticulationIndex {
  list: readonly { readonly uniqueId: string }[];
  indexed: number;
  keys: Map<string, number>;
}

/**
 * An indexed replacement for alphaTab 1.9.0's `Track.getOrRegisterPercussionArticulation`,
 * which every importer calls once per percussion note and which scans the track's whole
 * `percussionArticulations` list, building and comparing `${elementType}.${id}` for each
 * entry (per note: entries times key length; 3,000 articulations and 3,000 notes took 41 s).
 * Same result: the index of the first entry whose `uniqueId` equals the articulation's,
 * otherwise the articulation is appended and its new index returned. A map from key to first
 * index is kept per track and per list (rebuilt if alphaTab replaces or shortens the list) and
 * extended with entries alphaTab pushes itself between calls, so each entry's key is built
 * once and each note costs one key. This relies on alphaTab never changing the `elementType`
 * or `id` of an articulation already in a track's list during an import, which holds for
 * 1.9.0 (its importers set both before pushing; the GPIF reader later changes only
 * `staffLine`). Every key built is checked against {@link MAX_ARTICULATION_KEY_CHARS} and
 * charged to {@link MAX_LOOKUP_CHARS}, so key length and total key work are bounded in every
 * format, not only where the GPIF pre-scan caps names.
 */
function indexedArticulationLookup(guard: Guard): (this: { percussionArticulations: { readonly uniqueId: string }[] }, articulation: { readonly uniqueId: string }) => number {
  const indexes = new WeakMap<object, ArticulationIndex>();
  return function lookup(articulation) {
    const list = this.percussionArticulations;
    let index = indexes.get(this);
    if (index === undefined || index.list !== list || index.indexed > list.length) {
      index = { list, indexed: 0, keys: new Map() };
      indexes.set(this, index);
    }
    for (; index.indexed < list.length; index.indexed++) {
      const key = (list[index.indexed] as { readonly uniqueId: string }).uniqueId;
      chargeKey(guard, key);
      if (!index.keys.has(key)) index.keys.set(key, index.indexed);
    }
    const key = articulation.uniqueId;
    chargeKey(guard, key);
    const found = index.keys.get(key);
    if (found !== undefined) return found;
    const added = list.length;
    list.push(articulation);
    index.keys.set(key, added);
    index.indexed = list.length;
    return added;
  };
}

/**
 * Runs `fn` (an alphaTab parse) under the guard, a grammar-independent bound on what any
 * input can make alphaTab build. For the duration of the call it wraps the methods through
 * which alphaTab adds model objects (`Score.addMasterBar` and `addTrack`, `Track.addStaff`,
 * `Staff.addBar`, `Bar.addVoice`, `Voice.addBeat` and `insertBeat`, `Beat.addNote`) with
 * counters; `ByteBuffer.withCapacity`, through which alphaTab sizes each file it keeps from
 * a GPX container, against the decompression cap; and `IOHelper.toString`, through which
 * alphaTab decodes every zip entry name and every document, to count the zip entries it
 * reads, bound what they inflate to (each is inflated after its name is decoded, so the
 * total is at most the cap plus one entry) and apply `checkText` to each document before
 * alphaTab builds its XML tree. A bar or voice that already has a parent is refused too
 * (see `REUSED`), and so is a note past {@link MAX_NOTES_PER_BEAT} in one beat (alphaTab has
 * passes quadratic in a beat's notes; the GPIF pre-scan applies the same cap to a beat's note
 * list before the parse). `Beat.addWhammyBarPoint` and `Note.addBendPoint` are counted
 * against {@link MAX_BEND_POINTS} and capped per beat or note at
 * {@link MAX_BEND_POINTS_PER_OBJECT}: alphaTab's Guitar Pro 6 to 8 reader copies a beat or
 * note definition, points included, once for every reference, and the copies go through
 * these methods. `Track.getOrRegisterPercussionArticulation` is replaced by an indexed lookup
 * of the same result (see `indexedArticulationLookup`). Two more replacements bound numbers
 * alphaTab trusts:
 * - `ByteBuffer.fromBuffer` hands alphaTab an empty buffer. Inside a parse alphaTab 1.9.0
 *   calls it only to read a Guitar Pro 6 to 8 file's `BinaryStylesheet`, `PartConfiguration`
 *   and `LayoutConfiguration` entries, whose readers loop on counts taken from the entry with
 *   no end-of-data check (a 4-byte `PartConfiguration` of `7F FF FF FF` allocated until the
 *   heap died). With no data they read nothing, and the importer works without them: they
 *   hold display settings only (stave notation and tab visibility, multi-bar rests, track
 *   visibility, header and footer styles), none of which this adapter reads.
 * - `Score.finish`, which runs alphaTab's note-finishing passes, first applies
 *   `checkBeforeFinish`: a stave's string count and the cost of the passes' walks.
 * Past a limit (`GUARD_LIMITS`) or a failed check the guard throws, and keeps throwing
 * on every wrapped call, so alphaTab stops within one object of the cap even where it
 * catches errors itself; the caller then reads `guard.tripped`. The originals are restored
 * in `finally`. alphaTab is synchronous and its classes are module-global, so this is safe
 * for one import at a time on a thread (re-entrant calls nest and unwind in order).
 *
 * MusicXML voices that alphaTab splices into existing bars do not pass through
 * `Bar.addVoice`; `prescanMusicXml` bounds them before the parse, and `parse` adds a backstop
 * on the MusicXML importer itself (see `boundSplicedVoices`), as well as the bound on its
 * link pass (see `boundNoteLinks`).
 */
function withGuard<T>(guard: Guard, fn: () => T): T {
  const { Score, Track, Staff, Bar, Voice, Beat, Note } = alphaTab.model;
  const undo: (() => void)[] = [];
  try {
    undo.push(wrapMethod(Score.prototype, "addMasterBar", () => charge(guard, "masterBars")));
    undo.push(wrapMethod(Score.prototype, "addTrack", () => charge(guard, "tracks")));
    undo.push(wrapMethod(Track.prototype, "addStaff", () => charge(guard, "staves")));
    undo.push(
      wrapMethod(Staff.prototype, "addBar", (bar) => {
        charge(guard, "bars");
        if (attached(bar, "staff")) trip(guard, REUSED);
      }),
    );
    undo.push(
      wrapMethod(Bar.prototype, "addVoice", (voice) => {
        charge(guard, "voices");
        if (attached(voice, "bar")) trip(guard, REUSED);
      }),
    );
    undo.push(wrapMethod(Voice.prototype, "addBeat", () => charge(guard, "beats")));
    undo.push(wrapMethod(Voice.prototype, "insertBeat", () => charge(guard, "beats")));
    undo.push(
      wrapMethod(Beat.prototype, "addNote", (_note, beat) => {
        charge(guard, "notes");
        if ((beat as AtBeat).notes.length >= MAX_NOTES_PER_BEAT) trip(guard, `alphaTab added more than ${MAX_NOTES_PER_BEAT} notes to one beat (the per-beat note cap)`);
      }),
    );
    // Bend and whammy points, the copies alphaTab makes of a referenced beat or note included.
    undo.push(wrapMethod(Beat.prototype, "addWhammyBarPoint", (_point, beat) => chargePoint(guard, (beat as AtBeat).whammyBarPoints, "beat")));
    undo.push(wrapMethod(Note.prototype, "addBendPoint", (_point, note) => chargePoint(guard, (note as AtNote).bendPoints, "note")));
    undo.push(replaceMethod(Track.prototype, "getOrRegisterPercussionArticulation", indexedArticulationLookup(guard)));
    // GPX: alphaTab sizes each file it keeps from the container with ByteBuffer.withCapacity,
    // and one container may list many files over the same sectors.
    undo.push(wrapMethod(alphaTab.io.ByteBuffer, "withCapacity", (capacity) => reserve(guard, typeof capacity === "number" ? capacity : 0)));
    const buffers = alphaTab.io.ByteBuffer;
    const fromBuffer = buffers.fromBuffer;
    buffers.fromBuffer = (): alphaTab.io.ByteBuffer => fromBuffer.call(buffers, new Uint8Array(0));
    undo.push(() => {
      buffers.fromBuffer = fromBuffer;
    });
    undo.push(
      wrapMethod(Score.prototype, "finish", (_settings, score) => {
        if (guard.tripped !== null) throw new GuardTripped(guard.tripped);
        const failure = checkBeforeFinish(score as AtScore);
        if (failure !== null) trip(guard, failure);
      }),
    );
    const io = alphaTab.io.IOHelper;
    const decode = io.toString;
    io.toString = (data: Uint8Array, encoding: string): string => {
      if (guard.tripped !== null) throw new GuardTripped(guard.tripped);
      const content = encoding === CONTENT_ENCODING;
      if (guard.zip && !guard.contentSeen) {
        // Before the first document, every other decode is a zip entry name: alphaTab is
        // done with the previous entry and about to inflate this one.
        settleEntry(guard);
        if (!content) {
          charge(guard, "zipEntries");
          startEntry(guard, data.length);
        }
      }
      const text = decode.call(io, data, encoding);
      if (content) {
        guard.contentSeen = true;
        const failure = guard.checkText?.(text) ?? null;
        if (failure !== null) trip(guard, failure.message);
      }
      return text;
    };
    undo.push(() => {
      io.toString = decode;
    });
    return fn();
  } finally {
    for (let k = undo.length - 1; k >= 0; k--) undo[k]?.();
  }
}

/**
 * Most steps alphaTab's note-finishing walks may take, as `finishWalkSteps` counts them: 20 M.
 * alphaTab spends roughly 40 to 70 ns a step, so this caps the walks near 1.5 s; real files
 * need a tiny fraction (a walk usually ends at the next beat).
 */
export const MAX_FINISH_WALK_STEPS = 20_000_000;

/**
 * Checks a parsed model just before alphaTab's `Score.finish`, the last step of every
 * importer's parse: no stave with more than {@link MAX_STRINGS} strings, and alphaTab's
 * note-finishing walks within {@link MAX_FINISH_WALK_STEPS} (see `finishWalkSteps`). `null`
 * when it passes, otherwise why not. Linear in the model plus the walk budget.
 */
function checkBeforeFinish(score: AtScore): string | null {
  for (const track of score.tracks) {
    for (const staff of track.staves) {
      if (staff.tuning.length > MAX_STRINGS) return `a stave has ${staff.tuning.length} strings, more than the ${MAX_STRINGS}-string cap`;
    }
  }
  if (finishWalkSteps(score, MAX_FINISH_WALK_STEPS) > MAX_FINISH_WALK_STEPS) {
    return `alphaTab's note-finishing passes would take more than ${MAX_FINISH_WALK_STEPS} steps (the walk cap)`;
  }
  return null;
}

/** Slack added to every counted walk for beats alphaTab itself adds in a bar it crosses. */
const WALK_SLACK = 8;

/**
 * An upper bound of the steps alphaTab 1.9.0's note-finishing passes take, counted on the
 * model before `Score.finish` and stopping once past `budget`. Each pass walks the beats of
 * one voice (the same voice index from bar to bar) from a note's beat, a beat at a time:
 * - a let-ring, palm-muted, or shift- or legato-sliding note without a target walks forward
 *   to the first beat with a note on its string (`Note.nextNoteOnSameLine`);
 * - a hammer-on or pull-off origin walks forward the same way, and on every beat it passes
 *   also tries every string from its own down to 1 and up to the stave's string count
 *   (`Note.findHammerPullDestination`), so a step costs about its string number plus the
 *   string count;
 * - a tie destination without an origin walks back to the first beat with a note on its
 *   string (a note without a string: the first beat with a note at its index, or with the
 *   same pitch, which this count never assumes) (`Note.findTieOrigin`).
 * Every walk stops at three bars past its own (alphaTab's window). The count follows each
 * walk to the first beat where alphaTab is certain to stop, assumes the full window when it
 * cannot tell, and adds {@link WALK_SLACK} per walk; alphaTab's copied bend beats do not
 * occur because the adapter never selects its song-book notation mode. A file can make
 * these walks quadratic (one beat of 5,000 let-ring notes before 50,000 rests took 16 s for
 * 3 KB), which this bound refuses; the walks of real files end within a few beats.
 */
export function finishWalkSteps(score: AtScore, budget: number): number {
  let steps = 0;
  for (const track of score.tracks) {
    for (const staff of track.staves) {
      const strings = staff.tuning.length;
      // The beats of each voice index across the bars, with each beat's bar.
      const voices: { beats: AtBeat[]; bars: number[] }[] = [];
      staff.bars.forEach((bar, b) => {
        bar.voices.forEach((voice, v) => {
          const sequence = (voices[v] ??= { beats: [], bars: [] });
          for (const beat of voice.beats) {
            sequence.beats.push(beat);
            sequence.bars.push(b);
          }
        });
      });
      for (const sequence of voices) {
        if (sequence === undefined) continue;
        const { beats, bars } = sequence;
        let forwardEnd = 0;
        let backStart = 0;
        for (let i = 0; i < beats.length; i++) {
          const b = bars[i] as number;
          while (forwardEnd < beats.length && (bars[forwardEnd] as number) <= b + 3) forwardEnd++;
          while ((bars[backStart] as number) < b - 3) backStart++;
          const beat = beats[i] as AtBeat;
          for (const note of beat.notes) {
            const s = note.string;
            const sliding = note.slideOutType === SlideOutType.Shift || note.slideOutType === SlideOutType.Legato;
            if (note.isLetRing || note.isPalmMute || (sliding && note.slideTarget === null)) {
              steps += WALK_SLACK + walkForward(beats, i, forwardEnd, s);
            }
            if (note.isHammerPullOrigin) {
              const perStep = Number.isFinite(s) ? 1 + Math.max(0, s) + Math.max(0, strings - s + 1) : 1;
              steps += WALK_SLACK + walkForward(beats, i, forwardEnd, s) * perStep;
            }
            if (note.isTieDestination && note.tieOrigin === null) {
              steps += WALK_SLACK + walkBack(beats, i, backStart, note);
            }
            if (steps > budget) return steps;
          }
        }
      }
    }
  }
  return steps;
}

/** Beats a forward walk from `beats[i]` visits before `end`: up to the first with a note on `s`. */
function walkForward(beats: readonly AtBeat[], i: number, end: number, s: number): number {
  for (let j = i + 1; j < end; j++) {
    if ((beats[j] as AtBeat).noteStringLookup.has(s)) return j - i;
  }
  return Math.max(0, end - i - 1);
}

/** Beats a backward walk from `beats[i]` visits down to `start`, stopping only where alphaTab surely stops. */
function walkBack(beats: readonly AtBeat[], i: number, start: number, note: AtNote): number {
  const stringed = !Number.isNaN(note.string) && !Number.isNaN(note.fret);
  const byIndex = !stringed && Number.isNaN(note.octave) && Number.isNaN(note.tone);
  for (let j = i - 1; j >= start; j--) {
    const previous = beats[j] as AtBeat;
    if (stringed ? previous.noteStringLookup.has(note.string) : byIndex && note.index < previous.notes.length) return i - j;
  }
  return Math.max(0, i - start);
}

function newGuard(format: ScoreFormat, bytes: Uint8Array, buffer: alphaTab.io.ByteBuffer): Guard {
  return {
    counts: { masterBars: 0, tracks: 0, staves: 0, bars: 0, voices: 0, beats: 0, notes: 0, bendPoints: 0, zipEntries: 0 },
    lookupChars: 0,
    linkSteps: 0,
    tripped: null,
    zip: hasMagic(bytes, ZIP_MAGIC),
    bytes,
    buffer,
    inflated: 0,
    pending: null,
    contentSeen: false,
    checkText: format === "musicxml" ? prescanMusicXml : format === "gp" || format === "gpx" ? prescanGpif : null,
  };
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

/** alphaTab's importer for each binary or XML format (exact dispatch, no fallthrough). */
const IMPORTER_NAMES: Readonly<Record<Exclude<ScoreFormat, "alphatex" | "pdf">, string>> = {
  gp3: "Guitar Pro 3-5",
  gp4: "Guitar Pro 3-5",
  gp5: "Guitar Pro 3-5",
  gpx: "Guitar Pro 6",
  gp: "Guitar Pro 7-8",
  musicxml: "MusicXML",
};

/**
 * Parses with exactly the importer of the detected format: alphaTex through
 * `ScoreLoader.loadAlphaTex` (which runs only the alphaTex importer), every other format
 * through the one importer of `Environment.buildImporters()` with that format's name, never
 * `ScoreLoader.loadScoreFromBytes`, which tries every importer in turn on the same bytes.
 * Runs under `guard` (see `withGuard`); the MusicXML importer also gets `boundSplicedVoices` and `boundNoteLinks`.
 */
function parse(buffer: alphaTab.io.ByteBuffer, format: ScoreFormat, text: string | null, guard: Guard): AtScore {
  const settings = parserSettings(format);
  if (format === "alphatex") {
    if (text === null) throw new TypeError("alphaTex without text");
    return alphaTab.importer.ScoreLoader.loadAlphaTex(text, settings);
  }
  if (format === "pdf") throw new TypeError("PDF has no importer");
  const name = IMPORTER_NAMES[format];
  const importer = alphaTab.Environment.buildImporters().find((i) => i.name === name);
  if (importer === undefined) throw new TypeError(`alphaTab has no ${name} importer`);
  if (format === "musicxml") {
    boundSplicedVoices(importer, guard);
    boundNoteLinks(importer, guard);
  }
  importer.init(buffer, settings);
  return importer.readScore();
}

/** Where `beat` is in `beats`: its own `index` when that is right (alphaTab keeps it so for beats it adds), otherwise a search. */
function positionOf(beats: readonly AtBeat[], beat: AtBeat): number {
  const at = beat.index;
  return beats[at] === beat ? at : beats.indexOf(beat);
}

/**
 * Bounds alphaTab 1.9.0's MusicXML link pass (`MusicXmlNoteLinks.apply`, run from the
 * importer's `_applySpans` once all beats are known). For a wavy line it walks every beat
 * from the line's start to its stop, and each step (`_nextBeat`) and each link check
 * (`_isLinkable`) searched the bar's beats with `indexOf`, so overlapping lines over a large
 * bar were cubic (a 893 KB file of 4,500 lines over a 9,000-note bar took 27 s). The importer
 * instance's own `_applySpans` (built fresh for this parse) is wrapped; for the duration of
 * the call the two static helpers of alphaTab's link class (reached through a part's
 * `noteLinks`) are replaced by copies of alphaTab's own code that find a beat by its `index`
 * (MusicXML adds beats only with `Voice.addBeat`, which sets it; any beat where it is wrong
 * falls back to the search), and every step the walk takes is charged, with the notes of the
 * beat it reaches, to {@link MAX_LINK_WALK_STEPS}. The helpers are restored when the call
 * ends. Throws when alphaTab lacks any of these members, so an upgrade cannot drop the bound
 * silently.
 */
function boundNoteLinks(importer: alphaTab.importer.ScoreImporter, guard: Guard): void {
  const holder = importer as unknown as Record<string, unknown>;
  const applySpans = holder["_applySpans"];
  if (typeof applySpans !== "function") throw new TypeError("alphaTab's MusicXML importer has no _applySpans to guard");
  const nextBeat = (beat: AtBeat, skipGrace: boolean): AtBeat | null => {
    spend(guard, "linkSteps", 1);
    const voice = beat.voice;
    let bar = voice.bar;
    let beats = voice.beats;
    let index = positionOf(beats, beat) + 1;
    for (;;) {
      while (index < beats.length) {
        const candidate = beats[index] as AtBeat;
        if (!skipGrace || candidate.graceType === GraceType.None) {
          spend(guard, "linkSteps", candidate.notes.length);
          return candidate;
        }
        spend(guard, "linkSteps", 1);
        index++;
      }
      const staff = bar.staff;
      const following = staff.bars[bar.index + 1];
      if (following === undefined || voice.index >= following.voices.length) return null;
      spend(guard, "linkSteps", 1);
      bar = following;
      beats = (following.voices[voice.index] as alphaTab.model.Voice).beats;
      index = 0;
    }
  };
  const isLinkable = (origin: AtNote, destination: AtNote): boolean => {
    const from = origin.beat;
    const to = destination.beat;
    let linkable: boolean;
    if (from.voice.bar.index !== to.voice.bar.index) linkable = from.voice.bar.index < to.voice.bar.index;
    else if (from.voice.index !== to.voice.index) linkable = from.voice.index < to.voice.index;
    else linkable = positionOf(from.voice.beats, from) < positionOf(from.voice.beats, to);
    if (!linkable) alphaTab.Logger.warning("MusicXML", "Ignoring link to a note before its origin");
    return linkable;
  };
  holder["_applySpans"] = function guarded(this: unknown, ...args: unknown[]): unknown {
    const parts = (this as { _indexToTrackInfo?: unknown })._indexToTrackInfo;
    if (!(parts instanceof Map)) throw new TypeError("alphaTab's MusicXML importer has no _indexToTrackInfo to guard");
    const first: unknown = parts.values().next().value;
    const run = (): unknown => (applySpans as (...a: unknown[]) => unknown).apply(this, args);
    if (first === undefined) return run();
    const links = (first as { noteLinks?: { constructor: object } }).noteLinks?.constructor;
    if (links === undefined) throw new TypeError("alphaTab's MusicXML parts have no noteLinks to guard");
    const undo = [replaceMethod(links, "_nextBeat", nextBeat), replaceMethod(links, "_isLinkable", isLinkable)];
    try {
      return run();
    } finally {
      for (let k = undo.length - 1; k >= 0; k--) undo[k]?.();
    }
  };
}

/**
 * Most voices a MusicXML stave may hold while alphaTab parses: the distinct `<voice>` values
 * a part may have ({@link MAX_MUSICXML_VOICES_PER_PART}) plus one for notes without a
 * `<voice>` (alphaTab reads them as voice "1"). alphaTab gives every bar of a stave one voice
 * per distinct value, so no bar holds more.
 */
const MAX_MUSICXML_STAVE_VOICES = MAX_MUSICXML_VOICES_PER_PART + 1;

/**
 * Backstop for the one model-growth path alphaTab 1.9.0's MusicXML importer takes without a
 * wrapped method: for each new `<voice>` value of a stave, `_resolveAndPlaceVoice` splices a
 * new voice into every bar of the stave (`b.voices.splice`, not `Bar.addVoice`), at a cost of
 * bars times voices per splice. The importer instance's own method (built fresh for this
 * parse, so nothing global changes) is wrapped: after a call that grew the bar's voices, the
 * guard is charged one voice per bar of the stave (what the splice made) and trips once the
 * stave holds more than {@link MAX_MUSICXML_STAVE_VOICES} voices. So however the pre-scan's
 * voice count were wrong, at most one splice past that cap runs (at most 10,001 bars times
 * 66 voices) and the voices made count against the guard's voice cap. Throws when alphaTab
 * has no such method, so an alphaTab upgrade cannot drop the backstop silently.
 */
function boundSplicedVoices(importer: alphaTab.importer.ScoreImporter, guard: Guard): void {
  const holder = importer as unknown as Record<string, unknown>;
  const place = holder["_resolveAndPlaceVoice"];
  if (typeof place !== "function") throw new TypeError("alphaTab's MusicXML importer has no _resolveAndPlaceVoice to guard");
  holder["_resolveAndPlaceVoice"] = function guarded(this: unknown, staff: AtStaff, rawVoice: unknown, bar: AtBar): unknown {
    if (guard.tripped !== null) throw new GuardTripped(guard.tripped);
    const before = bar.voices.length;
    const voice: unknown = (place as (...a: unknown[]) => unknown).call(this, staff, rawVoice, bar);
    if (bar.voices.length > before) {
      charge(guard, "voices", staff.bars.length);
      if (bar.voices.length > MAX_MUSICXML_STAVE_VOICES) {
        trip(guard, `alphaTab gave a MusicXML stave more than ${MAX_MUSICXML_STAVE_VOICES} voices while parsing (the voice cap)`);
      }
    }
    return voice;
  };
}

/**
 * True for alphaTab's overflow error (its decoding limit or its own loop limits), found by
 * what the runtime has: `OverflowError` is in alphaTab's type declarations but not exported
 * at runtime (`alphaTab.io` holds only `ByteBuffer` and `IOHelper`), so it is recognised as an
 * `AlphaTabError` whose class is named `OverflowError` or whose message names the limit.
 * alphaTab's GP7 importer wraps it (`cause`), so the cause chain is searched too.
 */
export function isOverflowError(e: unknown): boolean {
  let current: unknown = e;
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    if (current instanceof alphaTab.AlphaTabError) {
      if (current.constructor.name === "OverflowError" || /maxDecodingBufferSize|internal safety threshold/u.test(current.message)) return true;
    }
    current = current.cause;
  }
  return false;
}

/**
 * Parses bytes of a detected format with alphaTab, then converts. The structural pre-checks
 * run first (see `precheck`), then the parse runs under the guard (see `withGuard`).
 * alphaTab's parsing is synchronous and cannot be interrupted, so the time budget is checked
 * around it: before parsing (by the caller), after parsing, and then throughout conversion.
 * A tripped guard or an alphaTab overflow error (its own decoding or loop limits) becomes
 * `too-complex`; any other exception from alphaTab (truncated or damaged data, a file the
 * format's importer refuses) becomes `corrupt-file`. Failure messages are fixed text and
 * never carry file content.
 */
export function importBytes(bytes: Uint8Array, format: ScoreFormat, opts: ImportOptions, startedAt?: number): ImportResult {
  const text = format === "alphatex" ? decodeUtf8Text(bytes) : null;
  if (format === "alphatex" && text === null) {
    return { ok: false, reason: "corrupt-file", message: "the alphatex parser rejected the file as truncated or damaged" };
  }
  const { failure, parseBytes } = precheck(bytes, format, text);
  if (failure !== null) return failure;
  const buffer = alphaTab.io.ByteBuffer.fromBuffer(parseBytes);
  const guard = newGuard(format, parseBytes, buffer);
  let model: AtScore;
  try {
    model = withSilentLogging(() => withGuard(guard, () => parse(buffer, format, text, guard)));
  } catch (e) {
    if (guard.tripped !== null) return { ok: false, reason: "too-complex", message: guard.tripped };
    if (isOverflowError(e)) {
      return { ok: false, reason: "too-complex", message: `the ${format} file exceeds one of the parser's own limits (decoding size or loop counts)` };
    }
    return { ok: false, reason: "corrupt-file", message: `the ${format} parser rejected the file as truncated or damaged` };
  }
  if (guard.tripped !== null) return { ok: false, reason: "too-complex", message: guard.tripped };
  return importModel(model, format, opts, startedAt);
}

/**
 * Applies the structural caps to a parsed alphaTab model before any conversion: tracks
 * (staves), master bars and their product (`checkShape`), then the total beat and note
 * counts (`maxNotes`, default {@link MAX_NOTES}; stops counting at the first one over).
 * Exported for the adapter tests; not part of the public API.
 */
export function modelCapFailure(model: AtScore, maxNotes = MAX_NOTES): CapFailure {
  let staves = 0;
  for (const track of model.tracks) staves += track.staves.length;
  const shape = checkShape(staves, model.masterBars.length, "the file has");
  if (shape !== null) return shape;
  let notes = 0;
  let beats = 0;
  for (const track of model.tracks) {
    for (const staff of track.staves) {
      for (const bar of staff.bars) {
        for (const voice of bar.voices) {
          beats += voice.beats.length;
          if (beats > MAX_BEATS) return tooComplex(`the file has more than ${MAX_BEATS} beats (the beat cap)`);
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
 * counts as a spent budget, and a clock that throws gives {@link clockFailure}.
 */
export function importModel(model: AtScore, format: ScoreFormat, opts: ImportOptions, startedAt?: number): ImportResult {
  const clock = opts.clock;
  const budget = positiveOr(opts.timeBudgetMs, DEFAULT_TIME_BUDGET_MS);
  const read = (): number => {
    try {
      return (clock as () => number)();
    } catch {
      throw new BudgetExceeded(true);
    }
  };
  try {
    const start = startedAt ?? (clock === undefined ? undefined : read());
    const checkBudget = (): void => {
      if (clock === undefined) return;
      const now = read();
      if (start === undefined || !Number.isFinite(start) || !Number.isFinite(now) || now - start > budget) throw new BudgetExceeded();
    };
    checkBudget();
    const cap = modelCapFailure(model);
    if (cap !== null) return { ok: false, ...cap };
    return convert(model, format, opts.filename, checkBudget);
  } catch (e) {
    if (e instanceof BudgetExceeded) {
      if (e.clockThrew) return clockFailure(budget);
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
  const facts: TrackFacts = { notationOnly: false, droppedNotes: 0, openStringBends: [], unparsedChords: [], omittedChords: 0, omittedBends: 0 };
  const { program } = staff.track.playbackInfo;
  if (Number.isInteger(program) && program >= 0 && program <= 127) facts.program = program;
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
  // text and chord names are sanitised first. Files carry names with stray spaces around them
  // ("C "), which `parseChord` rejects, so the ends are trimmed here.
  const text = sanitiseText(atBeat.text);
  const chordName = sanitiseText(atBeat.chord?.name);
  let fallbackText: string | undefined;
  if (chordName) {
    const parsed = parseChord(chordName.trim());
    if (parsed.ok) beat.chord = parsed.value;
    else {
      fallbackText = chordName;
      if (!pushCapped(ctx.facts.unparsedChords, { bar: b, name: chordName, kept: !text })) ctx.facts.omittedChords++;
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
      if (pos.fret === 0 && !pushCapped(ctx.facts.openStringBends, b)) ctx.facts.omittedBends++;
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
