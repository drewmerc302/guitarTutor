import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { dayWords } from "../../src/screens/practice/words";
import { Exercises } from "../../src/screens/practice/Exercises";
import { Heatmap } from "../../src/screens/practice/Heatmap";
import { Log } from "../../src/screens/practice/Log";
import { Metronome } from "../../src/screens/practice/Metronome";
import { PracticeScreen } from "../../src/screens/practice/PracticeScreen";
import { Strumming } from "../../src/screens/practice/Strumming";
import { TempoPanel } from "../../src/screens/practice/TempoPanel";
import { SessionProvider, type PracticeState, type ScreenSession } from "../../src/session";
import { all, parse, part, type Tag } from "../neck/support/markup";
import { fakeSession } from "../session/fake";
import { must, sessionRig, DAY_MS } from "../session/rig";
import { TODAY, span } from "./support/days";

const draw = <P extends object = object>(session: ScreenSession, node: ComponentType<P>, props?: P): Tag =>
  parse(renderToStaticMarkup(createElement(SessionProvider, { session }, createElement(node, props))));
const words = (tag: Tag): string => tag.text + tag.children.map(words).join("");
const byName = (tag: Tag, name: string): Tag[] => all(tag, (t) => t.name === name);
const buttons = (tag: Tag): string[] => byName(tag, "button").map((b) => b.attrs["aria-label"] ?? words(b));
const labelled = (tag: Tag, label: string): Tag | undefined => all(tag, (t) => t.attrs["aria-label"] === label)[0];

/** A new session, with `patch` laid over the state of Practice. */
async function shown(patch: (state: PracticeState) => Partial<PracticeState> = () => ({})): Promise<ScreenSession> {
  const rig = await sessionRig();
  return (await fakeSession({ from: rig.session, state: { practice: patch(rig.session.practice.getState()) } })).session;
}

describe("the tempo panel", () => {
  it("shows the tempo as a number of its own and starts the metronome", async () => {
    const out = draw(await shown(), TempoPanel, { tool: "metronome" });
    expect(words(part(out, "tempo")[0] as Tag).trim()).toBe("90");
    expect(buttons(out)).toEqual(expect.arrayContaining(["\u22121 bpm, slower", "+1 bpm, faster", "Tap tempo", "Start the click"]));
  });

  it("says on Start what it starts: the exercise, the strumming or the click", async () => {
    const session = await shown();
    const label = (tool: "exercises" | "strumming" | "metronome" | "log"): string => words(byName(draw(session, TempoPanel, { tool }), "button").find((b) => /^(Start|Stop)/.test(words(b))) as Tag);
    expect(label("exercises")).toBe("Start the exercise");
    expect(label("strumming")).toBe("Start strumming");
    expect(label("metronome")).toBe("Start the click");
    expect(label("log")).toBe("Start the click");
  });

  it("says Stop, whichever tool is open, while anything sounds", async () => {
    for (const playing of ["metronome", "strumming", "exercises"] as const) {
      const session = await shown((s) => ({ playing, metronome: { ...s.metronome, running: playing === "metronome" } }));
      for (const tool of ["exercises", "strumming", "metronome", "log"] as const) {
        const out = draw(session, TempoPanel, { tool });
        expect(buttons(out), `${playing} on ${tool}`).toContain("Stop");
        expect(buttons(out).filter((b) => b.startsWith("Start"))).toEqual([]);
      }
    }
  });

  it("holds Start back, with the focus still possible, when there is nothing to start", async () => {
    const stuck = await shown((s) => ({ exercise: { ...s.exercise, summary: null, preview: null, error: "This lens has no notes to practise. Choose another position or scale." } }));
    const start = byName(draw(stuck, TempoPanel, { tool: "exercises" }), "button").find((b) => words(b) === "Start the exercise");
    expect(start?.attrs["aria-disabled"]).toBe("true");
    expect(start?.attrs.disabled).toBeUndefined();
    const metro = byName(draw(stuck, TempoPanel, { tool: "metronome" }), "button").find((b) => words(b) === "Start the click");
    expect(metro?.attrs["aria-disabled"]).toBeUndefined();
  });

  it("names the steps with the words that are on them, the minus sign included", async () => {
    const out = draw(await shown(), TempoPanel, { tool: "metronome" });
    for (const b of byName(out, "button").filter((b) => /^[\u2212+]1$/.test(words(b)))) expect(b.attrs["aria-label"]?.startsWith(words(b))).toBe(true);
    expect(byName(out, "button").filter((b) => /^[\u2212+]1$/.test(words(b)))).toHaveLength(2);
  });

  it("has no notice of its own about sound that is locked: the shell says it", async () => {
    const session = await shown((s) => ({ metronome: { ...s.metronome, running: true } }));
    const out = draw(session, TempoPanel, { tool: "metronome" });
    expect(words(out)).not.toContain("No sound yet");
    expect(all(out, (t) => t.attrs.role === "status")).toHaveLength(0);
  });

  it("offers Stop while the metronome runs", async () => {
    const session = await shown((s) => ({ playing: "metronome", metronome: { ...s.metronome, running: true } }));
    const out = draw(session, TempoPanel, { tool: "metronome" });
    expect(buttons(out)).toContain("Stop");
    expect(buttons(out)).not.toContain("Start the click");
  });

  it("has a slider and a box to type the tempo in", async () => {
    const out = draw(await shown(), TempoPanel, { tool: "metronome" });
    const inputs = byName(out, "input");
    expect(inputs.map((i) => i.attrs.type)).toEqual(["range", "text"]);
    expect(inputs[0]?.attrs).toMatchObject({ min: "20", max: "400", value: "90" });
  });
});

