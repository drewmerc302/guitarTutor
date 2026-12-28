import { createElement, type ComponentType, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { dayWords } from "../../src/screens/practice/words";
import { ClickSettings } from "../../src/screens/practice/ClickSettings";
import { Heatmap } from "../../src/screens/practice/Heatmap";
import { History } from "../../src/screens/practice/History";
import { DrillTab } from "../../src/screens/practice/ExerciseNeck";
import { ScaleHow, StrumHow } from "../../src/screens/practice/HowToPlay";
import { PracticeScreen } from "../../src/screens/practice/PracticeScreen";
import { StrumWhat } from "../../src/screens/practice/StrumSetup";
import { Stage } from "../../src/screens/practice/Stage";
import { Transport as Bar, trainerWords } from "../../src/screens/practice/Transport";
import { SessionProvider, type PracticeState, type ScreenSession } from "../../src/session";
import { all, parse, part, type Tag } from "../neck/support/markup";
import { fakeSession } from "../session/fake";
import { must, sessionRig, DAY_MS } from "../session/rig";
import { TODAY, span } from "./support/days";

const draw = <P extends object = object>(session: ScreenSession, node: ComponentType<P>, props?: P): Tag =>
  parse(renderToStaticMarkup(createElement(SessionProvider, { session }, createElement(node, props))));
/** The transport as a wide page has it, with nothing folded into More. */
const Transport = (): ReactElement => createElement(Bar, { how: false, onHistory: () => undefined });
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

  it("says, in words on the page, why Count-in, Click and Open in Play do nothing for the click drill", async () => {
    const out = draw(await drilling("click"), Transport);
    const boxes = byName(out, "input").filter((i) => i.attrs.type === "checkbox");
    expect(boxes.map((i) => i.attrs["aria-disabled"])).toEqual(["true", "true"]);
    expect(boxes.map((i) => i.attrs.disabled)).toEqual([undefined, undefined]);
    const open = byName(out, "button").find((b) => words(b) === "Open in Play");
    for (const control of [...boxes, open]) expect(described(out, control), control?.attrs["aria-label"] ?? "control").toMatch(/click drill/i);
    // The reason is drawn, not only spoken.
    const id = (boxes[0] as Tag).attrs["aria-describedby"] as string;
    expect(String(byId(out, id)?.attrs.class ?? "")).not.toContain("op-hidden");
  });

  it("says why Start and Open in Play are held back when the drill cannot be made", async () => {
    const stuck = await shown((s) => ({ drill: { ...s.drill, problem: "This view has no notes to practice. Choose another position or scale." } }));
    const out = draw(stuck, Transport);
    const start = byName(out, "button").find((b) => b.attrs["aria-label"]?.startsWith("Start"));
    const open = byName(out, "button").find((b) => words(b) === "Open in Play");
    expect(described(out, start)).toMatch(/cannot be made/i);
    expect(described(out, open)).toMatch(/cannot be made/i);
  });

  it("has no reason to give, and so no description, when everything applies", async () => {
    const out = draw(await drilling("scale"), Transport);
    const start = byName(out, "button").find((b) => b.attrs["aria-label"]?.startsWith("Start"));
    const open = byName(out, "button").find((b) => words(b) === "Open in Play");
    expect(start?.attrs["aria-describedby"]).toBeUndefined();
    expect(open?.attrs["aria-describedby"]).toBeUndefined();
  });
});

