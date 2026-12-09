import { describe, expect, test } from "vitest";
import type { Lens } from "@gt/contracts";
import { lensTitle } from "../../src/resolve/index.js";
import { chordLens, key, lens, note } from "./helpers.js";

describe("lensTitle", () => {
  test('LE-6 B minor pentatonic box 1 reads "B minor pentatonic, box 1 (E shape)"', () => {
    const l = lens(key("B", "aeolian"), { scale: "minor-pentatonic", position: { system: "box", id: "box-1" } });
    expect(lensTitle(l)).toBe("B minor pentatonic, box 1 (E shape)");
  });

  test("LE-6 box letters follow E, D, C, A, G", () => {
    const k = key("B", "aeolian");
    const title = (n: number) =>
      lensTitle(lens(k, { scale: "minor-pentatonic", position: { system: "box", id: `box-${n}` } }));
    expect(title(2)).toBe("B minor pentatonic, box 2 (D shape)");
    expect(title(3)).toBe("B minor pentatonic, box 3 (C shape)");
    expect(title(4)).toBe("B minor pentatonic, box 4 (A shape)");
    expect(title(5)).toBe("B minor pentatonic, box 5 (G shape)");
  });

  test("spells the tonic by the key and uses the key's mode when no scale is set", () => {
    expect(lensTitle(lens(key("F", "ionian", 1)))).toBe("F# ionian");
    expect(lensTitle(lens(key("B", "dorian", -1), { scale: "major-pentatonic" }))).toBe("Bb major pentatonic");
  });

  test("other position systems", () => {
    const k = key("A", "aeolian");
    expect(lensTitle(lens(k, { position: { system: "caged", id: "G" } }))).toBe("A aeolian, G shape");
    expect(lensTitle(lens(k, { position: { system: "3nps", id: "3nps-3" } }))).toBe("A aeolian, 3NPS 3");
    expect(lensTitle(lens(k, { position: { system: "window", loFret: 5, hiFret: 8 } }))).toBe(
      "A aeolian, frets 5 to 8",
    );
    expect(lensTitle(lens(k, { position: { system: "window" } }))).toBe("A aeolian");
    expect(lensTitle(lens(k, { position: { system: "box", id: "box-9" } }))).toBe("A aeolian");
    expect(lensTitle(lens(k, { position: { system: "caged" } }))).toBe("A aeolian");
  });

  test("a box on a 7-string reads the letter of that instrument", () => {
    const seven = { tuning: [64, 59, 55, 50, 45, 40, 35], capo: 0, frets: 24 };
    const l = lens(key("A", "aeolian"), { scale: "minor-pentatonic", position: { system: "box", id: "box-1" } });
    expect(lensTitle(l, seven)).not.toBe(lensTitle(l));
    expect(lensTitle(l, seven)).toMatch(/^A minor pentatonic, box 1 \([CAGED] shape\)$/);
  });

  test("the octave shift is not part of the title", () => {
    const k = key("A", "aeolian");
    const at = (octave?: number) =>
      lens(k, {
        scale: "minor-pentatonic",
        position: { system: "box", id: "box-1", ...(octave === undefined ? {} : { octave }) },
      });
    expect(lensTitle(at(1))).toBe(lensTitle(at()));
    expect(lensTitle(at(1))).toBe("A minor pentatonic, box 1 (E shape)");
  });

  test("chord lenses and overlays", () => {
    const k = key("A", "aeolian");
    expect(lensTitle(chordLens(k, "A", "m7"))).toBe("Am7 chord");
    expect(lensTitle(lens(k, { chord: { root: note("E"), quality: "maj", bass: note("G", 1) } }))).toBe(
      "E/G# chord",
    );
    const over = lens(k, { scale: "minor-pentatonic", chord: { root: note("A"), quality: "m7" } });
    expect(lensTitle(over)).toBe("A minor pentatonic over Am7");
    const both: Lens = { ...lens(k, { scale: "minor-pentatonic" }), overlay: chordLens(k, "A", "m7") };
    expect(lensTitle(both)).toBe("A minor pentatonic + Am7 chord");
  });
});