describe("the metronome", () => {
  it("has one button for every click of the bar, each named by its beat and its loudness", async () => {
    const rig = await sessionRig();
    const out = draw(rig.session, Metronome);
    const grid = part(out, "accent-grid")[0] as Tag;
    expect(byName(grid, "button").map((b) => b.attrs["aria-label"])).toEqual(["Beat 1: loud", "Beat 2: normal", "Beat 3: normal", "Beat 4: normal"]);
    rig.session.practice.commands.setBeats(3);
    rig.session.practice.commands.setSubdivision(2);
    rig.session.practice.commands.cycleAccent(1);
    const again = draw(rig.session, Metronome);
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
    const out = draw((await sessionRig()).session, Metronome);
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
    const grid = part(draw(rig.session, Metronome), "accent-grid")[0] as Tag;
    const levels = byName(grid, "button").map((b) => b.attrs["data-level"]);
    expect(levels).toEqual(["silent", "normal", "soft", "normal"]);
  });

  it("offers every subdivision, the beats in a bar, and swing only with eighths", async () => {
    const rig = await sessionRig();
    const out = draw(rig.session, Metronome);
    // Seven ways to divide a beat: a list, not a row (UX-01a rule 4).
    const label = byName(out, "label").find((l) => words(l) === "Divide each beat into");
    const division = all(out, (t) => t.name === "select" && t.attrs.id === label?.attrs.for)[0] as Tag;
    expect(division).toBeDefined();
    const choices = byName(division, "option");
    expect(choices).toHaveLength(7);
    expect(choices.filter((r) => r.attrs.selected !== undefined)).toHaveLength(1);
    expect(labelled(out, "Swing in %, typed")).toBeUndefined();
    rig.session.practice.commands.setSubdivision(2);
    expect(labelled(draw(rig.session, Metronome), "Swing in %, typed")).toBeDefined();
  });

  it("has a speed trainer, silent bars and a timer, each off until it is asked for", async () => {
    const rig = await sessionRig();
    const out = draw(rig.session, Metronome);
    const checks = byName(out, "label").filter((l) => byName(l, "input").some((i) => i.attrs.type === "checkbox"));
    expect(checks.map((c) => byName(c, "input")[0]?.attrs["aria-label"])).toEqual(["Speed up by itself", "Go silent for some bars"]);
    expect(checks.map((c) => words(c).trim())).toEqual(["Speed up by itselfoff", "Go silent for some barsoff"]);
    expect(checks.every((c) => byName(c, "input")[0]?.attrs.checked === undefined)).toBe(true);
    expect(words(out)).toContain("Stop after");
  });

  it("shows the steps of a speed trainer that is on, and the bars of silence", async () => {
    const rig = await sessionRig();
    rig.session.practice.commands.setTrainer({ step: 5, everyBars: 4, target: 120 });
    rig.session.practice.commands.setSilentBars({ play: 3, mute: 1 });
    const text = words(draw(rig.session, Metronome));
    for (const word of ["Add", "Every", "Up to", "Play", "Silent"]) expect(text).toContain(word);
  });

  it("reads out the bar and the time as they stand", async () => {
    const out = draw((await sessionRig()).session, Metronome);
    expect(words(part(out, "readout")[0] as Tag)).toContain("0:00");
  });
});