describe("the transport", () => {
  it("is Start, minus 5, the tempo, plus 5 and Tap, and Start says what it starts", async () => {
    const out = draw(await drilling("scale"), Transport);
    expect(buttons(out)).toEqual(expect.arrayContaining(["Start A minor pentatonic, box 1", "\u22125 bpm slower", "+5 bpm faster", "Tap", "Open in Play"]));
    expect((part(out, "tempo")[0] as Tag).attrs.value).toBe("80");
    const start = byName(out, "button").find((b) => b.attrs["aria-label"]?.startsWith("Start"));
    expect(words(start as Tag)).toBe("Start");
    expect(start?.attrs["data-control"]).toBe("go");
  });

  it("names the drill in the spoken name of Start, whatever the kind", async () => {
    const names: Record<string, string> = { scale: "Start A minor pentatonic, box 1", strumming: "Start Strumming Em", click: "Start Just a click" };
    for (const [kind, name] of Object.entries(names)) {
      const out = draw(await drilling(kind as "scale"), Transport);
      expect(buttons(out), kind).toContain(name);
    }
    expect(buttons(draw(await drilling("keys"), Transport)).find((b) => b.startsWith("Start "))).toMatch(/^Start .*from A$/);
  });

  it("is the same controls for every drill, with the ones that do not apply disabled where they are", async () => {
    const same = async (kind: "scale" | "strumming" | "keys" | "click"): Promise<string[]> =>
      byName(draw(await drilling(kind), Transport), "button")
        .filter((b) => !b.attrs["aria-label"]?.startsWith("Start"))
        .map((b) => words(b) || (b.attrs["aria-label"] ?? ""))
        // One chord strummed, and a click, are nothing to keep.
        .filter((name) => name !== "Save this drill");
    const scale = await same("scale");
    expect(await same("strumming")).toEqual(scale);
    expect(await same("keys")).toEqual(scale);
    expect(await same("click")).toEqual(scale);
    const click = draw(await drilling("click"), Transport);
    const open = byName(click, "button").find((b) => words(b) === "Open in Play");
    expect(open?.attrs["aria-disabled"]).toBe("true");
    const boxes = byName(click, "input").filter((i) => i.attrs.type === "checkbox");
    expect(boxes.map((i) => i.attrs["aria-disabled"])).toEqual(["true", "true"]);
    expect(byName(draw(await drilling("scale"), Transport), "input").filter((i) => i.attrs.type === "checkbox").map((i) => i.attrs["aria-disabled"])).toEqual([undefined, undefined]);
  });

  it("says Stop, whichever drill it is, while anything sounds", async () => {
    for (const playing of ["scale", "strumming", "keys", "click"] as const) {
      const session = await shown((s) => ({ playing, drill: { ...s.drill, kind: playing } }));
      const out = draw(session, Transport);
      expect(buttons(out).filter((b) => /^(Start|Stop)/.test(b)), playing).toEqual([expect.stringMatching(/^Stop /)]);
    }
  });

  it("holds Start back, with the focus still possible, when there is nothing to start", async () => {
    const stuck = await shown((s) => ({ drill: { ...s.drill, problem: "This view has no notes to practice. Choose another position or scale." } }));
    const start = byName(draw(stuck, Transport), "button").find((b) => b.attrs["aria-label"]?.startsWith("Start"));
    expect(start?.attrs["aria-disabled"]).toBe("true");
    expect(start?.attrs.disabled).toBeUndefined();
  });

  it("says the speed trainer in words on its second line, and opens its numbers from there", async () => {
    const rig = await sessionRig();
    const speed = (out: Tag): Tag => byName(out, "button").find((b) => b.attrs["data-part"] === "speed-up") as Tag;
    expect(words(speed(draw(rig.session, Transport)))).toContain("off");
    expect(speed(draw(rig.session, Transport)).attrs["aria-haspopup"]).toBe("dialog");
    rig.session.practice.commands.setTrainer({ step: 4, everyBars: 6, target: 120 });
    const on = speed(draw(rig.session, Transport));
    expect(on.attrs["aria-label"]).toBe("Speed up by itself: +4 bpm every 2 laps");
    expect(words(on)).toContain("+4 bpm every 2 laps");
  });

  it("counts a lap in bars, a click in bars, and says bars when the step does not fit whole laps", () => {
    expect(trainerWords(null, 3, "laps")).toBe("off");
    expect(trainerWords({ step: 4, everyBars: 3 }, 3, "laps")).toBe("+4 bpm every 1 lap");
    expect(trainerWords({ step: 5, everyBars: 4 }, 3, "laps")).toBe("+5 bpm every 4 bars");
    expect(trainerWords({ step: 5, everyBars: 4 }, 1, "bars")).toBe("+5 bpm every 4 bars");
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
    const out = draw(rig.session, ClickSettings);
    const grid = part(out, "accent-grid")[0] as Tag;
    expect(byName(grid, "button").map((b) => b.attrs["aria-label"])).toEqual(["Beat 1: loud", "Beat 2: normal", "Beat 3: normal", "Beat 4: normal"]);
    rig.session.practice.commands.setBeats(3);
    rig.session.practice.commands.setSubdivision(2);
    rig.session.practice.commands.cycleAccent(1);
    const again = draw(rig.session, ClickSettings);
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
    const out = draw((await sessionRig()).session, ClickSettings);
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
    const grid = part(draw(rig.session, ClickSettings), "accent-grid")[0] as Tag;
    expect(byName(grid, "button").map((b) => b.attrs["data-level"])).toEqual(["silent", "normal", "soft", "normal"]);
  });

  it("offers every subdivision, the beats in a bar, and swing only with eighths", async () => {
    const rig = await sessionRig();
    const out = draw(rig.session, ClickSettings);
    // Seven ways to divide a beat: a list, not a row (UX-01a rule 4).
    const label = byName(out, "label").find((l) => words(l) === "Divide each beat into");
    const division = all(out, (t) => t.name === "select" && t.attrs.id === label?.attrs.for)[0] as Tag;
    expect(byName(division, "option")).toHaveLength(7);
    expect(labelled(out, "Swing in %, typed")).toBeUndefined();
    rig.session.practice.commands.setSubdivision(2);
    expect(labelled(draw(rig.session, ClickSettings), "Swing in %, typed")).toBeDefined();
  });

  it("has silent bars and Stop after, off until asked for; the speed trainer is the transport's", async () => {
    const rig = await sessionRig();
    const out = draw(rig.session, ClickSettings);
    const checks = byName(out, "label").filter((l) => byName(l, "input").some((i) => i.attrs.type === "checkbox"));
    expect(checks.map((c) => words(c).trim())).toEqual(["Go silent for some barsoff"]);
    expect(words(out)).toContain("Stop after");
    expect(words(out)).not.toContain("Speed up by itself");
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
    expect(byName(screen, "h1").map(words)).toEqual(["Practice"]);
    expect(byName(screen, "h2").map(words)).toEqual(["A minor pentatonic, box 1 (E shape)"]);
    expect(all(screen, (t) => t.attrs["data-neck"] !== undefined)).toHaveLength(1);
    expect(all(screen, (t) => t.attrs["data-form"] === "full")).toHaveLength(1);
    expect(buttons(screen)).toEqual(expect.arrayContaining(["Open in Play", "Save this drill"]));
  });

  it("has a control for the pattern, the rhythm, the direction, the accents and the picking", async () => {
    const out = draw((await sessionRig()).session, ScaleHow);
    const text = words(out);
    for (const word of ["Pattern", "Rhythm", "Direction", "Accents", "Picking", "Hammer-ons and pull-offs"]) expect(text).toContain(word);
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
    expect(byName(draw(session, Transport), "button").filter((b) => b.attrs.disabled !== undefined).map(words)).toEqual(["Save this drill"]);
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
    expect(words(all(name, (t) => t.attrs.class === "practice-keyname-now")[0] as Tag)).toBe("A");
    expect(words(part(out, "next-key")[0] as Tag)).toContain("D");
    expect(all(out, (t) => t.attrs["data-neck"] !== undefined)).toHaveLength(1);
  });

  it("can be saved to the library from the page", async () => {
    expect(buttons(draw(await drilling("keys"), Transport))).toContain("Save this drill");
  });
});

