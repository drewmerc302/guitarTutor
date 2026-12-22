import { describe, expect, it } from "vitest";
import { createMemoryStorage } from "../../src/session/storage/memory";
import { BLUES, importFixture, must, sessionRig, type SessionRig } from "./rig";

/**
 * The start page's doors (UX-05a), the demo piece, and reopening the app as it was left (UX-07b).
 * Nothing in any of it makes a sound.
 */
const silent = (r: SessionRig): void => {
  expect(r.events()).toEqual([]);
  expect(r.session.play.getState().transport?.playing ?? false).toBe(false);
  expect(r.session.practice.getState().playing).toBeNull();
};

describe("the screen the last visit ended on", () => {
  it("is nothing on a first visit, so that the start page shows", async () => {
    const r = await sessionRig();
    expect(r.session.left).toBeNull();
  });

  it("is kept when a screen is shown, and is what the next visit has", async () => {
    const first = await sessionRig();
    first.session.enterScreen("practice");
    const next = await sessionRig({ subjects: first.subjects });
    expect(next.session.left).toBe("practice");
    next.session.enterScreen("explore");
    const third = await sessionRig({ subjects: first.subjects });
    expect(third.session.left).toBe("explore");
  });

  it("ignores a note that is not a screen", async () => {
    const r = await sessionRig({ subjects: new Map([["screen", "start"]]) });
    expect(r.session.left).toBeNull();
  });
});

describe("the demo piece", () => {
  it("is in the Library on a first visit, marked as the demo, and has the original blues in it", async () => {
    const r = await sessionRig({ demo: true });
    const { rows, demo } = r.session.library.getState();
    expect(demo.here).toBe(true);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: demo.id, kind: "song", title: "Minor blues in B", demo: true });
    expect(rows.every((row) => row.demo === true || row.id !== demo.id)).toBe(true);
  });

  it("is not there without the file that ships with the app", async () => {
    const r = await sessionRig();
    expect(r.session.library.getState().rows).toEqual([]);
    expect(r.session.library.getState().demo.here).toBe(false);
  });

  it("opens in Play like any song, and files the player adds come before it in the list", async () => {
    const r = await sessionRig({ demo: true });
    const own = await importFixture(r, BLUES);
    const ids = r.session.library.getState().rows.map((row) => row.id);
    expect(ids[0]).toBe(own);
    expect(ids[1]).toBe(r.session.library.getState().demo.id);
    must(await r.session.library.commands.openItem(r.session.library.getState().demo.id));
    expect(r.session.play.getState()).toMatchObject({ status: "ready", kind: "song" });
  });

  it("can be deleted, and deleting sticks: it is not added again at the next visit", async () => {
    const storage = createMemoryStorage();
    const first = await sessionRig({ demo: true, storage });
    const { id } = first.session.library.getState().demo;
    must(await first.session.library.commands.deleteItem(id));
    expect(first.session.library.getState().rows).toEqual([]);
    expect(first.session.library.getState().demo.here).toBe(false);
    await first.session.flush();
    const next = await sessionRig({ demo: true, storage, subjects: first.subjects });
    expect(next.session.library.getState().rows).toEqual([]);
    expect(next.session.library.getState().demo.here).toBe(false);
  });

  it("is added only once: a visit that finds it keeps it, and does not make a second", async () => {
    const storage = createMemoryStorage();
    const first = await sessionRig({ demo: true, storage });
    await first.session.flush();
    const next = await sessionRig({ demo: true, storage, subjects: first.subjects });
    expect(next.session.library.getState().rows.filter((row) => row.demo === true)).toHaveLength(1);
  });

  it("an Undo of the delete puts it back, and it stays", async () => {
    const storage = createMemoryStorage();
    const first = await sessionRig({ demo: true, storage });
    const { id } = first.session.library.getState().demo;
    must(await first.session.library.commands.deleteItem(id));
    must(await first.session.library.commands.restoreItem(id));
    expect(first.session.library.getState().demo.here).toBe(true);
    await first.session.flush();
    const next = await sessionRig({ demo: true, storage, subjects: first.subjects });
    expect(next.session.library.getState().demo.here).toBe(true);
  });

  it("is brought back from Settings after it was deleted, and then it stays", async () => {
    const storage = createMemoryStorage();
    const first = await sessionRig({ demo: true, storage });
    const { id } = first.session.library.getState().demo;
    must(await first.session.library.commands.deleteItem(id));
    must(await first.session.library.commands.bringBackDemo());
    expect(first.session.library.getState().rows.map((row) => [row.id, row.demo])).toEqual([[id, true]]);
    await first.session.flush();
    const next = await sessionRig({ demo: true, storage, subjects: first.subjects });
    expect(next.session.library.getState().demo.here).toBe(true);
  });

  it("brings nothing back while it is there", async () => {
    const r = await sessionRig({ demo: true });
    must(await r.session.library.commands.bringBackDemo());
    expect(r.session.library.getState().rows).toHaveLength(1);
  });

  it("is brought back even where there was no demo to ship, as a refusal that says so", async () => {
    const r = await sessionRig();
    const outcome = await r.session.library.commands.bringBackDemo();
    expect(outcome.ok).toBe(false);
  });
});

