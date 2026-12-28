import { describe, expect, it, vi } from "vitest";
import type { AudioEvent } from "@gt/contracts";
import { createMemoryStorage } from "../../src/session/storage/memory";
import { BLUES, fixtureFile, importFixture, must, sessionRig, textFile } from "./rig";

describe("library: import", () => {
  it("shows the tracks and report first and adds the song only when accepted; it is there after a restart", async () => {
    const { session, storage } = await sessionRig();
    const { commands } = session.library;
    must(await commands.importFile(fixtureFile(BLUES, "My blues.atex")));
    let s = session.library.getState();
    expect(s.importing).toMatchObject({ fileName: "My blues.atex", canAccept: true, vm: { status: "done" } });
    expect(s.importing.vm.tracks.filter((t) => t.selected).length).toBe(1);
    expect(s.total).toBe(0);
    const accepted = await commands.acceptImport();
    must(accepted);
    s = session.library.getState();
    expect(s.importing).toMatchObject({ fileName: null, canAccept: false });
    expect(s.rows).toMatchObject([{ id: accepted.id, kind: "song", bestBpm: null, lastPlayed: null }]);
    const again = await sessionRig({ storage });
    expect(again.session.library.getState().rows).toEqual(s.rows);
    must(await again.session.library.commands.openItem(accepted.id ?? ""));
    expect(again.session.play.getState().status).toBe("ready");
  });

  it("says in plain words why a file cannot be read, and adds nothing", async () => {
    const { session } = await sessionRig();
    const { commands } = session.library;
    expect(await commands.importFile(textFile("holiday.jpg", new Uint8Array([255, 216, 255, 224, 1, 2, 3])))).toMatchObject({ ok: false });
    expect(session.library.getState().importing.vm).toMatchObject({ status: "failed" });
    expect(session.library.getState().importing.vm.message).toMatch(/[A-Z].*\./);
    expect(session.library.getState().importing.canAccept).toBe(false);
    expect(await commands.acceptImport()).toMatchObject({ ok: false });
    const huge = { name: "huge.gp", size: 1e9, arrayBuffer: () => Promise.reject(new Error("must not be read")) };
    expect(await commands.importFile(huge)).toMatchObject({ ok: false });
    const gone = { name: "gone.gp", size: 10, arrayBuffer: () => Promise.reject(new Error("gone")) };
    expect(await commands.importFile(gone)).toMatchObject({ ok: false });
    commands.cancelImport();
    expect(session.library.getState().importing).toMatchObject({ fileName: null, vm: { status: "idle" } });
    expect(session.library.getState().total).toBe(0);
  });
});

describe("library: a file that is being saved", () => {
  /** A read file whose saving waits until `saved` is called. */
  async function saving(how?: "open") {
    const storage = createMemoryStorage();
    const put = storage.putItem.bind(storage);
    let saved: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (saved = resolve));
    let puts = 0;
    storage.putItem = (...args) => (puts++ === 0 ? held.then(() => put(...args)) : put(...args));
    const r = await sessionRig({ storage });
    r.session.enterScreen("library");
    const library = r.session.library.commands;
    must(await library.importFile(fixtureFile(BLUES)));
    const accepting = library.acceptImport(how);
    await vi.waitFor(() => expect(puts).toBe(1));
    return { r, library, accepting, saved };
  }

  it("is not added when it is canceled", async () => {
    const { r, library, accepting, saved } = await saving("open");
    library.cancelImport();
    saved();
    expect(await accepting).toMatchObject({ ok: false, reason: "replaced" });
    expect(r.session.library.getState().total).toBe(0);
    expect(await r.storage.loadItems()).toEqual([]);
    expect(r.session.shell.getState().toast).toBeNull();
    expect(r.session.shell.getState().screen).toBe("library");
  });

  it("is added but not opened when a newer file takes its place, also if that one is canceled", async () => {
    const { r, library, accepting, saved } = await saving("open");
    must(await library.importFile(fixtureFile("drop-d-capo2")));
    library.cancelImport();
    saved();
    expect(await accepting).toMatchObject({ ok: true });
    expect(r.session.library.getState().total).toBe(1);
    expect(await r.storage.loadItems()).toHaveLength(1);
    expect(r.session.shell.getState().toast?.text).toMatch(/^Added .+ to your Library$/);
    expect(r.session.shell.getState().screen).toBe("library");
  });
});

