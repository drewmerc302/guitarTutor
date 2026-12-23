import { describe, expect, it } from "vitest";
import { hashBytes } from "../../src/import/hash";
import { createMemoryStorage } from "../../src/session/storage/memory";
import type { AppStorage, SongItem } from "../../src/session/storage/types";
import { BLUES, fixtureFile, importFixture, must, pendingRig, sessionRig, textFile } from "./rig";

type Rig = Awaited<ReturnType<typeof sessionRig>>;
const toast = (r: Rig): { text: string; undo?: boolean } | null => r.session.shell.getState().toast;
const FIXTURES = ["blues-12bar-bm", "drop-d-capo2", "hammer-pull", "dead-note", "ghost-note", "let-ring"] as const;

async function addAll(r: Rig, names: readonly string[]): Promise<string[]> {
  const ids: string[] = [];
  for (const name of names) ids.push(await importFixture(r, name));
  return ids;
}

/** Each item keeps a hash of its file's bytes (UX-13c), so that a file already in the Library is known by what it holds, not what it is called. */
describe("the hash of an item's file", () => {
  it("is kept with every song that is added, and the same bytes under another name are found", async () => {
    const r = await sessionRig();
    const { commands } = r.session.library;
    const id = await importFixture(r, BLUES);
    await r.session.flush();
    const stored = (await r.storage.loadItems()) as SongItem[];
    const bytes = new Uint8Array(await fixtureFile(BLUES).arrayBuffer());
    expect(stored[0]?.hash).toBe(hashBytes(bytes));
    expect(await commands.findSame(textFile("something else entirely.gp5", bytes))).toEqual({ id, title: expect.any(String) as unknown });
    expect(await commands.fingerprints()).toEqual(new Set([hashBytes(bytes)]));
  });

  it("is not found for a different file, not even one of the same size", async () => {
    const r = await sessionRig();
    const { commands } = r.session.library;
    await importFixture(r, BLUES);
    const bytes = new Uint8Array(await fixtureFile(BLUES).arrayBuffer());
    const changed = new Uint8Array(bytes);
    changed[changed.length - 1] = (changed[changed.length - 1] ?? 0) ^ 1;
    expect(await commands.findSame(textFile("changed.atex", changed))).toBeNull();
    expect(await commands.findSame(fixtureFile("drop-d-capo2"))).toBeNull();
  });

  it("reads a file only when something in the Library has its size", async () => {
    const r = await sessionRig();
    await importFixture(r, BLUES);
    let reads = 0;
    const other = { name: "x.atex", size: 3, arrayBuffer: () => (reads++, Promise.resolve(new Uint8Array([1, 2, 3]).buffer)) };
    expect(await r.session.library.commands.findSame(other)).toBeNull();
    expect(reads).toBe(0);
  });

  it("is made for items stored before there were any, from their stored bytes, without holding the list back", async () => {
    // A Library written by the version before this one: no hash on its songs.
    const first = await sessionRig();
    const id = await importFixture(first, BLUES);
    await first.session.flush();
    const memory = first.storage;
    const [old] = (await memory.loadItems()) as SongItem[];
    if (old === undefined) throw new Error("no item");
    const unhashed: Partial<SongItem> = { ...old };
    delete unhashed.hash;
    const bytes = (await memory.loadFile(id)) as Uint8Array<ArrayBuffer>;
    await memory.putItem(unhashed as SongItem, bytes);
    expect(((await memory.loadItems()) as SongItem[])[0]?.hash).toBeUndefined();

    // Its file takes a while to come out of the storage.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const slow: AppStorage = {
      ...memory,
      loadFile: async (fileId) => {
        await gate;
        return memory.loadFile(fileId);
      },
    };
    const again = await sessionRig({ storage: slow });
    // The list shows at once.
    expect(again.session.library.getState().status).toBe("ready");
    expect(again.session.library.getState().total).toBe(1);
    const asked = again.session.library.commands.findSame(textFile("copy.atex", new Uint8Array(bytes)));
    let answered = false;
    void asked.then(() => (answered = true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(answered).toBe(false);
    release();
    expect(await asked).toEqual({ id, title: expect.any(String) as unknown });
    // And it is kept, so that the next visit has it already.
    await again.session.flush();
    expect(((await memory.loadItems()) as SongItem[])[0]?.hash).toBe(hashBytes(bytes));
  });

  it("is made when the Library is loaded, not before the list can be shown (a pending session has no list yet)", async () => {
    const r = pendingRig();
    expect(r.session.library.getState().status).toBe("loading");
    await r.session.ready;
    expect(r.session.library.getState().status).toBe("ready");
  });
});

/** Removing many (UX-13d). */
describe("deleting many at once", () => {
  it("takes them all out in one go, with one note and one Undo", async () => {
    const r = await sessionRig();
    const { commands, getState } = r.session.library;
    const ids = await addAll(r, FIXTURES);
    r.session.shell.commands.dismissToast();
    must(await commands.deleteItems(ids.slice(0, 4)));
    expect(getState().rows.map((x) => x.id)).toEqual([ids[5], ids[4]]);
    expect(getState().total).toBe(2);
    expect(toast(r)).toMatchObject({ text: "Deleted 4 items", undo: true });
    expect(getState().removed).toHaveLength(1);
    expect(getState().removed[0]).toMatchObject({ title: "4 items", count: 4 });
    for (const id of ids.slice(0, 4)) expect(await r.storage.loadFile(id)).toBeUndefined();
  });

  it("puts the set back whole with one Undo: files, practice figures and places in the list", async () => {
    const r = await sessionRig();
    const { commands, getState } = r.session.library;
    const ids = await addAll(r, FIXTURES.slice(0, 4));
    must(await commands.openItem(ids[1] ?? ""));
    r.session.play.commands.play();
    r.world.seconds(30);
    r.session.play.commands.pause();
    const before = getState().rows.map((row) => ({ ...row, stoppedAt: undefined }));
    expect(before[2]?.lastPlayed).not.toBeNull();
    must(await commands.deleteItems([ids[0] ?? "", ids[1] ?? "", ids[3] ?? ""]));
    must(await r.session.shell.commands.undoToast());
    expect(getState().removed).toEqual([]);
    expect(getState().rows.map((x) => x.id)).toEqual(before.map((x) => x.id));
    expect(getState().rows.map((x) => x.lastPlayed)).toEqual(before.map((x) => x.lastPlayed));
    for (const id of ids) expect(await r.storage.loadFile(id)).toBeDefined();
    await r.session.flush();
    // Restored for good: a later visit has them.
    const again = await sessionRig({ storage: r.storage });
    expect(again.session.library.getState().total).toBe(4);
  });

  it("can be put back from the list of deleted items too, and only once", async () => {
    const r = await sessionRig();
    const { commands, getState } = r.session.library;
    const ids = await addAll(r, FIXTURES.slice(0, 3));
    must(await commands.deleteItems(ids));
    const set = getState().removed[0]?.id ?? "";
    must(await commands.restoreItem(set));
    expect(getState().total).toBe(3);
    expect(await commands.restoreItem(set)).toMatchObject({ ok: false });
    // The note's Undo, now late, does nothing and does no harm.
    expect(await r.session.shell.commands.undoToast()).toMatchObject({ ok: false });
    expect(getState().total).toBe(3);
  });

  it("counts a set as one of the ten entries it keeps", async () => {
    const r = await sessionRig();
    const { commands, getState } = r.session.library;
    for (let i = 0; i < 12; i++) must(r.session.explore.commands.saveLens(`Lens ${String(i)}`));
    const lenses = getState().rows.map((x) => x.id);
    // Nine single deletes, then a set of three: ten entries, twelve things.
    for (const id of lenses.slice(0, 9)) must(await commands.deleteItem(id));
    must(await commands.deleteItems(lenses.slice(9)));
    expect(getState().removed).toHaveLength(10);
    expect(getState().removed[0]).toMatchObject({ title: "3 items", count: 3 });
    // One more deleted: the oldest entry goes, not one thing of the set.
    must(r.session.explore.commands.saveLens("Extra"));
    must(await commands.deleteItem(getState().rows[0]?.id ?? ""));
    expect(getState().removed).toHaveLength(10);
    expect(getState().removed.map((x) => x.title).slice(0, 2)).toEqual(["Extra", "3 items"]);
  });

  it("puts a set of lenses and songs back, in their places", async () => {
    const r = await sessionRig();
    const { commands, getState } = r.session.library;
    const [song] = await addAll(r, [BLUES]);
    must(r.session.explore.commands.saveLens("A view"));
    const all = getState().rows.map((x) => x.id);
    expect(all).toHaveLength(2);
    must(await commands.deleteItems(all));
    expect(getState().total).toBe(0);
    must(await commands.restoreItem(getState().removed[0]?.id ?? ""));
    expect(getState().rows.map((x) => x.id).sort()).toEqual([...all].sort());
    expect(getState().rows.some((x) => x.id === song)).toBe(true);
    expect(r.session.explore.getState().savedLenses.map((l) => l.name)).toEqual(["A view"]);
  });

  it("refuses a set with nothing in it, and skips what is already gone", async () => {
    const r = await sessionRig();
    const { commands, getState } = r.session.library;
    const [a, b] = await addAll(r, FIXTURES.slice(0, 2));
    expect(await commands.deleteItems([])).toMatchObject({ ok: false });
    expect(await commands.deleteItems(["nothing-like-this"])).toMatchObject({ ok: false });
    must(await commands.deleteItems([a ?? "", "nothing-like-this", a ?? ""]));
    expect(getState().total).toBe(1);
    expect(getState().removed.map((x) => x.id)).toEqual([a]);
    expect(getState().rows.map((x) => x.id)).toEqual([b]);
  });

  it("one item deleted this way is an ordinary entry, as deleting it alone is", async () => {
    const r = await sessionRig();
    const { commands, getState } = r.session.library;
    const [a] = await addAll(r, FIXTURES.slice(0, 1));
    must(await commands.deleteItems([a ?? ""]));
    expect(getState().removed).toHaveLength(1);
    expect(getState().removed[0]?.id).toBe(a);
    expect(getState().removed[0]?.count).toBeUndefined();
  });
});

describe("the note after a folder", () => {
  it("says how many were added and how many could not be read, with one Undo for all of them", async () => {
    const r = await sessionRig();
    const { commands, getState } = r.session.library;
    const ids = await addAll(r, FIXTURES);
    r.session.shell.commands.dismissToast();
    commands.noteFolderAdded(ids, 4);
    expect(toast(r)).toMatchObject({ text: "Added 6 files to your Library. 4 could not be read.", undo: true });
    must(await r.session.shell.commands.undoToast());
    expect(getState().total).toBe(0);
    expect(getState().removed).toEqual([]);
  });

  it("leaves out what is not so: no unread, one file, nothing added", async () => {
    const r = await sessionRig();
    const { commands } = r.session.library;
    const ids = await addAll(r, FIXTURES.slice(0, 2));
    r.session.shell.commands.dismissToast();
    commands.noteFolderAdded(ids, 0);
    expect(toast(r)?.text).toBe("Added 2 files to your Library.");
    commands.noteFolderAdded(ids.slice(0, 1), 1);
    expect(toast(r)?.text).toBe("Added 1 file to your Library. 1 could not be read.");
    r.session.shell.commands.dismissToast();
    commands.noteFolderAdded([], 3);
    expect(toast(r)).toBeNull();
  });
});

describe("room", () => {
  it("has room until the storage refuses a write for lack of it", async () => {
    const memory = createMemoryStorage();
    let full = false;
    const storage: AppStorage = {
      ...memory,
      putItem: (item, file, piece) => (full ? Promise.reject(new DOMException("full", "QuotaExceededError")) : memory.putItem(item, file, piece)),
    };
    const r = await sessionRig({ storage });
    expect(r.session.library.commands.hasRoom()).toBe(true);
    await importFixture(r, BLUES);
    expect(r.session.library.commands.hasRoom()).toBe(true);
    full = true;
    await importFixture(r, "drop-d-capo2");
    expect(r.session.library.commands.hasRoom()).toBe(false);
    full = false;
    await importFixture(r, "hammer-pull");
    expect(r.session.library.commands.hasRoom()).toBe(true);
  });
});
