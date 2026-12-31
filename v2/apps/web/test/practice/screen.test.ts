import { createElement, type ComponentType, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AccentGrid } from "../../src/screens/practice/AccentGrid";
import { ClickSettings } from "../../src/screens/practice/ClickSettings";
import { DrillTab } from "../../src/screens/practice/ExerciseNeck";
import { ScaleHow, StrumHow } from "../../src/screens/practice/HowToPlay";
import { StrumList } from "../../src/screens/practice/StrumField";
import { DrillPicker } from "../../src/screens/practice/Picker";
import { PracticeScreen } from "../../src/screens/practice/PracticeScreen";
import { Progress } from "../../src/screens/practice/Progress";
import { Stage } from "../../src/screens/practice/Stage";
import { Extras, Transport } from "../../src/screens/practice/Transport";
import { progressSeen, SessionProvider, type PracticeState, type ScreenSession } from "../../src/session";
import { all, parse, part, type Tag } from "../neck/support/markup";
import { fakeSession } from "../session/fake";
import { must, sessionRig } from "../session/rig";
import { TODAY } from "./support/days";

const draw = <P extends object = object>(session: ScreenSession, node: ComponentType<P>, props?: P): Tag =>
  parse(renderToStaticMarkup(createElement(SessionProvider, { session }, createElement(node, props))));
/** The tab of the drill, as wide as a desk has it. */
const ScaleTab = (): ReactElement => createElement(DrillTab, { across: 1200, trimmed: false });
const words = (tag: Tag): string => tag.text + tag.children.map(words).join("");
const byName = (tag: Tag, name: string): Tag[] => all(tag, (t) => t.name === name);
const buttons = (tag: Tag): string[] => byName(tag, "button").map((b) => b.attrs["aria-label"] ?? words(b));
const labelled = (tag: Tag, label: string): Tag | undefined => all(tag, (t) => t.attrs["aria-label"] === label)[0];

/** A new session, with `patch` laid over the state of Practice. */
async function shown(patch: (state: PracticeState) => Partial<PracticeState> = () => ({})): Promise<ScreenSession> {
  const rig = await sessionRig();
  return (await fakeSession({ from: rig.session, state: { practice: patch(rig.session.practice.getState()) } })).session;
}

/** A session with a drill of `kind` on its page. */
async function drilling(kind: "scale" | "strumming" | "keys" | "click"): Promise<ScreenSession> {
  const rig = await sessionRig();
  must(rig.session.practice.commands.changeDrill(kind));
  return rig.session;
}

const byId = (tag: Tag, id: string | undefined): Tag | undefined => all(tag, (t) => t.attrs.id === id)[0];
/** What a control's aria-describedby points at, in words. */
const described = (root: Tag, control: Tag | undefined): string =>
  (control?.attrs["aria-describedby"] ?? "")
    .split(" ")
    .map((id) => words(byId(root, id) ?? { name: "", attrs: {}, children: [], text: "" }))
    .join(" ")
    .trim();

describe("the transport, for a reader (a11y gate findings 4, 7, 10)", () => {
  it("names the step buttons with the words they show first, and puts the hold hint in a description", async () => {
    const out = draw(await drilling("scale"), Transport);
    const faster = byName(out, "button").find((b) => words(b) === "+5");
    const slower = byName(out, "button").find((b) => words(b) === "\u22125");
    expect(faster?.attrs["aria-label"]).toBe("+5 bpm faster");
    expect(slower?.attrs["aria-label"]).toBe("\u22125 bpm slower");
    expect(described(out, faster)).toContain("Hold for steps of 1 bpm");
    expect(described(out, slower)).toContain("Hold for steps of 1 bpm");
  });

  it("gives the typed tempo its range in a description", async () => {
    const out = draw(await drilling("scale"), Transport);
    expect(described(out, part(out, "tempo")[0])).toContain("20 to 400");
  });

  it("says why Start and Open in Play are held back when the drill cannot be made", async () => {
    const stuck = await shown((s) => ({ drill: { ...s.drill, problem: "This view has no notes to practice. Choose another position or scale." } }));
    const out = draw(stuck, Transport);
    const start = byName(out, "button").find((b) => b.attrs["aria-label"]?.startsWith("Start"));
    const more = draw(stuck, Extras);
    const open = byName(more, "button").find((b) => words(b) === "See it as a song");
    expect(described(out, start)).toMatch(/cannot be made/i);
    expect(described(more, open)).toMatch(/cannot be made/i);
  });

  it("has no reason to give, and so no description, when everything applies", async () => {
    const out = draw(await drilling("scale"), Transport);
    const start = byName(out, "button").find((b) => b.attrs["aria-label"]?.startsWith("Start"));
    const open = byName(draw(await drilling("scale"), Extras), "button").find((b) => words(b) === "See it as a song");
    expect(start?.attrs["aria-describedby"]).toBeUndefined();
    expect(open?.attrs["aria-describedby"]).toBeUndefined();
  });
});