describe("exercises", () => {
  it("names the exercise, shows it on a neck over its tab, and can open or save it", async () => {
    const rig = await sessionRig();
    const out = draw(rig.session, Exercises);
    const title = rig.session.practice.getState().exercise.summary?.title ?? "(none)";
    expect(words(part(out, "exercise-name")[0] as Tag)).toBe(title);
    expect(words(out)).toContain("A minor pentatonic");
    expect(all(out, (t) => t.attrs["data-form"] === "full")).toHaveLength(1);
    expect(all(out, (t) => t.attrs["data-form"] === "still")).toHaveLength(0);
    // One neck, the shared one, drawn for the exercise's own notes; it sits above the tab.
    const necks = all(out, (t) => t.attrs["data-neck"] !== undefined);
    expect(necks).toHaveLength(1);
    expect(all(necks[0] as Tag, (t) => t.attrs["data-marker"] !== undefined).length).toBeGreaterThan(0);
    expect(buttons(out)).toEqual(expect.arrayContaining(["Open in player", "Save to library"]));
  });

  it("has a control for the pattern, the rhythm, the direction and the accents", async () => {
    const out = draw((await sessionRig()).session, Exercises);
    const text = words(out);
    for (const word of ["Pattern", "Rhythm", "Direction", "Accents"]) expect(text).toContain(word);
    expect(byName(out, "select").map((s) => byName(s, "option").length)).toEqual([12, 6]);
  });

  it("shows the picking and the hammer-ons from the start, with what is in them named, in a fold that can still be closed", async () => {
    const out = draw((await sessionRig()).session, Exercises);
    const fold = all(out, (t) => t.name === "details")[0] as Tag;
    expect(fold.attrs.open).toBeDefined();
    expect(words(byName(fold, "summary")[0] as Tag)).toContain("Picking and hammer-ons");
    expect(byName(fold, "input").map((i) => i.attrs.type)).toEqual(["radio", "radio", "checkbox"]);
    expect(words(fold)).toContain("Alternate");
    expect(words(fold)).toContain("Economy");
  });

  it("says why an exercise cannot be made, offers the nearest one, and does not pretend to preview it", async () => {
    const message = "This pattern does not fit this lens. Try another pattern, or a lens with more notes.";
    const session = await shown((s) => ({ exercise: { ...s.exercise, choice: { ...s.exercise.choice, pattern: "thirds" }, summary: null, preview: null, error: message } }));
    const out = draw(session, Exercises);
    expect(words(part(out, "exercise-error")[0] as Tag)).toContain(message);
    expect(buttons(out)).toContain("Use straight notes");
    expect(all(out, (t) => t.name === "a" && t.attrs.href === "#/explore")).toHaveLength(1);
    expect(all(out, (t) => t.attrs["data-form"] !== undefined)).toHaveLength(0);
    expect(all(out, (t) => t.attrs["data-neck"] !== undefined)).toHaveLength(0);
    expect(byName(out, "button").filter((b) => b.attrs.disabled !== undefined).map((b) => words(b))).toEqual(expect.arrayContaining(["Open in player", "Save to library"]));
  });

  it("offers no nearer exercise when the plain one is the one that fails", async () => {
    const session = await shown((s) => ({ exercise: { ...s.exercise, summary: null, preview: null, error: "This lens has no notes to practise. Choose another position or scale." } }));
    const out = draw(session, Exercises);
    expect(buttons(out)).not.toContain("Use straight notes");
    expect(all(out, (t) => t.name === "a" && t.attrs.href === "#/explore")).toHaveLength(1);
  });
});

