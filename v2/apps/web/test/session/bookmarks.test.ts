import { describe, expect, it } from "vitest";
import { createMemoryStorage } from "../../src/session/storage/memory";
import type { AppStorage, SongItem } from "../../src/session/storage/types";
import { storedItemOf } from "../../src/session/storage/validate";
import { BLUES, importFixture, must, sessionRig, type SessionRig } from "./rig";

/** A rig with the blues open in Play. */
async function opened(storage: AppStorage = createMemoryStorage()): Promise<SessionRig & { id: string }> {
  const r = await sessionRig({ storage });
  const id = await importFixture(r, BLUES);
  must(await r.session.play.commands.openItem(id));
  return { ...r, id };
}

const stored = async (storage: AppStorage): Promise<SongItem> => storedItemOf((await storage.loadItems())[0]) as SongItem;
const names = (r: SessionRig): string[] | undefined => r.session.play.getState().bookmarks?.map((b) => b.name);

describe("bookmarks: what is kept", () => {
  it("keeps what makes sense, and the song whatever its bookmarks are", async () => {
    const r = await opened();
    const item = await stored(r.storage);
    expect(item.bookmarks).toBeUndefined();
    const good = { id: "a", name: "  Solo  ", bar: 3, trackId: "t", loop: { from: 3, to: 5 } };
    const read = (bookmarks: unknown): SongItem["bookmarks"] => (storedItemOf({ ...item, bookmarks }) as SongItem).bookmarks;
    expect(read([good])).toEqual([{ ...good, name: "Solo" }]);
    expect(read([{ ...good, loop: { from: 5, to: 3 } }])).toEqual([{ id: "a", name: "Solo", bar: 3, trackId: "t" }]);
    expect(read([null, 4, { ...good, bar: 0 }, { ...good, bar: 1.5 }, { ...good, name: "  " }, { ...good, trackId: 2 }, good, good])).toHaveLength(1);
    expect(read([{ ...good, name: "x".repeat(80) }])?.[0]?.name).toHaveLength(60);
    expect(read(Array.from({ length: 130 }, (_, i) => ({ ...good, id: String(i) })))).toHaveLength(100);
    for (const junk of ["no", 7, {}]) expect(storedItemOf({ ...item, bookmarks: junk })).toEqual(item);
  });

  it("adds, renames, removes and undoes, and two saves close together are both kept, also after another visit", async () => {
    const r = await opened();
    const { commands } = r.session.play;
    must(commands.addBookmark("Solo", { bar: 3, loop: { from: 3, to: 5 } }));
    must(commands.addBookmark("Lick", { bar: 7 }));
    expect(commands.addBookmark("  ", { bar: 1 })).toMatchObject({ ok: false });
    expect(names(r)).toEqual(["Solo", "Lick"]);
    const [solo, lick] = r.session.play.getState().bookmarks ?? [];
    must(commands.renameBookmark(lick?.id ?? "", "Last lick"));
    must(commands.removeBookmark(solo?.id ?? ""));
    expect(names(r)).toEqual(["Last lick"]);
    must(await r.session.shell.commands.undoToast());
    expect(names(r)).toEqual(["Solo", "Last lick"]);
    await r.session.flush();
    const again = await sessionRig({ storage: r.storage });
    expect(again.session.library.getState().rows[0]?.bookmarks).toMatchObject([
      { name: "Solo", bar: 3, loop: { from: 3, to: 5 }, track: null },
      { name: "Last lick", bar: 7, track: null },
    ]);
    again.session.library.commands.setSearch("last li");
    expect(again.session.library.getState().rows).toHaveLength(1);
  });

  it("keeps them through a rename, and through deleting the song and undoing that", async () => {
    const r = await opened();
    must(r.session.play.commands.addBookmark("Solo", { bar: 3 }));
    const library = r.session.library.commands;
    must(await library.renameItem(r.id, "Other"));
    must(await library.deleteItem(r.id));
    must(await library.restoreItem(r.id));
    await r.session.flush();
    expect((await stored(r.storage)).bookmarks).toMatchObject([{ name: "Solo", bar: 3 }]);
  });
});

describe("a bookmark of the open song", () => {
  it("is gone to on the track that plays, and leaves a loop alone unless it has its own", async () => {
    const r = await opened();
    const { commands } = r.session.play;
    const now = () => r.session.play.getState().transport;
    must(commands.addBookmark("Lick", { bar: 7 }));
    must(commands.addBookmark("Solo", { bar: 3, loop: { from: 3, to: 4 } }));
    const [lick, solo] = r.session.play.getState().bookmarks ?? [];
    commands.setLoopBars(5, 6);
    must(commands.goToBookmark(lick?.id ?? ""));
    expect(now()).toMatchObject({ bar: 7, loop: { fromBar: 5, toBar: 6 } });
    must(commands.goToBookmark(solo?.id ?? ""));
    expect(now()).toMatchObject({ bar: 3, loop: { fromBar: 3, toBar: 4 } });
    expect(commands.goToBookmark("gone")).toMatchObject({ ok: false });
  });

  it("moves to another bar with its loop, and Undo puts it back under the name it has by then", async () => {
    const r = await opened();
    const { commands } = r.session.play;
    const mark = () => r.session.play.getState().bookmarks?.[0];
    must(commands.addBookmark("Solo", { bar: 3, loop: { from: 3, to: 4 } }));
    must(commands.moveBookmark(mark()?.id ?? "", 6));
    expect(mark()).toMatchObject({ name: "Solo", bar: 6, loop: { from: 6, to: 7 } });
    must(commands.renameBookmark(mark()?.id ?? "", "Lead"));
    must(commands.moveBookmark(mark()?.id ?? "", 6));
    must(await r.session.shell.commands.undoToast());
    expect(mark()).toMatchObject({ name: "Lead", bar: 3, loop: { from: 3, to: 4 } });
  });
});

describe("opening a song at a place", () => {
  it("opens it paused at the bar with its loop, goes on playing within Play, and takes what no longer fits", async () => {
    const r = await opened();
    const { commands } = r.session.play;
    const now = () => r.session.play.getState().transport;
    const trackId = r.session.play.getState().tracks.find((t) => t.selected)?.id ?? "";
    r.session.enterScreen("library");
    must(await commands.openAt(r.id, { bar: 5, trackId, loop: { from: 5, to: 6 } }));
    expect(now()).toMatchObject({ playing: false, bar: 5, loop: { fromBar: 5, toBar: 6 } });
    commands.play();
    must(await commands.openAt(r.id, { bar: 2, trackId }));
    expect(now()).toMatchObject({ playing: true, bar: 2, loop: null });
    commands.pause();
    must(await commands.openAt(r.id, { bar: 999, trackId: "gone", loop: { from: 2, to: 999 } }));
    expect(now()).toMatchObject({ bar: now()?.barCount, loop: null });
    // From a cold start, with a track that is not in the file.
    await r.session.flush();
    const again = await sessionRig({ storage: r.storage });
    must(await again.session.play.commands.openAt(r.id, { bar: 4, trackId: "gone" }));
    expect(again.session.play.getState()).toMatchObject({ status: "ready", transport: { bar: 4, playing: false } });
  });
});