describe("the transport", () => {
  it("is Start, minus 5, the tempo, plus 5 and Tap, and Start says what it starts", async () => {
    const out = draw(await drilling("scale"), Transport);
    expect(buttons(out)).toEqual(expect.arrayContaining(["Start A minor pentatonic, box 1", "\u22125 bpm slower", "+5 bpm faster", "Tap"]));
    expect(buttons(draw(await drilling("scale"), Extras))).toContain("See it as a song");
    expect((part(out, "tempo")[0] as Tag).attrs.value).toBe("80");
    const start = byName(out, "button").find((b) => b.attrs["aria-label"]?.startsWith("Start"));
    expect(words(start as Tag)).toBe("Start");
    expect(start?.attrs["data-control"]).toBe("go");
  });

  it("names the drill in the spoken name of Start, whatever the kind", async () => {
    const names: Record<string, string> = { scale: "Start A minor pentatonic, box 1", strumming: "Start Three-chord rock (I, IV, V) in A major", click: "Start Just a click" };
    for (const [kind, name] of Object.entries(names)) {
      const out = draw(await drilling(kind as "scale"), Transport);
      expect(buttons(out), kind).toContain(name);
    }
    expect(buttons(draw(await drilling("keys"), Transport)).find((b) => b.startsWith("Start "))).toMatch(/^Start .*from C$/);
  });

  it("is the same controls for every drill, but for the click, which has no click or count-in of its own to turn off", async () => {
    const same = async (kind: "scale" | "strumming" | "keys" | "click"): Promise<string[]> => {
      const out = draw(await drilling(kind), Transport);
      return [...byName(out, "button").map(words).filter((b) => b !== "Start"), ...byName(out, "label").map(words)];
    };
    const scale = await same("scale");
    expect(scale.join(" ")).toMatch(/Count-in.*Click/);
    expect(await same("strumming")).toEqual(["Back to start", ...scale]);
    expect(await same("keys")).toEqual(scale);
    expect((await same("click")).join(" ")).not.toMatch(/Count-in|Click/);
    expect(buttons(draw(await drilling("click"), Extras))).not.toContain("See it as a song");
  });

  it("says Stop while anything sounds, and Pause for a progression, which keeps its place", async () => {
    for (const playing of ["scale", "strumming", "keys", "click"] as const) {
      const session = await shown((s) => ({ playing, drill: { ...s.drill, kind: playing } }));
      const out = draw(session, Transport);
      expect(buttons(out).filter((b) => /^(Start|Stop|Pause)/.test(b)), playing).toEqual([expect.stringMatching(playing === "strumming" ? /^Pause / : /^Stop /)]);
    }
  });

  it("holds Start back, with the focus still possible, when there is nothing to start", async () => {
    const stuck = await shown((s) => ({ drill: { ...s.drill, problem: "This view has no notes to practice. Choose another position or scale." } }));
    const start = byName(draw(stuck, Transport), "button").find((b) => b.attrs["aria-label"]?.startsWith("Start"));
    expect(start?.attrs["aria-disabled"]).toBe("true");
    expect(start?.attrs.disabled).toBeUndefined();
  });

  it("has the speed trainer in More, counted in laps, and on the Metronome's own page, counted in bars", async () => {
    const rig = await sessionRig();
    expect(words(part(draw(rig.session, Extras), "speed-up")[0] as Tag)).toContain("off");
    rig.session.practice.commands.setTrainer({ step: 4, everyBars: 6, target: 120 });
    const on = words(part(draw(rig.session, Extras), "speed-up")[0] as Tag);
    for (const word of ["4 bpm", "2 laps", "120 bpm"]) expect(on).toContain(word);
    const click = await drilling("click");
    expect(part(draw(click, Extras), "speed-up")).toHaveLength(0);
    click.practice.commands.setTrainer({ step: 5, everyBars: 4, target: 120 });
    expect(words(part(draw(click, ClickSettings), "speed-up")[0] as Tag)).toContain("4 bars");
  });

  it("types the tempo where it stands: a box with the number, and a name", async () => {
    const out = draw(await shown(), Transport);
    const box = part(out, "tempo")[0] as Tag;
    expect(box.name).toBe("input");
    expect(box.attrs["aria-label"]).toBe("Tempo in beats per minute");
    expect(box.attrs["data-control"]).toBe("field");
  });

  it("has no slider and no notice of its own about sound that is locked: the shell says it", async () => {
    const session = await shown((s) => ({ playing: "click", metronome: { ...s.metronome, running: true } }));
    const out = draw(session, Transport);
    expect(byName(out, "input").map((i) => i.attrs.type)).not.toContain("range");
    expect(words(out)).not.toContain("No sound yet");
    expect(all(out, (t) => t.attrs.role === "status")).toHaveLength(0);
  });
});

