import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { Circle, circleStep } from "../../src/screens/practice/Circle";
import type { KeyMode } from "@gt/contracts";
import type { CircleWedge } from "../../src/session";
import { TONICS } from "../../src/session/music";
import { sessionRig } from "../session/rig";
import { byName, byRole, draw, nameOf } from "../library/support/draw";

const rig = async () => (await sessionRig()).session;

const lit = (circle: readonly CircleWedge[]) => circle.filter((w) => w.chord !== null);

describe("the circle of fifths", () => {
  it("lights the seven chords of every major and minor key on the list, spelled as their chips", async () => {
    const session = await rig();
    for (const mode of ["ionian", "aeolian"] as const) {
      for (const { note, label } of TONICS) {
        session.practice.commands.setStrumKey(note, mode);
        const { circle, palette } = session.practice.getState().strumming.progression;
        const key = `${label} ${mode}`;
        expect(lit(circle), key).toHaveLength(7);
        expect(lit(circle).map((w) => `${w.chord?.name ?? ""} ${w.chord?.numeral ?? ""}`).sort(), key).toEqual(palette.map((c) => `${c.name} ${c.numeral}`).sort());
        const home = circle.filter((w) => w.home);
        expect(home.map((w) => w.chord?.name), key).toEqual([palette[0]?.name]);
      }
    }
  });

  it("moves to any other major or minor with the Key list's own spelling, and leaves an unlit diminished chord alone", async () => {
    const session = await rig();
    session.practice.commands.setStrumKey({ letter: "A", accidental: 0 }, "aeolian");
    const circle = session.practice.getState().strumming.progression.circle;
    expect(circle).toHaveLength(36);
    expect(circle.filter((w) => w.ring === "major").map((w) => w.words.split(" ")[0])).toEqual(TONICS.map((t) => t.label));
    expect(circle.filter((w) => w.ring === "dim" && w.chord === null).every((w) => w.moveTo === null)).toBe(true);
    for (const w of circle) {
      if (w.moveTo === null) continue;
      session.practice.commands.setStrumKey(w.moveTo.tonic, w.moveTo.mode);
      const { key, palette, circle: after } = session.practice.getState().strumming.progression;
      const listed = key.tonics.find((t) => t.note.letter === key.tonic.letter && t.note.accidental === key.tonic.accidental)?.label;
      expect(w.words.startsWith(`${listed ?? ""} `), w.words).toBe(true);
      // The wedge pressed is now the key's own chord, under the same name.
      expect(after.find((x) => x.ring === w.ring && x.at === w.at)?.home, w.words).toBe(true);
      expect(palette[0]?.name, w.words).toBe(w.text);
    }
  });

  it("lights the chords it has a place for in a mode with augmented ones", async () => {
    const session = await rig();
    for (const mode of ["harmonic-minor", "lydian-augmented", "locrian"] as KeyMode[]) {
      session.practice.commands.setStrumKey({ letter: "A", accidental: 0 }, mode);
      const { circle, palette } = session.practice.getState().strumming.progression;
      expect(lit(circle).map((w) => w.chord?.name).sort(), mode).toEqual(palette.map((c) => c.name).filter((n) => !n.endsWith("aug")).sort());
    }
  });

  it("goes round a ring and between rings with the arrow keys, passing over what is not a control", async () => {
    const session = await rig();
    session.practice.commands.setStrumKey({ letter: "C", accidental: 0 }, "ionian");
    const circle = session.practice.getState().strumming.progression.circle;
    const at = (text: string): number => circle.findIndex((w) => w.text === text);
    const go = (from: string, key: string): string => circle[circleStep(circle, at(from), key)]?.text ?? "";
    expect(go("C", "ArrowRight")).toBe("G");
    expect(go("C", "ArrowLeft")).toBe("F");
    expect(go("C", "ArrowUp")).toBe("C");
    expect(go("C", "ArrowDown")).toBe("Am");
    expect(go("Am", "ArrowDown")).toBe("B°");
    expect(go("Em", "ArrowDown")).toBe("B°");
    expect(go("B°", "ArrowRight")).toBe("B°");
    expect(go("B°", "ArrowUp")).toBe("Am");
    expect(go("F#", "Home")).toBe("C");
  });

  it("is one stop for Tab, on the key's own chord, and names each control by what a press does", async () => {
    const session = await rig();
    session.practice.commands.setStrumKey({ letter: "A", accidental: 0 }, "aeolian");
    const { circle, keyLabel } = session.practice.getState().strumming.progression;
    const { tag, text } = await draw(createElement(Circle, { wedges: circle, keyLabel, onAdd: () => undefined, onMove: () => undefined }), { from: session });
    const svg = byName(tag, "svg").find((s) => s.attrs["aria-label"] === "Circle of fifths");
    if (svg === undefined) throw new Error("no circle");
    const controls = byRole(svg, "button");
    // Twelve majors, twelve minors, and the one diminished chord of the key.
    expect(controls).toHaveLength(25);
    expect(controls.filter((c) => c.attrs.tabindex === "0").map((c) => c.attrs["aria-label"])).toEqual(["A minor, i, add to the progression"]);
    const names = controls.map(nameOf);
    expect(names).toEqual(expect.arrayContaining(["F major, bVI, add to the progression", "D major, move to this key", "B diminished, ii°, add to the progression"]));
    expect(text).toContain("Capital numerals are major, small ones minor, ° diminished.");
    expect(text).toContain("The lit chords belong to A minor");
  });
});
