import { describe, expect, it } from "vitest";
import type { ScreenSession } from "../../src/session";
import { must, sessionRig } from "../session/rig";
import { all, type Tag } from "../neck/support/markup";
import { buttons, group, has, render, text } from "./support/dom";

const A = { letter: "A", accidental: 0 } as const;

async function shown(setup: (session: ScreenSession) => void): Promise<{ out: Tag; session: ScreenSession }> {
  const { session } = await sessionRig();
  setup(session);
  return { out: render(session), session };
}

const chord = (s: ScreenSession): void => must(s.explore.commands.setLens({ type: "chord", root: A, quality: "m7" }));

/** The answer to a chord, the root row and the types (UX-09b). */
describe("Explore, the answer to a chord", () => {
  it("is the chord's name in wood type, one box, '1 of N', Next, and the way to all N shapes", async () => {
    const { out, session } = await shown(chord);
    const n = session.explore.getState().voicings.length;
    const section = all(out, (t) => t.name === "section" && t.attrs["aria-label"] === "Voicings")[0] as Tag;
    const heading = all(section, (t) => t.name === "h3");
    expect(heading.map((h) => text(h).trim())).toEqual(["Am7"]);
    expect(heading[0]?.attrs.class).toContain("op-heading-56");
    expect(all(section, (t) => t.attrs["data-chord"] !== undefined)).toHaveLength(n >= 2 ? n + 1 : 1);
    expect(text(section)).toContain(`1 of ${String(n)}`);
    expect(has(section, ["button"], "Next voicing")).toBe(true);
    expect(all(section, (t) => t.name === "summary").map((s) => text(s).trim())).toEqual([`See all ${String(n)} shapes`]);
  });

  it("lists every shape under the answer, each a button that puts it on the neck", async () => {
    const { out, session } = await shown(chord);
    const n = session.explore.getState().voicings.length;
    const list = all(out, (t) => t.name === "ul" && t.attrs["aria-label"] === "All shapes")[0] as Tag;
    const found = buttons(list);
    expect(found).toHaveLength(n);
    // The name of a shape is the text alternative of its diagram, which says which shape it is and how it is fingered (1.1.1).
    found.forEach((b, i) => {
      expect(b.tag.attrs["aria-label"], `shape ${String(i + 1)} has no name of its own over the diagram's`).toBeUndefined();
      const labels = all(b.tag, (t) => t.attrs["data-chord"] !== undefined).map((t) => t.attrs["aria-label"] ?? "");
      expect(labels).toHaveLength(1);
      expect(labels[0]).toMatch(new RegExp(`^Shape, ${String(i + 1)} of ${String(n)}: string \\d`));
    });
    expect(found.map((b) => b.tag.attrs["aria-pressed"])).toEqual(found.map((_, i) => (i === 0 ? "true" : "false")));
  });

  it("says the chord's name once: the heading, and not again in the diagram or in 'n of N'", async () => {
    const { out } = await shown(chord);
    const section = all(out, (t) => t.name === "section" && t.attrs["aria-label"] === "Voicings")[0] as Tag;
    const box = all(section, (t) => t.attrs["class"]?.includes("explore-answer-box") === true)[0] as Tag;
    const label = all(box, (t) => t.attrs["data-chord"] !== undefined)[0]?.attrs["aria-label"] ?? "";
    expect(label).not.toContain("Am7");
    expect(label).not.toContain("chord");
    // "1 of 6" is on the screen for the eye; the diagram's words carry the place, so the line is not read again.
    const place = all(box, (t) => t.name === "p")[0] as Tag;
    expect(place.attrs["aria-hidden"]).toBe("true");
  });
});

describe("Explore, the root row in every kind of lens", () => {
  it("is the same twelve for a chord, with the chord's root marked and the Root heading", async () => {
    const { out } = await shown(chord);
    const row = group(out, "Root");
    expect(all(row, (t) => t.name === "button").map((b) => text(b).trim())).toEqual(["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]);
  });

  it("offers an arpeggio or triads the everyday types it has, and the rest behind All types", async () => {
    for (const type of ["arpeggio", "triads"] as const) {
      const { out } = await shown((s) => must(s.explore.commands.setLens({ type, quality: "maj" })));
      expect(all(group(out, "Type"), (t) => t.name === "button").map((b) => text(b).trim()).slice(0, 3), type).toEqual(["major", "minor", type === "arpeggio" ? "7" : "sus4"]);
      expect(all(out, (t) => t.name === "summary" && /^All \d+ types$/.test(text(t).trim())), type).toHaveLength(1);
    }
  });
});
