import { describe, expect, it } from "vitest";
import { presetName, sameInstrument } from "../../src/session/tuning";
import { BLUES, importFixture, must, sessionRig } from "./rig";

const STANDARD = [64, 59, 55, 50, 45, 40];
const instrument = (tuning: number[], capo = 0) => ({ tuning, capo, frets: 24 - capo });

describe("tuning names", () => {
  it("names the preset whose strings these are", () => {
    expect(presetName(STANDARD)).toBe("Standard (EADGBE)");
    expect(presetName([64, 59, 55, 50, 45, 38])).toBe("Drop D");
  });

  it("names a preset also when the file writes its strings an octave away", () => {
    expect(presetName(STANDARD.map((m) => m + 12))).toBe("Standard (EADGBE)");
    expect(presetName(STANDARD.map((m) => m - 12))).toBe("Standard (EADGBE)");
  });

  it("has no name for strings that are none of them", () => {
    expect(presetName([64, 59, 55, 50, 45, 41])).toBeUndefined();
    expect(presetName([64, 59, 55])).toBeUndefined();
  });

  it("compares the strings and the capo, not the words", () => {
    expect(sameInstrument(instrument(STANDARD), instrument(STANDARD.map((m) => m + 12)))).toBe(true);
    expect(sameInstrument(instrument(STANDARD), instrument(STANDARD, 2))).toBe(false);
    expect(sameInstrument(instrument(STANDARD), instrument([64, 59, 55, 50, 45, 38]))).toBe(false);
    expect(sameInstrument(instrument(STANDARD), instrument([64, 59, 55, 50, 45]))).toBe(false);
  });
});

describe("shell: the song's tuning against yours", () => {
  it("is the same for a song in standard tuning, and says nothing about yours", async () => {
    const r = await sessionRig();
    must(await r.session.play.commands.openItem(await importFixture(r, BLUES)));
    const { instrument } = r.session.shell.getState();
    expect(instrument.locked).toBe(true);
    expect(instrument.ownSame).toBe(true);
    expect(instrument.tuningLabel).toBe("Standard (EADGBE)");
  });

  it("differs while the song has other strings or another capo, and is the same again when yours match", async () => {
    const r = await sessionRig();
    must(await r.session.play.commands.openItem(await importFixture(r, "drop-d-capo2")));
    expect(r.session.shell.getState().instrument.ownSame).toBe(false);
    r.session.enterScreen("library");
    must(r.session.shell.commands.setTuning("drop-d"));
    must(r.session.shell.commands.setCapo(2));
    must(await r.session.play.commands.openItem(await importFixture(r, "drop-d-capo2")));
    expect(r.session.shell.getState().instrument.ownSame).toBe(true);
  });

  it("is true when nothing is held", async () => {
    const r = await sessionRig();
    expect(r.session.shell.getState().instrument.ownSame).toBe(true);
  });
});
