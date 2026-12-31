/**
 * The player: the one runtime, whatever is loaded into it, and the Play
 * screen's state.
 *
 * The runtime publishes every frame. Only {@link PlayFrame} follows that; the
 * rest of the state is rebuilt when a beat, a second, the pattern or the
 * transport changes.
 */

import type { ColorBy, ImportReport, Instrument, Key, LoopRange, Timeline } from "@gt/contracts";
import {
  METRIC_CLOCK_MIN_CONFIDENCE,
  contextVM,
  importVM,
  nowNextVM,
  nowPlayingVM,
  transportVM,
} from "@gt/viewmodels";
import { recordAttempt } from "@gt/practice";
import { createRuntime, type Runtime, type RuntimeSnapshot } from "../transport";
import { labelsIn } from "./defaults";
import { OK, refuse, type Core } from "./core";
import type { PreparedPiece } from "./host/protocol";
import { BOOKMARKS_MAX, bookmarkName, sectionsIn } from "./storage/validate";
import { createStableVMs } from "./host/stableVMs";
import type { SongNames } from "./names";
import { fingersOf, pictureOf } from "./picture";
import { singleLens, type Lenses } from "./piece";
import { createEmitter, createMemo, createView } from "./store";
import { startOf, switchPoint, trackRows } from "./trackChoice";
import type { Bookmark, Fingering, ItemKind, Outcome, PlayCommands, PlayFacade, PlayFrame, PlayState, SongBars, SongPlace, SongSection } from "./types";


/** Something to play, with what the screen says about it. */
export interface Loaded {
  /** Library id, `null` for a piece that is not in the library. */
  itemId: string | null;
  kind: ItemKind;
  title: string;
  artist: string | null;
  piece: PreparedPiece;
  /** The import report and the chosen track of a song. */
  song: { report: ImportReport; trackId: string } | null;
  /** The file was added with others and is played for the first time: its list of tracks opens (UX-13a). */
  askTrack?: boolean;
  /** The song with words these chords are of, and its parts, each at its first bar. */
  sheet?: { id: string; sections: readonly SongSection[] };
  /** Where it opens and how fast, when that is not its start and its full speed. */
  at?: { bar: number; speed: number };
}

export type OpenResult = { ok: true; loaded: Loaded } | Extract<Outcome, { ok: false }>;

export interface PlayerDeps {
  /** Reads a library item, with another track than the saved one when `trackId` is given. */
  open(id: string, trackId?: string, wanted?: () => boolean): Promise<OpenResult>;
  /** Stops whatever else is sounding. */
  silenceOthers(): void;
  /** Whole minutes that a song has sounded, for the history. */
  logSong(id: string, title: string, minutes: number, bpm: number): void;
  /** Shows a song with its words, at a bar (from 1) and a tempo. */
  showWords(id: string, bar: number, bpm: number): Outcome;
  /** The bookmarks of a song of the Library (`null` for anything else), and the way to change them. */
  bookmarks(id: string): readonly Bookmark[] | null;
  setBookmarks(id: string, change: (marks: readonly Bookmark[]) => readonly Bookmark[]): boolean;
}

export interface Player extends PlayFacade {
  /**
   * Opens the piece the last visit was at, paused at its bar (bar 1 is where the piece starts), once the Library has been read (`loaded`
   * false when it could not be). Quietly does nothing, and forgets the note, when it cannot.
   */
  restore(loaded?: boolean): Promise<void>;
  refresh(): void;
  onStale(listener: () => void): () => void;
  /** Puts a piece into the player and shows it. */
  load(loaded: Loaded): void;
  /** The instrument of the piece while Play shows it, else `null`. The piece's key is the song's own and is not set from anywhere. */
  adopted(): { instrument: Instrument } | null;
  pause(): void;
  /** Play is no longer on screen. */
  leave(): void;
  /** The item was renamed (what it is called now) or removed (`null`). */
  itemChanged(id: string, names: SongNames | null): void;
  /** Lends the runtime for calibration; with no piece loaded, one that is thrown away on `release`. */
  borrowRuntime(): { runtime: Runtime; release(): void };
  dispose(): void;
}

/** What is in the player: the piece, its runtime and what was worked out from it once. */
interface Deck extends Loaded {
  runtime: Runtime;
  unsubscribe(): void;
  key: Key;
  /** The patterns that follow the music; what is shown is `lenses`, one pinned pattern or these. */
  following: Lenses;
  lenses: Lenses;
  fingering: Fingering;
  /** True when at least half of the notes have a finger that can be shown as fact. */
  fingersKnown: boolean;
  /** False when the import could not make out the timing: step mode only. */
  timed: boolean;
  /** Where the piece starts: the first tick of the bar of its first note ({@link startOf}). */
  start: number;
  map: SongBars;
  /** A play-through under way since the start of the piece: its slowest speed. `null` when it does not count. */
  run: { speed: number } | null;
}

/** A track being made ready while the piece goes on playing. */
interface Switching {
  readonly trackId: string;
}

interface Ready {
  readonly at: "ready";
  readonly deck: Deck;
  /** Why an action was refused. */
  readonly message: string | null;
  readonly trackPickerOpen: boolean;
  readonly switching: Switching | null;
}

