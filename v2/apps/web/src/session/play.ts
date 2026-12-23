/**
 * The player: the one runtime, whatever is loaded into it, and the Play
 * screen's state.
 *
 * The runtime publishes every frame. Only {@link PlayFrame} follows that; the
 * rest of the state is rebuilt when a beat, a second, the pattern or the
 * transport changes.
 */

import type { ColorBy, ImportReport, Instrument, Key, LoopRange } from "@gt/contracts";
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
import { OK, refuse, type Core } from "./core";
import type { PreparedPiece } from "./host/protocol";
import { createStableVMs } from "./host/stableVMs";
import { fingersOf, pictureOf } from "./picture";
import { singleLens, type Lenses } from "./piece";
import { createEmitter, createMemo, createView } from "./store";
import { switchPoint, trackRows } from "./trackChoice";
import type { Fingering, ItemKind, Outcome, PlayCommands, PlayFacade, PlayFrame, PlayState } from "./types";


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
}

export type OpenResult = { ok: true; loaded: Loaded } | Extract<Outcome, { ok: false }>;

export interface PlayerDeps {
  /** Reads a library item, with another track than the saved one when `trackId` is given. */
  open(id: string, trackId?: string): Promise<OpenResult>;
  /** Stops whatever else is sounding. */
  silenceOthers(): void;
}

export interface Player extends PlayFacade {
  /**
   * Opens the piece the last visit was at, paused at its bar, once the Library has been read (`loaded`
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
  /** The item was renamed (`title`) or removed (`null`). */
  itemChanged(id: string, title: string | null): void;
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

export function createPlayer(core: Core, { open, silenceOthers }: PlayerDeps): Player {
  const { deps } = core;
  const frames = createEmitter();
  const memo = createMemo();
  const frameMemo = createMemo();
  let deck: Deck | undefined;
  let status: PlayState["status"] = "empty";
  let message: string | null = null;
  let trackPickerOpen = false;
  let stage = false;
  /** The frets the screen asks the neck to show; 0 for the camera's own window. */
  let wantedFrets = 0;
  /** The newest request to open something; an older one that finishes later is dropped. */
  let request = 0;
  /** A play-through under way since the start of the piece: its slowest speed. `null` when it does not count. */
  let run: { speed: number } | null = null;
  let signature = "";
  /** Goes up whenever the picture jumps instead of moving on. */
  let cut = 0;
  /** Tick of the last published picture. */
  let shown = 0;
  let applied = core.settings();
  /** The note of the last visit, until the piece it names is opened or given up. */
  const left = readPlace();
  let restoring: Place | null = placeIn(left);
  if (restoring !== null) status = "loading";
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
    writePlace(
      d.itemId === null || bars.length === 0 ? null : JSON.stringify({ id: d.itemId, bar: bar + 1, ...(speed === undefined ? {} : { speed }), ...(loop === undefined ? {} : { loop }) }),
    );
  }

  const colorByInForce = (): ColorBy => {
    const { colorBy } = core.settings();
    return colorBy === "finger" && deck?.fingersKnown === false ? "role" : colorBy;
  };

  // -------------------------------------------------------------------------
  // State

  /** Changes when the slow state may have changed. */
  function signatureOf(d: Deck): string {
    const s = d.runtime.getSnapshot();
    const { playing, mode, speed, countIn, loop } = s.transport;
    const { bar, beat, inCountIn } = s.position;
    return [playing, mode, speed, countIn, loop?.a, loop?.b, bar, Math.floor(beat), inCountIn, Math.floor(s.frame.seconds), s.frame.segment].join("|");
  }

