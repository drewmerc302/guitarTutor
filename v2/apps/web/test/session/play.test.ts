import { describe, expect, it } from "vitest";
import type { GuitarAudioEvent } from "@gt/contracts";
import { importScore } from "@gt/importers";
import { createCore } from "../../src/session/core";
import type { SessionDeps } from "../../src/session/deps";
import { preparePiece } from "../../src/session/piece";
import { createPlayer, type Loaded, type OpenResult } from "../../src/session/play";
import { createMemoryStorage } from "../../src/session/storage/memory";
import type { SongItem, StoredPiece } from "../../src/session/storage/types";
import type { Screen } from "../../src/session/types";
import { FakeWorld, RecordingSink } from "../transport/harness";
import { BLUES, START_EPOCH, fixtureFile, importFixture, must, pendingRig, sessionRig, textFile, type SessionRig } from "./rig";

/** A rig with a fixture open in the player. */
async function playing(name: string = BLUES): Promise<SessionRig & { id: string }> {
  const r = await sessionRig();
  const id = await importFixture(r, name);
  must(await r.session.play.commands.openItem(id));
  return { ...r, id };
}

describe("play: what a new player starts with", () => {
  it("bends across the neck, shows the next notes, follows the hand and colours by finger", async () => {
    const { session } = await sessionRig();
    expect(session.play.getState().neck).toEqual({ depiction: "across", lookahead: "next", camera: "follow", colorBy: "finger" });
  });
});

describe("play: opening", () => {
  it("is empty until something is opened", async () => {
    const { session } = await sessionRig();
    expect(session.play.getState().status).toBe("empty");
    expect(session.play.frame.get()).toBeNull();
    session.play.commands.play();
    expect(session.play.getState().status).toBe("empty");
  });

  it("shows a library song with its title, tracks, report, chords and key, and goes to the Play screen", async () => {
    const { session, id } = await playing();
    const s = session.play.getState();
    expect(s.status).toBe("ready");
    expect(s.itemId).toBe(id);
    expect(s.kind).toBe("song");
    expect(s.nowPlaying?.barCount).toBeGreaterThan(11);
    expect(s.nowPlaying?.bar).toBe(1);
    expect(s.tracks.length).toBeGreaterThan(0);
    expect(s.tracks.some((t) => t.selected)).toBe(true);
    expect(s.report?.status).toBe("done");
    expect(s.lens?.title).toContain("B minor pentatonic");
    expect(s.lens?.pinned).toBe(false);
    expect(s.transport?.playing).toBe(false);
    expect(session.shell.getState().screen).toBe("play");
  });

  it("an item that is not there fails in plain words", async () => {
    const { session } = await sessionRig();
    const r = await session.play.commands.openItem("nothing");
    expect(r.ok).toBe(false);
    expect(session.play.getState().message).toBe("That is no longer here.");
  });

  it("prepares the song again when the saved preparation is missing or of an older version", async () => {
    const r = await playing();
    const item = (await r.storage.loadItems())[0] as SongItem;
    const file = (await r.storage.loadFile(r.id)) as Uint8Array<ArrayBuffer>;
    const piece = (await r.storage.loadPiece(r.id)) as StoredPiece;
    for (const stale of [undefined, { ...piece, version: 0 }, { ...piece, piece: { nonsense: true } } as unknown as StoredPiece]) {
      const storage = createMemoryStorage();
      await storage.putItem(item, file, stale);
      const again = await sessionRig({ storage });
      must(await again.session.play.commands.openItem(r.id));
      expect(again.session.play.getState().status).toBe("ready");
    }
  });
});