/**
 * What is in the player. A task that waits keeps the state (or the `switching`) it started from, and goes on only if
 * that is still the one there.
 */
type State =
  | { readonly at: "empty" }
  | { readonly at: "opening"; readonly from: "library"; readonly id: string }
  | { readonly at: "opening"; readonly from: "last visit"; readonly id: string; readonly want: Place }
  | Ready
  | { readonly at: "failed"; readonly message: string };

/** What the screen is told of a state, apart from the piece itself. */
function faceOf(state: State): Pick<PlayState, "status" | "message" | "trackPickerOpen"> {
  switch (state.at) {
    case "empty":
      return { status: "empty", message: null, trackPickerOpen: false };
    case "opening":
      return { status: "loading", message: null, trackPickerOpen: false };
    case "ready":
      return { status: "ready", message: state.message, trackPickerOpen: state.trackPickerOpen };
    case "failed":
      return { status: "failed", message: state.message, trackPickerOpen: false };
  }
}

/** The longest id of a note that is believed; real ones are far shorter. */
const PLACE_ID_MAX = 200;

/** Where the player was: a library item and a bar, counted from 1; the speed when it was not full, and the loop when there was one (bars from 1, both included). */
export interface Place {
  id: string;
  bar: number;
  /** Percent, 25 to 100, in steps of 5. */
  speed?: number;
  loop?: { from: number; to: number };
}

/** The slowest the transport goes, in percent. */
const SPEED_MIN = 25;

/** The speed of a note, or `undefined` when it is not one that can be set. */
function speedIn(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= SPEED_MIN && value < 100 && value % 5 === 0 ? value : undefined;
}

/** The loop of a note, or `undefined` when it is not whole bars in order. */
function loopIn(value: unknown): { from: number; to: number } | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { from, to } = value as Record<string, unknown>;
  if (typeof from !== "number" || typeof to !== "number" || !Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 1 || to < from) return undefined;
  return { from, to };
}

/** The index of the bar that holds `tick`. */
function barIndexOf(bars: readonly { startTick: number; endTick: number }[], tick: number): number {
  const at = bars.findIndex((b) => tick < b.endTick);
  return at < 0 ? Math.max(0, bars.length - 1) : at;
}

/** The bars that hold a note (one starts there or still sounds there) and the bar of `start`. The events are sorted by tick. */
function songBarsOf({ bars, events }: Pick<Timeline, "bars" | "events">, start: number, song: boolean, sheet: Loaded["sheet"]): SongBars {
  const notes = bars.map(() => false);
  let from = 0;
  for (const e of events) {
    while (from < bars.length - 1 && e.tick >= (bars[from]?.endTick ?? 0)) from++;
    for (let i = from; i < bars.length && (i === from || (bars[i]?.startTick ?? 0) < e.tick + e.duration); i++) notes[i] = true;
  }
  let name: string | null = null;
  const inSection = bars.map((b, i) => (name = sheet?.sections.find((s) => s.bar === i + 1)?.name ?? b.section ?? name));
  return { notes, start: barIndexOf(bars, start) + 1, inSection, sections: sheet?.sections ?? (song ? sectionsIn(bars) : []) };
}

/** What a note says, or `null` when it is not a place. */
export function placeIn(text: string | null): Place | null {
  if (text === null) return null;
  let read: unknown;
  try {
    read = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof read !== "object" || read === null) return null;
  const { id, bar, speed, loop } = read as Record<string, unknown>;
  if (typeof id !== "string" || id === "" || id.length > PLACE_ID_MAX) return null;
  if (typeof bar !== "number" || !Number.isSafeInteger(bar) || bar < 1) return null;
  // A speed or a loop that makes no sense is left out; the place is still good.
  const [s, l] = [speedIn(speed), loopIn(loop)];
  return { id, bar, ...(s === undefined ? {} : { speed: s }), ...(l === undefined ? {} : { loop: l }) };
}

