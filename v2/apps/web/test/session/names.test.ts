import { describe, expect, it } from "vitest";
import { namesInFile, namesOf } from "../../src/session/names";
import { BLUES, importFixture, must, sessionRig } from "./rig";

const named = (title: string, artist: string | null = null): { title: string; artist: string | null } => ({ title, artist });

describe("the names in the name of a file", () => {
  it.each([
    ["The Paper Boats - Row Them Home - guitar-pro.gp5", named("Row Them Home", "The Paper Boats")],
    ["The Paper Boats - Row Them Home - guitar-pro (1).gp5", named("Row Them Home", "The Paper Boats")],
    ["The Paper Boats \u2013 Row Them Home (live) \u2013 chords.pdf", named("Row Them Home (live)", "The Paper Boats")],
    ["The_Paper_Boats_-_Row_Them_Home.gpx", named("Row Them Home", "The Paper Boats")],
    ["07 - Row Them Home.gp", named("Row Them Home")],
    ["Boats - Home - Part 2.gp", named("Home - Part 2", "Boats")],
    ["Row-Them-Home.gp", named("Row-Them-Home")],
    ["Last Train Blues.gp3", named("Last Train Blues")],
    ["Power chords.pdf", named("Power chords")],
    [" - .gp", named("-")],
  ])("%s", (file, names) => {
    expect(namesInFile(file)).toEqual(names);
  });
});

describe("the names of a song", () => {
  const FILE = "The Paper Boats - Row Them Home - guitar-pro.gp";
  it.each([
    ["what the file says comes first", { title: "Home, Row", artist: "Boats" }, named("Home, Row", "Boats")],
    ["with none of its own", {}, named("Row Them Home", "The Paper Boats")],
    ["a title that is only the name of the file", { title: "The Paper Boats - Row Them Home - guitar-pro" }, named("Row Them Home", "The Paper Boats")],
    ["the speed of a note, and half of it, for names", { title: " = D", artist: " = G" }, named("Row Them Home", "The Paper Boats")],
    ["a dash for an artist", { title: "Row them home!", artist: "-" }, named("Row them home!", "The Paper Boats")],
    ["the site it is from for an artist", { title: "Row Them Home (Intro)", artist: "Tablature by www.example.com" }, named("Row Them Home (Intro)", "The Paper Boats")],
    ["a title the name of the file does not have", { title: "Exercise 4" }, named("Exercise 4")],
    ["an artist alone", { artist: "Paper Boats" }, named("The Paper Boats - Row Them Home", "Paper Boats")],
    ["an artist alone that is in it", { artist: "THE PAPER BOATS" }, named("Row Them Home", "THE PAPER BOATS")],
  ])("%s", (_, own, names) => {
    expect(namesOf(FILE, own)).toEqual(names);
  });

  it("finds the artist where the title comes first", () => {
    expect(namesOf("Row Them Home - The Paper Boats.pdf", { title: "Row Them Home" })).toEqual(named("Row Them Home", "The Paper Boats"));
  });
});

describe("the names in the Library", () => {
  it("are read from the file of a song that was added before they were, until the player names it", async () => {
    const r = await sessionRig();
    await importFixture(r, BLUES);
    // As it was kept before: the whole name of the file for a title.
    const [item] = (await r.storage.loadItems()) as { entry: { id: string; title: string }; fileName: string }[];
    if (item === undefined) throw new Error("not kept");
    const old = { ...item, fileName: "The Paper Boats - Row Them Home - guitar-pro.gp5", entry: { ...item.entry, title: "The Paper Boats - Row Them Home - guitar-pro" } };
    await r.storage.putItem(old as never);

    const { library } = (await sessionRig({ storage: r.storage })).session;
    const row = (): unknown => library.getState().rows[0];
    expect(row()).toMatchObject(named("Row Them Home", "The Paper Boats"));

    must(await library.commands.renameItem(item.entry.id, "Row", "  Boats "));
    expect(row()).toMatchObject(named("Row", "Boats"));
    must(await library.commands.renameItem(item.entry.id, "Row Them Home"));
    expect(row()).toMatchObject(named("Row Them Home", "Boats"));
    must(await library.commands.renameItem(item.entry.id, "Row Them Home", ""));
    // It stays without one, though the name of its file has it.
    const again = (await sessionRig({ storage: r.storage })).session.library;
    expect(again.getState().rows[0]).toMatchObject(named("Row Them Home"));
  });
});