describe("the doors", () => {
  it("Learn a scale or chord: Explore, on A minor pentatonic, box 1, whatever it was on", async () => {
    const r = await sessionRig();
    r.session.explore.commands.setLens({ type: "chord", quality: "maj" });
    r.session.explore.commands.setKey({ letter: "D", accidental: 0 }, "ionian");
    must(await r.session.shell.commands.openDoor("learn"));
    expect(r.session.shell.getState().screen).toBe("explore");
    expect(r.session.explore.getState()).toMatchObject({ type: "scale", key: { tonic: { letter: "A", accidental: 0 } } });
    expect(r.session.explore.getState().title).toMatch(/^A minor pentatonic, box 1/);
    silent(r);
  });

  it("Practice with a click: Practice, the same scale as a drill at 80 bpm, ready to start", async () => {
    const r = await sessionRig();
    r.session.practice.commands.setTempo(130);
    r.session.practice.commands.changeDrill("click");
    must(await r.session.shell.commands.openDoor("practice"));
    const state = r.session.practice.getState();
    expect(r.session.shell.getState().screen).toBe("practice");
    expect(state.drill).toMatchObject({ kind: "scale", problem: null });
    expect(state.drill.title).toBe("A minor pentatonic, box 1");
    expect(state.tempo).toBe(80);
    expect(state.metronome.trainer).toBeNull();
    silent(r);
  });

  it("Practice with a click leaves Explore as it was: nothing is shared", async () => {
    const r = await sessionRig();
    r.session.explore.commands.setLens({ type: "chord", quality: "maj" });
    const before = r.session.explore.getState().title;
    must(await r.session.shell.commands.openDoor("practice"));
    expect(r.session.explore.getState().title).toBe(before);
  });

  it("Play along with a tab: Play, the demo open, paused at bar 1, at full speed", async () => {
    const r = await sessionRig({ demo: true });
    must(await r.session.shell.commands.openDoor("play"));
    expect(r.session.shell.getState().screen).toBe("play");
    const play = r.session.play.getState();
    expect(play).toMatchObject({ status: "ready", itemId: r.session.library.getState().demo.id });
    expect(play.nowPlaying?.title).toBe("Minor blues in B");
    expect(play.transport).toMatchObject({ bar: 1, speed: 1, loop: null, playing: false });
    silent(r);
  });

  it("Play along with a tab opens the demo at bar 1 even when it was left at bar 9, slowed, in a loop", async () => {
    const storage = createMemoryStorage();
    const first = await sessionRig({ demo: true, storage });
    const id = first.session.library.getState().demo.id;
    must(await first.session.library.commands.openItem(id));
    first.session.play.commands.setSpeed(0.5);
    first.session.play.commands.setLoopBars(9, 11);
    first.session.play.commands.seekBar(9);
    const next = await sessionRig({ demo: true, storage, subjects: first.subjects, place: first.place });
    must(await next.session.shell.commands.openDoor("play"));
    expect(next.session.play.getState().transport).toMatchObject({ bar: 1, speed: 1, loop: null, playing: false });
  });

  it("Play along with a tab, with the demo deleted, lands on Play with nothing open", async () => {
    const r = await sessionRig({ demo: true });
    must(await r.session.library.commands.deleteItem(r.session.library.getState().demo.id));
    must(await r.session.shell.commands.openDoor("play"));
    expect(r.session.shell.getState().screen).toBe("play");
    expect(r.session.play.getState().status).toBe("empty");
    silent(r);
  });
});

