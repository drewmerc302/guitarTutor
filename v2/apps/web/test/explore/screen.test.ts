import type { ChordDiagramVM } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import type { ExploreState, ScreenSession } from "../../src/session";
import { fakeSession } from "../session/fake";
import { must, sessionRig } from "../session/rig";
import { all, part, type Tag } from "../neck/support/markup";
import { button, buttons, checked, controls, group, has, nameOf, one, radiogroup, radios, render, text } from "./support/dom";

const A = { letter: "A", accidental: 0 } as const;

/** The real session, put into a state by its own commands. */
async function shown(setup: (session: ScreenSession) => void = () => undefined): Promise<{ out: Tag; session: ScreenSession }> {
  const { session } = await sessionRig();
  setup(session);
  return { out: render(session), session };
}

/** The same with fields of the Explore state replaced, for states that are hard to reach. */
async function patched(setup: (session: ScreenSession) => void, patch: Partial<ExploreState>): Promise<Tag> {
  const { session } = await sessionRig();
  setup(session);
  return render((await fakeSession({ from: session, state: { explore: patch } })).session);
}

const neckOf = (out: Tag): Tag => all(out, (t) => t.name === "svg" && t.attrs["data-neck"] === "overprint")[0] as Tag;
const status = (out: Tag): string => text(all(out, (t) => t.attrs["role"] === "status" && t.attrs["data-part"] !== "status")[0] as Tag).trim();