describe("strumming", () => {
  it("lists the patterns, easiest first, with the chosen one marked", async () => {
    const rig = await sessionRig();
    const out = draw(rig.session, Strumming);
    const radios = byName(part(out, "patterns")[0] as Tag, "input");
    expect(radios).toHaveLength(rig.session.practice.getState().strumming.patterns.length);
    expect(radios.filter((r) => r.attrs.checked !== undefined)).toHaveLength(1);
    expect(radios[0]?.attrs.checked).toBeDefined();
  });

  it("draws the pattern as a grid, the chord as a diagram and the chord's name in a box", async () => {
    const out = draw((await sessionRig()).session, Strumming);
    expect(all(out, (t) => t.attrs["data-strum"] !== undefined)).toHaveLength(1);
    expect(all(out, (t) => t.attrs["data-chord"] !== undefined)).toHaveLength(1);
    expect(byName(out, "input").find((i) => i.attrs.type === "text")?.attrs.value).toBe("Em");
  });

  it("ticks 'I can play this' for a pattern that is done, and says so in the list", async () => {
    const rig = await sessionRig();
    const [first] = rig.session.practice.getState().strumming.patterns;
    const plain = draw(rig.session, Strumming);
    expect(byName(plain, "label").find((l) => words(l).includes("I can play this"))?.children.find((c) => c.name === "input")?.attrs.checked).toBeUndefined();
    rig.session.practice.commands.toggleDone(first?.id ?? "");
    const done = draw(rig.session, Strumming);
    expect(byName(done, "label").find((l) => words(l).includes("I can play this"))?.children.find((c) => c.name === "input")?.attrs.checked).toBeDefined();
    expect(words(part(done, "patterns")[0] as Tag)).toContain("can play this");
  });

  it("has no button of its own to hear the pattern: Start beside the tempo does that", async () => {
    const quiet = draw((await sessionRig()).session, Strumming);
    expect(buttons(quiet)).not.toContain("Hear it");
    expect(buttons(quiet)).not.toContain("Stop");
    const session = await shown((s) => ({ playing: "strumming", strumming: { ...s.strumming, sounding: true } }));
    expect(buttons(draw(session, Strumming))).not.toContain("Stop");
    expect(buttons(draw(session, TempoPanel, { tool: "strumming" }))).toContain("Stop");
  });

  it("says when a pattern cannot be read, keeps the list to choose another from, and has nothing to play", async () => {
    const session = await shown((s) => ({ strumming: { ...s.strumming, grid: { ...s.strumming.grid, slots: [] } } }));
    const out = draw(session, Strumming);
    expect(words(part(out, "pattern-error")[0] as Tag)).toContain("This pattern could not be read");
    expect(all(out, (t) => t.attrs["data-strum"] !== undefined)).toHaveLength(0);
    expect(byName(part(out, "patterns")[0] as Tag, "input").length).toBeGreaterThan(1);
    expect(byName(out, "button").filter((b) => b.attrs.disabled !== undefined).map((b) => words(b))).toEqual(expect.arrayContaining(["Open in player"]));
  });

  it("says when a chord cannot be played in this tuning", async () => {
    const session = await shown((s) => ({ strumming: { ...s.strumming, chord: null, chordName: "C13b9" } }));
    const out = draw(session, Strumming);
    expect(words(out)).toContain("C13b9 cannot be played in this tuning");
    expect(all(out, (t) => t.attrs["data-chord"] !== undefined)).toHaveLength(0);
  });
});

/** A session strumming a progression in a key, and the beat it shows. */
async function progressionShown(preset: string, tonic: "A" | "E" | "G" = "G", mode: "ionian" | "aeolian" = "ionian", beat: { strumChord?: number; strumSlot?: number } = {}): Promise<ScreenSession> {
  const rig = await sessionRig();
  rig.session.shell.commands.setKey({ letter: tonic, accidental: 0 }, mode);
  rig.session.practice.commands.setStrumWhat("progression");
  must(rig.session.practice.commands.setStrumProgression(preset));
  const at = rig.session.practice.beat.get();
  const live = { ...at, strumChord: beat.strumChord ?? null, strumSlot: beat.strumSlot ?? null };
  return { ...rig.session, practice: { ...rig.session.practice, beat: { get: () => live, subscribe: () => () => undefined } } };
}