describe("reopening as it was left", () => {
  /** A visit that ends in Play at bar 9, slowed to 75 percent and looping bars 9 to 11 of the demo piece. */
  async function leftInPlay(): Promise<{ storage: ReturnType<typeof createMemoryStorage>; subjects: Map<string, string>; place: { text: string | null } }> {
    const storage = createMemoryStorage();
    const first = await sessionRig({ demo: true, storage });
    must(await first.session.shell.commands.openDoor("play"));
    first.session.play.commands.setSpeed(0.75);
    first.session.play.commands.setLoopBars(9, 11);
    first.session.play.commands.seekBar(9);
    first.session.play.commands.setCountIn(1);
    await first.session.flush();
    return { storage, subjects: first.subjects, place: { text: first.place.text } };
  }

  it("Play: the song, the bar, the speed, the loop and the count-in, paused, with one line that says so", async () => {
    const left = await leftInPlay();
    const r = await sessionRig({ demo: true, ...left });
    expect(r.session.left).toBe("play");
    await expect(r.session.restore()).resolves.toBe("play");
    const state = r.session.play.getState();
    expect(state.nowPlaying?.title).toBe("Minor blues in B");
    expect(state.transport).toMatchObject({ bar: 9, speed: 0.75, loop: { fromBar: 9, toBar: 11 }, countIn: 1, playing: false });
    const line = r.session.shell.getState().restored;
    expect(line?.screen).toBe("play");
    expect(line?.text).toBe("Back where you left off: Minor blues in B, bar 9, at 75% speed, looping bars 9 to 11.");
    silent(r);
  });

  it("Play with the piece gone: nothing is said to have come back", async () => {
    const left = await leftInPlay();
    const r = await sessionRig({ demo: true, ...left, place: { text: null } });
    await expect(r.session.restore()).resolves.toBe("play");
    expect(r.session.shell.getState().restored).toBeNull();
  });

  it("Practice: the drill, its tempo and its choices come back, and nothing sounds", async () => {
    const storage = createMemoryStorage();
    const first = await sessionRig({ storage });
    first.session.enterScreen("practice");
    first.session.practice.commands.changeDrill("click");
    first.session.practice.commands.setTempo(112);
    first.session.practice.commands.setBeats(3);
    await first.session.flush();
    const r = await sessionRig({ storage, subjects: first.subjects });
    await expect(r.session.restore()).resolves.toBe("practice");
    const state = r.session.practice.getState();
    expect(state.drill.kind).toBe("click");
    expect(state.tempo).toBe(112);
    expect(state.metronome.beatsPerBar).toBe(3);
    expect(r.session.shell.getState().restored).toEqual({ screen: "practice", text: "Back where you left off: Just a click, at 112 bpm." });
    silent(r);
  });

  it("Explore: the root, the type and the position come back", async () => {
    const first = await sessionRig();
    first.session.enterScreen("explore");
    first.session.explore.commands.setLens({ type: "scale", scale: "dorian" });
    first.session.explore.commands.setKey({ letter: "E", accidental: 0 }, "dorian");
    first.session.explore.commands.stepPosition(1);
    const title = first.session.explore.getState().title;
    const r = await sessionRig({ subjects: first.subjects });
    await expect(r.session.restore()).resolves.toBe("explore");
    expect(r.session.explore.getState().title).toBe(title);
    expect(r.session.shell.getState().restored).toEqual({ screen: "explore", text: `Back where you left off: ${title}.` });
    silent(r);
  });

  it("the Library says nothing: there is nothing in it to start over", async () => {
    const first = await sessionRig();
    first.session.enterScreen("library");
    const r = await sessionRig({ subjects: first.subjects });
    await expect(r.session.restore()).resolves.toBe("library");
    expect(r.session.shell.getState().restored).toBeNull();
  });

  it("the line goes when the player goes to another screen", async () => {
    const left = await leftInPlay();
    const r = await sessionRig({ demo: true, ...left });
    await r.session.restore();
    r.session.enterScreen("play");
    expect(r.session.shell.getState().restored).not.toBeNull();
    r.session.enterScreen("explore");
    expect(r.session.shell.getState().restored).toBeNull();
  });

  it("the line can be dismissed, and that changes nothing else", async () => {
    const left = await leftInPlay();
    const r = await sessionRig({ demo: true, ...left });
    await r.session.restore();
    r.session.shell.commands.dismissRestored();
    expect(r.session.shell.getState().restored).toBeNull();
    expect(r.session.play.getState().transport).toMatchObject({ bar: 9, speed: 0.75 });
  });

  it("start over in Play: bar 1, full speed, no loop, the piece stays open, paused", async () => {
    const left = await leftInPlay();
    const r = await sessionRig({ demo: true, ...left });
    await r.session.restore();
    r.session.shell.commands.startOver();
    const state = r.session.play.getState();
    expect(state.nowPlaying?.title).toBe("Minor blues in B");
    expect(state.transport).toMatchObject({ bar: 1, speed: 1, loop: null, playing: false });
    expect(r.session.shell.getState().restored).toBeNull();
    silent(r);
  });

  it("start over in Practice: A minor pentatonic, box 1, at 80 bpm", async () => {
    const storage = createMemoryStorage();
    const first = await sessionRig({ storage });
    first.session.enterScreen("practice");
    first.session.practice.commands.changeDrill("click");
    first.session.practice.commands.setTempo(112);
    await first.session.flush();
    const r = await sessionRig({ storage, subjects: first.subjects });
    await r.session.restore();
    r.session.shell.commands.startOver();
    expect(r.session.practice.getState().drill.title).toBe("A minor pentatonic, box 1");
    expect(r.session.practice.getState().tempo).toBe(80);
    expect(r.session.shell.getState().restored).toBeNull();
    silent(r);
  });

  it("start over in Explore: A minor pentatonic, box 1", async () => {
    const first = await sessionRig();
    first.session.enterScreen("explore");
    first.session.explore.commands.setLens({ type: "chord", quality: "maj" });
    const r = await sessionRig({ subjects: first.subjects });
    await r.session.restore();
    r.session.shell.commands.startOver();
    expect(r.session.explore.getState().title).toMatch(/^A minor pentatonic, box 1/);
    expect(r.session.shell.getState().restored).toBeNull();
  });
});