describe("Explore, in its first state", () => {
  it("has the five lenses and the four other drills in a rail, with the scale chosen", async () => {
    const { out } = await shown();
    const lens = group(out, "Show");
    const radios = controls(lens, ["input"]);
    expect(radios.map((r) => r.name)).toEqual(["Scale", "Chord", "Arpeggio", "Triads", "Intervals", "Progression", "Strumming", "Click", "All 12 keys"]);
    expect(radios.map((r) => checked(r.tag))).toEqual([true, false, false, false, false, false, false, false, false]);
  });

  it("gives the scale a row of twelve roots and five everyday scales, with the rest behind All 41 scales", async () => {
    const { out, session } = await shown();
    // The key is one choice: a radio group of twelve chips, the one in use checked (a11y gate finding 4).
    const key = radios(radiogroup(out, "Key"));
    expect(key).toHaveLength(12);
    expect(key.filter((r) => r.checked).map((r) => r.name)).toEqual(["A"]);
    // The scale list is one choice: a radio group of rows, the one in use checked and the one stop for Tab.
    const lists = all(out, (t) => t.attrs["role"] === "radiogroup" && t.attrs["aria-label"] === "Scale");
    expect(lists).toHaveLength(1);
    const scale = lists[0] as Tag;
    const rows = all(scale, (t) => t.name === "button" && t.attrs["role"] === "radio");
    expect(rows.map((b) => text(b).trim())).toEqual(["Major", "Natural minor", "Minor pentatonic", "Major pentatonic", "Blues"]);
    expect(rows.filter((b) => b.attrs["aria-checked"] === "true").map((b) => text(b).trim())).toEqual(["Minor pentatonic"]);
    const more = all(out, (t) => t.name === "summary" && text(t).trim() === `All ${String(session.explore.getState().types?.count)} scales`);
    expect(more).toHaveLength(1);
    expect(text(out)).toContain("Modes of the major scale");
    expect(text(out)).not.toMatch(/Aeolian|Ionian(?! augmented)/);
  });

  it("keeps the neck low and long and not above 55% of the height of the window, and the one thing named as a neck", async () => {
    const { out, session } = await shown();
    const neck = neckOf(out);
    expect(neck.attrs["role"]).toBe("group");
    // 04 section 3: the shape comes before the share, and the strings are 26 to 46 pixels apart (CX-03; 64 pixels round them).
    expect(Number(neck.attrs["height"])).toBeLessThanOrEqual(0.55 * 820);
    expect(Number(neck.attrs["height"])).toBeGreaterThanOrEqual(26 * 6 + 64);
    expect(all(out, (t) => t.attrs["data-neck"] !== undefined)).toHaveLength(1);
    // The title of the lens is the neck's name; the key is Explore's own, and the tuning and capo are Settings.
    expect(neck.attrs["aria-label"]).toContain(session.explore.getState().title);
    expect(has(out, ["select", "input", "button"], /^(Tuning|Capo)/)).toBe(false);
    // No sheet to open for the key: the roots are a row (UX-09b).
    expect(has(out, ["button"], /^Key: /)).toBe(false);
    expect(radios(radiogroup(out, "Key"))).toHaveLength(12);
  });

  // a11y gate finding 4: a group of chips is one stop for Tab, the chosen one; the arrow keys move and choose (the browser test).
  it("makes each row of chips a radio group with one stop for Tab: the chosen chip", async () => {
    for (const [setup, labels] of [
      [(): void => undefined, ["Key"]],
      [(s: ScreenSession): void => must(s.explore.commands.setLens({ type: "chord", root: A, quality: "m7" })), ["Root", "Type"]],
    ] as const) {
      const { out } = await shown(setup);
      for (const label of labels) {
        const chips = radios(radiogroup(out, label));
        expect(chips.filter((r) => r.tabIndex === "0"), label).toHaveLength(1);
        expect(chips.filter((r) => r.tabIndex === "0")[0]?.checked, label).toBe(true);
        expect(chips.filter((r) => r.tabIndex === "-1"), label).toHaveLength(chips.length - 1);
        expect(all(radiogroup(out, label), (t) => t.attrs["aria-pressed"] !== undefined), label).toHaveLength(0);
      }
    }
  });

  // a11y gate finding 8: a list drawn without bullets keeps its role in Safari.
  it("names the key to the markers a list, item by item", async () => {
    const { out } = await shown();
    const key = all(out, (t) => t.attrs["aria-label"] === "What the markers mean")[0] as Tag;
    expect(key.attrs["role"]).toBe("list");
    expect(all(key, (t) => t.name === "li").every((li) => li.attrs["role"] === "listitem")).toBe(true);
  });

  // a11y gate finding 6: the parts of the toolbar are groups inside its one section, not sections of their own.
  it("puts the position, the voicings and the designer in groups inside the toolbar's section", async () => {
    for (const setup of [
      (): void => undefined,
      (s: ScreenSession): void => must(s.explore.commands.setLens({ type: "chord", root: A, quality: "m7" })),
    ]) {
      const { out } = await shown(setup);
      const toolbar = all(out, (t) => t.name === "section" && t.attrs["aria-labelledby"] === "explore-lens-title")[0] as Tag;
      expect(all(toolbar, (t) => t.name === "section"), "no section inside").toHaveLength(0);
      expect(all(toolbar, (t) => t.attrs["role"] === "group" && ["Position", "Voicings"].includes(t.attrs["aria-label"] ?? ""))).toHaveLength(1);
    }
  });

  it("makes the neck one grid, entered at one place", async () => {
    const { out } = await shown();
    const neck = neckOf(out);
    expect(all(neck, (t) => t.attrs["role"] === "grid")).toHaveLength(1);
    expect(all(neck, (t) => t.attrs["role"] === "gridcell" && t.attrs["tabindex"] === "0")).toHaveLength(1);
  });

  it("has the position stepper: the system, the position, previous and next", async () => {
    const { out } = await shown();
    // Five systems: a list at the width the screen has before it is measured, a row where they fit.
    const system = one(out, ["select"], "Positions");
    expect(all(system, (t) => t.name === "option").map(text)).toEqual(["CAGED", "Boxes", "Diagonal", "Blues boxes", "Whole neck"]);
    const line = text(out);
    expect(line).toContain("Box 1");
    expect(line).toContain("1 of 5");
    expect(has(out, ["button"], "Previous position")).toBe(true);
    expect(has(out, ["button"], "Next position")).toBe(true);
  });

  it("has the detail strip: the lens in words, formula, notes, mood and the chords it fits", async () => {
    const { out } = await shown();
    const headings = all(out, (t) => t.name === "h2").map(text);
    expect(headings).toContain("A minor pentatonic, box 1 (E shape)");
    const terms = all(out, (t) => t.name === "dt").map((t) => text(t).trim());
    const defs = all(out, (t) => t.name === "dd").map((t) => text(t).trim());
    const entry = (term: string): string => defs[terms.indexOf(term)] ?? "";
    expect(terms).toEqual(["Formula", "Notes", "Mood", "Chords it fits"]);
    // The formula is the row of switches for the degrees: see "Explore, hiding a degree".
    const formula = all(out, (t) => t.name === "dd")[0] as Tag;
    expect(all(formula, (t) => t.name === "button" && t.attrs["aria-pressed"] !== undefined).map((b) => text(b).trim())).toEqual(["1", "b3", "4", "5", "b7"]);
    expect(entry("Notes")).toBe("A C D E G");
    expect(entry("Mood")).toBe("raw");
    expect(entry("Chords it fits")).toBe("Am, Am7, A5, A7");
  });

  it("has the two actions, leaves the sound to Start, and has no key line under the neck apart from what is on it", async () => {
    const { out } = await shown();
    for (const name of ["Save this view", "Copy link"]) expect(has(out, ["button"], name), name).toBe(true);
    expect(has(out, ["button"], "Hear it")).toBe(false);
    const key = all(out, (t) => t.attrs["aria-label"] === "What the markers mean")[0];
    expect(key).toBeDefined();
    expect(all(key as Tag, (t) => t.name === "li").map((t) => text(t).trim())).toEqual(["Root", "Scale tone", "Rest of the scale"]);
  });

  it("names the parent scale of a mode", async () => {
    const { out } = await shown((s) => must(s.explore.commands.setLens({ type: "scale", scale: "dorian" })));
    const terms = all(out, (t) => t.name === "dt").map((t) => text(t).trim());
    expect(terms).toContain("Parent scale");
  });
});

