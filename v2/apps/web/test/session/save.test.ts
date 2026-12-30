import { describe, expect, it } from "vitest";
import type { Session } from "../../src/session";
import { must, sessionRig, pendingRig } from "./rig";

/** What each page is set up with, away from what it opens on, and what of it has to be there again. */
const PAGES: Record<string, { set(s: Session): void; shown(s: Session): unknown }> = {
  scales: {
    set(s) {
      must(s.explore.commands.setPositionSystem("caged"));
      s.explore.commands.stepPosition(1);
      s.practice.commands.setExercise({ pattern: "thirds", rhythm: "triplets" });
      s.practice.commands.setTrainer({ step: 5, everyBars: 4, target: 140 });
    },
    shown: (s) => [s.explore.getState().title, s.practice.getState().exercise.choice, s.practice.getState().metronome.trainer],
  },
  chords: {
    set(s) {
      must(s.explore.commands.showChord("Dm7"));
      must(s.explore.commands.setLowestNote("any"));
      s.explore.commands.stepVoicing(1);
      s.explore.commands.stepVoicing(1);
      must(s.practice.commands.setPattern("S04"));
    },
    shown: (s) => [s.explore.getState().title, s.explore.getState().lowestNote, s.explore.getState().markers.map((m) => [m.string, m.fret]), s.practice.getState().strumming.patternId],
  },
  triads: {
    set(s) {
      must(s.explore.commands.setStringSet([2, 3, 4]));
      s.explore.commands.pairTriads(1);
    },
    shown: (s) => [s.explore.getState().title, s.explore.getState().triads?.pair, s.explore.getState().markers.map((m) => [m.string, m.fret])],
  },
  arpeggios: { set: (s) => s.explore.commands.stepPosition(1), shown: (s) => s.explore.getState().title },
  intervals: { set: (s) => void must(s.explore.commands.pickInterval("b7")), shown: (s) => s.explore.getState().title },
  progressions: {
    set(s) {
      must(s.practice.commands.setStrumProgression("andalusian"));
      s.practice.commands.setBandPart("drums", { on: true, level: 60 });
    },
    shown: (s) => [s.practice.getState().strumming.progression.title, s.practice.getState().strumming.band.parts],
  },
  keys: {
    set: (s) => void must(s.practice.commands.setKeys({ thing: { kind: "chord", quality: "m7", shape: "E", pace: 2 }, order: "fifths" })),
    shown: (s) => s.practice.getState().keys.choice,
  },
};