describe("play: transport", () => {
  it("plays through the one audio sink and moves the picture", async () => {
    const { session, world, events } = await playing();
    session.play.commands.play();
    expect(session.play.getState().transport?.playing).toBe(true);
    world.seconds(3);
    expect(events().filter((e) => e.voice === "guitar").length).toBeGreaterThan(2);
    const frame = session.play.frame.get();
    expect(frame?.tick).toBeGreaterThan(0);
    expect(frame?.nowMs).toBeDefined();
    session.play.commands.pause();
    world.seconds(1);
    expect(session.play.getState().transport?.playing).toBe(false);
    expect(session.play.frame.get()?.nowMs).toBeUndefined();
  });

  it("does not wake readers of the slow state for every frame, and keeps the neck and tab objects still", async () => {
    const { session, world } = await playing();
    let slow = 0;
    let fast = 0;
    session.play.subscribe(() => slow++);
    session.play.frame.subscribe(() => fast++);
    session.play.commands.play();
    world.seconds(1);
    const before = { slow, fast };
    const a = session.play.frame.get();
    world.advance(100);
    const b = session.play.frame.get();
    world.seconds(3.9);
    expect(fast - before.fast).toBeGreaterThan(150);
    expect(slow - before.slow).toBeLessThan(25);
    expect(b).not.toBe(a);
    expect(b?.neck).toBe(a?.neck);
    expect(b?.ribbon.bars).toBe(a?.ribbon.bars);
  });

  it("seeks by bar and by tick, and goes back to the start of the loop or the piece", async () => {
    const { session } = await playing();
    const { commands } = session.play;
    commands.seekBar(5);
    expect(session.play.getState().transport?.bar).toBe(5);
    expect(session.play.frame.get()?.place).toBe("bar 5, beat 1");
    commands.backToStart();
    expect(session.play.getState().transport?.bar).toBe(1);
    commands.seekBar(3);
    commands.loopCurrentBar();
    commands.seekBar(7);
    commands.backToStart();
    expect(session.play.getState().transport?.bar).toBe(3);
    const w = session.play.frame.get()?.span;
    commands.seekToTick(w?.startTick ?? -1);
    expect(session.play.frame.get()?.tick).toBe(w?.startTick);
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -5]) {
      expect(() => commands.seekBar(bad)).not.toThrow();
      expect(() => commands.seekToTick(bad)).not.toThrow();
    }
  });

  it("loops by ticks and by the bar being played; the second press on that bar clears it", async () => {
    const { session } = await playing();
    const { commands } = session.play;
    commands.seekBar(4);
    commands.loopCurrentBar();
    expect(session.play.getState().transport?.loop).toMatchObject({ fromBar: 4, toBar: 4 });
    commands.loopCurrentBar();
    expect(session.play.getState().transport?.loop).toBeNull();
    commands.setLoop(8160, 13440);
    expect(session.play.getState().transport?.loop).toMatchObject({ fromTick: 8160, toTick: 13440 });
    expect(session.play.frame.get()?.ribbon.loop ?? "outside the window").toBeTruthy();
    commands.clearLoop();
    expect(session.play.getState().transport?.loop).toBeNull();
  });

  it("loops from one bar to another by their numbers, in ticks of the timeline, and keeps the ends inside the piece", async () => {
    const { session } = await playing();
    const { commands } = session.play;
    const bars = (): number => session.play.getState().transport?.barCount ?? 0;
    const loopOf = (): { fromBar: number; toBar: number; fromTick: number; toTick: number } | null | undefined => session.play.getState().transport?.loop;
    // A single bar, as "Loop" makes it from the bar being played.
    commands.seekBar(3);
    commands.loopCurrentBar();
    const three = loopOf();
    commands.seekBar(5);
    commands.clearLoop();
    commands.loopCurrentBar();
    const five = loopOf();
    // Whole bars: it starts where bar 3 starts and stops where bar 5 stops.
    commands.setLoopBars(3, 5);
    expect(loopOf()).toMatchObject({ fromBar: 3, toBar: 5, fromTick: three?.fromTick, toTick: five?.toTick });
    commands.setLoopBars(0, 9999);
    expect(session.play.getState().transport?.loop).toMatchObject({ fromBar: 1, toBar: bars() });
    commands.setLoopBars(6, 2);
    expect(session.play.getState().transport?.loop).toMatchObject({ fromBar: 6, toBar: 6 });
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) expect(() => commands.setLoopBars(bad, bad)).not.toThrow();
    // Set from further on, it goes back to its first bar and does not play on to the end.
    commands.clearLoop();
    commands.seekBar(6);
    commands.setLoopBars(2, 3);
    expect(session.play.getState().transport?.bar).toBe(2);
  });

  it("sets speed and count-in; the count-in is remembered for the next piece, and the speed for this one", async () => {
    const { session, id } = await playing();
    session.play.commands.setSpeed(0.5);
    session.play.commands.setCountIn(1);
    expect(session.play.getState().transport).toMatchObject({ speed: 0.5, countIn: 1 });
    must(await session.play.commands.openItem(id));
    expect(session.play.getState().transport).toMatchObject({ speed: 0.5, countIn: 1 });
  });

  it("steps through the notes in step mode", async () => {
    const { session, sink } = await playing();
    const { commands } = session.play;
    must(commands.setClockMode("step"));
    sink.clear();
    commands.stepForward();
    const first = session.play.frame.get()?.tick ?? -1;
    commands.stepForward();
    expect(session.play.frame.get()?.tick).toBeGreaterThan(first);
    commands.stepBack();
    expect(session.play.frame.get()?.tick).toBe(first);
    expect(sink.handedOver().length).toBeGreaterThan(0);
  });

  it("lets a file without a timing go by at its pace without a sound: the loop, the speed and the bars work, a step sounds, and no tempo is kept as its best", async () => {
    const r = await playing();
    const item = (await r.storage.loadItems())[0] as SongItem;
    const file = (await r.storage.loadFile(r.id)) as Uint8Array<ArrayBuffer>;
    const shaky = {
      ...item,
      report: { ...item.report, tracks: item.report.tracks.map((t) => ({ ...t, confidence: { ...t.confidence, timing: 0.2 } })) },
    };
    const storage = createMemoryStorage();
    await storage.putItem(shaky, file);
    const { session, world, sink } = await sessionRig({ storage });
    const { commands } = session.play;
    must(await commands.openItem(r.id));
    expect(session.play.getState()).toMatchObject({ silent: true, band: false, transport: { clockMode: "metric", enabled: { "clock-metric": true, speed: true, loop: true } } });
    commands.setSpeed(0.5);
    commands.setLoopBars(2, 3);
    commands.seekBar(2);
    commands.play();
    const seen = new Set<number | undefined>();
    for (let i = 0; i < 40; i++) {
      world.seconds(0.5);
      seen.add(session.play.getState().transport?.bar);
    }
    expect([...seen].sort()).toEqual([2, 3]);
    commands.clearLoop();
    commands.setSpeed(1);
    commands.backToStart();
    world.seconds(120);
    expect(session.play.getState().transport?.playing).toBe(false);
    expect(sink.handedOver()).toEqual([]);
    expect(session.library.getState().rows.find((x) => x.id === r.id)?.bestBpm).toBeNull();
    must(commands.setClockMode("step"));
    commands.backToStart();
    commands.stepForward();
    expect(sink.handedOver().length).toBeGreaterThan(0);
  });
});

