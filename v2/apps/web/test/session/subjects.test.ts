import type { NoteName } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import { BLUES, importFixture, must, pendingRig, sessionRig, type SessionRig } from "./rig";

/**
 * Each screen owns its subject (UX-03a, J72): nothing set on one screen changes
 * another, and a subject moves only by a handoff that carries a copy.
 */
const note = (letter: NoteName["letter"], accidental: NoteName["accidental"] = 0): NoteName => ({ letter, accidental });
const label = (k: { tonic: NoteName; mode: string }): string => `${k.tonic.letter}${k.tonic.accidental === 1 ? "#" : k.tonic.accidental === -1 ? "b" : ""} ${k.mode}`;

/** Every owner's key, in words, as its own screen shows it. */
function keys(r: Pick<SessionRig, "session">): Record<"explore" | "strumming" | "builder" | "exercise", string> {
  const { explore, practice, library } = r.session;
  const prog = practice.getState().strumming.progression;
  return {
    explore: label(explore.getState().key),
    strumming: prog === null ? "-" : prog.keyLabel,
    builder: label(library.getState().progression.key),
    exercise: practice.getState().exercise.root.label,
  };
}

describe("no key is shared", () => {
  it("the shell has no key to set", async () => {
    const r = await sessionRig();
    expect("setKey" in r.session.shell.commands).toBe(false);
    expect(Object.keys(r.session.shell.getState().instrument).some((k) => /key|tonic|mode/i.test(k))).toBe(false);
  });

  it("a key set in Practice's strumming leaves Explore, the exercise and the builder as they were", async () => {
    const r = await sessionRig();
    const { practice, explore, library } = r.session;
    practice.commands.setStrumWhat("progression");
    const before = { explore: explore.getState().key, builder: library.getState().progression.key, root: practice.getState().exercise.root.label, title: explore.getState().title };
    practice.commands.setStrumKey(note("E"), "ionian");
    expect(practice.getState().strumming.progression?.keyLabel).toMatch(/^E major/);
    expect(explore.getState().key).toEqual(before.explore);
    expect(explore.getState().title).toBe(before.title);
    expect(library.getState().progression.key).toEqual(before.builder);
    expect(practice.getState().exercise.root.label).toBe(before.root);
  });

  it("a key set in Explore leaves Practice and the builder as they were", async () => {
    const r = await sessionRig();
    const { practice, explore, library } = r.session;
    practice.commands.setStrumWhat("progression");
    const before = keys(r);
    explore.commands.setKey(note("D"), "ionian");
    expect(explore.getState().key).toMatchObject({ tonic: note("D"), mode: "ionian" });
    expect(keys(r)).toEqual({ ...before, explore: label(explore.getState().key) });
    expect(practice.getState().exercise.root.label).toBe(before.exercise);
    expect(library.getState().progression.key).toMatchObject({ tonic: note("A"), mode: "aeolian" });
  });

  it("a key set in the progression builder leaves the others as they were", async () => {
    const r = await sessionRig();
    const { practice, explore, library } = r.session;
    practice.commands.setStrumWhat("progression");
    const before = keys(r);
    library.commands.setProgressionKey(note("G"), "ionian");
    expect(library.getState().progression.key).toMatchObject({ tonic: note("G"), mode: "ionian" });
    expect(library.getState().progression.vm.keyLabel).toMatch(/^G major/);
    expect({ ...keys(r), builder: "" }).toEqual({ ...before, builder: "" });
    expect(explore.getState().key).toMatchObject({ tonic: note("A") });
  });

  it("a piece in Play keeps its own key and writes it nowhere", async () => {
    const r = await sessionRig();
    const id = await importFixture(r, BLUES);
    const before = keys(r);
    must(await r.session.library.commands.openItem(id));
    expect(r.session.play.getState().keyLabel).toMatch(/B/);
    expect(keys(r)).toEqual(before);
  });
});