describe("the Library row says where you stopped", () => {
  it("names the bar the last piece in Play was left at, past the first bar, and no other row", async () => {
    const r = await sessionRig({ demo: true });
    const own = await importFixture(r, BLUES);
    must(await r.session.library.commands.openItem(own));
    r.session.play.commands.seekBar(9);
    r.session.enterScreen("library");
    const rows = r.session.library.getState().rows;
    expect(rows.find((row) => row.id === own)?.stoppedAt).toBe(9);
    expect(rows.find((row) => row.demo === true)?.stoppedAt).toBeUndefined();
  });

  it("says nothing at the first bar", async () => {
    const r = await sessionRig();
    const own = await importFixture(r, BLUES);
    must(await r.session.library.commands.openItem(own));
    r.session.enterScreen("library");
    expect(r.session.library.getState().rows.find((row) => row.id === own)?.stoppedAt).toBeUndefined();
  });

  it("is gone with the note: a piece that was deleted, or one that is not in the Library", async () => {
    const r = await sessionRig();
    const own = await importFixture(r, BLUES);
    must(await r.session.library.commands.openItem(own));
    r.session.play.commands.seekBar(4);
    must(await r.session.library.commands.deleteItem(own));
    expect(r.session.library.getState().rows).toEqual([]);
  });
});