describe("Explore, the chord lens", () => {
  const chord = (s: ScreenSession): void => must(s.explore.commands.setLens({ type: "chord", root: A, quality: "m7" }));

  it("has a root, a chord type, and the chord designer switch", async () => {
    const { out } = await shown(chord);
    expect(checked(one(group(out, "Show"), ["input"], "Chord"))).toBe(true);
    expect(radios(radiogroup(out, "Root")).filter((r) => r.checked).map((r) => r.name)).toEqual(["A"]);
    const type = radios(radiogroup(out, "Type"));
    expect(type.map((r) => r.name)).toEqual(["major", "minor", "7", "m7", "maj7", "sus4", "dim"]);
    expect(type.filter((r) => r.checked).map((r) => r.name)).toEqual(["m7"]);
    expect(checked(one(out, ["input"], /^Build a chord(on|off)$/))).toBe(false);
  });

  // DX-06: the toolbar is one row high, so the shape is on the neck and not in a diagram beside it.
  it("is a carousel of voicings, each \"n of N\", the shape on the neck", async () => {
    const { out, session } = await shown(chord);
    const n = session.explore.getState().voicings.length;
    expect(all(out, (t) => t.name === "svg" && t.attrs["data-chord"] !== undefined)).toHaveLength(0);
    expect(neckOf(out).attrs["aria-label"]).toContain(session.explore.getState().title);
    expect(has(out, ["button"], "Previous voicing")).toBe(true);
    expect(has(out, ["button"], "Next voicing")).toBe(true);
    expect(text(out)).toContain(`1 of ${n}`);
    // No position stepper for a chord.
    expect(has(out, ["button"], "Next position")).toBe(false);
  });

  it("shows Previous and Next as off where the list ends, as it does anywhere else", async () => {
    const out1 = await patched((x) => must(x.explore.commands.setLens({ type: "chord", quality: "m7" })), { voicingIndex: 0 });
    expect(button(out1, "Previous voicing").attrs["aria-disabled"]).toBe("true");
    expect(button(out1, "Next voicing").attrs["aria-disabled"]).toBeUndefined();
    const last = (await shown((x) => must(x.explore.commands.setLens({ type: "chord", quality: "m7" })))).session.explore.getState().voicings.length - 1;
    const out2 = await patched((x) => must(x.explore.commands.setLens({ type: "chord", quality: "m7" })), { voicingIndex: last });
    expect(button(out2, "Previous voicing").attrs["aria-disabled"]).toBeUndefined();
    expect(button(out2, "Next voicing").attrs["aria-disabled"]).toBe("true");
  });

  it("says so when there is no playable voicing, and offers no carousel", async () => {
    const out = await patched(chord, { voicings: [], voicingIndex: 0 });
    expect(text(out)).toMatch(/no playable shape/i);
    expect(has(out, ["button"], "Next voicing")).toBe(false);
    expect(all(out, (t) => t.attrs["data-chord"] !== undefined)).toHaveLength(0);
  });
});

