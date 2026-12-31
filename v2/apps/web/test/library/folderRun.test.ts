import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runFolder } from "../../src/screens/library/folderRun";
import { namesFromFolders, type FileLike, type LibraryRow, type Outcome } from "../../src/session";
import { createMemoryStorage } from "../../src/session/storage/memory";
import type { AppStorage } from "../../src/session/storage/types";
import { BLUES, fixtureFile, sessionRig } from "../session/rig";
import { entry, GP_DROP_D, GP_HAMMER } from "./support/files";

const text = (name: string): string => readFileSync(new URL(`../../../../fixtures/${name}/source.atex`, import.meta.url), "utf8");
const NAMES = ["blues-12bar-bm", "drop-d-capo2", "hammer-pull", "dead-note", "ghost-note", "let-ring", "palm-mute", "tap"] as const;
const piece = (dir: string, name: (typeof NAMES)[number]) => entry(`${dir}/${name}.atex`, text(name));

const never = (): boolean => false;

/** A storage that takes `room` items and then says the device is full, as a browser does with a QuotaExceededError. */
function fullAfter(room: number): AppStorage {
  const memory = createMemoryStorage();
  let taken = 0;
  return {
    ...memory,
    putItem(item, file, prepared) {
      if (taken >= room) return Promise.reject(new DOMException("full", "QuotaExceededError"));
      taken++;
      return memory.putItem(item, file, prepared);
    },
  };
}