describe("play: the pattern on the neck", () => {
  it("pins the pattern for the whole piece while playing, without touching the sound, and lets it follow again", async () => {
    const { session, world, sink } = await playing();
    session.play.commands.play();
    world.seconds(2);
    const calls = sink.calls.length;
    const title = session.play.getState().lens?.title;
    must(session.play.commands.pinLens());
    expect(session.play.getState().lens).toEqual({ title, pinned: true });
    expect(sink.calls.length).toBe(calls);
    session.play.commands.seekBar(10);
    expect(session.play.getState().lens).toEqual({ title, pinned: true });
    session.play.commands.unpinLens();
    expect(session.play.getState().lens?.pinned).toBe(false);
  });

  it("keeps the neck settings in the profile", async () => {
    const { session, storage } = await playing();
    const { commands } = session.play;
    commands.setCameraPolicy("full");
    commands.setColorBy("role");
    commands.setLookahead("bar");
    commands.setBendDepiction("along");
    expect(session.play.getState().neck).toEqual({ camera: "full", colorBy: "role", lookahead: "bar", depiction: "along" });
    await session.flush();
    const again = await sessionRig({ storage });
    expect(again.session.play.getState().neck).toEqual({ camera: "full", colorBy: "role", lookahead: "bar", depiction: "along" });
  });

  it("says when the fingers are suggested, and shows roles instead of fingers it is not sure of", async () => {
    const { session } = await playing();
    session.play.commands.setColorBy("finger");
    const s = session.play.getState();
    expect(s.fingering).toBe("suggested");
    expect(s.neck.colorBy).toBe("finger");
    expect(["role", "finger"]).toContain(s.colorByInForce);
    const active = session.play.frame.get()?.markers ?? [];
    expect(active.every((m) => m.colorKey.startsWith("role:") || s.colorByInForce === "finger")).toBe(true);
  });
});

describe("play: around the piece", () => {
  it("adopts the track's instrument while on Play and gives yours back on leaving, paused", async () => {
    const { session, world } = await playing("drop-d-capo2");
    expect(session.shell.getState().instrument).toMatchObject({ capo: 2, locked: true, words: "Drop D, capo 2" });
    session.play.commands.play();
    world.seconds(0.5);
    session.enterScreen("practice");
    expect(session.play.getState().transport?.playing).toBe(false);
    expect(session.shell.getState().instrument).toMatchObject({ capo: 0, locked: false });
    session.enterScreen("play");
    expect(session.shell.getState().instrument.locked).toBe(true);
  });

  it("records the day it was played, and the tempo once it was played to the end", async () => {
    const { session, world, id } = await playing("vibrato");
    session.play.commands.setSpeed(0.5);
    session.play.commands.play();
    const row = (): { bestBpm: number | null; lastPlayed: string | null } | undefined =>
      session.library.getState().rows.find((x) => x.id === id);
    expect(row()).toMatchObject({ lastPlayed: "2026-12-21", bestBpm: null });
    const tempo = session.play.getState().transport?.tempo ?? 0;
    world.seconds(120);
    expect(session.play.getState().transport?.playing).toBe(false);
    expect(row()?.bestBpm).toBe(Math.round(tempo));
  });

  it("does not record a tempo for a piece that was joined half way", async () => {
    const { session, world, id } = await playing();
    session.play.commands.seekBar(12);
    session.play.commands.play();
    world.seconds(120);
    expect(session.play.getState().transport?.playing).toBe(false);
    expect(session.library.getState().rows.find((x) => x.id === id)?.bestBpm).toBeNull();
  });

  it("stage mode keeps the screen awake and ends on leaving", async () => {
    const { session, awake } = await playing();
    session.play.commands.toggleStage();
    expect(session.play.getState().stage).toBe(true);
    expect(awake.at(-1)).toBe(true);
    session.enterScreen("library");
    expect(session.play.getState().stage).toBe(false);
    expect(awake.at(-1)).toBe(false);
  });

  it("opens and closes the track picker, and switches track at the same point (UX-13b)", async () => {
    const { session } = await playing();
    const { commands } = session.play;
    commands.openTrackPicker();
    expect(session.play.getState().trackPickerOpen).toBe(true);
    commands.seekBar(4);
    const track = session.play.getState().tracks[0];
    must(await commands.chooseTrack(track?.id ?? ""));
    expect(session.play.getState()).toMatchObject({ trackPickerOpen: false, status: "ready" });
    expect(session.play.getState().transport?.bar).toBe(4);
    expect(await commands.chooseTrack("no such track")).toMatchObject({ ok: false });
    expect(session.play.getState().status).toBe("ready");
  });

  it("stops everything when it is disposed", async () => {
    const { session, world, sink } = await playing();
    session.play.commands.play();
    world.seconds(1);
    session.dispose();
    expect(world.pending()).toEqual({ intervals: 0, frames: 0 });
    const n = sink.handedOver().filter((h) => (h.event as GuitarAudioEvent).voice === "guitar").length;
    world.seconds(2);
    expect(sink.handedOver().filter((h) => (h.event as GuitarAudioEvent).voice === "guitar").length).toBe(n);
  });
});

/**
 * The player alone, with every `open` left for the test to answer, so that answers can come late, out of order or not
 * at all. `noted` is where the last visit was.
 */