describe("Explore, the chord designer", () => {
  const chord = (s: ScreenSession): void => must(s.explore.commands.setLens({ type: "chord", root: A, quality: "maj" }));
  const diagram = (): ChordDiagramVM => ({ name: "C", strings: 6, baseFret: 1, rows: 4, dots: [], barres: [], open: [], muted: [], index: 1, count: 1 });
  const design = (notes: number, name: string | null, alternatives: string[] = []) => ({
    active: true,
    notes: Array.from({ length: notes }, (_, i) => ({ string: i + 1, fret: 1 })),
    name,
    alternatives,
    diagram: name === null ? null : diagram(),
  });

  it("is a switch, off at first", async () => {
    const { out } = await shown(chord);
    expect(checked(one(out, ["input"], /^Build a chord(on|off)$/))).toBe(false);
  });

  it("asks for notes before there are any", async () => {
    const out = await patched(chord, { designer: design(0, null) });
    expect(checked(one(out, ["input"], /^Build a chord(on|off)$/))).toBe(true);
    expect(text(out)).toContain("Tap notes on the neck");
    expect(has(out, ["button"], "Clear notes")).toBe(false);
  });

  // DX-06: what was built is named in the toolbar; the notes are on the neck, which is the drawing of it.
  it("names what was built, with its other names, the notes on the neck", async () => {
    const out = await patched(chord, { designer: design(4, "Am7", ["C6"]) });
    expect(text(out)).toContain("Am7");
    expect(text(out)).toContain("Also C6");
    expect(all(out, (t) => t.name === "svg" && t.attrs["data-chord"] !== undefined)).toHaveLength(0);
    expect(has(out, ["button"], "Clear notes")).toBe(true);
    // The carousel gives way to the designer.
    expect(has(out, ["button"], "Next voicing")).toBe(false);
  });

  it("says so when the notes make no chord, and what to do", async () => {
    const out = await patched(chord, { designer: design(4, null) });
    expect(text(out)).toContain("No chord matches");
    expect(text(out)).toContain("Move a note or add one");
    expect(all(out, (t) => t.attrs["data-chord"] !== undefined)).toHaveLength(0);
  });

  it("marks the notes that were put down on the neck", async () => {
    const out = await patched(chord, { designer: design(3, "C") });
    expect(part(neckOf(out), "picked")).toHaveLength(3);
  });
});