describe("strumming", () => {
  it("lists the patterns, easiest first, with the chosen one marked", async () => {
    const rig = await sessionRig();
    must(rig.session.practice.commands.changeDrill("strumming"));
    const out = draw(rig.session, StrumHow);
    const radios = byName(part(out, "patterns")[0] as Tag, "input");
    expect(radios).toHaveLength(rig.session.practice.getState().strumming.patterns.length);
    expect(radios.filter((r) => r.attrs.checked !== undefined)).toHaveLength(1);
    expect(radios[0]?.attrs.checked).toBeDefined();
  });

  it("draws the pattern as a grid and the chord as a diagram; the chord is typed in the picker", async () => {
    const session = await drilling("strumming");
    const stage = draw(session, Stage);
    expect(all(stage, (t) => t.attrs["data-strum"] !== undefined)).toHaveLength(1);
    expect(all(stage, (t) => t.attrs["data-chord"] !== undefined)).toHaveLength(1);
    expect(byName(stage, "input")).toHaveLength(0);
    expect(byName(draw(session, StrumWhat), "input").find((i) => i.attrs.type === "text")?.attrs.value).toBe("Em");
  });

  it("ticks 'I can play this' for a pattern that is done, and says so in the list", async () => {
    const rig = await sessionRig();
    must(rig.session.practice.commands.changeDrill("strumming"));
    const [first] = rig.session.practice.getState().strumming.patterns;
    const done = (out: Tag): Tag | undefined => byName(out, "label").find((l) => words(l).includes("I can play this"))?.children.find((c) => c.name === "input");
    expect(done(draw(rig.session, StrumHow))?.attrs.checked).toBeUndefined();
    rig.session.practice.commands.toggleDone(first?.id ?? "");
    const after = draw(rig.session, StrumHow);
    expect(done(after)?.attrs.checked).toBeDefined();
    expect(words(part(after, "patterns")[0] as Tag)).toContain("can play this");
  });

  it("says when a pattern cannot be read, keeps the list to choose another from, and has nothing to play", async () => {
    const session = await shown((s) => ({
      drill: { ...s.drill, kind: "strumming", problem: "This pattern could not be read. Choose another from the list." },
      strumming: { ...s.strumming, grid: { ...s.strumming.grid, slots: [] } },
    }));
    const stage = draw(session, Stage);
    expect(words(part(stage, "pattern-error")[0] as Tag)).toContain("This pattern could not be read");
    expect(all(stage, (t) => t.attrs["data-strum"] !== undefined)).toHaveLength(0);
    expect(byName(part(draw(session, StrumHow), "patterns")[0] as Tag, "input").length).toBeGreaterThan(1);
  });

  it("says when a chord cannot be played in this tuning", async () => {
    const session = await shown((s) => ({ drill: { ...s.drill, kind: "strumming" }, strumming: { ...s.strumming, chord: null, chordName: "C13b9" } }));
    const out = draw(session, Stage);
    expect(words(out)).toContain("C13b9 cannot be played in this tuning");
    expect(all(out, (t) => t.attrs["data-chord"] !== undefined)).toHaveLength(0);
  });
});