describe("handoffs carry a copy", () => {
  it("Practice this copies Explore's view, key included; after that the two are independent", async () => {
    const r = await sessionRig();
    const { explore, practice } = r.session;
    explore.commands.setKey(note("E"), "aeolian");
    must(explore.commands.setLens({ type: "scale", scale: "dorian" }));
    must(explore.commands.sendToPractice());
    expect(practice.getState().exercise.lensTitle).toBe(explore.getState().title);
    expect(practice.getState().exercise.root.label).toBe("E");
    explore.commands.setKey(note("G"), "aeolian");
    expect(practice.getState().exercise.root.label).toBe("E");
    practice.commands.setExerciseRoot(note("C"));
    expect(practice.getState().exercise.root.label).toBe("C");
    expect(explore.getState().key.tonic).toEqual(note("G"));
  });

  it("Back to Explore copies the drill's view into Explore, and they are independent again", async () => {
    const r = await sessionRig();
    const { explore, practice } = r.session;
    practice.commands.setExerciseRoot(note("D"));
    explore.commands.setKey(note("A"), "aeolian");
    must(practice.commands.showInExplore());
    expect(explore.getState().key.tonic).toEqual(note("D"));
    explore.commands.setKey(note("F"), "ionian");
    expect(practice.getState().exercise.root.label).toBe("D");
  });

  it("each chord Explore says a scale fits opens that chord in Explore, and only there", async () => {
    const r = await sessionRig();
    const { explore, practice } = r.session;
    expect(explore.getState().detail.fitsChords.length).toBeGreaterThan(0);
    const before = practice.getState().exercise.lensTitle;
    must(explore.commands.showChord("Am7"));
    expect(explore.getState().type).toBe("chord");
    expect(explore.getState().title).toMatch(/Am7|A minor 7/);
    expect(practice.getState().exercise.lensTitle).toBe(before);
    expect(explore.commands.showChord("not a chord")).toMatchObject({ ok: false });
  });
});

describe("links", () => {
  it("an Explore link carries Explore's key and opening it changes Explore only", async () => {
    const maker = await sessionRig();
    maker.session.explore.commands.setKey(note("E"), "aeolian");
    must(await maker.session.explore.commands.copyLink());
    const code = (maker.copied[0] ?? "").split("/").pop() ?? "";
    const r = await sessionRig();
    r.session.practice.commands.setStrumKey(note("D"), "ionian");
    const before = keys(r);
    must(r.session.explore.commands.openLink(code));
    expect(r.session.explore.getState().key.tonic).toEqual(note("E"));
    expect({ ...keys(r), explore: "" }).toEqual({ ...before, explore: "" });
  });

  it("a Practice link carries the drill's key and opening it leaves Explore's view alone", async () => {
    const maker = await sessionRig();
    maker.session.practice.commands.setExerciseRoot(note("C"));
    must(await maker.session.practice.commands.copyLink());
    const code = (maker.copied[0] ?? "").split("/").pop() ?? "";
    const r = await sessionRig();
    const view = r.session.explore.getState().title;
    const key = r.session.explore.getState().key;
    must(r.session.practice.commands.openLink(code));
    expect(r.session.practice.getState().exercise.root.label).toBe("C");
    expect(r.session.explore.getState().title).toBe(view);
    expect(r.session.explore.getState().key).toEqual(key);
  });
});

describe("kept on the device", () => {
  it("first visit: every owner starts in the key the shared one had", async () => {
    const r = await sessionRig();
    expect(keys(r).explore).toBe("A aeolian");
    expect(keys(r).builder).toBe("A aeolian");
    expect(keys(r).exercise).toBe("A");
  });

  it("each owner's subject is there on the next visit, and not on the others' screens", async () => {
    const first = await sessionRig();
    first.session.explore.commands.setKey(note("E"), "aeolian");
    first.session.practice.commands.setStrumKey(note("D"), "ionian");
    first.session.practice.commands.setStrumWhat("progression");
    first.session.library.commands.setProgressionKey(note("G"), "ionian");
    first.session.practice.commands.setExerciseRoot(note("C"));
    await first.session.flush();
    expect([...first.subjects.keys()].sort()).toEqual(expect.arrayContaining(["explore", "practice-exercise", "practice-strumming", "progression"]));
    const next = pendingRig({ subjects: first.subjects });
    await next.session.ready;
    const { explore, practice, library } = next.session;
    expect(explore.getState().key.tonic).toEqual(note("E"));
    expect(practice.getState().exercise.root.label).toBe("C");
    expect(library.getState().progression.key.tonic).toEqual(note("G"));
    practice.commands.setStrumWhat("progression");
    expect(practice.getState().strumming.progression?.keyLabel).toMatch(/^D major/);
  });

  it("garbage in the place it is kept is not believed", async () => {
    const subjects = new Map([["explore", "{nonsense"], ["progression", "42"], ["practice-strumming", '{"key":{"tonic":{"letter":"Q"}}}']]);
    const r = pendingRig({ subjects });
    await r.session.ready;
    expect(keys(r).explore).toBe("A aeolian");
    expect(keys(r).builder).toBe("A aeolian");
  });
});
