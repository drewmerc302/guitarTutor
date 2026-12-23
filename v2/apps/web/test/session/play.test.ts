import { describe, expect, it } from "vitest";
import type { GuitarAudioEvent } from "@gt/contracts";
import { createMemoryStorage } from "../../src/session/storage/memory";
import type { SongItem, StoredPiece } from "../../src/session/storage/types";
import { BLUES, importFixture, must, pendingRig, sessionRig, type SessionRig } from "./rig";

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
    expect(session.play.getState().message).toMatch(/Library/);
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
  });

  it("sets speed and count-in; the count-in is remembered for the next piece", async () => {
    const { session, id } = await playing();
    session.play.commands.setSpeed(0.5);
    session.play.commands.setCountIn(1);
    expect(session.play.getState().transport).toMatchObject({ speed: 0.5, countIn: 1 });
    must(await session.play.commands.openItem(id));
    expect(session.play.getState().transport).toMatchObject({ speed: 1, countIn: 1 });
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

  it("offers only step mode when the timing of the file cannot be trusted", async () => {
    const r = await playing();
    const item = (await r.storage.loadItems())[0] as SongItem;
    const file = (await r.storage.loadFile(r.id)) as Uint8Array<ArrayBuffer>;
    const shaky = {
      ...item,
      report: { ...item.report, tracks: item.report.tracks.map((t) => ({ ...t, confidence: { ...t.confidence, timing: 0.2 } })) },
    };
    const storage = createMemoryStorage();
    await storage.putItem(shaky, file);
    const { session } = await sessionRig({ storage });
    must(await session.play.commands.openItem(r.id));
    expect(session.play.getState().transport).toMatchObject({ clockMode: "step", enabled: { "clock-metric": false } });
    const refused = session.play.commands.setClockMode("metric");
    expect(refused).toMatchObject({ ok: false });
    expect(session.play.getState().transport?.clockMode).toBe("step");
    expect(session.play.getState().message).toMatch(/timing/);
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
    session.enterScreen("explore");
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
    again.session.library.commands.addChord("Am");
    must(again.session.library.commands.openInPlayer());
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