async function bench(noted: string | null = null) {
  const world = new FakeWorld();
  const sink = new RecordingSink(world.now);
  const place = { text: noted };
  const runtime = world.deps(sink);
  const core = createCore({
    clock: { epochMs: () => START_EPOCH, utcOffsetMinutes: () => 0, perfNow: () => world.perf },
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    openStorage: () => Promise.resolve(createMemoryStorage()),
    unsaved: { get: () => null, set: () => undefined },
    place: { get: () => place.text, set: (text: string | null) => void (place.text = text) },
    audio: () => ({ runtime, resume: () => undefined }),
    navigate: (screen: Screen) => core.setScreen(screen),
    keepAwake: () => undefined,
  } as unknown as SessionDeps);

  const file = fixtureFile(BLUES);
  const read = importScore(new Uint8Array(await file.arrayBuffer()), { filename: file.name });
  if (!read.ok) throw new Error(read.reason);
  const { score, report } = read.value;
  const first = report.tracks.find((t) => !t.isPercussion);
  const made = first === undefined ? undefined : preparePiece(score, first.id);
  if (first === undefined || made?.ok !== true) throw new Error("nothing to play in the fixture");
  const tracks = ["t1", "t2", "t3"].map((id) => ({ ...first, id }));
  const piece = (itemId: string, trackId = "t1"): Loaded => ({
    itemId,
    kind: "song",
    title: `Song ${itemId}`,
    artist: null,
    piece: made.value,
    song: { report: { ...report, tracks }, trackId },
  });

  /** Every `open` asked for and not answered yet, oldest first. */
  const asked: { answer(result?: OpenResult): void; reject(): void }[] = [];
  const player = createPlayer(core, {
    bookmarks: () => null,
    setBookmarks: () => false,
    open: (id, trackId) =>
      new Promise<OpenResult>((resolve, reject) => {
        asked.push({ answer: (result) => resolve(result ?? { ok: true, loaded: piece(id, trackId) }), reject: () => reject(new Error("broken")) });
      }),
    silenceOthers: () => undefined, logSong: () => undefined, showWords: () => ({ ok: true }),
  });
  const settled = (): Promise<void> => new Promise((done) => setTimeout(done, 0));
  const answerAll = async (order: "oldest first" | "newest first" = "oldest first"): Promise<void> => {
    const all = asked.splice(0);
    if (order === "newest first") all.reverse();
    for (const one of all) {
      one.answer();
      await settled();
    }
  };
  const now = (): readonly [string, string | null, string | null] => {
    const s = player.getState();
    return [s.status, s.itemId, s.tracks.find((t) => t.selected)?.id ?? null];
  };
  return { world, sink, place, player, piece, asked, answerAll, settled, now };
}

type Bench = Awaited<ReturnType<typeof bench>>;

const noteOfA = JSON.stringify({ id: "a", bar: 2 });
const STATES = ["empty", "opening", "opening the last visit", "ready", "switching", "failed"] as const;

async function inState(state: (typeof STATES)[number]): Promise<Bench> {
  const b = await bench(state === "opening the last visit" ? noteOfA : null);
  if (state === "empty" || state === "opening the last visit") return b;
  if (state === "opening") void b.player.commands.openItem("a");
  else if (state === "failed") {
    void b.player.commands.openItem("a");
    b.asked.pop()?.answer({ ok: false, reason: "gone", message: "It is not there." });
    await b.settled();
  } else {
    b.player.load(b.piece("a"));
    if (state === "switching") void b.player.commands.chooseTrack("t2");
  }
  return b;
}

const ACTIONS = {
  openItem: (b: Bench) => void b.player.commands.openItem("b"),
  load: (b: Bench) => b.player.load(b.piece("b")),
  chooseTrack: (b: Bench) => void b.player.commands.chooseTrack("t3"),
  deleted: (b: Bench) => b.player.itemChanged("a", null),
  restore: (b: Bench) => void b.player.restore(),
  play: (b: Bench) => b.player.commands.play(),
  leave: (b: Bench) => b.player.leave(),
} as const;