export function createPlayer(core: Core, { open, silenceOthers, logSong, showWords, bookmarks, setBookmarks }: PlayerDeps): Player {
  const { deps } = core;
  const frames = createEmitter();
  const memo = createMemo();
  const frameMemo = createMemo();
  let stage = false;
  /** The frets the screen asks the neck to show; 0 for the camera's own window. */
  let wantedFrets = 0;
  let signature = "";
  /** Goes up whenever the picture jumps instead of moving on. */
  let cut = 0;
  /** Tick of the last published picture. */
  let shown = 0;
  let applied = core.settings();
  /** The note of the last visit, until the piece it names is opened or given up. */
  const left = readPlace();
  const last = placeIn(left);
  /** Set by {@link move} only. */
  let state: State = last === null ? { at: "empty" } : { at: "opening", from: "last visit", id: last.id, want: last };
  /** The note as it stands now; the bar it was last written for. */
  let noted: string | null = left;
  let notedBar = -1;

  function readPlace(): string | null {
    try {
      return deps.place?.get() ?? null;
    } catch {
      return null;
    }
  }

  function writePlace(text: string | null): void {
    if (text === noted) return;
    noted = text;
    try {
      deps.place?.set(text);
    } catch {
      // Refused: the next visit shows the Library.
    }
  }

  /** Keeps where the player is: a library piece and its bar, or nothing when it shows something else. */
  function remember(d: Deck): void {
    const { bars } = d.piece.timeline;
    const { position, transport } = d.runtime.getSnapshot();
    const bar = Math.min(bars.length - 1, Math.max(0, position.bar));
    notedBar = bar;
    const speed = speedIn(Math.round(transport.speed * 100));
    const loop = transport.loop === undefined ? undefined : { from: barIndexOf(bars, transport.loop.a) + 1, to: barIndexOf(bars, transport.loop.b - 1) + 1 };
    const text = d.itemId === null || bars.length === 0 ? null : JSON.stringify({ id: d.itemId, bar: bar + 1, ...(speed === undefined ? {} : { speed }), ...(loop === undefined ? {} : { loop }) });
    writePlace(text);
    // One that was played to its end was not left anywhere.
    if (d.itemId !== null) core.keepPlace(d.itemId, transport.tick >= d.piece.timeline.endTick ? null : text);
  }

  const deckNow = (): Deck | undefined => (state.at === "ready" ? state.deck : undefined);

  /**
   * The one way from one state to another. A piece that `next` does not keep is let go, after the state is set, so
   * that whatever hears of it finds the player where it is now.
   */
  function move<S extends State>(next: S): S {
    const before = deckNow();
    state = next;
    if (before !== undefined && before !== deckNow()) {
      before.unsubscribe();
      before.runtime.dispose();
      heard.since = null;
    }
    return next;
  }

  /** Changes what goes with the piece, and keeps the piece. */
  function amend(patch: Partial<Pick<Ready, "message" | "trackPickerOpen" | "switching">>): void {
    if (state.at === "ready") move({ ...state, ...patch });
  }

  const colorByInForce = (): ColorBy => {
    const { colorBy } = core.settings();
    return colorBy === "finger" && deckNow()?.fingersKnown === false ? "role" : colorBy;
  };

  // -------------------------------------------------------------------------
  // State

  /** Changes when the slow state may have changed. */
  function signatureOf(d: Deck): string {
    const s = d.runtime.getSnapshot();
    const { playing, mode, speed, countIn, loop } = s.transport;
    const { bar, beat, inCountIn } = s.position;
    return [playing, mode, speed, countIn, loop?.a, loop?.b, bar, Math.floor(beat), inCountIn, s.countingIn, Math.floor(s.frame.seconds), s.frame.segment].join("|");
  }

  function build(): PlayState {
    const settings = core.settings();
    const neck = memo("neck", [settings.camera, settings.colorBy, settings.lookahead, settings.depiction], () => ({
      camera: settings.camera,
      colorBy: settings.colorBy,
      lookahead: settings.lookahead,
      depiction: settings.depiction,
    }));
    const shared = { ...faceOf(state), stage, neck, colorByInForce: colorByInForce() };
    const d = deckNow();
    if (d === undefined) {
      return {
        ...shared,
        itemId: null,
        kind: null,
        sheet: null,
        nowPlaying: null,
        songMap: null,
        bookmarks: null,
        chordName: null,
        keyLabel: null,
        lens: null,
        transport: null,
        nowNext: null,
        tracks: memo("no tracks", [], () => []),
        band: false,
        report: null,
        warningCount: 0,
        fingering: "none",
      };
    }
    const { timeline } = d.piece;
    const s = d.runtime.getSnapshot();
    const tick = Math.max(0, s.position.tick);
    const nowNext = timeline.chords.length === 0 ? null : memo("now next", [timeline, signature], () => nowNextVM(timeline, tick));
    const report = memo("report", [d.song], () =>
      d.song === null ? null : importVM({ status: "done", report: d.song.report, failure: null, selectedTrackId: d.song.trackId }),
    );
    const { title } = s.frame;
    const pinned = d.lenses.track[s.frame.segment]?.pinned ?? false;
    const seconds = Math.floor(s.frame.seconds);
    return {
      ...shared,
      itemId: d.itemId,
      kind: d.kind,
      sheet: d.sheet?.id ?? null,
      nowPlaying: memo("now playing", [d.title, d.artist, timeline, s.position.bar, seconds], () =>
        nowPlayingVM({ title: d.title, artist: d.artist }, timeline, tick, seconds),
      ),
      songMap: d.map,
      bookmarks: d.kind === "song" && d.itemId !== null ? bookmarks(d.itemId) : null,
      chordName: nowNext?.now?.name ?? null,
      keyLabel: memo("key", [d.key, timeline], () => contextVM(d.key, timeline.instrument, "track").keyLabel),
      lens: memo("lens", [title, pinned], () => ({ title, pinned })),
      transport: memo("transport", [timeline, signature], () =>
        transportVM(s.transport, s.position, { confidence: { ...timeline.confidence, timing: d.timed ? 1 : 0 } }),
      ),
      nowNext,
      tracks: memo("tracks", [d.song], () => (d.song === null ? [] : trackRows(d.song.report, d.song.trackId))),
      // Without a timing it is only stepped through, which sounds the chosen track alone.
      band: d.timed && d.piece.others !== undefined,
      report,
      warningCount: d.song?.report.issues.filter((i) => i.severity !== "info").length ?? 0,
      fingering: d.fingering,
    };
  }

  // -------------------------------------------------------------------------
  // The live picture

  const stable = createStableVMs();

  /** The picture of one published frame; each part is worked out when it is first read. */
  function frameOf(d: Deck, s: RuntimeSnapshot): PlayFrame {
    const settings = core.settings();
    return pictureOf(
      { frame: s.frame, camera: s.camera, position: s.position, loop: s.transport.loop, countingIn: s.countingIn, playing: s.playing },
      {
        timeline: d.piece.timeline,
        key: d.key,
        stable,
        memo: frameMemo,
        look: { depiction: settings.depiction, labels: labelsIn(settings, "chords"), colorBy: colorByInForce() },
        orientation: settings.orientation,
        handedness: settings.handedness,
        cut,
        nowMs: s.playing ? deps.clock.perfNow() : undefined,
        frets: wantedFrets > 0 ? wantedFrets : undefined,
      },
    );
  }

  // -------------------------------------------------------------------------
  // Loading

  function changed(): void {
    view.refresh();
    frames.emit();
  }

  function onPublish(d: Deck): void {
    if (deckNow() !== d) return;
    const { transport, position } = d.runtime.getSnapshot();
    hear(d, transport.playing, transport.speed);
    // Time runs back only when a loop returns: every other jump is a seek and has counted already.
    if (position.tick < shown) cut++;
    shown = position.tick;
    // At its end too, where the bar is the one before.
    if (position.bar !== notedBar || (!transport.playing && transport.tick >= d.piece.timeline.endTick)) remember(d);
    if (d.run !== null && !transport.playing) {
      if (transport.tick >= d.piece.timeline.endTick && d.itemId !== null) record(d, d.itemId, d.run.speed);
      d.run = null;
    }
    const next = signatureOf(d);
    if (next !== signature) {
      signature = next;
      view.refresh();
    }
    frames.emit();
  }

  /** The piece was played from its start to its end: its opening tempo at the slowest speed used. */
  function record(d: Deck, id: string, speed: number): void {
    const bpm = Math.round((d.piece.timeline.tempo.points[0]?.bpm ?? 0) * speed);
    if (bpm > 0) core.updateProfile((p) => ({ ...p, items: recordAttempt(p.items, id, { bpm, clean: true, date: core.today() }) }));
  }

  /** What a song has sounded and the history does not have yet: what is short of a minute waits for the next time it is played. `since` is when it began to, `null` while it does not. */
  let heard: { id: string; seconds: number; since: number | null } = { id: "", seconds: 0, since: null };

  function hear(d: Deck, playing: boolean, speed: number): void {
    if (d.itemId === null || d.kind !== "song") return;
    const now = deps.clock.perfNow() / 1000;
    if (heard.id !== d.itemId) heard = { id: d.itemId, seconds: 0, since: null };
    if (heard.since !== null) heard.seconds += now - heard.since;
    heard.since = playing ? now : null;
    const minutes = Math.floor(heard.seconds / 60);
    if (minutes === 0) return;
    // Taken off before anyone is told, so that a look from inside the telling does not count them twice.
    heard.seconds -= minutes * 60;
    logSong(d.itemId, d.title, minutes, Math.round((d.piece.timeline.tempo.points[0]?.bpm ?? 0) * speed));
  }

  /** The item counts as played today. */
  function touch(d: Deck): void {
    if (d.itemId !== null) core.played(d.itemId);
  }

  function load(loaded: Loaded): void {
    // The old piece goes before the new one's runtime is made: they share the sink.
    move({ at: "empty" });
    const { piece, song } = loaded;
    const settings = core.settings();
    const report = song?.report.tracks.find((t) => t.id === song.trackId);
    const timed = (report?.confidence.timing ?? 1) >= METRIC_CLOCK_MIN_CONFIDENCE;
    const mode = timed ? "metric" : "step";
    const start = startOf(piece.timeline);
    const runtime = createRuntime(deps.audio().runtime, piece, {
      mode: start > 0 || loaded.at !== undefined ? "metric" : mode,
      countIn: settings.countIn,
      lookahead: settings.lookahead,
      camera: settings.camera,
      latencyOffsetMs: settings.latencyMs,
      ...(loaded.at === undefined ? {} : { speed: loaded.at.speed }),
    });
    const first = loaded.at === undefined ? start : (piece.timeline.bars[loaded.at.bar - 1]?.startTick ?? start);
    // Before anything is shown. A seek in step mode sounds what it lands on, so the mode is set after it.
    if (first > 0) {
      runtime.seek({ kind: "tick", tick: first });
      runtime.setMode(mode);
    }
    applied = settings;
    const lenses: Lenses = { track: piece.track, resolved: piece.resolved };
    const d: Deck = { ...loaded, runtime, unsubscribe: () => undefined, key: piece.key, following: lenses, lenses, timed, start, map: songBarsOf(piece.timeline, start, loaded.kind === "song", loaded.sheet), run: null, ...fingersOf(piece) };
    move({ at: "ready", deck: d, message: null, trackPickerOpen: loaded.askTrack === true, switching: null });
    cut++;
    shown = runtime.getSnapshot().position.tick;
    signature = signatureOf(d);
    d.unsubscribe = runtime.subscribe(() => onPublish(d));
    remember(d);
    changed();
  }

  /** `open`, with a rejection turned into a refusal, so that nothing waits for ever. */
  async function opened(id: string, trackId: string | undefined, sorry: string, wanted?: () => boolean): Promise<OpenResult> {
    try {
      return await open(id, trackId, wanted);
    } catch (error) {
      console.error("session: opening failed", error);
      return refuse("open-failed", sorry);
    }
  }

  /** Notes why something was refused and passes it on. */
  function refused(outcome: Extract<Outcome, { ok: false }>): Outcome {
    amend({ message: outcome.message });
    view.refresh();
    return outcome;
  }

  function clearMessage(): void {
    if (state.at !== "ready" || state.message === null) return;
    amend({ message: null });
    view.refresh();
  }

  const NOTHING = refuse("nothing-loaded", "Open a song first.");
  const REPLACED = refuse("replaced", "Something else was opened instead.");

  function seek(d: Deck, target: Parameters<Runtime["seek"]>[0]): void {
    cut++;
    d.runtime.seek(target);
    remember(d);
  }

  function show(d: Deck, lenses: Lenses): void {
    d.lenses = lenses;
    d.runtime.setLens(lenses.track, lenses.resolved);
    // The segment number may be the same as before under the new track.
    changed();
  }

  // -------------------------------------------------------------------------
  // Commands

  /** Every command that needs a piece goes through here: `none` while there is none. */
  const withPiece = <T>(none: T, act: (ready: Ready) => T): T => (state.at === "ready" ? act(state) : none);
  const withDeck = (act: (d: Deck) => void): void => withPiece(undefined, ({ deck }) => act(deck));

  function pause(): void {
    withDeck((d) => {
      if (d.runtime.getSnapshot().transport.playing) d.runtime.pause();
    });
  }

  function setStage(on: boolean): void {
    if (stage === on) return;
    stage = on;
    deps.keepAwake(on);
    view.refresh();
  }

  /** Puts the piece just loaded where it was left, at the speed and in the loop it had. */
  function goBack(want: Place, bars: number): void {
    if (want.speed !== undefined) commands.setSpeed(want.speed / 100);
    if (want.loop !== undefined && want.loop.to <= bars) commands.setLoopBars(want.loop.from, want.loop.to);
    if (want.bar > 1) commands.seekBar(want.bar);
    else {
      // Bar 1 is where the piece starts, which is past a loop that lies before the first note: it opens in its loop.
      const d = deckNow();
      if (d !== undefined && want.loop !== undefined && want.loop.from < d.map.start && d.runtime.getSnapshot().transport.loop !== undefined) commands.seekBar(want.loop.from);
    }
  }

  /** Opens a library item in place of what is there, on `trackId` when given and the file still has it: where it was left, or with `fresh` at its start. */
  async function openFresh(id: string, trackId: string | undefined, fresh = false): Promise<Outcome> {
    // Paused first, so that the old piece notes its last bar. It is let go here: nothing reaches it while the other opens.
    pause();
    const mine = move({ at: "opening", from: "library", id });
    changed();
    deps.navigate("play");
    const sorry = "That could not be opened. Try again.";
    let r = await opened(id, trackId, sorry);
    if (state !== mine) return REPLACED;
    if (!r.ok && (r.reason === "no-such-track" || r.reason === "no-notes")) {
      r = await opened(id, undefined, sorry);
      if (state !== mine) return REPLACED;
    }
    if (!r.ok) {
      move({ at: "failed", message: r.message });
      changed();
      return r;
    }
    // Read first: loading notes the piece at its start.
    const left = fresh || !Object.hasOwn(core.places(), id) ? null : placeIn(core.places()[id] ?? null);
    load(r.loaded);
    const bars = r.loaded.piece.timeline.bars.length;
    if (left !== null && left.bar <= bars) goBack(left, bars);
    return OK;
  }

  /** Puts the loaded piece at a place, with its loop or none. */
  function goTo(d: Deck, place: SongPlace): void {
    const last = d.piece.timeline.bars.length;
    if (place.loop !== undefined && place.loop.to <= last) commands.setLoopBars(place.loop.from, place.loop.to);
    else commands.clearLoop();
    commands.seekBar(Math.min(last, Math.max(1, place.bar)));
  }

  /** The open song and its id, when bookmarks can be kept for what is loaded. */
  function marked(): { d: Deck; id: string; trackId: string; marks: readonly Bookmark[] } | undefined {
    const d = deckNow();
    if (d === undefined || d.kind !== "song" || d.itemId === null || d.song === null) return undefined;
    const marks = bookmarks(d.itemId);
    return marks === null ? undefined : { d, id: d.itemId, trackId: d.song.trackId, marks };
  }

  const NO_SONG = refuse("no-song", "Open a song first.");
  const NO_MARK = refuse("not-found", "That bookmark is gone.");
  const NO_NAME = refuse("no-name", "Give it a name.");
  const FULL = refuse("bookmarks-full", `This song has ${String(BOOKMARKS_MAX)} bookmarks already.`);

  /** Plays from where it stands, or from its start when it is at its end; with `countIn` false it goes on without one. */
  const start = (countIn: boolean): void =>
    withDeck((d) => {
      silenceOthers();
      clearMessage();
      void deps.audio().resume()?.catch(() => undefined);
      const { transport } = d.runtime.getSnapshot();
      if (transport.playing) return;
      touch(d);
      const atEnd = transport.tick >= d.piece.timeline.endTick;
      // With a loop set, it is the loop that is wanted.
      if (atEnd) seek(d, { kind: "tick", tick: transport.loop?.a ?? d.start });
      d.runtime.play({ countIn });
      const started = d.runtime.getSnapshot().transport.playing;
      d.run = started && transport.loop === undefined && (atEnd || transport.tick <= d.start) ? { speed: transport.speed } : null;
    });

  const commands: PlayCommands = {
    openItem: (id) => openFresh(id, undefined),
    async openAt(id, place) {
      if (deckNow()?.itemId === id) {
        // Coming from the Library it is paused; on the Play screen it goes on.
        if (core.screen() === "library") pause();
        const d = deckNow();
        const there = d?.song !== null && d?.song !== undefined && place.trackId !== undefined && trackRows(d.song.report, d.song.trackId).some((t) => t.id === place.trackId && t.choosable);
        if (there && place.trackId !== undefined) {
          const r = await commands.chooseTrack(place.trackId);
          if (!r.ok) return r;
        }
        deps.navigate("play");
      } else {
        const r = await openFresh(id, place.trackId, true);
        if (!r.ok) return r;
      }
      const d = deckNow();
      if (d?.itemId !== id) return REPLACED;
      goTo(d, place);
      return OK;
    },
    addBookmark(text, place) {
      const song = marked();
      if (song === undefined) return NO_SONG;
      const name = bookmarkName(text);
      if (name === "") return refused(NO_NAME);
      if (song.marks.length >= BOOKMARKS_MAX) return refused(FULL);
      const last = song.d.piece.timeline.bars.length;
      const bar = Math.min(last, Math.max(1, Math.round(place.bar)));
      const loop = place.loop === undefined ? {} : { loop: { from: place.loop.from, to: place.loop.to } };
      const mark: Bookmark = { id: core.deps.newId(), name, bar, trackId: song.trackId, ...loop };
      setBookmarks(song.id, (marks) => [...marks, mark]);
      core.showToast(`Bookmarked ${name}`);
      return OK;
    },
    renameBookmark(markId, text) {
      const song = marked();
      if (song === undefined) return NO_SONG;
      if (!song.marks.some((m) => m.id === markId)) return refused(NO_MARK);
      const name = bookmarkName(text);
      if (name === "") return refused(NO_NAME);
      setBookmarks(song.id, (marks) => marks.map((m) => (m.id === markId ? { ...m, name } : m)));
      return OK;
    },
    goToBookmark(markId) {
      const song = marked();
      if (song === undefined) return NO_SONG;
      const mark = song.marks.find((m) => m.id === markId);
      if (mark === undefined) return refused(NO_MARK);
      const last = song.d.piece.timeline.bars.length;
      if (mark.loop !== undefined && mark.loop.to <= last) commands.setLoopBars(mark.loop.from, mark.loop.to);
      commands.seekBar(Math.min(last, mark.bar));
      return OK;
    },
    moveBookmark(markId, to) {
      const song = marked();
      if (song === undefined) return NO_SONG;
      const mark = song.marks.find((m) => m.id === markId);
      if (mark === undefined) return refused(NO_MARK);
      const last = song.d.piece.timeline.bars.length;
      const bar = Math.min(last, Math.max(1, Math.round(to)));
      if (bar === mark.bar) return OK;
      const put = (at: Bookmark): void => void setBookmarks(song.id, (marks) => marks.map((m) => (m.id === markId ? { ...at, name: m.name } : m)));
      const { loop, ...rest } = mark;
      const from = loop === undefined ? 0 : Math.max(1, loop.from + bar - mark.bar);
      const moved = loop === undefined || from > last ? undefined : { from, to: Math.min(last, Math.max(from, loop.to + bar - mark.bar)) };
      put({ ...rest, bar, ...(moved === undefined ? {} : { loop: moved }) });
      core.showToast(`Moved ${mark.name} to bar ${String(bar)}`, () => {
        if (bookmarks(song.id)?.some((m) => m.id === markId) !== true) return Promise.resolve(NO_MARK);
        put(mark);
        return Promise.resolve(OK);
      });
      return OK;
    },
    removeBookmark(markId) {
      const song = marked();
      if (song === undefined) return NO_SONG;
      const at = song.marks.findIndex((m) => m.id === markId);
      const mark = song.marks[at];
      if (mark === undefined) return refused(NO_MARK);
      setBookmarks(song.id, (marks) => marks.filter((m) => m.id !== markId));
      core.showToast(`Removed bookmark ${mark.name}`, async () => {
        const now = bookmarks(song.id);
        if (now === null) return refuse("not-found", "That song is no longer in your songs.");
        if (now.some((m) => m.id === markId)) return OK;
        if (now.length >= BOOKMARKS_MAX) return FULL;
        setBookmarks(song.id, (marks) => [...marks.slice(0, at), mark, ...marks.slice(at)]);
        return OK;
      });
      return OK;
    },
    openTrackPicker() {
      amend({ trackPickerOpen: true });
      view.refresh();
    },
    closeTrackPicker() {
      amend({ trackPickerOpen: false });
      view.refresh();
    },
    async chooseTrack(trackId) {
      if (state.at !== "ready") return NOTHING;
      const d = state.deck;
      if (d.song === null || d.itemId === null) return refused(refuse("no-tracks", "This piece has only one track."));
      if (trackId === d.song.trackId) {
        // Back to the one that plays: a track still being made ready is not wanted any more.
        amend({ switching: null, trackPickerOpen: false });
        view.refresh();
        return OK;
      }
      const mine: Switching = { trackId };
      amend({ switching: mine, message: null });
      view.refresh();
      // The piece goes on playing while the new track is made ready; where it is then is where the new one starts (UX-13b).
      const wanted = (): boolean => state.at === "ready" && state.switching === mine;
      const r = await opened(d.itemId, trackId, "That track could not be opened. Try again.", wanted);
      if (!wanted()) return REPLACED;
      if (!r.ok) {
        amend({ switching: null });
        return refused(r);
      }
      const { transport, position } = d.runtime.getSnapshot();
      load(r.loaded);
      const next = deckNow();
      if (next === undefined) return OK;
      const { timeline } = next.piece;
      if (transport.mode === "step" || next.timed) next.runtime.setMode(transport.mode);
      if (transport.speed !== next.runtime.getSnapshot().transport.speed) next.runtime.setSpeed(transport.speed);
      if (transport.loop !== undefined) next.runtime.setLoop({ a: transport.loop.a, b: transport.loop.b });
      // A loop keeps the place as it is, even before the new track's first note.
      const from = next.runtime.getSnapshot().transport.loop === undefined ? next.start : 0;
      seek(next, { kind: "tick", tick: switchPoint(timeline.bars, timeline.endTick, position.tick, from) });
      // It goes on in the middle of the music: no count-in.
      if (transport.playing) start(false);
      else remember(next);
      return OK;
    },
    toggleStage: () => setStage(!stage),
    setFrets(frets) {
      const next = Number.isFinite(frets) ? Math.max(0, Math.floor(frets)) : 0;
      if (next === wantedFrets) return;
      wantedFrets = next;
      frames.emit();
    },
    seekToTick: (tick) =>
      withDeck((d) => {
        d.run = null;
        seek(d, { kind: "tick", tick });
      }),
    showWords() {
      const d = deckNow();
      if (d?.sheet === undefined) return refuse("no-words", "This has no words to show.");
      pause();
      const { position, transport } = d.runtime.getSnapshot();
      const r = showWords(d.sheet.id, Math.max(0, position.bar) + 1, Math.round((d.piece.timeline.tempo.points[0]?.bpm ?? 0) * transport.speed));
      return r.ok ? r : refused(r);
    },
    seekBar: (bar) =>
      withDeck((d) => {
        d.run = null;
        seek(d, { kind: "bar", bar: bar - 1 });
      }),
    backToStart: () =>
      withDeck((d) => {
        const { loop, playing, speed } = d.runtime.getSnapshot().transport;
        seek(d, { kind: "tick", tick: loop?.a ?? d.start });
        d.run = playing && loop === undefined ? { speed } : null;
      }),
    setLoop: (a, b) =>
      withDeck((d) => {
        d.run = null;
        d.runtime.setLoop({ a, b });
        remember(d);
      }),
    setLoopBars: (fromBar, toBar) =>
      withDeck((d) => {
        const { bars } = d.piece.timeline;
        const [first, last] = [bars[0], bars[bars.length - 1]];
        if (first === undefined || last === undefined || !Number.isFinite(fromBar) || !Number.isFinite(toBar)) return;
        const from = Math.min(bars.length, Math.max(1, Math.round(fromBar)));
        const to = Math.min(bars.length, Math.max(from, Math.round(toBar)));
        d.run = null;
        const loop: LoopRange = { a: bars[from - 1]?.startTick ?? first.startTick, b: bars[to - 1]?.endTick ?? last.endTick };
        d.runtime.setLoop(loop);
        // Past the loop it would play on to the end of the song and never come to it.
        if (d.runtime.getSnapshot().transport.tick >= loop.b) seek(d, { kind: "tick", tick: loop.a });
        else remember(d);
      }),
    loopCurrentBar: () =>
      withDeck((d) => {
        const { position, transport } = d.runtime.getSnapshot();
        const { bars } = d.piece.timeline;
        const bar = bars[Math.min(bars.length - 1, Math.max(0, position.bar))];
        if (bar === undefined) return;
        const loop: LoopRange = { a: bar.startTick, b: bar.endTick };
        d.run = null;
        d.runtime.setLoop(transport.loop?.a === loop.a && transport.loop.b === loop.b ? null : loop);
        remember(d);
      }),
    clearLoop: () =>
      withDeck((d) => {
        d.runtime.setLoop(null);
        remember(d);
      }),
    pinLens: () =>
      withPiece<Outcome>(NOTHING, ({ deck }) => {
        const segment = deck.lenses.track[deck.runtime.getSnapshot().frame.segment];
        const lenses = segment === undefined ? undefined : singleLens(deck.piece.timeline, segment.lens, true);
        if (segment === undefined || lenses?.ok !== true) return refused(refuse("no-lens", "There is no shape on the neck to stay on."));
        show(deck, { ...lenses.value, track: lenses.value.track.map((s) => ({ ...s, title: segment.title })) });
        return OK;
      }),
    unpinLens: () => withDeck((d) => show(d, d.following)),
    setCameraPolicy: (camera) => core.updateSettings({ camera }),
    setColorBy: (colorBy) => core.updateSettings({ colorBy }),
    setLookahead: (lookahead) => core.updateSettings({ lookahead }),
    setBendDepiction: (depiction) => core.updateSettings({ depiction }),
    play: () => start(true),
    pause,
    setSpeed: (speed) =>
      withDeck((d) => {
        d.runtime.setSpeed(speed);
        if (d.run !== null) d.run = { speed: Math.min(d.run.speed, d.runtime.getSnapshot().transport.speed) };
        remember(d);
      }),
    setCountIn: (countIn) => core.updateSettings({ countIn }),
    setClockMode: (mode) =>
      withPiece<Outcome>(NOTHING, ({ deck }) => {
        if (mode === "metric" && !deck.timed) {
          return refused(refuse("timing-unknown", "The timing in this file cannot be trusted, so it plays step by step only."));
        }
        clearMessage();
        deck.runtime.setMode(mode);
        return OK;
      }),
    stepForward: () =>
      withDeck((d) => {
        void deps.audio().resume()?.catch(() => undefined);
        silenceOthers();
        touch(d);
        d.runtime.step("forward");
      }),
    stepBack: () =>
      withDeck((d) => {
        void deps.audio().resume()?.catch(() => undefined);
        silenceOthers();
        d.runtime.step("back");
      }),
  };

  const view = createView(build, commands);

  core.onChange(() => {
    const settings = core.settings();
    const d = deckNow();
    if (d !== undefined && settings !== applied) {
      const before = applied;
      applied = settings;
      if (settings.lookahead !== before.lookahead) d.runtime.setLookahead(settings.lookahead);
      if (settings.camera !== before.camera) d.runtime.setCamera(settings.camera);
      if (settings.countIn !== before.countIn) d.runtime.setCountIn(settings.countIn);
      if (settings.latencyMs !== before.latencyMs) d.runtime.setLatencyOffsetMs(settings.latencyMs);
    }
    changed();
  });

  return {
    ...view,
    frame: {
      get() {
        const d = deckNow();
        if (d === undefined) return null;
        const s = d.runtime.getSnapshot();
        return frameMemo("frame", [d, d.key, s, core.settings(), wantedFrets], () => frameOf(d, s));
      },
      subscribe: frames.subscribe,
    },
    load,
    adopted() {
      const d = deckNow();
      if (d === undefined || core.screen() !== "play") return null;
      return { instrument: d.piece.timeline.instrument };
    },
    async restore(loaded = true) {
      const mine = state;
      if (mine.at !== "opening" || mine.from !== "last visit") return;
      const { want } = mine;
      const giveUp = (): void => {
        if (state !== mine) return;
        move({ at: "empty" });
        writePlace(null);
        view.refresh();
      };
      if (!loaded) return giveUp();
      let r: OpenResult;
      try {
        r = await open(want.id);
      } catch {
        return giveUp();
      }
      if (state !== mine) return;
      if (!r.ok || r.loaded.piece.timeline.bars.length < want.bar) return giveUp();
      load(r.loaded);
      goBack(want, r.loaded.piece.timeline.bars.length);
    },
    pause,
    leave() {
      pause();
      setStage(false);
      commands.closeTrackPicker();
    },
    itemChanged(id, names) {
      if (names === null) {
        // The note may name it while another piece opens, or before the last visit's is back.
        if (placeIn(noted)?.id === id) writePlace(null);
        if ((state.at === "opening" ? state.id : deckNow()?.itemId) !== id) return;
        move({ at: "empty" });
      } else {
        const d = deckNow();
        if (d?.itemId !== id) return;
        d.title = names.title;
        d.artist = names.artist;
      }
      changed();
    },
    borrowRuntime() {
      pause();
      const d = deckNow();
      if (d !== undefined) return { runtime: d.runtime, release: () => undefined };
      const runtime = createRuntime(deps.audio().runtime, undefined, { latencyOffsetMs: core.settings().latencyMs });
      return { runtime, release: () => runtime.dispose() };
    },
    dispose() {
      move({ at: "empty" });
      setStage(false);
    },
  };
}
