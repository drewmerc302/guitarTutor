import type { Profile } from "@gt/contracts";
import { exportProfile, importProfile, PROFILE_LIMITS } from "@gt/persistence";
import { describe, expect, it } from "vitest";
import { must, sessionRig, type SessionRig } from "./rig";

// A profile over one of the reader's limits is put aside at the next start: settings, practice log and all.
// So whatever a player types or pastes, what is stored has to be readable again.

const WORDS: [string, string][] = [
  ["very long", "practice ".repeat(2_000)],
  ["two units a letter", "\u{1F3B8}".repeat(3_000)],
  ["a word of the language itself", "constructor"],
  ["another one", "__proto__"],
  ["control and direction characters", "a\u0000b\u202Ec\u200Fd"],
  ["only what cannot be shown", "\u202E\u200F"],
];

async function stored(r: SessionRig): Promise<Profile> {
  // A setting is changed too, so that there is a stored profile also when what was typed is refused.
  r.session.shell.commands.setLatency(40);
  await r.session.flush();
  return (await r.storage.loadProfile()) as Profile;
}

async function readable(r: SessionRig): Promise<void> {
  const profile = await stored(r);
  const read = importProfile(exportProfile(profile));
  expect(read.ok ? "readable" : read.message).toBe("readable");
  // And the next visit starts with it.
  const next = await sessionRig({ storage: r.storage });
  expect(next.session.shell.getState().storageNotice).toBeNull();
  expect(next.session.library.getState().total).toBe(r.session.library.getState().total);
}

describe("what is stored can be read again", () => {
  it.each(WORDS)("the note for next time: %s", async (_, text) => {
    const r = await sessionRig();
    r.session.practice.commands.setNextSessionNote(text);
    await readable(r);
  });

  it("the note keeps its lines and everything up to the limit", async () => {
    const r = await sessionRig();
    r.session.practice.commands.setNextSessionNote(`one\ntwo\n${"x".repeat(10_000)}`);
    const note = (await stored(r)).practice.nextNote ?? "";
    expect(note.startsWith("one\ntwo\nxxx")).toBe(true);
    expect(note).toHaveLength(PROFILE_LIMITS.noteChars);
  });

  it.each(WORDS)("what was practised: %s", async (_, text) => {
    const r = await sessionRig();
    r.session.practice.commands.logSession(20, text);
    await readable(r);
  });

  it("a word of the language itself is refused, or logged under a name that can be stored", async () => {
    const r = await sessionRig();
    const outcome = r.session.practice.commands.logSession(20, "constructor");
    if (outcome.ok) expect(Object.values((await stored(r)).practice.focusMinutes)).toEqual([20]);
    else expect(outcome.message).not.toBe("");
  });

  it.each(WORDS)("the name of a saved lens, given and changed: %s", async (_, text) => {
    const r = await sessionRig();
    must(r.session.explore.commands.saveLens(text));
    must(r.session.explore.commands.saveLens("Mine"));
    const id = r.session.library.getState().rows.find((i) => i.title === "Mine")?.id ?? "";
    await r.session.library.commands.renameItem(id, text);
    await readable(r);
  });

  it("as many saved lenses as can be read, and not one more", async () => {
    const r = await sessionRig();
    for (let i = 0; i < PROFILE_LIMITS.savedLenses; i++) must(r.session.explore.commands.saveLens(`Lens ${String(i)}`));
    const refused = r.session.explore.commands.saveLens("One too many");
    expect(refused).toMatchObject({ ok: false, reason: "library-full" });
    expect((await stored(r)).savedLenses).toHaveLength(PROFILE_LIMITS.savedLenses);
    // Putting back a deleted one never goes over it either.
    const first = r.session.library.getState().rows[0]?.id ?? "";
    must(await r.session.library.commands.deleteItem(first));
    must(r.session.explore.commands.saveLens("In its place"));
    expect(await r.session.library.commands.restoreItem(first)).toMatchObject({ ok: false, reason: "library-full" });
    expect(r.session.library.getState().deleted.map((x) => x.row.id)).toEqual([first]);
    await readable(r);
  });
});