describe("library: items", () => {
  it("searches by title and kind", async () => {
    const r = await sessionRig();
    const { session } = r;
    const { commands } = session.library;
    await importFixture(r, BLUES);
    must(session.explore.commands.saveLens("Morning box"));
    expect(session.library.getState().total).toBe(2);
    commands.setSearch("  MORNING ");
    expect(session.library.getState().rows.map((r) => r.kind)).toEqual(["lens"]);
    commands.setSearch("");
    commands.setKind("song");
    expect(session.library.getState().rows.map((r) => r.kind)).toEqual(["song"]);
    commands.setKind(null);
    expect(session.library.getState().rows.length).toBe(2);
  });

  it("renames, exports the file it came from, and deletes for good", async () => {
    const r = await sessionRig();
    const { session, saved, storage } = r;
    const { commands } = session.library;
    const id = await importFixture(r, BLUES);
    must(await commands.renameItem(id, "  Slow blues "));
    expect(session.library.getState().rows[0]?.title).toBe("Slow blues");
    expect(await commands.renameItem(id, "   ")).toMatchObject({ ok: false });
    must(await commands.exportItem(id));
    const original = new Uint8Array(await fixtureFile(BLUES).arrayBuffer());
    expect(saved[0]).toMatchObject({ name: `${BLUES}.atex` });
    expect(new Uint8Array(saved[0]?.data as Uint8Array)).toEqual(original);
    must(await commands.openItem(id));
    session.play.commands.play();
    must(await commands.deleteItem(id));
    expect(session.library.getState().rows).toEqual([]);
    expect(session.play.getState().status).toBe("empty");
    expect(await storage.loadFile(id)).toBeUndefined();
    await session.flush();
    expect((await sessionRig({ storage })).session.practice.getState().best).toEqual([]);
    for (const c of [commands.openItem, commands.deleteItem, commands.exportItem]) expect(await c("gone")).toMatchObject({ ok: false });
  });

  it("puts a deleted song back whole: its file, its figures and its place", async () => {
    const r = await sessionRig();
    const { session, storage } = r;
    const { commands, getState } = session.library;
    const id = await importFixture(r, BLUES);
    must(session.explore.commands.saveLens("Later"));
    must(await commands.openItem(id));
    session.play.commands.play();
    r.world.seconds(60);
    session.play.commands.pause();
    const before = getState().rows;
    expect(before[1]?.lastPlayed).not.toBeNull();
    must(await commands.deleteItem(id));
    expect(getState().rows.map((x) => x.title)).toEqual(["Later"]);
    expect(getState().removed).toEqual([before[1]]);
    expect(await storage.loadFile(id)).toBeUndefined();
    must(await commands.restoreItem(id));
    // Where the player stopped is forgotten with the piece (the note of its place goes), so the row has no "stopped at" after.
    const unstopped = before.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "stoppedAt")));
    expect(getState().rows).toEqual(unstopped);
    expect(getState().removed).toEqual([]);
    await session.flush();
    const again = await sessionRig({ storage });
    expect(again.session.library.getState().rows).toEqual(unstopped);
    must(await again.session.library.commands.openItem(id));
    expect(await commands.restoreItem(id)).toMatchObject({ ok: false });
  });

  it("puts it back also when asked before the deleting is done", async () => {
    const r = await sessionRig();
    const { commands, getState } = r.session.library;
    const id = await importFixture(r, BLUES);
    const deleting = commands.deleteItem(id);
    const restoring = commands.restoreItem(id);
    must(await deleting);
    must(await restoring);
    await r.session.flush();
    expect(getState().rows).toHaveLength(1);
    expect(await r.storage.loadFile(id)).toBeDefined();
  });

  it("puts a deleted lens back, and remembers the last ten things deleted, newest first", async () => {
    const { session } = await sessionRig();
    const { commands, getState } = session.library;
    for (let i = 0; i < 12; i++) must(session.explore.commands.saveLens(`Lens ${String(i)}`));
    for (const row of getState().rows) must(await commands.deleteItem(row.id));
    expect(getState().rows).toEqual([]);
    expect(getState().removed.map((x) => x.title)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => `Lens ${String(i)}`));
    must(await commands.restoreItem(getState().removed[3]?.id ?? ""));
    expect(getState().rows.map((x) => x.title)).toEqual(["Lens 3"]);
    expect(session.explore.getState().savedLenses.map((l) => l.name)).toEqual(["Lens 3"]);
    expect(getState().removed).toHaveLength(9);
  });

  it.each([
    ["..\\..\\etc/pass:wd*?\"<>|\u202Egp5.atex", "etcpasswdgp5.atex"],
    ["Don't Stop (Live) & more.atex", "Don't Stop (Live) & more.atex"],
    ["Cafe\u0301.atex", "Caf\u00E9.atex"],
    ["???.atex", "guitar-tutor.atex"],
    ["\u{1F3B8}".repeat(50) + ".atex", "\u{1F3B8}".repeat(50) + ".atex"],
  ])("exports %j under a name a computer takes", async (given, expected) => {
    const { session, saved } = await sessionRig();
    const { commands } = session.library;
    must(await commands.importFile(fixtureFile(BLUES, given)));
    const added = await commands.acceptImport();
    must(added);
    must(await commands.exportItem(added.id ?? ""));
    expect(saved[0]?.name).toBe(expected);
  });

  it("keeps a very long or hidden-looking lens name safe when it is exported", async () => {
    const { session, saved } = await sessionRig();
    must(session.explore.commands.saveLens(" ..." + "x".repeat(200)));
    must(await session.library.commands.exportItem(session.library.getState().rows[0]?.id ?? ""));
    expect(saved[0]?.name).toMatch(/^x+\.json$/);
    expect(saved[0]?.name.length).toBeLessThanOrEqual(120);
  });

  it("opens a saved lens in Practice, renames and deletes it", async () => {
    const { session } = await sessionRig();
    const { commands } = session.library;
    must(session.explore.commands.saveLens("One"));
    const id = session.library.getState().rows[0]?.id ?? "";
    must(await commands.renameItem(id, "Two"));
    must(await commands.openItem(id));
    expect(session.shell.getState().screen).toBe("practice");
    expect(session.explore.getState().savedLenses[0]?.name).toBe("Two");
    must(await commands.deleteItem(id));
    expect(session.library.getState().total).toBe(0);
  });
});