describe("Explore, one status region", () => {
  const regions = (out: Tag): Tag[] => all(out, (t) => t.attrs["role"] === "status" && t.attrs["data-part"] !== "status");
  const chord = (s: ScreenSession): void => must(s.explore.commands.setLens({ type: "chord", root: A, quality: "maj" }));
  const design = (notes: number, name: string | null) => ({
    active: true,
    notes: Array.from({ length: notes }, (_, i) => ({ string: i + 1, fret: 1 })),
    name,
    alternatives: [],
    diagram: null,
  });

  it("is one polite region for the view on the neck, mounted all the time, with nothing else live", async () => {
    for (const setup of [() => undefined, chord, (s: ScreenSession) => must(s.explore.commands.setLens({ type: "intervals", degrees: ["1", "3", "5"] }))]) {
      const { out } = await shown(setup);
      expect(regions(out)).toHaveLength(1);
      expect(all(out, (t) => t.attrs["aria-live"] !== undefined && t.attrs["aria-live"] !== "polite")).toHaveLength(0);
      expect(all(out, (t) => t.attrs["role"] === "alert")).toHaveLength(0);
    }
  });

  it("says what the chord builder made, while its heading stays outside the region", async () => {
    for (const [notes, name, words] of [[0, null, "Tap notes on the neck"], [2, null, "Add another note"], [4, null, "No chord matches"], [3, "C", "C"]] as const) {
      const out = await patched(chord, { designer: design(notes, name) });
      const [region] = regions(out) as [Tag];
      expect(text(region), words).toContain(words);
      expect(all(region, (t) => /^h\d$/.test(t.name)), words).toHaveLength(0);
      const heading = all(out, (t) => t.attrs["class"]?.includes("explore-designer-name") === true)[0] as Tag;
      expect(text(heading), words).toBe(words);
    }
  });

  it("says in the region that no degree is shown, where it is seen as well", async () => {
    const out = await patched(() => undefined, { hiddenDegrees: ["1", "b3", "4", "5", "b7"] });
    const [region] = regions(out) as [Tag];
    expect(text(region).trim()).toBe("No degrees shown");
    expect(region.attrs["class"]).not.toContain("explore-quiet");
  });

  it("keeps the refusal of a command in the same region", async () => {
    const out = await patched(() => undefined, { message: "There are no arpeggio shapes for A13 yet." });
    expect(regions(out)).toHaveLength(1);
    expect(text(regions(out)[0] as Tag).trim()).toBe("There are no arpeggio shapes for A13 yet.");
  });
});

describe("Explore, arpeggio and triads", () => {
  it("steps an arpeggio through its shapes", async () => {
    const { out } = await shown((s) => must(s.explore.commands.setLens({ type: "arpeggio", root: A, quality: "m7" })));
    expect(text(out)).toContain("1 of 5");
    expect(has(out, ["button"], "Next position")).toBe(true);
    // CAGED is the only system, so it is not a choice.
    expect(all(out, (t) => t.name === "legend" && text(t) === "Positions")).toHaveLength(0);
  });

  it("gives triads a string set and the compare switch", async () => {
    const { out } = await shown((s) => must(s.explore.commands.setLens({ type: "triads", root: A, quality: "maj" })));
    // Four string sets: a row of choices (UX-01a rule 4).
    const set = controls(group(out, "String set"), ["input"]);
    expect(set.map((o) => o.name)).toEqual(["All strings", "strings 1 to 3", "strings 2 to 4", "strings 3 to 5", "strings 4 to 6"]);
    expect(set.find((o) => checked(o.tag))?.name).toBe("strings 1 to 3");
    expect(checked(one(out, ["input"], /^Compare inversions(on|off)$/))).toBe(true);
    const key = all(out, (t) => t.attrs["aria-label"] === "What the markers mean")[0] as Tag;
    expect(all(key, (t) => t.name === "li").map((t) => text(t).trim())).toEqual(["Root position", "First inversion", "Second inversion"]);
    expect(has(out, ["button"], "Next position")).toBe(false);
  });
});