/** Adding the files of a folder one after another (UX-13c). */
describe("runFolder", () => {
  it("adds the files in order, with nothing opened, no panel and no note of its own", async () => {
    const r = await sessionRig();
    const { library, shell } = r.session;
    const files = NAMES.slice(0, 4).map((n) => piece("Lessons", n));
    const run = await runFolder({ entries: files, commands: library.commands, stopped: never });
    expect(run.ended).toBe("done");
    expect(run.added).toHaveLength(4);
    expect(run.unread).toEqual([]);
    expect(run.skipped).toBe(0);
    expect(library.getState().total).toBe(4);
    expect(library.getState().importing.fileName).toBeNull();
    expect(shell.getState().toast).toBeNull();
    expect(shell.getState().screen).toBe("library");
    // Oldest first, as they were given.
    const titles = library.getState().rows.map((row) => row.id);
    expect(titles).toEqual([...run.added].reverse());
  });

  it("reads one file at a time, and the one before is added before the next is read: no file's bytes wait for another", async () => {
    const r = await sessionRig();
    const { library } = r.session;
    const addedWhenRead: number[] = [];
    const files = NAMES.map((n) => {
      const e = piece("d", n);
      const read = e.file.arrayBuffer.bind(e.file);
      e.file.arrayBuffer = () => (addedWhenRead.push(library.getState().total), read());
      return e;
    });
    await runFolder({ entries: files, commands: library.commands, stopped: never });
    // `findSame` may read a file that has a twin by size; these have none, so each is read once, by the import.
    expect(addedWhenRead).toEqual(NAMES.map((_, i) => i));
  });

  it("names a song after its folders, over what its file says, and it stays so when the Library is read again", async () => {
    const r = await sessionRig();
    const { library } = r.session;
    const files = [entry("The Paper Boats/Row Them Home/tabs/The Paper Boats - Row Them Home.atex", text("tap")), piece("The Paper Boats/Last Train Blues", "drop-d-capo2")];
    const run = await runFolder({ entries: files, names: namesFromFolders(files.map((f) => f.path)), commands: library.commands, stopped: never });
    expect(run.added).toHaveLength(2);
    const named = (rows: readonly LibraryRow[]): unknown[] => run.added.map((id) => rows.find((row) => row.id === id)).map((row) => [row?.artist, row?.title]);
    const [first, second] = named(library.getState().rows) as [unknown, [string, string]];
    expect(first).toEqual(["The Paper Boats", "Row Them Home"]);
    // Its name says nothing of the song its folder is named after: only the artist is sure.
    expect(second[0]).toBe("The Paper Boats");
    expect(second[1]).not.toBe("Last Train Blues");
    const again = (await sessionRig({ storage: r.storage })).session.library;
    expect(named(again.getState().rows)).toEqual([first, second]);
  });

  it("reports how far it is", async () => {
    const r = await sessionRig();
    const seen: [number, number][] = [];
    await runFolder({ entries: NAMES.slice(0, 3).map((n) => piece("d", n)), commands: r.session.library.commands, stopped: never, progress: (done, total) => seen.push([done, total]) });
    expect(seen).toEqual([
      [0, 3],
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });

  it("skips a file that is already in the Library, and the same file twice in one folder is added once", async () => {
    const r = await sessionRig();
    const { library } = r.session;
    const first = await runFolder({ entries: [piece("a", "blues-12bar-bm")], commands: library.commands, stopped: never });
    expect(first.added).toHaveLength(1);
    const again = entry("b/Blues copy.atex", text(BLUES));
    const run = await runFolder({
      entries: [piece("a", "blues-12bar-bm"), again, piece("a", "drop-d-capo2"), entry("c/drop d again.atex", text("drop-d-capo2")), piece("a", "tap")],
      commands: library.commands,
      stopped: never,
    });
    expect(run.skipped).toBe(3);
    expect(run.added).toHaveLength(2);
    expect(library.getState().total).toBe(3);
  });

  it("a Guitar Pro file and a PDF of the same song are two items; two arrangements are two items", async () => {
    const r = await sessionRig();
    const { library } = r.session;
    const run = await runFolder({ entries: [entry("a/x.gp", GP_HAMMER), entry("a/x v2.gp", GP_DROP_D), entry("a/x.atex", text("hammer-pull"))], commands: library.commands, stopped: never });
    expect(run.skipped).toBe(0);
    expect(run.added).toHaveLength(3);
  });

  it("Stop keeps what was already added and adds no more", async () => {
    const r = await sessionRig();
    const { library } = r.session;
    let adding = 0;
    const run = await runFolder({
      entries: NAMES.map((n) => piece("d", n)),
      commands: library.commands,
      stopped: () => adding >= 3,
      progress: (done) => void (adding = done),
    });
    expect(run.ended).toBe("stopped");
    expect(run.added).toHaveLength(3);
    expect(library.getState().total).toBe(3);
    expect(library.getState().importing.fileName).toBeNull();
    expect(run.unread).toEqual([]);
  });

  it("lists each file that could not be read with the reader's reason, and goes on with the rest", async () => {
    const r = await sessionRig();
    const { library } = r.session;
    const run = await runFolder({
      entries: [piece("d", "blues-12bar-bm"), entry("d/junk.gp5", "this is not a score"), piece("d", "tap"), entry("Sub/empty.gp3", "")],
      commands: library.commands,
      stopped: never,
    });
    expect(run.added).toHaveLength(2);
    expect(run.unread.map((u) => u.path)).toEqual(["d/junk.gp5", "Sub/empty.gp3"]);
    expect(run.unread.map((u) => u.name)).toEqual(["junk.gp5", "empty.gp3"]);
    for (const u of run.unread) expect(u.reason.length).toBeGreaterThan(8);
    expect(library.getState().total).toBe(2);
    // Nothing is left half read: the next file is not mistaken for the one that failed.
    expect(library.getState().importing.fileName).toBeNull();
    expect(library.getState().message).toBeNull();
  });

  it("a file over the size limit is one that could not be read", async () => {
    const r = await sessionRig();
    const big = { path: "d/huge.gp5", file: { name: "huge.gp5", size: 25 * 1024 * 1024, arrayBuffer: () => Promise.reject(new Error("must not be read")) } };
    const run = await runFolder({ entries: [big], commands: r.session.library.commands, stopped: never });
    expect(run.unread).toHaveLength(1);
    expect(run.unread[0]?.reason).toMatch(/large|big|MB/i);
  });

  it("stops when the device has no room left, says so, and keeps what was added", async () => {
    const r = await sessionRig({ storage: fullAfter(2) });
    const { library } = r.session;
    expect(library.commands.hasRoom()).toBe(true);
    const run = await runFolder({ entries: NAMES.map((n) => piece("d", n)), commands: library.commands, stopped: never });
    expect(run.ended).toBe("room");
    // The two the device took. The one it refused, which the visit still holds, is not counted as kept.
    expect(run.added).toHaveLength(2);
    expect(library.getState().total).toBe(3);
    expect(library.commands.hasRoom()).toBe(false);
  });

  it("a PDF or a file with warnings is added all the same: its warnings stay on its row", async () => {
    const r = await sessionRig();
    const { library } = r.session;
    const bends = ['\\title "Bends"', "\\tempo 100", '\\track "Guitar"', "\\staff {tabs}", "\\tuning (E4 B3 G3 D3 A2 E2)", Array.from({ length: 5 }, () => "0.3{be bend (0 0 30 4 60 4)}.2 0.2.2").join(" | ")].join("\n");
    const run = await runFolder({ entries: [entry("d/bends.atex", bends)], commands: library.commands, stopped: never });
    expect(run.added).toHaveLength(1);
    expect(library.getState().rows[0]?.warning).toBe(true);
    expect(library.getState().importing.fileName).toBeNull();
  });

  it.each(["importFile", "acceptImport"] as const)("leaves alone a file that was chosen elsewhere and took over during %s", async (during) => {
    const r = await sessionRig();
    const { library } = r.session;
    let other: Promise<Outcome> | undefined;
    /** Runs the folder's command, and while it runs another file is chosen, as in Play. */
    const takenOver = <T>(running: Promise<T>): Promise<T> => {
      other = library.commands.importFile(fixtureFile("tap"));
      return running;
    };
    const commands = {
      ...library.commands,
      ...(during === "importFile"
        ? { importFile: (file: FileLike) => takenOver(library.commands.importFile(file)) }
        : { acceptImport: (how?: "open" | "quiet") => takenOver(library.commands.acceptImport(how)) }),
    };
    const run = await runFolder({ entries: [piece("d", BLUES)], commands, stopped: never });
    expect(run.added).toEqual([]);
    expect(run.unread).toHaveLength(1);
    expect(await other).toEqual({ ok: true });
    expect(library.getState().importing).toMatchObject({ fileName: "tap.atex", canAccept: true });
  });
});
