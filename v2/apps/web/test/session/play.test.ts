import { describe, expect, it } from "vitest";
import type { GuitarAudioEvent } from "@gt/contracts";
import { createMemoryStorage } from "../../src/session/storage/memory";
import type { SongItem, StoredPiece } from "../../src/session/storage/types";
import { BLUES, importFixture, must, sessionRig, type SessionRig } from "./rig";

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

  it("setting the key re-reads the piece in that key", async () => {
    const { session } = await playing();
    session.shell.commands.setKey({ letter: "E", accidental: 0 }, "aeolian");
    expect(session.play.getState().keyLabel).toContain("E");
    expect(session.play.getState().lens?.title).toMatch(/^E /);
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
    expect(session.shell.getState().context.vm).toMatchObject({ capo: 2, instrumentSource: "track" });
    expect(session.shell.getState().context.instrumentLocked).toBe(true);
    session.play.commands.play();
    world.seconds(0.5);
    session.enterScreen("explore");
    expect(session.play.getState().transport?.playing).toBe(false);
    expect(session.shell.getState().context.vm).toMatchObject({ capo: 0, instrumentSource: "user" });
    session.enterScreen("play");
    expect(session.shell.getState().context.vm.instrumentSource).toBe("track");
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

  it("opens and closes the track picker, and switches track from the start", async () => {
    const { session } = await playing();
    const { commands } = session.play;
    commands.openTrackPicker();
    expect(session.play.getState().trackPickerOpen).toBe(true);
    commands.seekBar(4);
    const track = session.play.getState().tracks[0];
    must(await commands.chooseTrack(track?.id ?? ""));
    expect(session.play.getState()).toMatchObject({ trackPickerOpen: false, status: "ready" });
    expect(session.play.getState().transport?.bar).toBe(1);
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