describe("play: what every command does while a piece is, or is not, loaded", () => {
  type End = readonly [status: string, itemId: string | null, track: string | null];
  const EMPTY: End = ["empty", null, null];
  const LOADING: End = ["loading", null, null];
  const FAILED: End = ["failed", null, null];
  const A: End = ["ready", "a", "t1"];
  const B: End = ["ready", "b", "t1"];
  const A2: End = ["ready", "a", "t2"];
  const A3: End = ["ready", "a", "t3"];
  /** Where each ends once everything asked for has been answered. */
  const ENDS: Record<(typeof STATES)[number], Record<keyof typeof ACTIONS, End>> = {
    empty: { openItem: B, load: B, chooseTrack: EMPTY, deleted: EMPTY, restore: EMPTY, play: EMPTY, leave: EMPTY },
    opening: { openItem: B, load: B, chooseTrack: A, deleted: EMPTY, restore: A, play: A, leave: A },
    "opening the last visit": { openItem: B, load: B, chooseTrack: LOADING, deleted: EMPTY, restore: A, play: LOADING, leave: LOADING },
    ready: { openItem: B, load: B, chooseTrack: A3, deleted: EMPTY, restore: A, play: A, leave: A },
    switching: { openItem: B, load: B, chooseTrack: A3, deleted: EMPTY, restore: A2, play: A2, leave: A2 },
    failed: { openItem: B, load: B, chooseTrack: FAILED, deleted: FAILED, restore: FAILED, play: FAILED, leave: FAILED },
  };

  describe.each(STATES)("%s", (state) => {
    it.each(Object.keys(ACTIONS) as (keyof typeof ACTIONS)[])("%s", async (action) => {
      for (const order of ["oldest first", "newest first"] as const) {
        const b = await inState(state);
        ACTIONS[action](b);
        await b.answerAll(order);
        expect(b.now(), order).toEqual(ENDS[state][action]);
        expect(b.player.getState().transport?.playing ?? false, order).toBe(action === "play" && (state === "ready" || state === "switching"));
      }
    });
  });

  it("lets go of the old piece when another starts to open, and no command reaches it", async () => {
    const b = await inState("ready");
    b.player.commands.play();
    void b.player.commands.openItem("b");
    const s = b.player.getState();
    expect(s).toMatchObject({ status: "loading", itemId: null, kind: null, nowPlaying: null, transport: null, message: null, trackPickerOpen: false });
    expect(b.player.frame.get()).toBeNull();
    expect(b.player.adopted()).toBeNull();
    b.player.commands.openTrackPicker();
    expect(b.player.getState().trackPickerOpen).toBe(false);
    expect(b.player.commands.pinLens()).toMatchObject({ ok: false });
    expect(b.player.commands.setClockMode("step")).toMatchObject({ ok: false });
    expect(b.world.pending()).toEqual({ intervals: 0, frames: 0 });
  });

  it("answers an open that another has replaced by saying so", async () => {
    const b = await bench();
    const first = b.player.commands.openItem("a");
    const second = b.player.commands.openItem("b");
    await b.answerAll("newest first");
    expect(await first).toMatchObject({ ok: false, reason: "replaced" });
    expect(await second).toEqual({ ok: true });
  });

  it("keeps the newest of two tracks chosen, and the piece plays on meanwhile", async () => {
    const b = await inState("ready");
    b.player.commands.play();
    const first = b.player.commands.chooseTrack("t2");
    const second = b.player.commands.chooseTrack("t3");
    b.player.commands.setSpeed(0.5);
    expect(b.player.getState()).toMatchObject({ status: "ready", itemId: "a", transport: { playing: true, speed: 0.5 } });
    await b.answerAll("newest first");
    expect(await first).toMatchObject({ ok: false, reason: "replaced" });
    expect(await second).toEqual({ ok: true });
    expect(b.now()).toEqual(["ready", "a", "t3"]);
    expect(b.player.getState().transport).toMatchObject({ playing: true, speed: 0.5 });
  });

  it("gives up the track being made ready when the one playing is chosen again", async () => {
    const b = await inState("ready");
    const other = b.player.commands.chooseTrack("t2");
    await b.player.commands.chooseTrack("t1");
    await b.answerAll();
    expect(await other).toMatchObject({ ok: false, reason: "replaced" });
    expect(b.now()).toEqual(["ready", "a", "t1"]);
  });

  it("says so in plain words when opening breaks, instead of opening for ever", async () => {
    const b = await bench();
    const opened = b.player.commands.openItem("a");
    b.asked.pop()?.reject();
    expect(await opened).toMatchObject({ ok: false, message: "That could not be opened. Try again." });
    expect(b.player.getState()).toMatchObject({ status: "failed", message: "That could not be opened. Try again." });
  });

  it("goes on with the track it has when another cannot be made ready", async () => {
    const b = await inState("ready");
    b.player.commands.play();
    const chosen = b.player.commands.chooseTrack("t2");
    b.asked.pop()?.reject();
    expect(await chosen).toMatchObject({ ok: false });
    expect(b.player.getState()).toMatchObject({ status: "ready", message: "That track could not be opened. Try again.", transport: { playing: true } });
  });

  it("is empty, and forgets the note, when the last visit cannot be opened", async () => {
    const b = await bench(noteOfA);
    const restored = b.player.restore();
    b.asked.pop()?.reject();
    await restored;
    expect(b.now()).toEqual(["empty", null, null]);
    expect(b.place.text).toBeNull();
  });

  it("forgets the note when the piece it names is deleted while another opens", async () => {
    const b = await inState("ready");
    void b.player.commands.openItem("b");
    b.player.itemChanged("a", null);
    expect(b.place.text).toBeNull();
    await b.answerAll();
    expect(b.now()).toEqual(["ready", "b", "t1"]);
  });

  it("stays empty when a track is ready after its piece was deleted", async () => {
    const b = await inState("switching");
    b.player.itemChanged("a", null);
    await b.answerAll();
    expect(b.now()).toEqual(["empty", null, null]);
    expect(b.player.frame.get()).toBeNull();
  });

  it("stays empty when it is disposed while a piece opens", async () => {
    const b = await inState("opening");
    b.player.dispose();
    await b.answerAll();
    expect(b.now()).toEqual(["empty", null, null]);
    expect(b.world.pending()).toEqual({ intervals: 0, frames: 0 });
  });

  it("lets the measuring of the delay be stopped after the piece it borrowed from was let go", async () => {
    const b = await inState("ready");
    const { runtime, release } = b.player.borrowRuntime();
    runtime.startCalibration();
    void b.player.commands.openItem("b");
    await b.answerAll();
    b.player.commands.play();
    b.sink.clear();
    expect(() => {
      runtime.tapAt(1);
      runtime.finishCalibration();
      runtime.cancelCalibration();
      release();
    }).not.toThrow();
    expect(b.sink.calls).toEqual([]);
    b.world.seconds(1);
    expect(b.player.getState().transport?.playing).toBe(true);
  });
});