describe("the click", () => {
  it("has one button for every click of the bar, each named by its beat and its loudness", async () => {
    const rig = await sessionRig();
    const out = draw(rig.session, AccentGrid);
    const grid = part(out, "accent-grid")[0] as Tag;
    expect(byName(grid, "button").map((b) => b.attrs["aria-label"])).toEqual(["Beat 1: loud", "Beat 2: normal", "Beat 3: normal", "Beat 4: normal"]);
    rig.session.practice.commands.setBeats(3);
    rig.session.practice.commands.setSubdivision(2);
    rig.session.practice.commands.cycleAccent(1);
    const again = draw(rig.session, AccentGrid);
    expect(byName(part(again, "accent-grid")[0] as Tag, "button").map((b) => b.attrs["aria-label"])).toEqual([
      "Beat 1: loud",
      "Beat 1, second click: silent",
      "Beat 2: normal",
      "Beat 2, second click: soft",
      "Beat 3: normal",
      "Beat 3, second click: soft",
    ]);
  });

  it("is one place to arrive by keyboard, a group that says that pressing a click changes its loudness", async () => {
    const out = draw((await sessionRig()).session, AccentGrid);
    const grid = part(out, "accent-grid")[0] as Tag;
    expect(grid.attrs.role).toBe("group");
    expect(grid.attrs["aria-label"]).toBe("Loudness of each click");
    const hint = all(out, (t) => t.attrs.id === grid.attrs["aria-describedby"])[0] as Tag;
    expect(words(hint)).toBe("Press a click to make it louder or softer: loud, normal, soft, silent.");
    expect(byName(grid, "button").map((b) => b.attrs.tabindex)).toEqual(["0", "-1", "-1", "-1"]);
  });

  it("gives each click's level to its button, for the drawing and for anyone reading the markup", async () => {
    const rig = await sessionRig();
    for (let i = 0; i < 3; i++) rig.session.practice.commands.cycleAccent(0);
    rig.session.practice.commands.cycleAccent(2);
    const grid = part(draw(rig.session, AccentGrid), "accent-grid")[0] as Tag;
    expect(byName(grid, "button").map((b) => b.attrs["data-level"])).toEqual(["silent", "normal", "soft", "normal"]);
  });

  it("offers every subdivision, the beats in a bar, and swing only with eighths", async () => {
    const rig = await sessionRig();
    const out = draw(rig.session, ClickSettings);
    const division = byName(out, "fieldset").find((f) => words(f).includes("Divide each beat into")) as Tag;
    expect(byName(division, "input")).toHaveLength(7);
    expect(labelled(out, "Swing in %, typed")).toBeUndefined();
    rig.session.practice.commands.setSubdivision(2);
    expect(labelled(draw(rig.session, ClickSettings), "Swing in %, typed")).toBeDefined();
  });

  it("has the speed trainer, silent bars and Stop after in sight, off until asked for", async () => {
    const rig = await sessionRig();
    const out = draw(rig.session, ClickSettings);
    const checks = byName(out, "label").filter((l) => byName(l, "input").some((i) => i.attrs.type === "checkbox"));
    expect(checks.map((c) => words(c).trim())).toEqual(["Drums only - no clickoff", "Speed upoff", "Go silent for some barsoff"]);
    expect(words(out)).toContain("Stop after");
    rig.session.practice.commands.setSilentBars({ play: 3, mute: 1 });
    const text = words(draw(rig.session, ClickSettings));
    for (const word of ["Play", "Silent"]) expect(text).toContain(word);
  });

  it("reads out the bar and the time as they stand, on its stage", async () => {
    const out = draw(await drilling("click"), Stage);
    expect(words(part(out, "readout")[0] as Tag)).toContain("0:00");
  });
});

