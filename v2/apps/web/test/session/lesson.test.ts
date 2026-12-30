import { describe, expect, it } from "vitest";
import { widthOf } from "../../src/session/pdf";
import { sessionRig } from "./rig";

type Rig = Awaited<ReturnType<typeof sessionRig>>;

/** The sheet of what is on the page: its file name, its text, and every piece of writing on it in order. */
function printed({ session, opened }: Rig): { name: string; file: string; words: string[] } {
  const before = opened.length;
  expect(session.practice.commands.printLesson()).toEqual({ ok: true });
  expect(opened.length).toBe(before + 1);
  const { name, mime, data } = opened[before] as (typeof opened)[number];
  expect(mime).toBe("application/pdf");
  const file = Array.from(data as Uint8Array, (b) => String.fromCharCode(b)).join("");
  return { name, file, words: [...file.matchAll(/\(((?:\\.|[^\\()])*)\) Tj/g)].map((m) => (m[1] ?? "").replace(/\\(.)/g, "$1")) };
}

describe("a lesson as a PDF", () => {
  it("is a file whose table points at each of its objects", async () => {
    const { file } = printed(await sessionRig());
    expect(file.startsWith("%PDF-1.4\n")).toBe(true);
    const table = Number(/startxref\n(\d+)/.exec(file)?.[1]);
    expect(file.slice(table, table + 4)).toBe("xref");
    const places = [...file.slice(table).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(places.length).toBeGreaterThanOrEqual(7);
    places.forEach((place, i) => expect(file.slice(place).startsWith(`${String(i + 1)} 0 obj`)).toBe(true));
    for (const m of file.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) expect(file.slice(m.index + m[0].length + Number(m[1])).startsWith("\nendstream")).toBe(true);
  });

  it("has all twelve keys in rows of tab, six of them on the first page, with each key and its box over its place", async () => {
    const rig = await sessionRig();
    const { practice } = rig.session;
    practice.commands.openTopic("keys");
    practice.commands.setKeys({ thing: { kind: "scale", scale: "minor-pentatonic", system: "box", position: "up", pace: 2 }, order: "fourths", start: { letter: "A", accidental: 0 } });
    const { names, where } = practice.getState().keys;
    const { name, words } = printed(rig);
    expect(name).toBe("Minor pentatonic, up the neck, cycle 4 from A.pdf");
    expect(words[1]).toContain("2 notes to a beat");
    const first = words.slice(0, words.findIndex((w) => w.startsWith("Page 1 of")));
    // One small e for the highest string of each row.
    expect(first.filter((w) => w === "e")).toHaveLength(6);
    expect(new Set(names).size).toBe(12);
    // The boxes come in the order they are played, though a page lists what a row holds after its notes.
    expect(words.filter((w) => /^Box \d$/.test(w))).toEqual(where);
    expect(words).toContain(`Page ${String(words.filter((w) => w.startsWith("Page ")).length)} of ${String(words.filter((w) => w.startsWith("Page ")).length)}`);
  });

  it("has the neck, the shapes and the notes of each page of Practice", async () => {
    const rig = await sessionRig();
    const { practice } = rig.session;
    const has = { scales: "Tab", arpeggios: "Tab", chords: "To strum", triads: "Up the neck", intervals: "From a root on each string", progressions: "Progression" } as const;
    for (const topic of ["scales", "arpeggios", "chords", "triads", "intervals", "progressions"] as const) {
      practice.commands.openTopic(topic);
      const { words } = printed(rig);
      expect(words, topic).toContain(has[topic]);
      expect(words, topic).toContain("Page 1 of 1");
    }
  });

  it("is refused where there is nothing to print", async () => {
    const rig = await sessionRig();
    rig.session.practice.commands.openTopic("metronome");
    expect(rig.session.practice.commands.printLesson()).toMatchObject({ ok: false, reason: "nothing-to-print" });
    expect(rig.opened).toEqual([]);
  });

  it("measures words as the font sets them", () => {
    expect(widthOf("AB", 10)).toBeCloseTo(13.34);
    expect(widthOf("b\u266d", 10, true)).toBeCloseTo(12.22);
  });
});
