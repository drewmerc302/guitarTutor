import { describe, expect, it, vi } from "vitest";
import { createMemoryStorage } from "../../src/session/storage/memory";
import type { AppStorage, SongItem } from "../../src/session/storage/types";
import { sectionsIn, storedItemOf } from "../../src/session/storage/validate";
import { BLUES, importFixture, must, sessionRig, textFile, type SessionRig } from "./rig";

const BAR = "7.2.4 9.3.4 7.3.4 9.4.4";
const track = (name: string, named: boolean): string =>
  `\\track "${name}"\n\\staff {tabs}\n\\tuning (E4 B3 G3 D3 A2 E2)\n` +
  Array.from({ length: 8 }, (_, i) => `${named && i === 0 ? '\\section "Intro" ' : ""}${named && i === 4 ? '\\section "Solo 1" ' : ""}${BAR}`).join("\n| ");
/** Two tracks, eight bars, named at bars 1 and 5. */
const SONG = textFile("named.atex", `\\title "Named"\n\\tempo 120\n${track("Lead", true)}\n${track("Second", false)}\n`);
const SECTIONS = [
  { name: "Intro", bar: 1 },
  { name: "Solo 1", bar: 5 },
];

async function add(r: SessionRig): Promise<string> {
  must(await r.session.library.commands.importFile(SONG));
  const added = await r.session.library.commands.acceptImport("quiet");
  must(added);
  return added.id ?? "";
}

const stored = async (storage: AppStorage): Promise<SongItem | undefined> => storedItemOf((await storage.loadItems())[0]) as SongItem | undefined;

/** A storage holding the song as it was kept before sections were. */
async function old(): Promise<{ storage: AppStorage; id: string }> {
  const storage = createMemoryStorage();
  const r = await sessionRig({ storage });
  const id = await add(r);
  await r.session.flush();
  const item = { ...(await stored(storage))! };
  delete item.sections;
  await storage.putItem(item);
  return { storage, id };
}

/** The same storage, whose first reading of a piece waits for `release`. */
function held(storage: AppStorage): { storage: AppStorage; release: () => void; asked: () => boolean } {
  let release = (): void => undefined;
  let asked = false;
  const gate = new Promise<void>((done) => (release = done));
  return {
    storage: {
      ...storage,
      async loadPiece(id) {
        if (!asked) {
          asked = true;
          await gate;
        }
        return storage.loadPiece(id);
      },
    },
    release,
    asked: () => asked,
  };
}

describe("sections: what is kept", () => {
  it("keeps the names that make sense, and the song whatever the list is", async () => {
    const r = await sessionRig();
    await add(r);
    const item = (await stored(r.storage))!;
    expect(item.sections).toEqual(SECTIONS);
    const read = (sections: unknown): SongItem["sections"] => (storedItemOf({ ...item, sections }) as SongItem).sections;
    expect(read([null, { name: " A ", bar: 2 }, { name: "B", bar: 2 }, { name: "C", bar: 1.5 }, { name: "  ", bar: 3 }, { name: 4, bar: 4 }, { name: "x".repeat(80), bar: 6 }])).toEqual([
      { name: "A", bar: 2 },
      { name: `${"x".repeat(59)}\u2026`, bar: 6 },
    ]);
    expect(read([])).toEqual([]);
    for (const junk of ["no", 7, {}]) expect(read(junk)).toBeUndefined();
    expect(sectionsIn([{ section: "Verse" }, {}, { section: "" }, { section: "Solo" }])).toEqual([
      { name: "Verse", bar: 1 },
      { name: "Solo", bar: 4 },
    ]);
  });

  it("keeps an empty list for a file with none, and gives Play and the row those of a file that has them", async () => {
    const r = await sessionRig();
    const blues = await importFixture(r, BLUES);
    expect((await stored(r.storage))?.sections).toEqual([]);
    expect(r.session.library.getState().rows.find((x) => x.id === blues)?.sections).toBeUndefined();
    const id = await add(r);
    expect(r.session.library.getState().rows.find((x) => x.id === id)?.sections).toEqual(SECTIONS);
    must(await r.session.play.commands.openItem(id));
    expect(r.session.play.getState().songMap?.sections).toEqual(SECTIONS);
  });
});

describe("sections of a song stored without them", () => {
  it("are filled in after the Library has loaded, without losing what was done to the song meanwhile", async () => {
    const { storage, id } = await old();
    const slow = held(storage);
    const r = await sessionRig({ storage: slow.storage });
    expect(r.session.library.getState()).toMatchObject({ status: "ready", rows: [{ title: "Named" }] });
    await vi.waitFor(() => expect(slow.asked()).toBe(true));
    must(await r.session.play.commands.openItem(id));
    const second = r.session.play.getState().tracks.find((t) => t.name === "Second")?.id ?? "";
    must(await r.session.play.commands.chooseTrack(second));
    must(r.session.play.commands.addBookmark("Lick", { bar: 3 }));
    must(await r.session.library.commands.renameItem(id, "Renamed"));
    slow.release();
    await vi.waitFor(async () => expect((await stored(storage))?.sections).toEqual(SECTIONS));
    await r.session.flush();
    expect(await stored(storage)).toMatchObject({ entry: { title: "Renamed", trackId: second }, bookmarks: [{ name: "Lick", bar: 3 }], sections: SECTIONS });
  });

  it("do not bring back a song deleted while its piece was read", async () => {
    const { storage, id } = await old();
    const slow = held(storage);
    const r = await sessionRig({ storage: slow.storage });
    await vi.waitFor(() => expect(slow.asked()).toBe(true));
    must(await r.session.library.commands.deleteItem(id));
    slow.release();
    await new Promise((done) => setTimeout(done, 0));
    await r.session.flush();
    expect(await storage.loadItems()).toEqual([]);
  });

  it("are filled in when the song is opened, where there was no prepared piece to read", async () => {
    const { storage, id } = await old();
    const r = await sessionRig({ storage: { ...storage, loadPiece: () => Promise.resolve(undefined) } });
    must(await r.session.play.commands.openItem(id));
    await r.session.flush();
    expect((await stored(storage))?.sections).toEqual(SECTIONS);
  });
});