describe("a scale drill", () => {
  it("names what is on the neck as the title, has one neck with the drill's tab under it, and can open or save it", async () => {
    const screen = draw((await sessionRig()).session, PracticeScreen);
    expect(byName(screen, "h1").map(words)).toEqual(["Scales"]);
    expect(byName(screen, "h2").map(words)).toEqual(["A minor pentatonic, box 1 (E shape)"]);
    expect(all(screen, (t) => t.attrs["data-neck"] !== undefined)).toHaveLength(1);
    expect(all(screen, (t) => t.attrs["data-form"] === "full")).toHaveLength(1);
    expect(buttons(screen)).toContain("Save");
    expect(buttons(draw((await sessionRig()).session, Extras))).toEqual(["See it as a song"]);
  });

  it("has a control for the pattern, the rhythm, the direction, the accents and the picking", async () => {
    const out = draw((await sessionRig()).session, ScaleHow);
    const text = words(out);
    for (const word of ["Note order", "Rhythm", "Direction", "Accents", "Picking", "Hammer-ons and pull-offs"]) expect(text).toContain(word);
    expect(byName(out, "select").map((s) => byName(s, "option").length)).toEqual([12, 6]);
    expect(byName(out, "input").map((i) => i.attrs.type)).toEqual(expect.arrayContaining(["radio", "checkbox"]));
    expect(labelled(out, "How to play it")).toBeDefined();
  });

  it("says why a drill cannot start, offers the nearest one, and does not pretend to draw it", async () => {
    const message = "This pattern does not fit this view. Try another pattern, or a view with more notes.";
    const session = await shown((s) => ({ drill: { ...s.drill, problem: message }, exercise: { ...s.exercise, choice: { ...s.exercise.choice, pattern: "thirds" }, summary: null, preview: null, error: message } }));
    const stage = draw(session, ScaleTab);
    expect(words(part(stage, "exercise-error")[0] as Tag)).toContain(message);
    expect(buttons(stage)).toContain("Use straight notes");
    expect(all(stage, (t) => t.attrs["data-form"] !== undefined)).toHaveLength(0);
    // See it as a song keeps the focus, and says so beside it.
    expect(words(draw(session, Extras))).toContain("This drill cannot be made yet. See the note on the page.");
  });

  it("offers no nearer exercise when the plain one is the one that fails", async () => {
    const session = await shown((s) => ({ drill: { ...s.drill, problem: "This view has no notes to practice. Choose another position or scale." } }));
    expect(buttons(draw(session, ScaleTab))).not.toContain("Use straight notes");
  });
});

describe("a drill through the keys", () => {
  it("names the key that sounds, large, and the next one, faint", async () => {
    const out = draw(await drilling("keys"), Stage);
    const name = part(out, "key-name")[0] as Tag;
    expect(words(all(name, (t) => t.attrs.class === "practice-keyname-now")[0] as Tag)).toBe("C");
    expect(words(part(out, "next-key")[0] as Tag)).toContain("F");
    expect(all(out, (t) => t.attrs["data-neck"] !== undefined)).toHaveLength(1);
  });

  it("can be saved to the library from the page", async () => {
    expect(buttons(draw(await drilling("keys"), PracticeScreen))).toContain("Save");
    expect(buttons(draw(await drilling("click"), PracticeScreen))).not.toContain("Save");
  });
});