const chordCells = (out: Tag): Tag[] => byName(labelled(out, "Chords of the progression") as Tag, "li");
const cell = (c: Tag): string => `${words(part(c, "numeral")[0] as Tag)} ${words(part(c, "name")[0] as Tag)}`;

describe("strumming a progression", () => {
  it("offers one chord or a progression, with the one chord chosen at first and its box and diagram as before", async () => {
    const out = draw((await sessionRig()).session, Strumming);
    const choice = byName(out, "fieldset").find((f) => words(f).startsWith("What to strum"));
    expect(byName(choice as Tag, "input").map((i) => i.attrs.checked !== undefined)).toEqual([true, false]);
    expect(words(choice as Tag)).toContain("One chord");
    expect(words(choice as Tag)).toContain("A progression");
    expect(byName(out, "input").find((i) => i.attrs.type === "text")?.attrs.value).toBe("Em");
    expect(labelled(out, "Chords of the progression")).toBeUndefined();
  });

  it("shows the key, the mode and the progression to choose, and no box for a chord", async () => {
    const out = draw(await progressionShown("three-chord"), Strumming);
    const labels = byName(out, "label").map((l) => words(l));
    for (const name of ["Key", "Mode", "Progression"]) expect(labels).toContain(name);
    expect(byName(out, "select")).toHaveLength(3);
    expect(byName(out, "input").filter((i) => i.attrs.type === "text")).toHaveLength(0);
    const choice = byName(out, "fieldset").find((f) => words(f).startsWith("What to strum"));
    expect(byName(choice as Tag, "input").map((i) => i.attrs.checked !== undefined)).toEqual([false, true]);
  });

  it("lists the chords in order with their numerals", async () => {
    const out = draw(await progressionShown("three-chord"), Strumming);
    expect(chordCells(out).map(cell)).toEqual(["I G", "IV C", "V D"]);
  });

  it("writes flat steps and minor numerals as the key has them: the Andalusian cadence in A minor", async () => {
    const out = draw(await progressionShown("andalusian", "A", "aeolian"), Strumming);
    expect(chordCells(out).map(cell)).toEqual(["i Am", "bVII G", "bVI F", "V E"]);
  });

  it("lists twelve bars of blues, one chord to a bar", async () => {
    const out = draw(await progressionShown("twelve-bar-blues", "A"), Strumming);
    expect(chordCells(out).map(cell)).toEqual(["I7 A7", "I7 A7", "I7 A7", "I7 A7", "IV7 D7", "IV7 D7", "I7 A7", "I7 A7", "V7 E7", "IV7 D7", "I7 A7", "V7 E7"]);
  });

  it("marks no chord while silent, and shows the first chord's diagram", async () => {
    const out = draw(await progressionShown("three-chord"), Strumming);
    expect(chordCells(out).filter((c) => all(c, (t) => t.attrs["aria-current"] !== undefined).length > 0)).toHaveLength(0);
    expect(all(out, (t) => t.attrs["data-chord"] !== undefined)).toHaveLength(1);
    expect(words(part(out, "chord-now")[0] as Tag)).toContain("Chord 1 of 3");
  });

  it("marks the chord that sounds with the step, in words as well as in ink, and shows its diagram", async () => {
    const out = draw(await progressionShown("three-chord", "G", "ionian", { strumChord: 1, strumSlot: 2 }), Strumming);
    const marked = chordCells(out).flatMap((c, i) => (all(c, (t) => t.attrs["aria-current"] === "step").length > 0 ? [i] : []));
    expect(marked).toEqual([1]);
    expect(words(chordCells(out)[1] as Tag)).toContain("sounding");
    expect(words(part(out, "chord-now")[0] as Tag)).toContain("Chord 2 of 3");
    expect(words(part(out, "chord-now")[0] as Tag)).toContain("sounding now");
  });

  it("has a real button for each chord, a name of words, and nothing live that follows the clicks", async () => {
    const out = draw(await progressionShown("three-chord", "G", "ionian", { strumChord: 2, strumSlot: 1 }), Strumming);
    const cells = chordCells(out);
    expect(cells.every((c) => byName(c, "button").length === 1)).toBe(true);
    expect(all(out, (t) => t.attrs["aria-live"] !== undefined || t.attrs.role === "status" || t.attrs.role === "alert")).toHaveLength(
      all(draw(await progressionShown("three-chord"), Strumming), (t) => t.attrs["aria-live"] !== undefined || t.attrs.role === "status" || t.attrs.role === "alert").length,
    );
  });

  it("keeps the pattern as the grid, the tick for it, and offers to save and to open it", async () => {
    const out = draw(await progressionShown("three-chord"), Strumming);
    expect(all(out, (t) => t.attrs["data-strum"] !== undefined)).toHaveLength(1);
    expect(byName(part(out, "patterns")[0] as Tag, "input").length).toBeGreaterThan(5);
    expect(buttons(out)).toEqual(expect.arrayContaining(["Open in player", "Save to library"]));
    expect(buttons(out)).not.toContain("Hear it");
    expect(byName(out, "label").some((l) => words(l).includes("I can play this"))).toBe(true);
    expect(byName(out, "label").some((l) => words(l).includes("Say each chord"))).toBe(true);
  });

  it("has no save button and no announcing box when one chord is strummed", async () => {
    const out = draw((await sessionRig()).session, Strumming);
    expect(buttons(out)).not.toContain("Save to library");
    expect(byName(out, "label").some((l) => words(l).includes("Say each chord"))).toBe(false);
  });

  it("says why there is nothing to play, and holds Start and Open in player back", async () => {
    const session = await progressionShown("three-chord");
    const patched = (await fakeSession({ from: session, state: { practice: { strumming: { ...session.practice.getState().strumming, progression: { ...(session.practice.getState().strumming.progression as NonNullable<PracticeState["strumming"]["progression"]>), chords: [], error: "This progression does not exist in this key." } } } } })).session;
    const out = draw(patched, Strumming);
    expect(words(part(out, "progression-error")[0] as Tag)).toContain("does not exist in this key");
    expect(byName(out, "button").filter((b) => b.attrs.disabled !== undefined).map((b) => words(b))).toEqual(expect.arrayContaining(["Open in player", "Save to library"]));
    const start = byName(draw(patched, TempoPanel, { tool: "strumming" }), "button").find((b) => words(b) === "Start strumming");
    expect(start?.attrs["aria-disabled"]).toBe("true");
  });

  it("says when a chord of the progression cannot be played in this tuning", async () => {
    const session = await progressionShown("three-chord");
    const p = session.practice.getState().strumming.progression as NonNullable<PracticeState["strumming"]["progression"]>;
    const patched = (await fakeSession({ from: session, state: { practice: { strumming: { ...session.practice.getState().strumming, progression: { ...p, chords: p.chords.map((c, i) => (i === 0 ? { ...c, diagram: null } : c)) } } } } })).session;
    const out = draw(patched, Strumming);
    expect(words(out)).toContain("G cannot be played in this tuning");
    expect(all(out, (t) => t.attrs["data-chord"] !== undefined)).toHaveLength(0);
  });
});

