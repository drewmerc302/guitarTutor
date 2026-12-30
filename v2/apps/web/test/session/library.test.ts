import { describe, expect, it, vi } from "vitest";
import { goneItemOf } from "../../src/session/storage/validate";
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
    expect(r.session.shell.getState().toast?.text).toMatch(/^Added .+ to your songs$/);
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
    // What is found whatever kind is shown, each page for itself.
    commands.setSearch("mornin box");
    commands.setKind("progression");
    expect(session.library.getState()).toMatchObject({ rows: [], matches: { songs: { count: 0 }, saved: { count: 1, near: false } } });
    commands.setKind(null);
    commands.setSearch("mornnig");
    expect(session.library.getState()).toMatchObject({ rows: [{ title: "Morning box" }], matches: { saved: { count: 1, near: true } } });
    commands.setSearch("mrnng bx");
    expect(session.library.getState().closest).toMatchObject({ saved: [{ title: "Morning box" }] });
  });

  it("orders the songs by what was played last, two of one day as well, and by title, and keeps the order", async () => {
    const r = await sessionRig();
    const { session, storage } = r;
    const { commands, getState } = session.library;
    const ids: string[] = [];
    for (const name of [BLUES, "bend-full", "drop-d-capo2"]) ids.push(await importFixture(r, name));
    const [blues, bend, drop] = ids;
    const order = (): string[] => getState().rows.map((x) => x.id);
    expect(order()).toEqual([drop, bend, blues]);
    for (const id of [bend, blues]) {
      must(await commands.openItem(id ?? ""));
      session.play.commands.play();
      session.play.commands.pause();
    }
    commands.setSort("played");
    expect(order()).toEqual([blues, bend, drop]);
    // Turned around, the one played longest ago is first and what was never played stays last.
    commands.setSort("played", true);
    expect(order()).toEqual([bend, blues, drop]);
    commands.setSort("title");
    expect(getState().rows.map((x) => x.title)).toEqual(["Bend full", "Drop D capo 2", "Minor blues in B"]);
    commands.setSort("title", true);
    expect(getState().rows.map((x) => x.title)).toEqual(["Minor blues in B", "Drop D capo 2", "Bend full"]);
    const again = await sessionRig({ storage, subjects: r.subjects });
    expect(again.session.library.getState()).toMatchObject({ sort: "title", turned: true });
  });

  it("orders what was saved apart from the songs, and keeps that order", async () => {
    const r = await sessionRig();
    const { practice, library } = r.session;
    const { commands, getState } = library;
    await importFixture(r, BLUES);
    practice.commands.openTopic("scales");
    for (const name of ["Morning Run", "Box 10", "Box 9"]) must(practice.commands.save(name));
    const titles = (): string[] => getState().rows.filter((x) => x.kind !== "song").map((x) => x.title);
    expect(titles()).toEqual(["Box 9", "Box 10", "Morning Run"]);
    commands.setSavedSort("added", true);
    expect(titles()).toEqual(["Morning Run", "Box 10", "Box 9"]);
    commands.setSavedSort("title");
    expect(titles()).toEqual(["Box 9", "Box 10", "Morning Run"]);
    commands.setSavedSort("title", true);
    expect(getState()).toMatchObject({ sort: "added", turned: false });
    const again = await sessionRig({ storage: r.storage, subjects: r.subjects });
    expect(again.session.library.getState()).toMatchObject({ sort: "added", savedSort: { sort: "title", turned: true } });
  });

  it("tells what was saved apart: the frets of a drill or a view, the chords of a progression, and the tempo", async () => {
    const { session } = await sessionRig();
    const { explore, practice, library } = session;
    const last = () => {
      const [r] = library.getState().shelves.saved.last;
      return { frets: r?.frets && [r.frets.from, r.frets.to], changes: r?.changes, tempo: r?.tempo };
    };
    practice.commands.openTopic("scales");
    explore.commands.setPositionSystem("box");
    practice.commands.setTempo(80);
    // The five boxes of A minor pentatonic up the neck: the first is at the fifth fret.
    const boxes: unknown[] = [];
    for (let i = 0; i < 3; i++) {
      must(practice.commands.save());
      boxes.push(last().frets);
      explore.commands.stepPosition(1);
    }
    expect(boxes).toEqual([[5, 8], [7, 10], [9, 13]]);
    expect(last()).toMatchObject({ tempo: 80 });
    must(explore.commands.saveLens("Morning box"));
    const view = library.getState().rows.find((x) => x.kind === "lens");
    expect(view?.frets).toBeDefined();
    expect(view?.tempo).toBeUndefined();
    // The whole neck, and a drill that goes all over it, have no frets of their own.
    explore.commands.setPositionSystem("whole");
    must(practice.commands.save());
    expect(last()).toEqual({ frets: undefined, changes: undefined, tempo: 80 });
    practice.commands.openTopic("chords");
    must(explore.commands.showChord("E"));
    must(practice.commands.save());
    expect(last()).toMatchObject({ frets: [0, 2] });
    practice.commands.openTopic("progressions");
    practice.commands.clearProgression();
    for (const name of ["A", "A", "D", "E", "A"]) must(practice.commands.addProgressionChord(name));
    practice.commands.setTempo(112);
    must(practice.commands.save());
    expect(last()).toEqual({ frets: undefined, changes: ["A", "D", "E", "A"], tempo: 112 });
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
    must(await commands.forgetDeleted([id]));
    expect(await storage.loadFile(id)).toBeUndefined();
    await session.flush();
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
    expect(getState().removed).toEqual(before[1]);
    // It waits with its file and its practice figures, but not with the place it was left at.
    expect(getState().deleted.map((d) => d.row)).toEqual([{ ...before[1], stoppedAt: undefined }]);
    expect(await storage.loadFile(id)).toBeDefined();
    must(await commands.restoreItem(id));
    expect(getState().rows).toEqual(before);
    expect(getState().removed).toBeNull();
    expect(getState().deleted).toEqual([]);
    await session.flush();
    // The place is kept on the device, and this one shares nothing but the storage with it.
    const unstopped = before.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "stoppedAt")));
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

  it("keeps everything deleted for 30 days, over visits, and puts any of it back alone", async () => {
    const r = await sessionRig();
    const { commands, getState } = r.session.library;
    const id = await importFixture(r, BLUES);
    for (let i = 0; i < 3; i++) must(r.session.explore.commands.saveLens(`Lens ${String(i)}`));
    const before = getState().rows;
    must(await commands.deleteItems(before.map((x) => x.id)));
    await r.session.flush();

    const next = await sessionRig({ storage: r.storage });
    const later = next.session.library;
    expect(later.getState().rows).toEqual([]);
    expect(later.getState().removed).toBeNull();
    expect(later.getState().deleted.map((d) => d.row.title)).toEqual(before.map((x) => x.title));
    must(await later.commands.restoreItem(before[1]?.id ?? ""));
    must(await later.commands.restoreItem(id));
    expect(later.getState().rows).toEqual([before[1], before[3]]);
    expect(next.session.explore.getState().savedLenses.map((l) => l.name)).toEqual(["Lens 1"]);
    must(await later.commands.openItem(id));
    // What is deleted for good is not there at the next visit either.
    must(await later.commands.forgetDeleted([before[0]?.id ?? ""]));
    expect(later.getState().deleted.map((d) => d.row.title)).toEqual(["Lens 0"]);
    await next.session.flush();
    expect(await r.storage.loadItems()).toHaveLength(2);

    // Thirty days on, the last one has gone by itself.
    const [gone] = (await r.storage.loadItems()).flatMap((v) => goneItemOf(v) ?? []);
    if (gone === undefined) throw new Error("nothing waits");
    await r.storage.putItem({ ...gone, at: gone.at - 30 * 24 * 60 * 60 * 1000 });
    const last = await sessionRig({ storage: r.storage });
    await last.session.flush();
    expect(last.session.library.getState().deleted).toEqual([]);
    expect(await r.storage.loadItems()).toHaveLength(1);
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