describe("Explore, intervals", () => {
  const intervals = (s: ScreenSession): void => must(s.explore.commands.setIntervalFilter("b3, 5, root"));

  it("is twelve chips, the ones that are on pressed, and a typed filter", async () => {
    const { out } = await shown(intervals);
    const chips = all(group(out, "Intervals"), (t) => t.name === "button" && t.attrs["aria-pressed"] !== undefined);
    expect(chips.map((c) => text(c).trim())).toEqual(["1", "b2", "2", "b3", "3", "4", "b5", "5", "b6", "6", "b7", "7"]);
    expect(chips.filter((c) => c.attrs["aria-pressed"] === "true").map((c) => text(c).trim())).toEqual(["1", "b3", "5"]);
    const field = one(out, ["input"], "Type the intervals");
    // What was typed is kept as it was typed.
    expect(field.attrs["value"]).toBe("b3, 5, root");
  });

  it("says what is wrong with an entry it cannot read", async () => {
    const { out } = await shown((s) => {
      intervals(s);
      s.explore.commands.setIntervalFilter("b3, h9");
    });
    const field = one(out, ["input"], "Type the intervals");
    expect(field.attrs["aria-invalid"]).toBe("true");
    expect(text(out)).toContain('"h9" is not an interval. Write them like b3, 5, root.');
  });

  it("has Hear it, for an interval set has no drill, and says so where the tab would be", async () => {
    const { out } = await shown(intervals);
    expect(text(out)).toContain("A set of intervals has no drill");
    for (const name of ["Hear it", "Save this view", "Copy link"]) expect(has(out, ["button"], name), name).toBe(true);
  });

  it("holds all twelve notes: every chip pressed, every cell of the whole neck marked", async () => {
    const { out, session } = await shown((s) => must(s.explore.commands.setIntervalFilter("1 b2 2 b3 3 4 b5 5 b6 6 b7 7")));
    const chips = all(group(out, "Intervals"), (t) => t.name === "button" && t.attrs["aria-pressed"] !== undefined);
    expect(chips.every((c) => c.attrs["aria-pressed"] === "true")).toBe(true);
    expect(session.explore.getState().markers.length).toBeGreaterThan(100);
    expect(all(neckOf(out), (t) => t.attrs["data-marker"] !== undefined)).toHaveLength(session.explore.getState().markers.length);
  });
});

describe("Explore, hiding a degree", () => {
  const toggles = (out: Tag): Tag[] => all(all(out, (t) => t.name === "dd")[0] as Tag, (t) => t.name === "button" && t.attrs["aria-pressed"] !== undefined);
  const pressed = (out: Tag): string[] => toggles(out).filter((b) => b.attrs["aria-pressed"] === "true").map((b) => text(b).trim());

  it("makes each degree of the formula a switch, all on at first, and a way back that waits until one is off", async () => {
    const { out } = await shown();
    expect(pressed(out)).toEqual(["1", "b3", "4", "5", "b7"]);
    const all0 = button(out, "Show every degree");
    expect(all0.attrs["aria-disabled"]).toBe("true");
  });

  it("says which degrees are off, and offers to show them all again", async () => {
    const { out } = await shown((s) => must(s.explore.commands.toggleDegree("b3")));
    expect(pressed(out)).toEqual(["1", "4", "5", "b7"]);
    expect(toggles(out).find((b) => text(b).trim() === "b3")?.attrs["aria-pressed"]).toBe("false");
    expect(button(out, "Show every degree").attrs["aria-disabled"]).toBeUndefined();
  });

  it("names a switch by the degree and the note it is, so that it reads as more than a number", async () => {
    const { out } = await shown();
    const names = toggles(out).map((b) => nameOf(out, b));
    expect(names).toEqual(["1, A", "b3, C", "4, D", "5, E", "b7, G"]);
  });

  it("is a row of twelve for an interval set, which are the chips it already has", async () => {
    const { out } = await shown((s) => must(s.explore.commands.setIntervalFilter("b3, 5, root")));
    expect(all(group(out, "Intervals"), (t) => t.name === "button" && t.attrs["aria-pressed"] !== undefined)).toHaveLength(12);
  });
});