describe("strumming", () => {
  it("lists the patterns, easiest first, with the chosen one marked", async () => {
    const rig = await sessionRig();
    must(rig.session.practice.commands.changeDrill("strumming"));
    const out = draw(rig.session, StrumList);
    const radios = byName(part(out, "patterns")[0] as Tag, "input");
    expect(radios).toHaveLength(rig.session.practice.getState().strumming.patterns.length);
    expect(radios.filter((r) => r.attrs.checked !== undefined)).toHaveLength(1);
    const { patterns, patternId } = rig.session.practice.getState().strumming;
    expect(patterns.map((p) => p.level)).toEqual(patterns.map((p) => p.level).sort((a, b) => a - b));
    expect(radios.findIndex((r) => r.attrs.checked !== undefined)).toBe(patterns.findIndex((p) => p.id === patternId));
  });

  it("ticks 'I can play this' for a pattern that is done, and says so in the list", async () => {
    const rig = await sessionRig();
    must(rig.session.practice.commands.changeDrill("strumming"));
    const { patternId } = rig.session.practice.getState().strumming;
    const done = (out: Tag): Tag | undefined => byName(out, "label").find((l) => words(l).includes("I can play this"))?.children.find((c) => c.name === "input");
    expect(done(draw(rig.session, StrumHow))?.attrs.checked).toBeUndefined();
    rig.session.practice.commands.toggleDone(patternId);
    const after = draw(rig.session, StrumHow);
    expect(done(after)?.attrs.checked).toBeDefined();
    expect(words(part(draw(rig.session, StrumList), "patterns")[0] as Tag)).toContain("can play this");
  });

  it("says when a pattern cannot be read, keeps the list to choose another from, and has nothing to play", async () => {
    const session = await shown((s) => ({
      drill: { ...s.drill, kind: "strumming", problem: "This pattern could not be read. Choose another from the list." },
      strumming: { ...s.strumming, grid: { ...s.strumming.grid, slots: [] } },
    }));
    const stage = draw(session, Stage);
    expect(words(part(stage, "pattern-error")[0] as Tag)).toContain("This pattern could not be read");
    expect(all(stage, (t) => t.attrs["data-strum"] !== undefined)).toHaveLength(0);
    expect(byName(part(draw(session, StrumList), "patterns")[0] as Tag, "input").length).toBeGreaterThan(1);
  });
});

/** A session strumming a progression in a key, and the beat it shows. */
async function progressionShown(preset: string, tonic: "A" | "E" | "G" = "G", mode: "ionian" | "aeolian" = "ionian", beat: { strumChord?: number; strumSlot?: number } = {}): Promise<ScreenSession> {
  const rig = await sessionRig();
  must(rig.session.practice.commands.changeDrill("strumming"));
  rig.session.practice.commands.setStrumKey({ letter: tonic, accidental: 0 }, mode);
  must(rig.session.practice.commands.setStrumProgression(preset));
  const at = rig.session.practice.beat.get();
  const live = { ...at, strumChord: beat.strumChord ?? null, strumSlot: beat.strumSlot ?? null };
  return { ...rig.session, practice: { ...rig.session.practice, beat: { get: () => live, subscribe: () => () => undefined } } };
}

const chordBoxes = (out: Tag): Tag[] => byName(labelled(out, "Chords of the progression") as Tag, "li");
/** What a box says: its name, its numeral, its place, and how many of its bars have begun. */
const told = (box: Tag): string => {
  const bars = part(box, "bars")[0]?.children.filter((c): c is Tag => typeof c !== "string") ?? [];
  return [...["name", "numeral", "at"].flatMap((p) => part(box, p).map(words)), `${String(bars.filter((x) => x.attrs["data-done"] !== undefined).length)}/${String(bars.length)}`].join(" ");
};

