import { describe, expect, it } from "vitest";
import type { ScreenSession } from "../../src/session";
import { must, sessionRig } from "../session/rig";
import { all, type Tag } from "../neck/support/markup";
import { button, group, has, render, text } from "./support/dom";

const A = { letter: "A", accidental: 0 } as const;

async function shown(setup: (session: ScreenSession) => void): Promise<{ out: Tag; session: ScreenSession }> {
  const { session } = await sessionRig();
  setup(session);
  return { out: render(session), session };
}

const chord = (s: ScreenSession): void => must(s.explore.commands.setLens({ type: "chord", root: A, quality: "m7" }));

/**
 * The answer to a chord, the root row and the types (UX-09b). The answer is in the toolbar over the neck, one row high, and
 * the neck shows the shape: the toolbar has a height set by the window alone, so that the neck never moves (DX-05, DX-06).
 * The shapes, each a box, are in a sheet ("lists every shape" is a browser test: the sheet draws nothing until it opens).
 */
describe("Explore, the answer to a chord", () => {
  it("is the chord's name and '1 of N' between Previous and Next, and the way to all N shapes, with no diagram in the toolbar", async () => {
    const { out, session } = await shown(chord);
    const n = session.explore.getState().voicings.length;
    const section = all(out, (t) => t.name === "section" && t.attrs["aria-label"] === "Voicings")[0] as Tag;
    expect(text(section)).toContain("Am7");
    expect(text(section)).toContain(`1 of ${String(n)}`);
    expect(has(section, ["button"], "Previous voicing")).toBe(true);
    expect(has(section, ["button"], "Next voicing")).toBe(true);
    const all6 = button(section, `See all ${String(n)} shapes`);
    expect(all6.attrs["aria-haspopup"]).toBe("dialog");
    expect(all(section, (t) => t.attrs["data-chord"] !== undefined && t.name === "svg")).toHaveLength(0);
  });

  it("says the chord's name once in the toolbar: in the place, and not in a heading of its own", async () => {
    const { out } = await shown(chord);
    const section = all(out, (t) => t.name === "section" && t.attrs["aria-label"] === "Voicings")[0] as Tag;
    expect(all(section, (t) => /^h\d$/.test(t.name))).toHaveLength(0);
    expect(text(section).split("Am7")).toHaveLength(2);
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
