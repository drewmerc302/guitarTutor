/**
 * Messages between the import host (main thread) and the import worker.
 * Everything crosses by structured clone; the file bytes are transferred.
 */

import type { BackingPlan, ImportFailure, ImportReport, Key, LensTrack, ResolvedLensTrack, SongBand, Timeline } from "@gt/contracts";
import type { Mix } from "../../audio";

/** One track made ready to play: what `createRuntime` takes, plus the key. */
export interface PreparedPiece {
  timeline: Timeline;
  track: LensTrack;
  resolved: ResolvedLensTrack;
  key: Key;
  /** What plays along with it, and how loud each part is: a progression that was saved with a band. */
  band?: { readonly backing: BackingPlan; readonly mix: Mix };
  /** The other tracks of a song, which play along as the balance has it (balance.ts); absent when no other track has a note. */
  others?: SongBand;
}

/** A request to the worker. `id` is echoed in the reply. */
export type WorkerRequest =
  | { id: number; type: "import"; bytes: Uint8Array; filename: string }
  | { id: number; type: "prepare"; trackId: string };

/** The worker's reply. */
export type WorkerReply =
  | { id: number; type: "import"; ok: true; report: ImportReport; title?: string; artist?: string; ms: number }
  | { id: number; type: "import"; ok: false; reason: ImportFailure; detail: string; ms: number }
  | { id: number; type: "prepare"; ok: true; prepared: PreparedPiece; ms: number }
  | { id: number; type: "prepare"; ok: false; reason: WorkerPrepareFailure; detail: string; ms: number };

/** Why the worker could not prepare a track: the file's typed failure codes do not apply once it imported. */
export type WorkerPrepareFailure = "prepare-failed";

/** Why a prepare failed: the worker's reason, or the host's own `reload-needed` (the worker that held the imported file is gone). */
export type PrepareFailure = WorkerPrepareFailure | "reload-needed";

/** Largest file the app reads (mirrors DEFAULT_MAX_BYTES in packages/importers/src/import.ts). */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** Longest failure detail shown or announced, characters. */
export const DETAIL_MAX_CHARS = 300;
/** Longest file or track name shown or announced, characters. */
export const NAME_MAX_CHARS = 120;
/** Most tracks and issues a worker reply may carry (the importer's own caps). */
export const MAX_REPLY_TRACKS = 64;
export const MAX_REPLY_ISSUES = 1000;
/** Most strings a track of a reply may have (the importer's MAX_STRINGS). */
const MAX_REPLY_STRINGS = 16;
/** Longest track id accepted; ids are never clipped (the host sends one back to the worker), so a longer one is malformed. */
const MAX_ID_CHARS = 1024;
/** Longest issue code shown. */
const CODE_MAX_CHARS = 60;