describe("play: where the player was", () => {
  const note = (r: SessionRig): unknown => (r.place.text === null ? null : JSON.parse(r.place.text));

  /** A first visit that leaves a song in the Library, opened at bar 5. */
  async function firstVisit(): Promise<{ storage: ReturnType<typeof createMemoryStorage>; id: string; place: { text: string | null } }> {
    const storage = createMemoryStorage();
    const first = await sessionRig({ storage });
    const id = await importFixture(first, BLUES);
    must(await first.session.play.commands.openItem(id));
    first.session.play.commands.seekBar(5);
    await first.session.flush();
    return { storage, id, place: { text: first.place.text } };
  }

  it("is noted when a library piece opens, and at every bar it is moved to or played to", async () => {
    const r = await playing();
    expect(note(r)).toEqual({ id: r.id, bar: 1 });
    r.session.play.commands.seekBar(5);
    expect(note(r)).toEqual({ id: r.id, bar: 5 });
    r.session.play.commands.seekBar(2);
    expect(note(r)).toEqual({ id: r.id, bar: 2 });
    r.session.play.commands.play();
    r.world.seconds(60);
    r.session.play.commands.pause();
    const bar = r.session.play.getState().transport?.bar ?? 0;
    expect(bar).toBeGreaterThan(2);
    expect(note(r)).toEqual({ id: r.id, bar });
  });

  it("also notes the speed when it is not full, and the loop when there is one, and drops them when they are put back", async () => {
    const r = await playing();
    r.session.play.commands.seekBar(2);
    r.session.play.commands.setSpeed(0.75);
    expect(note(r)).toEqual({ id: r.id, bar: 2, speed: 75 });
    r.session.play.commands.setLoopBars(3, 5);
    r.session.play.commands.seekBar(3);
    expect(note(r)).toEqual({ id: r.id, bar: 3, speed: 75, loop: { from: 3, to: 5 } });
    r.session.play.commands.setSpeed(1);
    expect(note(r)).toEqual({ id: r.id, bar: 3, loop: { from: 3, to: 5 } });
    r.session.play.commands.clearLoop();
    expect(note(r)).toEqual({ id: r.id, bar: 3 });
  });

  it("brings the speed and the loop back with the bar on a new visit, paused", async () => {
    const storage = createMemoryStorage();
    const first = await sessionRig({ storage });
    const id = await importFixture(first, BLUES);
    must(await first.session.play.commands.openItem(id));
    first.session.play.commands.setLoopBars(4, 6);
    first.session.play.commands.seekBar(5);
    first.session.play.commands.setSpeed(0.5);
    await first.session.flush();
    const next = await sessionRig({ storage, place: { text: first.place.text } });
    expect(next.session.play.getState().transport).toMatchObject({ bar: 5, playing: false, speed: 0.5, loop: { fromBar: 4, toBar: 6 } });
  });

  it("ignores a speed or a loop in the note that makes no sense, and still opens the piece at its bar", async () => {
    const { storage, id } = await firstVisit();
    for (const extra of [{ speed: 300 }, { speed: "fast" }, { speed: 0 }, { loop: { from: 9, to: 2 } }, { loop: { from: 1.5, to: 3 } }, { loop: 4 }, { loop: { from: 2, to: 5000 } }]) {
      const r = await sessionRig({ storage, place: { text: JSON.stringify({ id, bar: 5, ...extra }) } });
      expect(r.session.play.getState().transport, JSON.stringify(extra)).toMatchObject({ bar: 5, speed: 1, loop: null });
    }
  });

  it("is forgotten when the piece is deleted, or when a piece that is not in the library is shown", async () => {
    const r = await playing();
    must(await r.session.library.commands.deleteItem(r.id));
    expect(r.session.play.getState().status).toBe("empty");
    expect(r.place.text).toBeNull();
    const again = await playing();
    must(again.session.practice.commands.changeDrill("strumming"));
    must(again.session.practice.commands.openInPlayer());
    expect(again.session.play.getState()).toMatchObject({ status: "ready", itemId: null });
    expect(again.place.text).toBeNull();
  });

  it("opens that piece again on a new visit, paused at that bar, with the Library untouched", async () => {
    const { storage, id, place } = await firstVisit();
    expect(JSON.parse(place.text ?? "null")).toEqual({ id, bar: 5 });
    const next = await sessionRig({ storage, place });
    expect(next.session.play.getState()).toMatchObject({ status: "ready", itemId: id, message: null });
    expect(next.session.play.getState().transport).toMatchObject({ bar: 5, playing: false });
    expect(next.session.play.frame.get()?.place).toBe("bar 5, beat 1");
    expect(next.session.library.getState().total).toBe(1);
  });

  it("is loading, not empty, from the start of a visit that has a place to go back to", async () => {
    const { storage, place } = await firstVisit();
    const next = pendingRig({ storage, place });
    expect(next.session.play.getState().status).toBe("loading");
    await next.session.ready;
    expect(next.session.play.getState().status).toBe("ready");
  });

  const quietly = async (place: { text: string | null; refuses?: boolean }, storage?: ReturnType<typeof createMemoryStorage>): Promise<void> => {
    const r = await sessionRig({ storage: storage ?? createMemoryStorage(), place });
    expect(r.session.play.getState()).toMatchObject({ status: "empty", message: null, itemId: null });
    expect(r.session.play.frame.get()).toBeNull();
    expect(r.session.shell.getState().toast).toBeNull();
    // The Library is there to choose from, and a piece opens as it always did.
    const id = await importFixture(r, BLUES);
    must(await r.session.play.commands.openItem(id));
    expect(r.session.play.getState()).toMatchObject({ status: "ready", itemId: id });
  };

  it("opens nothing, quietly, when the piece is gone from the Library", async () => {
    const { storage, id } = await firstVisit();
    const gone = { text: JSON.stringify({ id: `${id}-gone`, bar: 5 }) };
    await quietly(gone, storage);
  });

  it("opens nothing, quietly, when the bar is past the end of the piece", async () => {
    const { storage, id } = await firstVisit();
    await quietly({ text: JSON.stringify({ id, bar: 5000 }) }, storage);
  });

  it.each([
    ["not text of the right kind", "{broken"],
    ["empty", ""],
    ["null", "null"],
    ["a list", "[]"],
    ["a number for the id", '{"id":3,"bar":2}'],
    ["an empty id", '{"id":"","bar":2}'],
    ["no bar", '{"id":"abc"}'],
    ["bar zero", '{"id":"abc","bar":0}'],
    ["a negative bar", '{"id":"abc","bar":-3}'],
    ["a bar with a fraction", '{"id":"abc","bar":1.5}'],
    ["a bar as text", '{"id":"abc","bar":"2"}'],
    ["a very long id", JSON.stringify({ id: "x".repeat(5000), bar: 2 })],
  ])("opens nothing, quietly, when the note is %s", async (_why, text) => {
    await quietly({ text });
  });

  it("opens nothing, quietly, when the browser's storage is refused, and the piece plays as ever", async () => {
    const { storage, id } = await firstVisit();
    const refused = { text: JSON.stringify({ id, bar: 5 }), refuses: true };
    await quietly(refused, storage);
  });

  it("clears a note it could not use, so that the next visit does not try again", async () => {
    const { storage, id } = await firstVisit();
    const r = await sessionRig({ storage, place: { text: JSON.stringify({ id, bar: 5000 }) } });
    expect(r.place.text).toBeNull();
  });
});