describe("strumming a progression", () => {
  it("has the key, the chords of the key and the common progressions over the boxes, and none of them in the rail", async () => {
    const session = await progressionShown("three-chord");
    const rail = draw(session, DrillPicker, { kind: "strumming" });
    expect(byName(rail, "select")).toHaveLength(0);
    const out = draw(session, Stage);
    const keys = all(labelled(out, "Key") as Tag, (t) => t.attrs.role === "radio");
    expect(keys.map((k) => k.text)).toEqual(["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]);
    expect(keys.filter((k) => k.attrs["aria-checked"] === "true").map((k) => k.text)).toEqual(["G"]);
    expect(buttons(part(out, "palette")[0] as Tag)).toEqual(["Add G, I", "Add Am, ii", "Add Bm, iii", "Add C, IV", "Add D, V", "Add Em, vi", "Add F#dim, vii°"]);
    expect(words(part(out, "drill-name")[0] as Tag)).toBe("Three-chord rock");
    expect(words(part(out, "steps")[0] as Tag).replaceAll(" ", "")).toBe("I-IV-V");
  });

  it("has a button for each common progression with its steps as the key has them, the one on the page chosen, and a menu with the others", async () => {
    const common = (out: Tag): string[] => all(labelled(out, "Progression") as Tag, (t) => t.attrs.role === "radio").map((t) => `${byName(t, "span").map(words).filter((w) => w.trim() !== "").join(" ")}${t.attrs["aria-checked"] === "true" ? ", chosen" : ""}`);
    const others = (out: Tag): string[] => byName(labelled(out, "More progressions") as Tag, "option").map(words);
    const major = draw(await progressionShown("three-chord"), Stage);
    expect(common(major)).toEqual(["I IV V Three-chord rock, chosen", "I V vi IV Four-chord pop", "I vi IV V Fifties ballad", "I7 IV7 V7 Twelve-bar blues"]);
    expect(others(major)[0]).toBe("More progressions");
    expect(others(major)).toContain("Minor circle (i, iv, bVII, bIII)");
    // One from the menu stands in it by name, and no button is chosen.
    const minor = draw(await progressionShown("minor-circle", "A", "aeolian"), Stage);
    expect(common(minor)).toEqual(["i iv v Three-chord rock", "i bVI bIII bVII Minor rock loop", "i bVII bVI V Andalusian cadence", "i7 iv7 v7 Twelve-bar blues"]);
    expect(others(minor)).not.toContain("More progressions");
  });

  it("draws a box for each chord, a run of one chord being one box with a mark for every bar", async () => {
    const out = draw(await progressionShown("twelve-bar-blues", "A"), Stage);
    expect(chordBoxes(out).map(told)).toEqual(["A7 I7 0/4", "D7 IV7 0/2", "A7 I7 0/2", "E7 V7 0/1", "D7 IV7 0/1", "A7 I7 0/1", "E7 V7 0/1"]);
    expect(all(out, (t) => t.attrs["data-chord"] !== undefined)).toHaveLength(7);
    expect(chordBoxes(out).map((c) => c.attrs["aria-current"])).toEqual(Array.from({ length: 7 }, () => undefined));
  });

  it("while it plays marks the box of now and the next one, and fills the bars as they begin", async () => {
    const at = async (strumChord: number): Promise<string[]> => {
      const session = await progressionShown("twelve-bar-blues", "A", "ionian", { strumChord, strumSlot: 2 });
      const { session: playing } = await fakeSession({ from: session, state: { practice: { playing: "strumming" } } });
      return chordBoxes(draw(playing, Stage)).map(told).filter((t) => /Now|Next/.test(t));
    };
    expect(await at(0)).toEqual(["A7 I7 Now 1/4", "D7 IV7 Next 0/2"]);
    expect(await at(3)).toEqual(["A7 I7 Now 4/4", "D7 IV7 Next 0/2"]);
    // After the last comes the first.
    expect(await at(11)).toEqual(["A7 I7 Next 0/4", "E7 V7 Now 1/1"]);
  });

  it("says where to begin when there is nothing yet, and nothing of an error", async () => {
    const rig = await sessionRig();
    rig.session.practice.commands.openOwnProgression();
    const out = draw(rig.session, PracticeScreen);
    expect(words(part(out, "first-box")[0] as Tag)).toContain("Press a chord above to start");
    expect(part(out, "pattern-error")).toHaveLength(0);
    expect(part(out, "progression-error")).toHaveLength(0);
    expect(buttons(out)).not.toContain("Clear");
    const start = byName(out, "button").find((x) => x.attrs["aria-label"]?.startsWith("Start"));
    expect(start?.attrs["aria-disabled"]).toBe("true");
    expect(described(out, start)).toContain("Add a chord first.");
  });

  it("keeps the pattern as the grid, the tick for it, and offers to save it", async () => {
    const session = await progressionShown("three-chord");
    expect(all(draw(session, Stage), (t) => t.attrs["data-strum"] !== undefined)).toHaveLength(1);
    const how = draw(session, StrumHow, { spoken: true });
    // The field shows the pattern itself, and opens the others.
    expect(byName(part(how, "strum-field")[0] as Tag, "button")[0]?.attrs["aria-label"]).toMatch(/^Strum: ./);
    expect(part(how, "strum-arrows")).toHaveLength(1);
    expect(buttons(draw(session, PracticeScreen))).toContain("Save");
    expect(byName(how, "label").some((l) => words(l).includes("I can play this"))).toBe(true);
    expect(byName(how, "label").some((l) => words(l).includes("Say each chord"))).toBe(true);
  });

  it("has the patterns on the page of a chord as well, over the grid, with no chords to announce", async () => {
    const rig = await sessionRig();
    must(rig.session.explore.commands.setLens({ type: "chord", quality: "m" }));
    const out = draw(rig.session, PracticeScreen);
    expect(part(out, "strum-field")).toHaveLength(1);
    expect(all(out, (t) => t.attrs["data-strum"] !== undefined)).toHaveLength(1);
    expect(byName(out, "label").some((l) => words(l).includes("Say each chord"))).toBe(false);
  });

  it("says why there is nothing to play, and holds Start back", async () => {
    const session = await progressionShown("three-chord");
    const error = "This progression does not exist in this key.";
    const patched = (
      await fakeSession({
        from: session,
        state: { practice: { drill: { ...session.practice.getState().drill, problem: error }, strumming: { ...session.practice.getState().strumming, progression: { ...session.practice.getState().strumming.progression, chords: [], boxes: [], error } } } },
      })
    ).session;
    expect(words(part(draw(patched, DrillPicker, { kind: "strumming" }), "progression-error")[0] as Tag)).toContain("does not exist in this key");
    expect(words(part(draw(patched, Stage), "pattern-error")[0] as Tag)).toContain("does not exist in this key");
    const start = byName(draw(patched, Transport), "button").find((b) => b.attrs["aria-label"]?.startsWith("Start"));
    expect(start?.attrs["aria-disabled"]).toBe("true");
  });

  it("says when a chord of the progression cannot be played in this tuning", async () => {
    const session = await progressionShown("three-chord");
    const p = session.practice.getState().strumming.progression;
    const patched = (await fakeSession({ from: session, state: { practice: { strumming: { ...session.practice.getState().strumming, progression: { ...p, boxes: p.boxes.map((c, i) => (i === 0 ? { ...c, diagram: null } : c)) } } } } })).session;
    const out = draw(patched, Stage);
    expect(words(out)).toContain("G cannot be played in this tuning");
    expect(all(out, (t) => t.attrs["data-chord"] !== undefined)).toHaveLength(2);
  });
});

describe("Progress", () => {
  const row = (li: Tag): string => words(li).replace(/\s+/g, " ").trim();

  it("once the example was seen says there is nothing to fill in, and a session can be logged", async () => {
    progressSeen.set("yes");
    const out = draw((await sessionRig()).session, Progress);
    progressSeen.set("no");
    expect(words(part(out, "empty-log")[0] as Tag)).toContain("Nothing to fill in");
    expect(buttons(out)).toContain("Log a session");
    expect(part(out, "tempos")).toHaveLength(0);
  });

  it("adds up today, the week from Monday, and two months, and lists what was done on the day", async () => {
    const r = await sessionRig();
    const { commands } = r.session.practice;
    must(commands.start("click"));
    r.world.seconds(75);
    commands.stop();
    must(commands.logSession(90, "Lesson"));
    must(commands.logSession(20, "Scales", "2026-12-20"));
    must(commands.logSession(40, "Scales", "2026-11-30"));
    const out = draw(r.session, Progress);
    const figure = (name: string): string => row(part(out, name)[0] as Tag);
    expect(figure("today")).toBe("Today1 h 31 min2 days in a row");
    expect(figure("week")).toBe("This week1 h 31 min1 day");
    expect(figure("month")).toBe("December1 h 51 min2 days");
    expect(figure("month-before")).toBe("November40 min1 day");
    expect(part(out, "entry").map(row)).toEqual(["Lesson90 min", "Just a click1 min80 bpm"]);
  });

  it("has a button for each day of the month, named with its minutes, the days to come dead, and one place to arrive by keyboard", async () => {
    const r = await sessionRig();
    must(r.session.practice.commands.logSession(25, "Scales"));
    const days = byName(part(draw(r.session, Progress), "calendar")[0] as Tag, "button");
    expect(days).toHaveLength(31);
    expect(days[20]?.attrs["aria-label"]).toBe("Mon 2026-12-21: 25 minutes");
    expect(days[20]?.attrs["data-level"]).toBe("2");
    expect(days.filter((d) => d.attrs.disabled !== undefined)).toHaveLength(10);
    expect(days.filter((d) => d.attrs.tabindex === "0").map((d) => d.attrs["data-date"])).toEqual([TODAY]);
  });

  it("shows how each tempo went, and draws names from a profile file inside bdi", async () => {
    const rtl = "\u05e9\u05dc\u05d5\u05dd \u05e2\u05d5\u05dc\u05dd";
    const line = { opens: true, last: TODAY };
    const session = await shown(() => ({
      days: { [TODAY]: 5 },
      tempos: [
        { ...line, entry: "a", title: rtl, tempos: [60, 75, 90] },
        { ...line, entry: "b", title: "Blues", tempos: [80, 70], opens: false },
        { ...line, entry: "c", title: "New", tempos: [100] },
      ],
    }));
    const tempos = part(draw(session, Progress), "tempos")[0] as Tag;
    expect(byName(tempos, "li").map((li) => all(li, (t) => /^progress-(from|gain|last)$/.test(t.attrs.class ?? "")).map(words))).toEqual([
      // The number of now is an element of its own, which comes last here.
      ["60 to  bpm90", "+30", TODAY],
      ["80 to  bpm70", "\u221210", TODAY],
      [" bpm100", "once", TODAY],
    ]);
    expect(byName(tempos, "bdi").map(words)).toEqual([rtl, "Blues", "New"]);
    // What is not there any more is no link.
    expect(buttons(tempos)).toEqual([rtl, "New"]);
  });
});

describe("the whole screen", () => {
  it("shows the note you left for next time above the neck", async () => {
    const r = await sessionRig();
    r.session.practice.commands.setNextSessionNote("bar 12, slower");
    const out = draw(r.session, PracticeScreen);
    expect(words(part(out, "note-line")[0] as Tag)).toContain("bar 12, slower");
    const quiet = draw((await sessionRig()).session, PracticeScreen);
    expect(part(quiet, "note-line")).toHaveLength(0);
  });

  it("is one page: its name, Start and what to show at the left, then the neck and its tab, with today in More", async () => {
    const more = draw((await sessionRig()).session, Extras);
    expect(part(more, "today")).toHaveLength(1);
    expect(words(part(more, "today")[0] as Tag)).toBe("0 minutes");
    const html = renderToStaticMarkup(createElement(SessionProvider, { session: (await sessionRig()).session }, createElement(PracticeScreen)));
    const at = ['data-part="topic"', 'class="practice-transport"', "data-neck=", 'class="practice-tab"'].map((c) => html.indexOf(c));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it.each(["strumming", "keys", "click"] as const)("has %s with what it is made of at the left and a main column of its own", async (kind) => {
    const session = await drilling(kind);
    const out = draw(session, PracticeScreen);
    // A progression has its name with its chords, and its key over them.
    const { drill, strumming } = session.practice.getState();
    expect(words(part(out, "drill-name")[0] as Tag)).toBe(kind === "strumming" ? strumming.progression.name : drill.title);
    expect(all(out, (t) => t.attrs.class?.split(" ").includes("practice-rail") === true)).toHaveLength(1);
    expect(all(out, (t) => t.attrs.class?.split(" ").includes("practice-stage") === true)).toHaveLength(1);
    expect(all(out, (t) => t.attrs.class?.split(" ").includes("explore-toolbar") === true)).toHaveLength(0);
  });

  it("has one yellow Go: Start", async () => {
    const out = draw((await sessionRig()).session, PracticeScreen);
    expect(all(out, (t) => t.attrs["data-control"] === "go")).toHaveLength(1);
  });

  it("shows what went wrong in a line that is announced", async () => {
    const session = await shown(() => ({ message: "Say what you practiced." }));
    const alert = all(draw(session, PracticeScreen), (t) => t.attrs.role === "alert");
    expect(alert.map(words)).toEqual(["Say what you practiced."]);
  });

  it("leaves what is about one input to that input, and does not say it twice", async () => {
    const session = await shown(() => ({ message: "Say what you practiced.", messageField: "focus" }));
    expect(all(draw(session, PracticeScreen), (t) => t.attrs.role === "alert")).toHaveLength(0);
  });

  it("has one status line that is always there, empty until something is said, and hidden from the eye", async () => {
    const out = draw((await sessionRig()).session, PracticeScreen);
    const status = part(out, "status");
    expect(status).toHaveLength(1);
    expect(status[0]?.attrs.role).toBe("status");
    expect(status[0]?.attrs.class).toContain("op-hidden");
    expect(words(status[0] as Tag)).toBe("");
  });
});