describe("Explore, saying a thing once", () => {
  it("shows the reason for a wrong interval filter once, in the field", async () => {
    const { out } = await shown((s) => {
      must(s.explore.commands.setIntervalFilter("b3, 5"));
      s.explore.commands.setIntervalFilter("b3, h9");
    });
    const said = text(out).split("is not an interval").length - 1;
    expect(said).toBe(1);
    expect(one(out, ["input"], "Type the intervals").attrs["aria-invalid"]).toBe("true");
  });

  it("leaves what is saved or copied to the toast of the shell: the screen has no line for it", async () => {
    const { out } = await shown((s) => must(s.explore.commands.saveLens()));
    expect(status(out)).toBe("");
  });
});

describe("Explore, overlay", () => {
  const over = (s: ScreenSession): void => must(s.explore.commands.setOverlay({ type: "chord", root: A, quality: "m7" }));

  it("offers to lay a lens over the first, one at most", async () => {
    const { out } = await shown();
    expect(has(out, ["button"], "Add overlay")).toBe(true);
    expect(has(out, ["button"], "Remove overlay")).toBe(false);
  });

  it("says what is laid over, with a way to take it away, and prints the key of the three inks", async () => {
    const { out, session } = await shown(over);
    expect(text(out)).toContain("Am7 chord");
    expect(has(out, ["button"], "Remove overlay")).toBe(true);
    expect(has(out, ["button"], "Change overlay")).toBe(true);
    // Am7 is inside the pentatonic: only the lens and where they meet have notes in this box, so only those are in the key.
    const key = all(out, (t) => t.attrs["aria-label"] === "What the markers mean")[0] as Tag;
    expect(all(key, (t) => t.name === "li").map((t) => text(t).trim())).toEqual([session.explore.getState().detail.title, "Both", "Rest of the scale"]);
  });

  it("prints the key of all three inks when each has notes", async () => {
    const { out, session } = await shown((s) => {
      must(s.explore.commands.setPositionSystem("whole"));
      must(s.explore.commands.setOverlay({ type: "chord", root: A, quality: "maj" }));
    });
    const state = session.explore.getState();
    const key = all(out, (t) => t.attrs["aria-label"] === "What the markers mean")[0] as Tag;
    expect(all(key, (t) => t.name === "li").map((t) => text(t).trim())).toEqual([state.detail.title, state.overlay?.title, "Both"]);
  });

  it("draws every note in the ink of its lens, green where the two meet", async () => {
    const { out, session } = await shown(over);
    const { membership } = session.explore.getState();
    const drawn = all(neckOf(out), (t) => t.attrs["data-marker"] !== undefined);
    const inks = new Set(drawn.map((g) => (part(g, "disc")[0] as Tag).attrs["fill"]?.toLowerCase()));
    expect(Object.values(membership)).toContain("both");
    expect(inks.size).toBeGreaterThanOrEqual(2);
    expect(inks.has("#228d00")).toBe(true);
  });
});