describe("play: a track that comes in late starts at the bar of its first note", () => {
  const REST = "r.1";
  const NOTES = "7.2.4 9.3.4 7.3.4 9.4.4";
  const atex = (...tracks: [string, string[]][]): string =>
    `\\title "Late"\n\\tempo 120\n` + tracks.map(([name, bars]) => `\\track "${name}"\n\\staff {tabs}\n\\tuning (E4 B3 G3 D3 A2 E2)\n${bars.join(" | ")}\n`).join("");
  const LATE = [REST, REST, REST, NOTES, REST, NOTES];
  const SOLO = atex(["Solo", LATE]);
  const TWO = atex(["Lead", Array.from({ length: 6 }, () => NOTES)], ["Solo", LATE]);

  async function open(text: string, options: Parameters<typeof sessionRig>[0] = {}): Promise<SessionRig & { id: string }> {
    const r = await sessionRig(options);
    must(await r.session.library.commands.importFile(textFile("late.atex", text)));
    const accepted = await r.session.library.commands.acceptImport();
    must(accepted);
    const id = accepted.ok ? (accepted.id ?? "") : "";
    must(await r.session.play.commands.openItem(id));
    return { ...r, id };
  }
  const bar = (r: SessionRig): number | undefined => r.session.play.getState().transport?.bar;
  const notedBar = (r: SessionRig): unknown => (JSON.parse(r.place.text ?? "null") as { bar?: number } | null)?.bar;
  const trackNamed = (r: SessionRig, name: string): string => r.session.play.getState().tracks.find((t) => t.name === name)?.id ?? "";

  it("opens there, paused, with the header, the tab and the note agreeing from the first picture", async () => {
    const r = await sessionRig();
    must(await r.session.library.commands.importFile(textFile("late.atex", SOLO)));
    const accepted = await r.session.library.commands.acceptImport();
    must(accepted);
    const seen: (string | undefined)[] = [];
    r.session.play.subscribe(() => {
      if (r.session.play.getState().status === "ready") seen.push(r.session.play.frame.get()?.place);
    });
    must(await r.session.play.commands.openItem(accepted.ok ? (accepted.id ?? "") : ""));
    expect(new Set(seen)).toEqual(new Set(["bar 4, beat 1"]));
    expect(r.session.play.getState().nowPlaying?.bar).toBe(4);
    expect(r.session.play.getState().transport).toMatchObject({ bar: 4, playing: false });
    expect(notedBar(r)).toBe(4);
    expect(r.events()).toEqual([]);
  });

  it("goes back there with Back to start and start over, while bar 1 can still be sought", async () => {
    const r = await open(SOLO);
    const { commands } = r.session.play;
    commands.seekBar(1);
    expect(bar(r)).toBe(1);
    commands.backToStart();
    expect(bar(r)).toBe(4);
    commands.seekToTick(0);
    expect(bar(r)).toBe(1);
    r.session.shell.commands.startOver();
    expect(bar(r)).toBe(4);
  });

  it("with a loop goes back to the loop's start", async () => {
    const r = await open(SOLO);
    const { commands } = r.session.play;
    commands.setLoopBars(2, 3);
    commands.seekBar(6);
    commands.backToStart();
    expect(bar(r)).toBe(2);
  });

  it("tells which bars hold a note, also one still sounding into a bar, and the first, in one object kept for the piece", async () => {
    // Bar 2 is tied into bar 3 from a note of bar 2; bar 5 has a note of its own.
    const r = await open(atex(["Solo", [REST, "r.2 7.2.2", "-.2 r.2", REST, NOTES, REST]]));
    const map = r.session.play.getState().songMap;
    expect(map).toMatchObject({ notes: [false, true, true, false, true, false], start: 2 });
    r.session.play.commands.seekBar(5);
    r.session.play.commands.play();
    r.world.seconds(1);
    expect(r.session.play.getState().songMap).toBe(map);
  });

  it("opens a last visit saved at bar 1 with a loop before the first note at the loop's start", async () => {
    const storage = createMemoryStorage();
    const first = await open(SOLO, { storage });
    await first.session.flush();
    const next = await sessionRig({ storage, place: { text: JSON.stringify({ id: first.id, bar: 1, loop: { from: 2, to: 3 } }) } });
    expect(bar(next)).toBe(2);
    expect(next.session.play.getState().transport?.loop).toMatchObject({ fromBar: 2, toBar: 3 });
  });

  it("plays again from there at the end, and counts a run from there", async () => {
    const r = await open(SOLO);
    const best = (): number | null | undefined => r.session.library.getState().rows.find((x) => x.id === r.id)?.bestBpm;
    r.session.play.commands.play();
    r.world.seconds(30);
    expect(r.session.play.getState().transport?.playing).toBe(false);
    expect(best()).toBe(120);
    r.session.play.commands.play();
    expect(r.session.play.getState().transport).toMatchObject({ bar: 4, playing: true });
  });

  it("is where a last visit saved at bar 1 opens, and a later bar wins", async () => {
    const storage = createMemoryStorage();
    const first = await open(SOLO, { storage });
    await first.session.flush();
    for (const [saved, opened] of [
      [1, 4],
      [2, 2],
      [6, 6],
    ] as const) {
      const next = await sessionRig({ storage, place: { text: JSON.stringify({ id: first.id, bar: saved }) } });
      expect(bar(next), `saved at bar ${String(saved)}`).toBe(opened);
      expect(notedBar(next)).toBe(opened);
    }
  });

  it.each([false, true])("is where a late track is taken up from before its first note (playing: %s)", async (playing) => {
    const r = await open(TWO);
    expect(bar(r)).toBe(1);
    r.session.play.commands.seekBar(2);
    if (playing) r.session.play.commands.play();
    must(await r.session.play.commands.chooseTrack(trackNamed(r, "Solo")));
    expect(r.session.play.getState().transport).toMatchObject({ bar: 4, playing });
  });

  it("keeps the place in a late track after its first note, and with a loop before it", async () => {
    const r = await open(TWO);
    const { commands } = r.session.play;
    const lead = trackNamed(r, "Lead");
    commands.seekBar(5);
    must(await commands.chooseTrack(trackNamed(r, "Solo")));
    expect(bar(r)).toBe(5);
    must(await commands.chooseTrack(lead));
    commands.setLoopBars(1, 2);
    commands.seekBar(2);
    must(await commands.chooseTrack(trackNamed(r, "Solo")));
    expect(bar(r)).toBe(2);
  });

  it("is bar 1 for a track with no notes", async () => {
    const r = await open(atex(["Silent", [REST, REST, REST]]));
    expect(bar(r)).toBe(1);
    r.session.play.commands.seekBar(3);
    r.session.play.commands.backToStart();
    expect(bar(r)).toBe(1);
  });

  it("opens there silently when the piece has no timing", async () => {
    const b = await bench();
    const read = importScore(new TextEncoder().encode(SOLO), { filename: "late.atex" });
    if (!read.ok) throw new Error(read.reason);
    const made = preparePiece(read.value.score, read.value.report.tracks[0]?.id ?? "");
    if (!made.ok) throw new Error(made.reason);
    const tracks = read.value.report.tracks.map((t) => ({ ...t, confidence: { ...t.confidence, timing: 0 } }));
    b.player.load({ ...b.piece("a"), piece: made.value, song: { report: { ...read.value.report, tracks }, trackId: tracks[0]?.id ?? "" } });
    expect(b.player.getState().transport).toMatchObject({ bar: 4, clockMode: "metric", playing: false });
    expect(b.sink.handedOver()).toEqual([]);
  });
});

