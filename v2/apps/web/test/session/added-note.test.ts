import { describe, expect, it } from "vitest";
import { noteMs, toastMs } from "../../src/session";
import { BLUES, importFixture, must, sessionRig } from "./rig";

/**
 * The note after a file is added (UX-12b): small, under the top bar, and with
 * Undo, which takes the file out again and goes back to where the player was.
 * J58 stands: it is at the top of the window, and it goes by itself.
 */
describe("the Added note", () => {
  it("says what was added and offers to undo it; other messages offer nothing", async () => {
    const r = await sessionRig();
    await importFixture(r, BLUES);
    expect(r.session.shell.getState().toast).toMatchObject({ text: expect.stringMatching(/^Added /) as unknown, undo: true });
    r.session.shell.commands.dismissToast();
    must(r.session.explore.commands.saveLens("Morning box"));
    expect(r.session.shell.getState().toast?.undo ?? false).toBe(false);
    expect(await r.session.shell.commands.undoToast()).toMatchObject({ ok: false });
  });

  it("stays long enough to reach Undo, longer than a message that only tells", () => {
    expect(noteMs("Added Minor blues in B")).toBeGreaterThanOrEqual(8000);
    expect(noteMs("Added Minor blues in B")).toBeGreaterThan(toastMs("Added Minor blues in B"));
  });

  it("Undo takes the file out of the Library, leaves nothing to put back, and the note goes", async () => {
    const r = await sessionRig();
    const id = await importFixture(r, BLUES);
    must(await r.session.shell.commands.undoToast());
    const library = r.session.library.getState();
    expect(library.rows.map((row) => row.id)).not.toContain(id);
    expect(library.removed).toEqual([]);
    expect(r.session.shell.getState().toast).toBeNull();
    expect(await r.storage.loadFile(id)).toBeUndefined();
  });

  it("Undo goes back to where the player was when the file was added, and closes the piece if it was opened", async () => {
    const r = await sessionRig();
    r.session.enterScreen("library");
    const id = await importFixture(r, BLUES);
    must(await r.session.library.commands.openItem(id));
    expect(r.session.shell.getState().screen).toBe("play");
    must(await r.session.shell.commands.undoToast());
    expect(r.session.shell.getState().screen).toBe("library");
    expect(r.session.play.getState().status).not.toBe("ready");
  });
});