/** A session strumming a progression in a key, and the beat it shows. */
async function progressionShown(preset: string, tonic: "A" | "E" | "G" = "G", mode: "ionian" | "aeolian" = "ionian", beat: { strumChord?: number; strumSlot?: number } = {}): Promise<ScreenSession> {
  const rig = await sessionRig();
  must(rig.session.practice.commands.changeDrill("strumming"));
  rig.session.practice.commands.setStrumKey({ letter: tonic, accidental: 0 }, mode);
  rig.session.practice.commands.setStrumWhat("progression");
  must(rig.session.practice.commands.setStrumProgression(preset));
  const at = rig.session.practice.beat.get();
  const live = { ...at, strumChord: beat.strumChord ?? null, strumSlot: beat.strumSlot ?? null };
  return { ...rig.session, practice: { ...rig.session.practice, beat: { get: () => live, subscribe: () => () => undefined } } };
}

const chordCells = (out: Tag): Tag[] => byName(labelled(out, "Chords of the progression") as Tag, "li");
const cell = (c: Tag): string => `${words(part(c, "numeral")[0] as Tag)} ${words(part(c, "name")[0] as Tag)}`;

describe("strumming a progression", () => {
  it("offers one chord or a progression in the picker, with the one chord chosen at first and its box", async () => {
    const out = draw(await drilling("strumming"), StrumWhat);
    const choice = byName(out, "fieldset").find((f) => words(f).startsWith("What to strum"));
    expect(byName(choice as Tag, "input").map((i) => i.attrs.checked !== undefined)).toEqual([true, false]);
    expect(words(choice as Tag)).toContain("One chord");
    expect(words(choice as Tag)).toContain("A progression");
    expect(byName(out, "input").find((i) => i.attrs.type === "text")?.attrs.value).toBe("Em");
    expect(labelled(out, "Chords of the progression")).toBeUndefined();
  });

  it("shows the key, the mode and the progression to choose in the picker, and no box for a chord", async () => {
    const out = draw(await progressionShown("three-chord"), StrumWhat);
    const labels = byName(out, "label").map((l) => words(l));
    for (const name of ["Key", "Mode", "Progression"]) expect(labels).toContain(name);
    expect(byName(out, "select")).toHaveLength(3);
    expect(byName(out, "input").filter((i) => i.attrs.type === "text")).toHaveLength(0);
    const choice = byName(out, "fieldset").find((f) => words(f).startsWith("What to strum"));
    expect(byName(choice as Tag, "input").map((i) => i.attrs.checked !== undefined)).toEqual([false, true]);
  });

  it("writes the progression's steps as the key has them: minor numerals with commas (UX-12h)", async () => {
    const major = draw(await progressionShown("three-chord"), StrumWhat);
    const minor = draw(await progressionShown("three-chord", "A", "aeolian"), StrumWhat);
    const presets = (out: Tag): string[] => byName(byName(out, "select").find((s) => words(s).includes("Three-chord rock")) as Tag, "option").map(words);
    expect(presets(major)).toContain("Three-chord rock (I, IV, V)");
    expect(presets(minor)).toContain("Three-chord rock (i, iv, v)");
    expect(presets(minor).join("|")).not.toContain("I-IV-V");
  });

  it("lists the chords in order with their numerals", async () => {
    const out = draw(await progressionShown("three-chord"), Stage);
    expect(chordCells(out).map(cell)).toEqual(["I G", "IV C", "V D"]);
  });

  it("writes flat steps and minor numerals as the key has them: the Andalusian cadence in A minor", async () => {
    const out = draw(await progressionShown("andalusian", "A", "aeolian"), Stage);
    expect(chordCells(out).map(cell)).toEqual(["i Am", "bVII G", "bVI F", "V E"]);
  });

  it("lists twelve bars of blues, one chord to a bar", async () => {
    const out = draw(await progressionShown("twelve-bar-blues", "A"), Stage);
    expect(chordCells(out).map(cell)).toEqual(["I7 A7", "I7 A7", "I7 A7", "I7 A7", "IV7 D7", "IV7 D7", "I7 A7", "I7 A7", "V7 E7", "IV7 D7", "I7 A7", "V7 E7"]);
  });

  it("marks no chord while silent, and shows the first chord's diagram", async () => {
    const out = draw(await progressionShown("three-chord"), Stage);
    expect(chordCells(out).filter((c) => all(c, (t) => t.attrs["aria-current"] !== undefined).length > 0)).toHaveLength(0);
    expect(all(out, (t) => t.attrs["data-chord"] !== undefined)).toHaveLength(1);
    expect(words(part(out, "chord-now")[0] as Tag)).toContain("Chord 1 of 3");
  });

  it("marks the chord that sounds with the step, in words as well as in ink, and shows its diagram", async () => {
    const out = draw(await progressionShown("three-chord", "G", "ionian", { strumChord: 1, strumSlot: 2 }), Stage);
    const marked = chordCells(out).flatMap((c, i) => (all(c, (t) => t.attrs["aria-current"] === "step").length > 0 ? [i] : []));
    expect(marked).toEqual([1]);
    expect(words(chordCells(out)[1] as Tag)).toContain("sounding");
    expect(words(part(out, "chord-now")[0] as Tag)).toContain("sounding now");
  });

  it("has a real button for each chord, a name of words, and nothing live that follows the clicks", async () => {
    const out = draw(await progressionShown("three-chord", "G", "ionian", { strumChord: 2, strumSlot: 1 }), Stage);
    expect(chordCells(out).every((c) => byName(c, "button").length === 1)).toBe(true);
    expect(all(out, (t) => t.attrs["aria-live"] !== undefined || t.attrs.role === "status" || t.attrs.role === "alert")).toHaveLength(
      all(draw(await progressionShown("three-chord"), Stage), (t) => t.attrs["aria-live"] !== undefined || t.attrs.role === "status" || t.attrs.role === "alert").length,
    );
  });

  it("keeps the pattern as the grid, the tick for it, and offers to save it", async () => {
    const session = await progressionShown("three-chord");
    expect(all(draw(session, Stage), (t) => t.attrs["data-strum"] !== undefined)).toHaveLength(1);
    const how = draw(session, StrumHow);
    expect(byName(part(how, "patterns")[0] as Tag, "input").length).toBeGreaterThan(5);
    expect(buttons(draw(session, Transport))).toContain("Save this drill");
    expect(byName(how, "label").some((l) => words(l).includes("I can play this"))).toBe(true);
    expect(byName(how, "label").some((l) => words(l).includes("Say each chord"))).toBe(true);
  });

  it("has no save button and no announcing box when one chord is strummed", async () => {
    const session = await drilling("strumming");
    const out = draw(session, StrumHow);
    expect(buttons(draw(session, Transport))).not.toContain("Save this drill");
    expect(byName(out, "label").some((l) => words(l).includes("Say each chord"))).toBe(false);
  });

  it("says why there is nothing to play, and holds Start back", async () => {
    const session = await progressionShown("three-chord");
    const error = "This progression does not exist in this key.";
    const patched = (
      await fakeSession({
        from: session,
        state: { practice: { drill: { ...session.practice.getState().drill, problem: error }, strumming: { ...session.practice.getState().strumming, progression: { ...(session.practice.getState().strumming.progression as NonNullable<PracticeState["strumming"]["progression"]>), chords: [], error } } } },
      })
    ).session;
    expect(words(part(draw(patched, StrumWhat), "progression-error")[0] as Tag)).toContain("does not exist in this key");
    expect(words(part(draw(patched, Stage), "pattern-error")[0] as Tag)).toContain("does not exist in this key");
    const start = byName(draw(patched, Transport), "button").find((b) => b.attrs["aria-label"]?.startsWith("Start"));
    expect(start?.attrs["aria-disabled"]).toBe("true");
  });

  it("says when a chord of the progression cannot be played in this tuning", async () => {
    const session = await progressionShown("three-chord");
    const p = session.practice.getState().strumming.progression as NonNullable<PracticeState["strumming"]["progression"]>;
    const patched = (await fakeSession({ from: session, state: { practice: { strumming: { ...session.practice.getState().strumming, progression: { ...p, chords: p.chords.map((c, i) => (i === 0 ? { ...c, diagram: null } : c)) } } } } })).session;
    const out = draw(patched, Stage);
    expect(words(out)).toContain("G cannot be played in this tuning");
    expect(all(out, (t) => t.attrs["data-chord"] !== undefined)).toHaveLength(0);
  });
});

