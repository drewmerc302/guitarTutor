import { describe, expect, it } from "vitest";
import { KEY_MAP } from "../../src/session/keymap";
import { MODES } from "../../src/session/music";
import { LENSES_FULL } from "../../src/session/typed";
import { replaceWords } from "../../src/shell/words";
import { must, sessionRig } from "./rig";

/**
 * The words the session gives a person (UX-11a, ledger J68). The code keeps
 * "lens" and "stage" as names of its own; what is read or heard says "view",
 * "shape" and "stand view".
 */
describe("the words a person reads", () => {
  it("names the stand view in the list of keys", () => {
    expect(KEY_MAP.find((b) => b.action === "toggle-stage")?.label).toBe("Stand view on or off.");
  });

  it("calls the two common modes major and minor, as the bar does", () => {
    expect(MODES.slice(0, 2).map((m) => m.label)).toEqual(["Major", "Minor"]);
    expect(MODES.map((m) => m.label).filter((l) => l === "Ionian" || l === "Aeolian")).toEqual([]);
  });

  it("says saved views where the Library is full and where a copy replaces the profile", () => {
    expect(LENSES_FULL).toMatch(/saved views and is full/);
    expect(replaceWords()).toContain("saved views");
  });

  it("refuses in Explore with the words of the screen", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    must(commands.setLens({ type: "scale", scale: "dorian" }));
    expect(commands.setPositionSystem("box")).toMatchObject({ ok: false, message: "The choice Boxes does not fit this view." });
    expect(commands.setStringSet([1, 2, 3])).toMatchObject({ ok: false, message: "String sets are for triads. Show triads first." });
    expect(commands.showVoicing("maj", 0)).toMatchObject({ ok: false, message: "Shapes are for a chord. Show a chord first." });
    expect(commands.openSavedLens("nothing")).toMatchObject({ ok: false, message: "That saved view is no longer in the Library." });
  });

  it("lists a saved view in the Library as a saved view", async () => {
    const { session } = await sessionRig();
    must(session.explore.commands.saveLens("Morning box"));
    const row = session.library.getState().rows.find((r) => r.title === "Morning box");
    expect(row?.source).toBe("Saved view");
  });
});