describe("the one Save of a page", () => {
  it.each(Object.keys(PAGES))("%s: keeps it all, with the tempo and the tuning, and opens on its page as it was", async (topic) => {
    const page = PAGES[topic];
    if (page === undefined) throw new Error(topic);
    const first = await sessionRig();
    const { practice, shell } = first.session;
    practice.commands.openTopic(topic as "scales");
    must(shell.commands.setCapo(2));
    page.set(first.session);
    practice.commands.setTempo(97);
    const shown = page.shown(first.session);
    expect(practice.getState().kept).toBe("open");
    must(practice.commands.save());
    expect(practice.getState().kept).toBe("saved");
    // Again adds nothing.
    must(practice.commands.save());
    expect(first.session.library.getState().shelves.saved.count).toBe(1);
    await first.session.flush();

    const again = (await sessionRig({ storage: first.storage })).session;
    must(again.shell.commands.setCapo(0));
    again.practice.commands.openTopic("metronome");
    expect(again.practice.getState().kept).toBeNull();
    must(await again.library.commands.openItem(again.library.getState().shelves.saved.last[0]?.id ?? ""));
    expect([again.practice.getState().topic, again.practice.getState().kept, page.shown(again)]).toEqual([topic, "saved", shown]);
    expect(again.shell.getState().instrument.capo).toBe(2);
    // An interval is heard at a pace of its own.
    if (topic === "intervals") return;
    expect(again.practice.getState().tempo).toBe(97);
    again.practice.commands.setTempo(98);
    expect(again.practice.getState().kept).toBe("open");
    // It is put in the one it was opened from, which can be undone.
    must(again.practice.commands.save());
    expect(again.practice.getState().kept).toBe("saved");
    expect(again.library.getState().shelves.saved.count).toBe(1);
    must(await again.shell.commands.undoToast());
    expect(again.practice.getState().kept).toBe("open");
  });

  it("stays the one the player named, whatever is changed in it, until another is chosen", async () => {
    const { session } = await sessionRig();
    const { library, practice, shell } = session;
    const titles = () => library.getState().rows.filter((r) => r.kind === "progression").map((r) => r.title);
    const shown = () => practice.getState().strumming.progression;
    practice.commands.openTopic("progressions");
    must(practice.commands.save("Song from the car"));
    const id = shown().savedId;
    expect(shown().saved).toEqual([{ id, title: "Song from the car" }]);
    // A preset at first: with another chord it is the player's own progression, and still that song.
    must(practice.commands.addProgressionChord("Bm"));
    practice.commands.setStrumKey({ letter: "G", accidental: 0 }, "ionian");
    expect(shown()).toMatchObject({ presetId: "own", savedId: id, name: "Song from the car" });
    must(practice.commands.save());
    expect(titles()).toEqual(["Song from the car"]);
    // Another one has a name of its own, and is the one that is on the page from then on.
    practice.commands.setTempo(97);
    expect(practice.commands.save(" ").ok).toBe(false);
    must(practice.commands.save("Faster"));
    expect(practice.getState().from).toEqual({ title: "Faster", named: true, next: "Faster 2" });
    expect(shown().saved).toHaveLength(2);
    practice.commands.openSavedProgression(id ?? "");
    await Promise.resolve();
    // Cleared, it is a new one; the Undo of that brings the song back.
    practice.commands.clearProgression();
    expect(practice.getState().from).toBeNull();
    must(await shell.commands.undoToast());
    expect(shown().savedId).toBe(id);
    must(practice.commands.setStrumProgression("three-chord"));
    expect(practice.getState().from).toBeNull();
    practice.commands.openSavedProgression(id ?? "");
    await Promise.resolve();
    expect(shown().boxes.map((b) => b.name)).toEqual(["G", "C", "D", "Am"]);
  });

  it("lets a title that the app made follow the chords", async () => {
    const { session } = await sessionRig();
    const { library, practice } = session;
    practice.commands.openTopic("progressions");
    practice.commands.clearProgression();
    must(practice.commands.addProgressionChord("G"));
    must(practice.commands.addProgressionChord("Em"));
    must(practice.commands.save());
    must(practice.commands.addProgressionChord("C"));
    expect(practice.getState().strumming.progression).toMatchObject({ name: "Your progression", savedId: null });
    must(practice.commands.save());
    expect(library.getState().rows.filter((r) => r.kind === "progression").map((r) => r.title)).toEqual([expect.stringMatching(/^G Em C in /)]);
  });

  it("goes by its name in the drills to pick up again, counts as played once it sounds, and goes with it", async () => {
    const { session } = await sessionRig();
    const { library, practice } = session;
    must(practice.commands.changeDrill("strumming"));
    must(practice.commands.save("Song from the car"));
    const row = () => library.getState().rows.find((r) => r.kind === "progression");
    const id = row()?.id ?? "";
    must(practice.commands.changeDrill("click"));
    must(await library.commands.openItem(id));
    expect(row()?.lastPlayed).toBeNull();
    must(practice.commands.start("strumming"));
    practice.commands.stop();
    expect(row()?.lastPlayed).not.toBeNull();
    const again = () => practice.getState().hub.recent.map((r) => r.title);
    expect(again()).toEqual(["Song from the car"]);
    must(await library.commands.renameItem(id, "The car one"));
    expect(again()).toEqual(["The car one"]);
    must(await library.commands.deleteItem(id));
    expect(again()).toEqual([]);
    must(await library.commands.restoreItem(id));
    expect(again()).toEqual(["The car one"]);
    // A set that was deleted at once waits on the page it was deleted from.
    must(practice.commands.save("Another"));
    must(await library.commands.deleteItems(library.getState().rows.filter((r) => r.kind !== "song").map((r) => r.id)));
    expect(library.getState().removed?.kind).not.toBe("song");
  });
});

it("names what was saved before the Library is read, and an early press on it waits", async () => {
  const first = await sessionRig();
  first.session.practice.commands.openTopic("scales");
  must(first.session.practice.commands.save());
  await first.session.flush();
  const { front } = first.session.library.getState();
  expect(front).toMatchObject({ savedCount: 1, saved: [{ source: "Exercise" }] });

  const { library } = pendingRig({ storage: first.storage, subjects: first.subjects }).session;
  expect(library.getState()).toMatchObject({ status: "loading", front });
  must(await library.commands.openItem(front.saved[0]?.id ?? ""));
  expect(library.getState()).toMatchObject({ status: "ready", front });
  // What was kept makes no sense: an empty Library until it is read.
  expect(pendingRig({ subjects: new Map([["front", "{\"songs\":[1,{}]"]]) }).session.library.getState().front).toEqual({ songs: [], saved: [], savedCount: 0 });
});
