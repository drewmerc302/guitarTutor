import { describe, expect, it } from "vitest";
import { find, nearly, searchedOf } from "../../src/session/search";

const ITEMS = [
  { name: "Patience", artist: "Nets N\u2019 Posies", days: ["2026-11-23", "2026-10-30"] },
  { name: "Wait Until Wednesday (Solo)", artist: "Joan Miller", days: ["2025-11-02"] },
  { name: "Flying Song", artist: "John Frelander", days: ["2026-12-01"] },
  { name: "Boat in Blue", artist: "PB/JB", days: [] },
  { name: "I\u2019ve Got a Lantern", artist: "The Beacons", days: [] },
  { name: "A minor pentatonic, box 1", artist: "", days: [] },
  { name: "E minor pentatonic, box 12", artist: "", days: [] },
  { name: "F\u266f minor caf\u00e9", artist: "", days: [] },
];
const search = (text: string): string[] => find(ITEMS, text, (x) => searchedOf([x.name, x.artist], x.days)).found.map((x) => x.name);
const near = (text: string): boolean => find(ITEMS, text, (x) => searchedOf([x.name, x.artist], x.days)).near;

describe("a search of the Library", () => {
  it.each([
    ["nets patience", ["Patience"]],
    ["miller solo", ["Wait Until Wednesday (Solo)"]],
    ["  LANTERN beacons ", ["I\u2019ve Got a Lantern"]],
    ["nets and posies", ["Patience"]],
    ["nets n\u0027 posies", ["Patience"]],
    ["pbjb", ["Boat in Blue"]],
    ["pb/jb", ["Boat in Blue"]],
    ["pb jb", ["Boat in Blue"]],
    ["ive got", ["I\u2019ve Got a Lantern"]],
    ["i\u0027ve got", ["I\u2019ve Got a Lantern"]],
    ["cafe f#", ["F\u266f minor caf\u00e9"]],
  ])("finds the words of %j anywhere, in any order", (text, names) => {
    expect(search(text)).toEqual(names);
    expect(near(text)).toBe(false);
  });

  it("takes one letter for a word of its own, unless it is still being typed", () => {
    expect(search("a minor box")).toEqual(["A minor pentatonic, box 1"]);
    expect(search("minor box 1")).toEqual(["A minor pentatonic, box 1", "E minor pentatonic, box 12"]);
  });

  it("forgives a wrong letter, but only when nothing has the word as it is typed", () => {
    expect([search("frelandr"), near("frelandr")]).toEqual([["Flying Song"], true]);
    expect(search("beacosn lanten")).toEqual(["I\u2019ve Got a Lantern"]);
    expect([search("song"), near("song")]).toEqual([["Flying Song"], false]);
    expect(search("zzzz")).toEqual([]);
    // A short word has no letter to spare.
    expect(search("bax")).toEqual([]);
  });

  it("finds the days on the rows, by number and by month, all of them on one day", () => {
    expect(search("2026-11")).toEqual(["Patience"]);
    expect(search("November")).toEqual(["Patience", "Wait Until Wednesday (Solo)"]);
    expect(search("nov 2025")).toEqual(["Wait Until Wednesday (Solo)"]);
    // Added in October, played in November: there is no October 23.
    expect(search("october 2026-11-23")).toEqual([]);
    expect(search("john december")).toEqual(["Flying Song"]);
  });

  it("without a word in it finds everything", () => {
    expect(search(" - ")).toHaveLength(ITEMS.length);
  });

  it.each([["patence", "patience", true], ["patiience", "patience", true], ["patiemce", "patience", true], ["pateince", "patience", true], ["pate", "patience", true], ["pxtxence", "patience", false]])("takes %s for %s: %s", (typed, word, same) => {
    expect(nearly(typed, word)).toBe(same);
  });
});