describe("the history", () => {
  it("on a first visit says there is nothing yet, and has the button to add a session", async () => {
    const out = draw((await sessionRig()).session, History);
    expect(words(part(out, "empty-log")[0] as Tag)).toContain("Nothing to fill in");
    expect(buttons(out)).toContain("Log a session");
    expect(part(out, "heatmap")).toHaveLength(0);
  });

  it("says that the minutes and what was practiced are needed, and leaves the saying of what is wrong to the session", async () => {
    const out = draw((await sessionRig()).session, History);
    const form = byName(out, "form")[0] as Tag;
    expect(form.attrs.noValidate).toBeDefined();
    const fields = byName(form, "input");
    expect(fields.map((i) => [i.attrs.required, all(out, (t) => t.name === "label" && t.attrs.for === i.attrs.id).map(words)[0]])).toEqual([
      ["", "Minutes"],
      ["", "What you worked on"],
    ]);
    expect(words(form)).toContain("Required");
  });

  it("lists what the app wrote by itself, newest first, each with its minutes and its tempo, and a button to delete it", async () => {
    const r = await sessionRig();
    must(r.session.practice.commands.start("click"));
    r.world.seconds(75);
    r.session.practice.commands.stop();
    must(r.session.practice.commands.logSession(10, "Songs"));
    const out = draw(r.session, History);
    const rows = byName(part(out, "entries")[0] as Tag, "li").map((li) => words(li).replace(/\s+/g, " ").trim());
    expect(rows).toEqual(["Songs, Mon 2026-12-21, 10 minutes, added by handDelete", "Just a click, Mon 2026-12-21, 1 minute, at 80 bpmDelete"]);
    expect(buttons(out)).toEqual(expect.arrayContaining(["Delete: Songs, Mon 2026-12-21, 10 minutes", "Delete: Just a click, Mon 2026-12-21, 1 minute"]));
  });

  it("draws what a profile file may have written (the note, the focus names, the titles) inside bdi, in its own order", async () => {
    const rtl = "\u05e9\u05dc\u05d5\u05dd \u05e2\u05d5\u05dc\u05dd";
    const long = "x".repeat(200);
    const rig = await sessionRig();
    const session = (
      await fakeSession({
        from: rig.session,
        state: {
          practice: {
            best: [{ id: "h", title: rtl, bestBpm: 100, lastPlayed: null }],
            history: [{ id: "q", date: TODAY, title: long, minutes: 3, from: 60, to: 60, byHand: false }],
            log: { ...rig.session.practice.getState().log, todayMinutes: 5, bestStreak: 1, nextNote: long, focus: [{ focus: rtl, minutes: 20 }, { focus: long, minutes: 10 }] },
          },
        },
      })
    ).session;
    const screen = draw(session, PracticeScreen);
    expect(byName(part(screen, "next-note")[0] as Tag, "bdi").map(words)).toEqual([long]);
    const log = draw(session, History);
    expect(byName(part(log, "focus")[0] as Tag, "bdi").map(words)).toEqual([rtl, long]);
    expect(byName(part(log, "best")[0] as Tag, "bdi").map(words)).toEqual([rtl]);
    expect(byName(part(log, "entries")[0] as Tag, "bdi").map(words)).toEqual([long]);
    expect(byName(part(log, "focus")[0] as Tag, "li").map(words)).toEqual([`${rtl}: 20 minutes`, `${long}: 10 minutes`]);
  });

  it("shows today, the streak and the best streak, in words", async () => {
    const r = await sessionRig();
    const { commands } = r.session.practice;
    must(commands.logSession(20, "Scales"));
    r.calendar.shift = DAY_MS;
    must(commands.logSession(10, "Scales"));
    must(commands.logSession(5, "Songs"));
    commands.setNextSessionNote("bar 12, slower");
    const out = draw(r.session, History);
    expect(words(part(out, "today")[0] as Tag)).toContain("15 minutes");
    expect(words(part(out, "streak")[0] as Tag)).toContain("2 days");
    expect(words(part(out, "best-streak")[0] as Tag)).toContain("2 days");
    expect(byName(out, "input").find((i) => i.attrs.value === "bar 12, slower")).toBeDefined();
    const focus = part(out, "focus")[0] as Tag;
    expect(byName(focus, "li").map((li) => words(li).replace(/\s+/g, " ").trim())).toEqual(["Scales: 30 minutes", "Songs: 5 minutes"]);
    expect(part(out, "empty-log")).toHaveLength(0);
  });

  it("lists the best tempo of each item, most recent first, whatever the length of its title", async () => {
    const long = "A very long title that a guitarist might give a piece after a long evening with a very long name indeed";
    const session = await shown((s) => ({
      best: [
        { id: "a", title: long, bestBpm: 112, lastPlayed: "2026-12-20" },
        { id: "b", title: "Blues in B", bestBpm: 96, lastPlayed: null },
      ],
      log: { ...s.log, todayMinutes: 10, streak: 1, bestStreak: 1, heatmap: span(TODAY), focus: [{ focus: "Scales", minutes: 10 }] },
    }));
    const rows = byName(part(draw(session, History), "best")[0] as Tag, "li").map((li) => words(li).replace(/\s+/g, " ").trim());
    expect(rows).toEqual([`${long}: 112 bpm, last played Sun 2026-12-20`, "Blues in B: 96 bpm"]);
  });

  it("takes today out only when there is something today", async () => {
    const r = await sessionRig();
    const state = r.session.practice.getState();
    const withLog = await shown(() => ({ log: { ...state.log, todayMinutes: 0, bestStreak: 3, streak: 0, heatmap: span(TODAY, (ago) => (ago === 5 ? 30 : 0)) } }));
    const undo = (out: Tag): Tag | undefined => byName(out, "button").find((b) => words(b).startsWith("Take today out"));
    expect(undo(draw(withLog, History))?.attrs.disabled).toBeDefined();
    const today = await shown(() => ({ log: { ...state.log, todayMinutes: 30, streak: 1, bestStreak: 3, heatmap: span(TODAY, (ago) => (ago === 0 ? 30 : 0)) } }));
    expect(undo(draw(today, History))?.attrs.disabled).toBeUndefined();
  });
});