describe("Explore, the position outline and moving along the neck", () => {
  it("draws the outline of the position behind the markers, and none for the whole neck", async () => {
    const { out, session } = await shown();
    expect(all(neckOf(out), (t) => t.attrs["data-part"] === "position-outline").length).toBe(session.explore.getState().position.current?.outline.length);
    const whole = await shown((s) => must(s.explore.commands.setPositionSystem("whole")));
    expect(all(neckOf(whole.out), (t) => t.attrs["data-part"] === "position-outline")).toHaveLength(0);
  });

  // DX-06: under about 1400 px the neck shows 12 frets, and a pager of its two halves replaces Lower and Higher frets.
  it("gives the grid a surface to drag, and the pager of the two halves for those who do not drag", async () => {
    const { out } = await shown();
    expect(all(neckOf(out), (t) => t.attrs["data-part"] === "pan")).toHaveLength(1);
    expect(has(out, ["button"], /^(Lower|Higher) frets$/)).toBe(false);
    const pages = controls(group(out, "Frets"), ["input"]);
    expect(pages.map((p) => p.name)).toEqual(["0 to 12", "12 to 24"]);
    expect(pages.filter((p) => checked(p.tag)).map((p) => p.name)).toEqual(["0 to 12"]);
  });

  it("marks the half in view on the pager", async () => {
    const out = await patched(() => undefined, {});
    const high = await shown((s) => {
      s.explore.commands.setRoom(12);
      s.explore.commands.dragViewport(12);
    });
    expect(controls(group(out, "Frets"), ["input"]).filter((p) => checked(p.tag)).map((p) => p.name)).toEqual(["0 to 12"]);
    expect(controls(group(high.out, "Frets"), ["input"]).filter((p) => checked(p.tag)).map((p) => p.name)).toEqual(["12 to 24"]);
  });
});

describe("Explore, states", () => {
  it("says so for a lens that has no positions, and offers the whole neck", async () => {
    const { session } = await sessionRig();
    const s = session.explore.getState();
    const out = await patched(() => undefined, { position: { ...s.position, current: null, index: 0, count: 0 }, markers: [], membership: {} });
    expect(text(out)).toContain("No positions to show");
    expect(has(out, ["button"], "Show the whole neck")).toBe(true);
    expect(has(out, ["button"], "Next position")).toBe(false);
    // The neck is still there to look at and to play.
    expect(neckOf(out)).toBeDefined();
  });

  it("shows the whole neck, with no stepper", async () => {
    const { out } = await shown((s) => must(s.explore.commands.setPositionSystem("whole")));
    expect(text(out)).toContain("Whole neck");
    expect(has(out, ["button"], "Next position")).toBe(false);
    expect(neckOf(out).attrs["aria-label"]).toContain("open strings and frets 1 to 24");
  });

  it("says in plain words why the last action was refused", async () => {
    const out = await patched(() => undefined, { message: "There are no arpeggio shapes for A13 yet." });
    expect(status(out)).toBe("There are no arpeggio shapes for A13 yet.");
  });
});

describe("Explore, words and names", () => {
  const states: [string, (s: ScreenSession) => void][] = [
    ["scale", () => undefined],
    ["chord", (s) => must(s.explore.commands.setLens({ type: "chord", quality: "maj7" }))],
    ["arpeggio", (s) => must(s.explore.commands.setLens({ type: "arpeggio", quality: "m7" }))],
    ["triads", (s) => must(s.explore.commands.setLens({ type: "triads", quality: "m" }))],
    ["intervals", (s) => must(s.explore.commands.setIntervalFilter("b3, 5"))],
    ["overlay", (s) => must(s.explore.commands.setOverlay({ type: "scale", scale: "dorian" }))],
  ];

  it("names every control, and has no dash that reads as a machine's", async () => {
    for (const [name, setup] of states) {
      const { out } = await shown(setup);
      for (const c of controls(out, ["button", "input", "select"])) expect(c.name, `${name}: ${c.tag.name} ${JSON.stringify(c.tag.attrs)}`).not.toBe("");
      expect(text(out), name).not.toContain("\u2014");
      expect(JSON.stringify(out), name).not.toContain("\u2014");
    }
  });

  it("has one top heading, Practice, and one lens title under it", async () => {
    const { out } = await shown();
    expect(all(out, (t) => t.name === "h1").map(text)).toEqual(["Practice"]);
    expect(all(out, (t) => t.name === "h2")).toHaveLength(1);
  });

  it("gives each label of a text field its own name", async () => {
    const { out } = await shown((s) => must(s.explore.commands.setIntervalFilter("b3, 5")));
    for (const b of buttons(out)) expect(nameOf(out, b.tag)).toBe(b.name);
  });
});