  function build(): PlayState {
    const settings = core.settings();
    const neck = memo("neck", [settings.camera, settings.colorBy, settings.lookahead, settings.depiction], () => ({
      camera: settings.camera,
      colorBy: settings.colorBy,
      lookahead: settings.lookahead,
      depiction: settings.depiction,
    }));
    const shared = { status, message, trackPickerOpen, stage, neck, colorByInForce: colorByInForce() };
    if (deck === undefined) {
      return {
        ...shared,
        itemId: null,
        kind: null,
        nowPlaying: null,
        chordName: null,
        keyLabel: null,
        lens: null,
        transport: null,
        nowNext: null,
        tracks: memo("no tracks", [], () => []),
        report: null,
        warningCount: 0,
        fingering: "none",
      };
    }
    const d = deck;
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
      nowPlaying: memo("now playing", [d.title, d.artist, timeline, s.position.bar, seconds], () =>
        nowPlayingVM({ title: d.title, artist: d.artist }, timeline, tick, seconds),
      ),
      chordName: nowNext?.now?.name ?? null,
      keyLabel: memo("key", [d.key, timeline], () => contextVM(d.key, timeline.instrument, "track").keyLabel),
      lens: memo("lens", [title, pinned], () => ({ title, pinned })),
      transport: memo("transport", [timeline, signature], () =>
        transportVM(s.transport, s.position, { confidence: { ...timeline.confidence, timing: d.timed ? 1 : 0 } }),
      ),
      nowNext,
      tracks: memo("tracks", [d.song], () => (d.song === null ? [] : trackRows(d.song.report, d.song.trackId))),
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
      { frame: s.frame, camera: s.camera, position: s.position, loop: s.transport.loop, playing: s.playing },
      {
        timeline: d.piece.timeline,
        key: d.key,
        stable,
        memo: frameMemo,
        look: { depiction: settings.depiction, labels: settings.labels, colorBy: colorByInForce() },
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

  function eject(): void {
    if (deck === undefined) return;
    deck.unsubscribe();
    deck.runtime.dispose();
    deck = undefined;
    run = null;
  }

  function changed(): void {
    view.refresh();
    frames.emit();
  }

  function onPublish(d: Deck): void {
    if (deck !== d) return;
    const { transport, position } = d.runtime.getSnapshot();
    // Time runs back only when a loop returns: every other jump is a seek and has counted already.
    if (position.tick < shown) cut++;
    shown = position.tick;
    if (position.bar !== notedBar) remember(d);
    if (run !== null && !transport.playing) {
      if (transport.tick >= d.piece.timeline.endTick && d.itemId !== null) record(d, d.itemId, run.speed);
      run = null;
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

  /** The item counts as played today. */
  function touch(d: Deck): void {
    const id = d.itemId;
    const date = core.today();
    if (id !== null && core.profile().items[id]?.lastPlayed !== date) core.updateStats(id, (s) => ({ ...s, lastPlayed: date }));
  }

  function load(loaded: Loaded): void {
    request++;
    eject();
    const { piece, song } = loaded;
    const settings = core.settings();
    const report = song?.report.tracks.find((t) => t.id === song.trackId);
    const timed = (report?.confidence.timing ?? 1) >= METRIC_CLOCK_MIN_CONFIDENCE;
    const runtime = createRuntime(deps.audio().runtime, piece, {
      mode: timed ? "metric" : "step",
      countIn: settings.countIn,
      lookahead: settings.lookahead,
      camera: settings.camera,
      latencyOffsetMs: settings.latencyMs,
    });
    applied = settings;
    const lenses: Lenses = { track: piece.track, resolved: piece.resolved };
    const d: Deck = { ...loaded, runtime, unsubscribe: () => undefined, key: piece.key, following: lenses, lenses, timed, ...fingersOf(piece) };
    deck = d;
    cut++;
    shown = runtime.getSnapshot().position.tick;
    status = "ready";
    message = null;
    trackPickerOpen = loaded.askTrack === true;
    restoring = null;
    signature = signatureOf(d);
    d.unsubscribe = runtime.subscribe(() => onPublish(d));
    remember(d);
    changed();
  }

  function fail(text: string): void {
    eject();
    status = "failed";
    message = text;
    changed();
  }

  /** Notes why something was refused and passes it on. */
  function refused(outcome: Extract<Outcome, { ok: false }>): Outcome {
    message = outcome.message;
    view.refresh();
    return outcome;
  }

  function clearMessage(): void {
    if (message === null || status === "failed") return;
    message = null;
    view.refresh();
  }

  const NOTHING = refuse("nothing-loaded", "Open something from the Library first.");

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

  const withDeck = (act: (d: Deck) => void): void => {
    if (deck !== undefined && status === "ready") act(deck);
  };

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

  const commands: PlayCommands = {
    async openItem(id) {
      restoring = null;
      const mine = ++request;
      pause();
      status = "loading";
      message = null;
      view.refresh();
      deps.navigate("play");
      const r = await open(id);
      if (mine !== request) return refuse("replaced", "Something else was opened instead.");
      if (!r.ok) {
        fail(r.message);
        return r;
      }
      load(r.loaded);
      return OK;
    },
    openTrackPicker() {
      trackPickerOpen = true;
      view.refresh();
    },
    closeTrackPicker() {
      trackPickerOpen = false;
      view.refresh();
    },
    async chooseTrack(trackId) {
      const d = deck;
      if (d === undefined || d.song === null || d.itemId === null) return refused(refuse("no-tracks", "This piece has only one track."));
      if (trackId === d.song.trackId) {
        trackPickerOpen = false;
        view.refresh();
        return OK;
      }
      const mine = ++request;
      clearMessage();
      // The piece goes on playing while the new track is made ready; where it is then is where the new one starts (UX-13b).
      const r = await open(d.itemId, trackId);
      if (mine !== request) return refuse("replaced", "Something else was opened instead.");
      if (!r.ok) return refused(r);
      const { transport, position } = d.runtime.getSnapshot();
      load(r.loaded);
      const next = deck;
      if (next === undefined) return OK;
      const { timeline } = next.piece;
      if (transport.mode === "step" || next.timed) next.runtime.setMode(transport.mode);
      if (transport.speed !== next.runtime.getSnapshot().transport.speed) next.runtime.setSpeed(transport.speed);
      if (transport.loop !== undefined) next.runtime.setLoop({ a: transport.loop.a, b: transport.loop.b });
      seek(next, { kind: "tick", tick: switchPoint(timeline.bars, timeline.endTick, position.tick) });
      if (transport.playing) commands.play();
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
        run = null;
        seek(d, { kind: "tick", tick });
      }),
    seekBar: (bar) =>
      withDeck((d) => {
        run = null;
        seek(d, { kind: "bar", bar: bar - 1 });
      }),
    backToStart: () =>
      withDeck((d) => {
        const { loop, playing, speed } = d.runtime.getSnapshot().transport;
        seek(d, { kind: "tick", tick: loop?.a ?? 0 });
        run = playing && loop === undefined ? { speed } : null;
      }),
    setLoop: (a, b) =>
      withDeck((d) => {
        run = null;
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
        run = null;
        d.runtime.setLoop({ a: bars[from - 1]?.startTick ?? first.startTick, b: bars[to - 1]?.endTick ?? last.endTick });
        remember(d);
      }),
    loopCurrentBar: () =>
      withDeck((d) => {
        const { position, transport } = d.runtime.getSnapshot();
        const { bars } = d.piece.timeline;
        const bar = bars[Math.min(bars.length - 1, Math.max(0, position.bar))];
        if (bar === undefined) return;
        const loop: LoopRange = { a: bar.startTick, b: bar.endTick };
        run = null;
        d.runtime.setLoop(transport.loop?.a === loop.a && transport.loop.b === loop.b ? null : loop);
        remember(d);
      }),
    clearLoop: () =>
      withDeck((d) => {
        d.runtime.setLoop(null);
        remember(d);
      }),
    pinLens() {
      if (deck === undefined) return refused(NOTHING);
      const segment = deck.lenses.track[deck.runtime.getSnapshot().frame.segment];
      const lenses = segment === undefined ? undefined : singleLens(deck.piece.timeline, segment.lens, true);
      if (segment === undefined || lenses?.ok !== true) return refused(refuse("no-lens", "There is no shape on the neck to stay on."));
      show(deck, { ...lenses.value, track: lenses.value.track.map((s) => ({ ...s, title: segment.title })) });
      return OK;
    },
    unpinLens: () => withDeck((d) => show(d, d.following)),
    setCameraPolicy: (camera) => core.updateSettings({ camera }),
    setColorBy: (colorBy) => core.updateSettings({ colorBy }),
    setLookahead: (lookahead) => core.updateSettings({ lookahead }),
    setBendDepiction: (depiction) => core.updateSettings({ depiction }),
    play: () =>
      withDeck((d) => {
        silenceOthers();
        clearMessage();
        void deps.audio().resume()?.catch(() => undefined);
        const { transport } = d.runtime.getSnapshot();
        if (transport.playing) return;
        touch(d);
        const atEnd = transport.tick >= d.piece.timeline.endTick;
        if (atEnd) seek(d, { kind: "tick", tick: 0 });
        d.runtime.play();
        const started = d.runtime.getSnapshot().transport.playing;
        run = started && transport.loop === undefined && (atEnd || transport.tick <= 0) ? { speed: transport.speed } : null;
      }),
    pause,
    setSpeed: (speed) =>
      withDeck((d) => {
        d.runtime.setSpeed(speed);
        if (run !== null) run = { speed: Math.min(run.speed, d.runtime.getSnapshot().transport.speed) };
        remember(d);
      }),
    setCountIn: (countIn) => core.updateSettings({ countIn }),
    setClockMode(mode) {
      if (deck === undefined) return refused(NOTHING);
      if (mode === "metric" && !deck.timed) {
        return refused(refuse("timing-unknown", "The timing in this file cannot be trusted, so it plays step by step only."));
      }
      clearMessage();
      deck.runtime.setMode(mode);
      return OK;
    },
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
    const d = deck;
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
        const d = deck;
        if (d === undefined) return null;
        const s = d.runtime.getSnapshot();
        return frameMemo("frame", [d, d.key, s, core.settings(), wantedFrets], () => frameOf(d, s));
      },
      subscribe: frames.subscribe,
    },
    load,
    adopted() {
      if (deck === undefined || core.screen() !== "play") return null;
      return { instrument: deck.piece.timeline.instrument };
    },
    async restore(loaded = true) {
      const want = restoring;
      restoring = null;
      if (want === null) return;
      const mine = ++request;
      const giveUp = (): void => {
        if (mine !== request) return;
        status = "empty";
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
      if (mine !== request) return;
      if (!r.ok || r.loaded.piece.timeline.bars.length < want.bar) return giveUp();
      load(r.loaded);
      if (want.speed !== undefined) commands.setSpeed(want.speed / 100);
      if (want.loop !== undefined && want.loop.to <= r.loaded.piece.timeline.bars.length) commands.setLoopBars(want.loop.from, want.loop.to);
      if (want.bar > 1) commands.seekBar(want.bar);
    },
    pause,
    leave() {
      pause();
      setStage(false);
      commands.closeTrackPicker();
    },
    itemChanged(id, title) {
      if (deck?.itemId !== id) return;
      if (title === null) {
        eject();
        status = "empty";
        message = null;
        writePlace(null);
      } else deck.title = title;
      changed();
    },
    borrowRuntime() {
      pause();
      if (deck !== undefined) return { runtime: deck.runtime, release: () => undefined };
      const runtime = createRuntime(deps.audio().runtime, undefined, { latencyOffsetMs: core.settings().latencyMs });
      return { runtime, release: () => runtime.dispose() };
    },
    dispose() {
      request++;
      setStage(false);
      eject();
      status = "empty";
    },
  };
}