describe("the heatmap", () => {
  const cells = span(TODAY, (ago) => (ago === 0 ? 25 : ago === 1 ? 70 : ago === 3 ? 5 : ago === 10 ? 45 : 0));

  it("has a button for every day, named with its date and its minutes in words", () => {
    const out = parse(renderToStaticMarkup(createElement(Heatmap, { cells })));
    const days = byName(out, "button");
    expect(days).toHaveLength(112);
    // The table is read a weekday at a time, so the buttons are not in the order of the days.
    const named = new Map(days.map((d) => [d.attrs["data-date"], d.attrs["aria-label"]]));
    expect(cells.map((c) => named.get(c.date))).toEqual(cells.map((c) => dayWords(c.date, c.minutes)));
    expect(named.get(TODAY)).toBe("Mon 2026-12-21: 25 minutes");
  });

  it("marks the level of each day by the height of its fill, the same four levels as the view-model", () => {
    const out = parse(renderToStaticMarkup(createElement(Heatmap, { cells })));
    const byDate = new Map(byName(out, "button").map((b) => [b.attrs["data-date"], b.attrs["data-level"]]));
    expect(byDate.get(TODAY)).toBe("2");
    expect(byDate.get("2026-12-20")).toBe("4");
    expect(byDate.get("2026-12-18")).toBe("1");
    expect(byDate.get("2026-12-11")).toBe("3");
    expect(byDate.get("2026-12-19")).toBe("0");
  });

  it("is a table of seven weekday rows, with today the one place to arrive by keyboard", () => {
    const out = parse(renderToStaticMarkup(createElement(Heatmap, { cells })));
    expect(byName(out, "tr").filter((tr) => byName(tr, "button").length > 0)).toHaveLength(7);
    const stops = byName(out, "button").filter((b) => b.attrs.tabindex !== "-1");
    expect(stops).toHaveLength(1);
    expect(stops[0]?.attrs["aria-current"]).toBe("date");
  });

  it("names the weekdays on the left", () => {
    const out = parse(renderToStaticMarkup(createElement(Heatmap, { cells })));
    expect(byName(out, "th").filter((th) => th.attrs.scope === "row").map(words)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  });
});

describe("the whole screen", () => {
  it("shows the note you left for next time above the neck", async () => {
    const r = await sessionRig();
    r.session.practice.commands.setNextSessionNote("bar 12, slower");
    const out = draw(r.session, PracticeScreen);
    expect(words(part(out, "next-note")[0] as Tag)).toContain("bar 12, slower");
    const quiet = draw((await sessionRig()).session, PracticeScreen);
    expect(part(quiet, "next-note")).toHaveLength(0);
  });

  it("is one page: what to show at the left, then the neck, its tab and the transport, with today and History at its end", async () => {
    const out = draw((await sessionRig()).session, PracticeScreen);
    expect(byName(all(out, (t) => t.attrs.class === "explore-show")[0] as Tag, "input")).toHaveLength(8);
    expect(buttons(out)).toContain("History");
    expect(words(part(out, "today")[0] as Tag)).toBe("0 minutes");
    const html = renderToStaticMarkup(createElement(SessionProvider, { session: (await sessionRig()).session }, createElement(PracticeScreen)));
    const at = ['class="explore-show"', "data-neck=", 'class="practice-tab"', 'class="practice-transport"', 'data-part="today"'].map((c) => html.indexOf(c));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it.each(["strumming", "keys", "click"] as const)("has %s with what it is made of at the left and a main column of its own", async (kind) => {
    const session = await drilling(kind);
    const out = draw(session, PracticeScreen);
    expect(words(part(out, "drill-name")[0] as Tag)).toBe(session.practice.getState().drill.title);
    expect(all(out, (t) => t.attrs.class?.split(" ").includes("practice-rail") === true)).toHaveLength(1);
    expect(all(out, (t) => t.attrs.class?.split(" ").includes("practice-stage") === true)).toHaveLength(1);
    expect(all(out, (t) => t.attrs.class?.split(" ").includes("explore-toolbar") === true)).toHaveLength(0);
  });

  it("has one yellow Go: Start", async () => {
    const out = draw((await sessionRig()).session, PracticeScreen);
    expect(all(out, (t) => t.attrs["data-control"] === "go")).toHaveLength(1);
  });

  it("opens on the history when it is asked to, with a way back", async () => {
    const session = (await sessionRig()).session;
    const out = parse(renderToStaticMarkup(createElement(SessionProvider, { session }, createElement(PracticeScreen, { opens: "history" }))));
    expect(byName(out, "h1").map(words)).toEqual(["History"]);
    expect(buttons(out)).toContain("Back to the drill");
    expect(part(out, "transport")).toHaveLength(0);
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
