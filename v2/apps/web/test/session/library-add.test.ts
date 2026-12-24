import { describe, expect, it } from "vitest";
import { MAX_FILE_BYTES } from "../../src/session/host/protocol";
import { BLUES, fixtureFile, must, sessionRig } from "./rig";

type Rig = Awaited<ReturnType<typeof sessionRig>>;

/** Reads a fixture and leaves it at the confirm step. */
async function read(r: Rig, name = BLUES): Promise<void> {
  must(await r.session.library.commands.importFile(fixtureFile(name)));
}

const toast = (r: Rig): { text: string; undo?: boolean } | null => r.session.shell.getState().toast;

/**
 * Adding a file (UX-10a): the note says "to your Library"; a single file can
 * be opened in Play at once, with Undo going back; a run of files is told about
 * once and opens nothing.
 */
describe("adding a file", () => {
  it("says what was added and where, and stays where it was", async () => {
    const r = await sessionRig();
    r.session.enterScreen("library");
    await read(r);
    const added = await r.session.library.commands.acceptImport();
    must(added);
    expect(toast(r)?.text).toMatch(/^Added .+ to your Library$/);
    expect(r.session.shell.getState().screen).toBe("library");
  });

  it("opens in Play when asked to, and Undo takes it out and goes back", async () => {
    const r = await sessionRig();
    r.session.enterScreen("library");
    await read(r);
    const added = await r.session.library.commands.acceptImport("open");
    must(added);
    expect(r.session.shell.getState().screen).toBe("play");
    expect(r.session.play.getState().status).toBe("ready");
    expect(toast(r)).toMatchObject({ text: expect.stringMatching(/^Added .+ to your Library$/) as unknown, undo: true });
    must(await r.session.shell.commands.undoToast());
    expect(r.session.shell.getState().screen).toBe("library");
    expect(r.session.library.getState().total).toBe(0);
  });

  it("says nothing of its own when quiet, and one note counts the files that were added", async () => {
    const r = await sessionRig();
    r.session.enterScreen("library");
    const ids: string[] = [];
    for (const name of [BLUES, "drop-d-capo2", "hammer-pull"]) {
      await read(r, name);
      const added = await r.session.library.commands.acceptImport("quiet");
      must(added);
      expect(toast(r)).toBeNull();
      ids.push(added.id ?? "");
    }
    r.session.library.commands.noteAdded(ids);
    expect(toast(r)).toMatchObject({ text: "Added 3 files to your Library", undo: true });
    expect(r.session.shell.getState().screen).toBe("library");
    must(await r.session.shell.commands.undoToast());
    expect(r.session.library.getState().total).toBe(0);
    expect(r.session.library.getState().removed).toEqual([]);
  });

  it("names the file when the run added one, and says nothing when it added none", async () => {
    const r = await sessionRig();
    await read(r);
    const added = await r.session.library.commands.acceptImport("quiet");
    r.session.library.commands.noteAdded([added.id ?? ""]);
    expect(toast(r)?.text).toMatch(/^Added .+ to your Library$/);
    r.session.shell.commands.dismissToast();
    r.session.library.commands.noteAdded([]);
    expect(toast(r)).toBeNull();
  });
});

describe("library: a file over the limit", () => {
  it("is refused by its size alone, before any of it is read", async () => {
    const r = await sessionRig();
    const huge = { name: "huge.gp5", size: MAX_FILE_BYTES + 1, arrayBuffer: () => Promise.reject(new Error("it was read")) } as unknown as File;
    expect((await r.session.library.commands.importFile(huge)).ok).toBe(false);
    expect(r.session.library.getState().importing.vm).toMatchObject({ status: "failed", failure: "file-too-large" });
  });
});