describe("library: progression builder", () => {
  it("offers the chords of the key and builds a line of them with bars, order and voicings", async () => {
    const { session } = await sessionRig();
    const { commands } = session.library;
    const p = () => session.library.getState().progression;
    session.library.commands.setProgressionKey({ letter: "G", accidental: 0 }, "ionian");
    expect(p().palette.map((c) => c.name)).toEqual(["G", "Am", "Bm", "C", "D", "Em", "F#dim"]);
    expect(p().palette[1]?.numeral).toBe("ii");
    for (const name of ["G", "Em", "C", "D7"]) must(commands.addChord(name));
    expect(commands.addChord("Q9")).toMatchObject({ ok: false });
    expect(p().error).toMatch(/Q9/);
    expect(p().chords.map((c) => c.numeral)).toEqual(["I", "vi", "IV", "V7"]);
    const [g, em] = p().chords;
    commands.setBars(em?.id ?? "", 2);
    commands.reorder(g?.id ?? "", 3);
    expect(p().chords.map((c) => [c.name, c.bars])).toEqual([["Em", 2], ["C", 1], ["D7", 1], ["G", 1]]);
    expect(p().chords.every((c) => c.scales.length > 0)).toBe(true);
    expect(p().vm.chords.map((c) => c.beats)).toEqual([8, 4, 4, 4]);
    const before = p().chords[1]?.diagram;
    expect(before?.count).toBeGreaterThan(1);
    commands.cycleVoicing(p().chords[1]?.id ?? "");
    const after = p().chords[1];
    expect(after?.diagram?.index).toBe(((before?.index ?? 0) % (before?.count ?? 1)) + 1);
    expect(after?.locked).toBe(true);
    commands.lockVoicing(after?.id ?? "", false);
    expect(p().chords[1]?.locked).toBe(false);
    commands.removeChord(p().chords[0]?.id ?? "");
    expect(p().chords.length).toBe(3);
  });

  it("applies every preset it lists in the current key", async () => {
    const { session } = await sessionRig();
    const { commands } = session.library;
    for (const mode of ["ionian", "aeolian"] as const) {
      session.library.commands.setProgressionKey({ letter: "E", accidental: 0 }, mode);
      const { presets } = session.library.getState().progression;
      expect(presets.length).toBeGreaterThan(5);
      for (const preset of presets) {
        must(commands.applyPreset(preset.value));
        expect(session.library.getState().progression.chords.length).toBeGreaterThan(1);
      }
    }
  });

  it("plays every chord where it belongs, and is saved and opened again", async () => {
    const { session, storage, world, events } = await sessionRig();
    const { commands } = session.library;
    expect(commands.openInPlayer()).toMatchObject({ ok: false });
    must(commands.addChord("Am"));
    must(commands.addChord("F"));
    commands.setBars(session.library.getState().progression.chords[0]?.id ?? "", 2);
    commands.setProgressionTempo(120);
    must(commands.openInPlayer());
    expect(session.play.getState()).toMatchObject({ status: "ready", kind: "progression", itemId: null, chordName: "Am" });
    expect(session.play.getState().nowPlaying?.barCount).toBe(3);
    session.play.commands.seekBar(3);
    expect(session.play.getState().chordName).toBe("F");
    session.play.commands.backToStart();
    session.play.commands.play();
    world.seconds(7);
    const heard = events() as AudioEvent[];
    expect(heard.length).toBeGreaterThan(10);
    const r = await commands.saveProgression("Two chords");
    must(r);
    const again = await sessionRig({ storage });
    must(await again.session.library.commands.openItem(r.id ?? ""));
    expect(again.session.play.getState()).toMatchObject({ kind: "progression", chordName: "Am", itemId: r.id });
    expect(again.session.play.getState().nowPlaying?.title).toBe("Two chords");
  });
});