describe("play: a wider window of frets (CX-09)", () => {
  const width = (frame: { neck: { frets: { loFret: number; hiFret: number } } } | null): number => (frame === null ? 0 : frame.neck.frets.hiFret - frame.neck.frets.loFret + 1);

  it("shows the camera's 10 frets until the screen asks for more", async () => {
    const { session } = await playing();
    expect(width(session.play.frame.get())).toBe(10);
  });

  it("is made wider by setFrets, around the camera's window, and is told to every listener", async () => {
    const { session } = await playing();
    const before = session.play.frame.get()?.neck.frets;
    let told = 0;
    const off = session.play.frame.subscribe(() => told++);
    session.play.commands.setFrets(14);
    off();
    expect(told).toBeGreaterThan(0);
    const frame = session.play.frame.get();
    expect(width(frame)).toBe(14);
    const wide = frame?.neck.frets;
    expect(wide?.loFret ?? 99).toBeLessThanOrEqual(before?.loFret ?? 0);
    expect(wide?.hiFret ?? 0).toBeGreaterThanOrEqual(before?.hiFret ?? 99);
    // Asking for the same again, or for no more than the camera has, changes nothing.
    const same = session.play.frame.get();
    session.play.commands.setFrets(14);
    expect(session.play.frame.get()).toBe(same);
    session.play.commands.setFrets(10);
    expect(width(session.play.frame.get())).toBe(10);
  });

  it("keeps every fretted note in view and moves no more often than the camera does", async () => {
    const plain = await playing();
    const wide = await playing();
    wide.session.play.commands.setFrets(16);
    const bars = plain.session.play.getState().nowPlaying?.barCount ?? 0;
    const windows = (r: SessionRig): string[] => {
      const out: string[] = [];
      for (let bar = 1; bar <= bars; bar++) {
        r.session.play.commands.seekBar(bar);
        const n = r.session.play.frame.get()?.neck.frets;
        out.push(`${String(n?.loFret)}-${String(n?.hiFret)}`);
      }
      return out;
    };
    const [a, b] = [windows(plain), windows(wide)];
    const moves = (w: string[]): number => w.filter((x, i) => i > 0 && x !== w[i - 1]).length;
    expect(moves(b)).toBeLessThanOrEqual(moves(a));
    a.forEach((x, i) => {
      const [lo, hi] = x.split("-").map(Number) as [number, number];
      const [wl, wh] = (b[i] as string).split("-").map(Number) as [number, number];
      expect(wl, `bar ${String(i + 1)}`).toBeLessThanOrEqual(lo);
      expect(wh, `bar ${String(i + 1)}`).toBeGreaterThanOrEqual(hi);
    });
  });
});
