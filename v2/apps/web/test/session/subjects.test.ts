import type { NoteName } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import { BLUES, importFixture, must, pendingRig, sessionRig, type SessionRig } from "./rig";

/**
 * Practice shows one view and drills it; the strumming, the builder and a piece in Play
 * each have a key of their own, and nothing set in one changes another (UX-03a, J72).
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
    exercise: practice.getState().exercise.lensTitle,
  };
}

describe("no key is shared", () => {
  it("the shell has no key to set", async () => {
    const r = await sessionRig();
    expect("setKey" in r.session.shell.commands).toBe(false);
    expect(Object.keys(r.session.shell.getState().instrument).some((k) => /key|tonic|mode/i.test(k))).toBe(false);
  });

  it("a key set in the strumming leaves the view, its drill and the builder as they were", async () => {
    const r = await sessionRig();
    const { practice, explore, library } = r.session;
    practice.commands.setStrumWhat("progression");
    const before = { explore: explore.getState().key, builder: library.getState().progression.key, root: practice.getState().exercise.lensTitle, title: explore.getState().title };
    practice.commands.setStrumKey(note("E"), "ionian");
    expect(practice.getState().strumming.progression?.keyLabel).toMatch(/^E major/);
    expect(explore.getState().key).toEqual(before.explore);
    expect(explore.getState().title).toBe(before.title);
    expect(library.getState().progression.key).toEqual(before.builder);
    expect(practice.getState().exercise.lensTitle).toBe(before.root);
  });

  it("a key set for the view is the drill's at once, and leaves the strumming and the builder as they were", async () => {
    const r = await sessionRig();
    const { practice, explore, library } = r.session;
    practice.commands.setStrumWhat("progression");
    const before = keys(r);
    explore.commands.setKey(note("D"), "ionian");
    expect(explore.getState().key).toMatchObject({ tonic: note("D"), mode: "ionian" });
    expect(keys(r)).toEqual({ ...before, explore: label(explore.getState().key), exercise: "D minor pentatonic, box 1 (E shape)" });
    expect(practice.getState().drill.title).toBe("D minor pentatonic, box 1");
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

describe("the view and its drill are one", () => {
  it("each chord a scale is said to fit opens that chord, and the drill is of it", async () => {
    const r = await sessionRig();
    const { explore, practice } = r.session;
    expect(explore.getState().detail.fitsChords.length).toBeGreaterThan(0);
    must(explore.commands.showChord("Am7"));
    expect(explore.getState().type).toBe("chord");
    expect(explore.getState().title).toMatch(/Am7|A minor 7/);
    expect(practice.getState().exercise.lensTitle).toBe(explore.getState().title);
    expect(explore.commands.showChord("not a chord")).toMatchObject({ ok: false });
  });
});

describe("links", () => {
  it("a link carries the key of the view, and opening it changes the view and its drill only", async () => {
    const maker = await sessionRig();
    maker.session.explore.commands.setKey(note("E"), "aeolian");
    must(await maker.session.practice.commands.copyLink());
    const code = (maker.copied[0] ?? "").split("/").pop() ?? "";
    const r = await sessionRig();
    r.session.practice.commands.setStrumKey(note("D"), "ionian");
    const before = keys(r);
    must(r.session.practice.commands.openLink(code));
    expect(r.session.explore.getState().key.tonic).toEqual(note("E"));
    expect(keys(r).exercise).toMatch(/^E minor pentatonic/);
    expect({ ...keys(r), explore: "", exercise: "" }).toEqual({ ...before, explore: "", exercise: "" });
  });
});

describe("kept on the device", () => {
  it("first visit: every owner starts in the key the shared one had", async () => {
    const r = await sessionRig();
    expect(keys(r).explore).toBe("A aeolian");
    expect(keys(r).builder).toBe("A aeolian");
    expect(keys(r).exercise).toMatch(/^A minor pentatonic/);
  });

  it("each owner's subject is there on the next visit, and not with the others", async () => {
    const first = await sessionRig();
    first.session.explore.commands.setKey(note("E"), "aeolian");
    first.session.practice.commands.setStrumKey(note("D"), "ionian");
    first.session.practice.commands.setStrumWhat("progression");
    first.session.library.commands.setProgressionKey(note("G"), "ionian");
    await first.session.flush();
    expect([...first.subjects.keys()].sort()).toEqual(expect.arrayContaining(["explore", "practice-strumming", "progression"]));
    const next = pendingRig({ subjects: first.subjects });
    await next.session.ready;
    const { explore, practice, library } = next.session;
    expect(explore.getState().key.tonic).toEqual(note("E"));
    expect(practice.getState().exercise.lensTitle).toMatch(/^E minor pentatonic/);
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