/** Control (Cc), format (Cf: bidi marks and overrides, zero-width characters), and line or paragraph separator characters. */
const UNSAFE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/** Text safe to show: control and format (bidi) characters removed, clipped to `max` characters with an ellipsis. */
export function clipText(text: string, max: number): string {
  const clean = text.replace(UNSAFE, "");
  const chars = [...clean];
  if (chars.length <= max) return clean;
  return `${chars.slice(0, Math.max(0, max - 1)).join("")}…`;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === "string";

const FORMATS: readonly string[] = ["gp3", "gp4", "gp5", "gpx", "gp", "musicxml", "alphatex", "pdf"];
const SEVERITIES: readonly string[] = ["info", "warn", "error"];
const IMPORT_FAILURES: readonly string[] = [
  "unrecognised-format",
  "unsupported-format",
  "corrupt-file",
  "file-too-large",
  "import-timeout",
  "no-tracks",
  "too-complex",
];

function confidenceOf(v: unknown): ImportReport["confidence"] | undefined {
  if (!isObj(v) || !isNum(v.sequence) || !isNum(v.timing) || !isNum(v.articulation)) return undefined;
  return { sequence: v.sequence, timing: v.timing, articulation: v.articulation };
}

function trackOf(v: unknown): ImportReport["tracks"][number] | undefined {
  if (!isObj(v)) return undefined;
  const confidence = confidenceOf(v.confidence);
  if (!isStr(v.id) || v.id.length > MAX_ID_CHARS || !isStr(v.name) || confidence === undefined) return undefined;
  if (!isNum(v.strings) || !isNum(v.capo) || !isNum(v.noteCount) || typeof v.isPercussion !== "boolean") return undefined;
  if (!Array.isArray(v.tuning) || v.tuning.length > MAX_REPLY_STRINGS || !v.tuning.every(isNum)) return undefined;
  return {
    id: v.id,
    name: clipText(v.name, NAME_MAX_CHARS),
    strings: v.strings,
    tuning: [...(v.tuning as number[])],
    capo: v.capo,
    isPercussion: v.isPercussion,
    ...(isNum(v.program) ? { program: v.program } : {}),
    noteCount: v.noteCount,
    confidence,
  };
}

function issueOf(v: unknown): ImportReport["issues"][number] | undefined {
  if (!isObj(v) || !isStr(v.severity) || !SEVERITIES.includes(v.severity) || !isStr(v.code) || !isStr(v.message)) return undefined;
  let where: { track?: string; bar?: number } | undefined;
  if (v.where !== undefined) {
    if (!isObj(v.where)) return undefined;
    const { track, bar } = v.where;
    if ((track !== undefined && (!isStr(track) || track.length > MAX_ID_CHARS)) || (bar !== undefined && !isNum(bar))) return undefined;
    where = { ...(track === undefined ? {} : { track }), ...(bar === undefined ? {} : { bar }) };
  }
  return {
    severity: v.severity as ImportReport["issues"][number]["severity"],
    code: clipText(v.code, CODE_MAX_CHARS) as ImportReport["issues"][number]["code"],
    ...(where === undefined ? {} : { where }),
    message: clipText(v.message, DETAIL_MAX_CHARS),
  };
}

/** An import report rebuilt from checked parts, or `undefined`. */
export function reportOf(v: unknown): ImportReport | undefined {
  if (!isObj(v) || !isStr(v.format) || !FORMATS.includes(v.format)) return undefined;
  if (!Array.isArray(v.tracks) || v.tracks.length > MAX_REPLY_TRACKS || !Array.isArray(v.issues) || v.issues.length > MAX_REPLY_ISSUES) return undefined;
  if (v.defaultTrackId !== null && (!isStr(v.defaultTrackId) || v.defaultTrackId.length > MAX_ID_CHARS)) return undefined;
  const confidence = confidenceOf(v.confidence);
  if (confidence === undefined) return undefined;
  const tracks: ImportReport["tracks"] = [];
  for (const t of v.tracks) {
    const track = trackOf(t);
    if (track === undefined) return undefined;
    tracks.push(track);
  }
  const issues: ImportReport["issues"] = [];
  for (const i of v.issues) {
    const issue = issueOf(i);
    if (issue === undefined) return undefined;
    issues.push(issue);
  }
  return { format: v.format as ImportReport["format"], tracks, defaultTrackId: v.defaultTrackId, confidence, issues };
}

/** An optional name of a reply: clipped, and left out when it is missing, blank or not text. */
function nameOf<K extends "title" | "artist">(field: K, v: unknown): { [P in K]?: string } {
  const text = isStr(v) ? clipText(v, NAME_MAX_CHARS).trim() : "";
  return (text === "" ? {} : { [field]: text }) as { [P in K]?: string };
}

const isArrays = (o: Obj, names: readonly string[]): boolean => names.every((n) => Array.isArray(o[n]));

/** A prepared piece's shape, one level deep: the arrays are not walked (a dense timeline has up to 200,000 events). */
export function pieceOf(v: unknown): PreparedPiece | undefined {
  if (!isObj(v) || !isObj(v.timeline) || !Array.isArray(v.track) || !Array.isArray(v.resolved) || !isObj(v.key)) return undefined;
  const t = v.timeline;
  if (!isNum(t.ppq) || !isStr(t.trackId) || !isNum(t.endTick) || !isObj(t.confidence) || !isObj(t.tempo) || !Array.isArray(t.tempo.points)) return undefined;
  if (!isArrays(t, ["bars", "events", "groups", "chords", "hands"])) return undefined;
  const instrument = t.instrument;
  if (!isObj(instrument) || !isNum(instrument.capo) || !isNum(instrument.frets)) return undefined;
  if (!Array.isArray(instrument.tuning) || instrument.tuning.length === 0 || instrument.tuning.length > MAX_REPLY_STRINGS || !instrument.tuning.every(isNum)) return undefined;
  const tonic = v.key.tonic;
  if (!isObj(tonic) || !isStr(tonic.letter) || !isNum(tonic.accidental) || !isStr(v.key.mode)) return undefined;
  const { others } = v;
  // A band that makes no sense is left out: the track is then heard alone.
  if (others !== undefined && !(isObj(others) && Array.isArray(others.drums) && Array.isArray(others.tracks) && others.tracks.every((t) => isObj(t) && Array.isArray(t.notes)))) {
    const alone: Obj = { ...v };
    delete alone.others;
    return alone as unknown as PreparedPiece;
  }
  return v as unknown as PreparedPiece;
}

/**
 * The reply as a checked value (types and shapes verified, tracks and issues
 * bounded, strings clipped and stripped; a report is rebuilt, not passed
 * through), or `undefined` when it is not a well-formed reply.
 */
export function validateReply(data: unknown): WorkerReply | undefined {
  if (!isObj(data) || !isNum(data.id) || !Number.isInteger(data.id) || !isNum(data.ms) || typeof data.ok !== "boolean") return undefined;
  const { id, ms, ok } = data;
  if (data.type === "import") {
    if (ok) {
      const report = reportOf(data.report);
      if (report === undefined) return undefined;
      return { id, type: "import", ok: true, report, ...nameOf("title", data.title), ...nameOf("artist", data.artist), ms };
    }
    if (!isStr(data.reason) || !IMPORT_FAILURES.includes(data.reason) || !isStr(data.detail)) return undefined;
    return { id, type: "import", ok: false, reason: data.reason as ImportFailure, detail: clipText(data.detail, DETAIL_MAX_CHARS), ms };
  }
  if (data.type === "prepare") {
    if (ok) {
      const prepared = pieceOf(data.prepared);
      return prepared === undefined ? undefined : { id, type: "prepare", ok: true, prepared, ms };
    }
    if (data.reason !== "prepare-failed" || !isStr(data.detail)) return undefined;
    return { id, type: "prepare", ok: false, reason: "prepare-failed", detail: clipText(data.detail, DETAIL_MAX_CHARS), ms };
  }
  return undefined;
}

