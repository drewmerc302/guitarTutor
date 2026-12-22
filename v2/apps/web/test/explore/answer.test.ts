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
    expect(buttons(list).map((b) => b.name)).toEqual(Array.from({ length: n }, (_, i) => `Shape ${String(i + 1)} of ${String(n)}`));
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
