import { describe, expect, it } from "vitest";
import { namesFromFolders } from "../../src/session/folderNames";

const BOATS = "The Paper Boats";
/** Two files that show what the folders of `top` are. */
const proof = (top: string): string[] => [`${top}${BOATS}/Row Them Home/${BOATS} - Row Them Home - chords.pdf`, `${top}${BOATS}/Last Train Blues/${BOATS} - Last Train Blues.gp`];
const named = (path: string, top = "Songs/"): unknown => {
  const names = namesFromFolders([...proof(top), `${top}${path}`]).get(`${top}${path}`);
  return names === undefined ? undefined : [names.artist, names.title];
};

describe("the names of songs from their folders", () => {
  it("finds the artist and the song wherever they are from the top", () => {
    for (const top of ["", "Songs/", "Music/Tabs/"]) expect([...namesFromFolders(proof(top)).values()].map((n) => [n.artist, n.title])).toEqual([[BOATS, "Row Them Home"], [BOATS, "Last Train Blues"]]);
  });

  it.each([
    ["in a folder for where it is from", `${BOATS}/Row Them Home/From a site/x - Row Them Home.gp`, [BOATS, "x - Row Them Home"]],
    ["a part of the song", `${BOATS}/Row Them Home/${BOATS} - Row Them Home (Guitar 2).pdf`, [BOATS, "Row Them Home"]],
    ["the initials of the artist", `${BOATS}/Row Them Home/TPB - row_them_home.pdf`, [BOATS, "Row Them Home"]],
    ["slips in both", `${BOATS}/Row Them Home/The Papper Boats - Row Tehm Home solo.pdf`, [BOATS, "Row Them Home"]],
    ["the title first", `${BOATS}/Row Them Home/Row Them Home - ${BOATS}.gp`, [BOATS, "Row Them Home"]],
    ["the title alone", `${BOATS}/Row Them Home/row them home.gp`, [BOATS, "Row Them Home"]],
    ["an artist whose name begins the song", "Night Cars/Night Car Song/Night Cars - Night Car Song.gp", ["Night Cars", "Night Car Song"]],
    ["a short title with a part", `${BOATS}/You/${BOATS} - You - rhythm.gp`, [BOATS, "You"]],
    ["a folder cut short", `${BOATS}/Mr/${BOATS} - Mr. Oarsman.gp`, [BOATS, null]],
    ["another song than the folder", `${BOATS}/Demos/${BOATS} - Harbor Lights.gp`, [BOATS, null]],
    ["a folder named after the artist", `${BOATS}/${BOATS} (easy)/Harbor Lights - ${BOATS} (easy).gp`, [BOATS, "Harbor Lights"]],
    ["the song before a word its folder has", `${BOATS}/Solos/Harbor Lights - Solos.gp`, [BOATS, "Harbor Lights - Solos"]],
    ["the marks a folder cannot have", "AB_CD/Re_ Harbor/AB-CD - Re Harbor.gp", ["AB/CD", "Re: Harbor"]],
    ["underscores for spaces", "Night_Cars/Harbor_Lights/Night Cars - Harbor Lights.gp", ["Night Cars", "Harbor Lights"]],
    ["too few folders", `${BOATS}/Harbor Lights.gp`, undefined],
    ["someone else's song", `Collections/Campfire/Night Cars - Harbor Lights.gp`, undefined],
  ])("%s", (_, path, names) => {
    expect(named(path)).toEqual(names);
  });

  it("takes no artist from a folder of songs by several", () => {
    const paths = [...proof("S/"), "S/Collections/Campfire/Night Cars - Harbor Lights.gp", "S/Collections/Campfire/Two songs.gp"];
    expect(namesFromFolders(paths).size).toBe(2);
  });

  it("gives nothing where the files do not show what the folders are", () => {
    expect(namesFromFolders(["Exercises/Blues/Lick 24.gp5", "Exercises/Scales/Circle/Circle.pdf", "loose.gp"]).size).toBe(0);
    const albums = ["Harbor Lights", "Oars", "Tides"].map((t) => `S/${BOATS}/First Record/${BOATS} - ${t}.gp`);
    expect(namesFromFolders(albums).size).toBe(0);
  });

  it("looks at each folder that was dropped by itself", () => {
    const names = namesFromFolders([...proof(""), "Lessons/Blues/Week 1/slow.gp"]);
    expect([...names.keys()]).toEqual(proof(""));
  });
});