describe("the log", () => {
  it("on a first visit says there is nothing yet, and has the button to add a session", async () => {
    const out = draw((await sessionRig()).session, Log);
    expect(words(part(out, "empty-log")[0] as Tag)).toContain("Nothing logged yet");
    expect(buttons(out)).toContain("Log a session");
    expect(part(out, "heatmap")).toHaveLength(0);
  });

  it("says that the minutes and what was practised are needed, and leaves the saying of what is wrong to the session", async () => {
    const out = draw((await sessionRig()).session, Log);
    const form = byName(out, "form")[0] as Tag;
    expect(form.attrs.noValidate).toBeDefined();
    const fields = byName(form, "input");
    expect(fields.map((i) => [i.attrs.required, all(out, (t) => t.name === "label" && t.attrs.for === i.attrs.id).map(words)[0]])).toEqual([
      ["", "Minutes"],
      ["", "What you worked on"],
    ]);
    expect(words(form)).toContain("Required");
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
            log: { ...rig.session.practice.getState().log, todayMinutes: 5, bestStreak: 1, nextNote: long, focus: [{ focus: rtl, minutes: 20 }, { focus: long, minutes: 10 }] },
          },
        },
      })
    ).session;
    const screen = draw(session, PracticeScreen);
    expect(byName(part(screen, "next-note")[0] as Tag, "bdi").map(words)).toEqual([long]);
    const log = draw(session, Log);
    expect(byName(part(log, "focus")[0] as Tag, "bdi").map(words)).toEqual([rtl, long]);
    expect(byName(part(log, "best")[0] as Tag, "bdi").map(words)).toEqual([rtl]);
    // The words round them still read in order, as the page does.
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
    const out = draw(r.session, Log);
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
    const rows = byName(part(draw(session, Log), "best")[0] as Tag, "li").map((li) => words(li).replace(/\s+/g, " ").trim());
    expect(rows).toEqual([`${long}: 112 bpm, last played Sunday 20 December`, "Blues in B: 96 bpm"]);
  });

  it("takes today out only when there is something today", async () => {
    const r = await sessionRig();
    const state = r.session.practice.getState();
    const withLog = await shown(() => ({ log: { ...state.log, todayMinutes: 0, bestStreak: 3, streak: 0, heatmap: span(TODAY, (ago) => (ago === 5 ? 30 : 0)) } }));
    const undo = (out: Tag): Tag | undefined => byName(out, "button").find((b) => words(b).startsWith("Take today out"));
    expect(undo(draw(withLog, Log))?.attrs.disabled).toBeDefined();
    const today = await shown(() => ({ log: { ...state.log, todayMinutes: 30, streak: 1, bestStreak: 3, heatmap: span(TODAY, (ago) => (ago === 0 ? 30 : 0)) } }));
    expect(undo(draw(today, Log))?.attrs.disabled).toBeUndefined();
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
    expect(named.get(TODAY)).toBe("Monday 21 December: 25 minutes");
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
  it("shows the note you left for next time above the tools", async () => {
    const r = await sessionRig();
    r.session.practice.commands.setNextSessionNote("bar 12, slower");
    const out = draw(r.session, PracticeScreen);
    expect(words(part(out, "next-note")[0] as Tag)).toContain("bar 12, slower");
    const quiet = draw((await sessionRig()).session, PracticeScreen);
    expect(part(quiet, "next-note")).toHaveLength(0);
  });

  it("has the four tools as tabs, exercises first, strumming next, the metronome after them and the log last, and opens on exercises", async () => {
    const out = draw((await sessionRig()).session, PracticeScreen);
    const tabs = all(out, (t) => t.attrs.role === "tab");
    expect(tabs.map(words)).toEqual(["Exercises", "Strumming", "Metronome", "Log"]);
    expect(tabs.map((t) => t.attrs["aria-selected"])).toEqual(["true", "false", "false", "false"]);
    expect(part(out, "tempo")).toHaveLength(1);
    expect(part(out, "accent-grid")).toHaveLength(0);
    expect(part(out, "exercise-name")).toHaveLength(1);
  });

  it("opens on another tool when it is asked to, and keeps the order", async () => {
    const session = (await sessionRig()).session;
    const out = parse(renderToStaticMarkup(createElement(SessionProvider, { session }, createElement(PracticeScreen, { opens: "metronome" }))));
    expect(all(out, (t) => t.attrs.role === "tab").map((t) => t.attrs["aria-selected"])).toEqual(["false", "false", "true", "false"]);
    expect(part(out, "accent-grid")).toHaveLength(1);
  });

  it("shows what went wrong in a line that is announced", async () => {
    const session = await shown(() => ({ message: "Say what you practised." }));
    const alert = all(draw(session, PracticeScreen), (t) => t.attrs.role === "alert");
    expect(alert.map(words)).toEqual(["Say what you practised."]);
  });

  it("leaves what is about one input to that input, and does not say it twice", async () => {
    const session = await shown(() => ({ message: "Say what you practised.", messageField: "focus" }));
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

  it("is a heading, then the tools", async () => {
    const out = draw((await sessionRig()).session, PracticeScreen);
    expect(byName(out, "h1").map(words)).toEqual(["Practice"]);
  });
});
