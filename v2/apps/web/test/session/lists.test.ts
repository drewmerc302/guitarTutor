/** The player's own lists, and what makes two items one song. */

import { describe, expect, it } from "vitest";
import { listsIn } from "../../src/session/lists";
import { songKey } from "../../src/session/songKey";
import type { LibraryRow } from "../../src/session/types";
import { BLUES, importFixture, must, sessionRig, textFile, type SessionRig } from "./rig";

const item = (title: string, artist: string | null, id = title): LibraryRow => ({ id, kind: "song", title, artist, source: "PDF", bestBpm: null, lastPlayed: null, warning: false });
const list = (r: SessionRig, name: string) => r.session.library.getState().lists.find((l) => l.name === name);

describe("the versions of a song", () => {
  it("are told by title and artist, however they are written, and never by a title alone", () => {
    const key = songKey(item("Row Them Home", "The Paper Boats"));
    for (const [title, artist] of [["row them home", "Paper Boats"], ["Row, Them Home!", "THE PAPER BOATS"], ["The Row Them Home", "The P\u00e1per Boats"]] as const) expect(songKey(item(title, artist)), title).toBe(key);
    expect(songKey(item("Salt & Rope", "Boats 'n' Oars"))).toBe(songKey(item("Salt and Rope", "Boats and Oars")));
    expect(songKey(item("Row Them Home (acoustic)", "The Paper Boats"))).not.toBe(key);
    expect(songKey(item("Exercise 1", null, "a"))).not.toBe(songKey(item("Exercise 1", null, "b")));
    // Unless the files are called the same too: a lick that is there as a Guitar Pro file and as a PDF.
    const file = (name: string, title = "Exercise 1") => songKey({ ...item(title, null, name), file: name });
    expect(file("Exercise1.gp5")).toBe(file("exercise1.pdf"));
    expect(file("Exercise1.gp5")).not.toBe(file("Exercise1_b.pdf"));
    expect(file("Exercise1.gp5")).not.toBe(file("Exercise1.pdf", "Renamed"));
    // Names with nothing but marks in them are still names.
    expect(songKey(item("???", "The Paper Boats"))).not.toBe(songKey(item("!!!", "The Paper Boats")));
  });
});

describe("the player's lists", () => {
  it("start with two, take every version of a song, and are there after a restart", async () => {
    const r = await sessionRig();
    const { commands, getState } = r.session.library;
    expect(getState().lists.map((l) => [l.name, l.songs.size])).toEqual([["Working on these", 0], ["Songs I can play", 0]]);
    const [a, b] = [await importFixture(r, BLUES), await importFixture(r, "drop-d-capo2")];
    must(await commands.renameItems([a, b], "Row Them Home", "The Paper Boats"));
    must(commands.putInList("working-on", [a], true));
    expect(list(r, "Working on these")?.songs.size).toBe(1);
    // The other version goes its own way, and is still in the list.
    must(await commands.renameItem(b, "Last Train Blues"));
    expect(list(r, "Working on these")?.songs.size).toBe(2);
    commands.showList("working-on");
    const next = await sessionRig({ storage: r.storage, subjects: r.subjects });
    expect(next.session.library.getState().list).toBe("working-on");
    expect(list(next, "Working on these")?.songs.size).toBe(2);
  });

  it("keep the place of a song that is deleted and put back, and are undone by their note", async () => {
    const r = await sessionRig();
    const { commands, getState } = r.session.library;
    const song = await importFixture(r, BLUES);
    const made = commands.addList("  Classic   Rock ", [song], true);
    must(made);
    expect(r.session.shell.getState().toast?.text).toBe("Put 1 song in Classic Rock");
    must(await commands.deleteItem(song));
    expect(list(r, "Classic Rock")?.songs.size).toBe(0);
    must(await commands.restoreItem(song));
    expect(list(r, "Classic Rock")?.songs.size).toBe(1);

    expect(commands.addList("classic rock")).toMatchObject({ ok: false, message: "You already have a list called Classic Rock." });
    expect(commands.renameList("can-play", " ")).toMatchObject({ ok: false });
    commands.showList(made.id ?? "");
    must(commands.deleteList(made.id ?? ""));
    expect(getState()).toMatchObject({ list: null, total: 1 });
    must(await r.session.shell.commands.undoToast());
    expect(getState().list).toBe(made.id);
    expect(list(r, "Classic Rock")?.songs.size).toBe(1);
  });

  it("go into a saved copy and come back beside the ones that are there", async () => {
    const r = await sessionRig();
    const song = await importFixture(r, BLUES);
    must(r.session.library.commands.addList("Classic Rock", [song]));
    must(await r.session.shell.commands.saveCopy());
    const bytes = r.saved.at(-1)?.data as Uint8Array;

    const other = await sessionRig();
    const { commands, getState } = other.session.library;
    // The rigs number what they make alike: here the numbers go on after those of the first.
    for (const name of ["a", "b", "c"]) commands.deleteList(commands.addList(name).id ?? "");
    const mine = await importFixture(other, "drop-d-capo2");
    must(await commands.renameItem(mine, "Last Train Blues"));
    must(commands.addList("Slow ones", [mine]));
    must(await other.session.shell.commands.loadCopy(textFile("a.gtbackup", bytes)));
    expect(getState().lists.map((l) => l.name)).toEqual(["Working on these", "Songs I can play", "Classic Rock", "Slow ones"]);
    expect(list(other, "Classic Rock")?.songs.size).toBe(1);
  });

  it("are read from whatever the device kept", () => {
    const names = (text: string | null): string[] => listsIn(text).map((l) => l.name);
    for (const text of [null, "", "{", "7", "{}"]) expect(names(text), String(text)).toEqual(["Working on these", "Songs I can play"]);
    expect(names("[]")).toEqual([]);
    expect(listsIn('[{"id":"a","name":" One ","songs":["x",3,"x"]},{"id":"b","name":""},null,{"name":"No id","songs":[]}]')).toEqual([{ id: "a", name: "One", songs: ["x"] }]);
  });
});
