import { describe, expect, test } from "vitest";
import type { HandPosition } from "@gt/contracts";
import { listFixtures, loadFixture } from "@gt/testkit";
import { handPositions, inferFingers } from "../../src/hand/index.js";
import { compileFixture } from "./helpers.js";

/**
 * Notes where a fixture's hand-annotated fingering deliberately differs from the rule of
 * 02 section 5.3, as documented in that fixture's `derivation.md`. Nothing else may differ.
 */
const DOCUMENTED_DIFFERENCES: Record<string, string[]> = {
  // derivation.md "Fingering": the legato slide origin 9600/3 (fret 7 to 9) is played with the
  // ring finger sliding up, so it is annotated 3, not fret - anchor + 1 = 1. 55 of 56 agree.
  "blues-12bar-bm": ["9600/3"],
};

/** Hand positions stated in a fixture's `derivation.md`. */
const DERIVED_HANDS: Record<string, HandPosition[]> = {
  "blues-12bar-bm": [
    { startTick: 0, endTick: 15360, anchorFret: 7, span: 4 },
    { startTick: 15360, endTick: 30720, anchorFret: 12, span: 4 },
    { startTick: 30720, endTick: 46080, anchorFret: 7, span: 4 },
  ],
};

const withFingering = listFixtures().filter((name) => loadFixture(name).fingering !== undefined);

describe("hand: fixtures with hand-derived fingering", () => {
  test("at least one fixture carries expected.fingering.json", () => {
    expect(withFingering.length).toBeGreaterThan(0);
  });

  for (const name of withFingering) {
    test(`${name}: inferred fingers match expected.fingering.json`, () => {
      const expected = loadFixture(name).fingering?.events ?? [];
      const tl = compileFixture(name);
      const out = inferFingers(tl, handPositions(tl));
      const byId = new Map(out.events.map((e) => [e.id, e]));
      const differing: string[] = [];
      for (const { id, finger } of expected) {
        const e = byId.get(id);
        expect(e, `${name}: no event ${id}`).toBeDefined();
        if (e?.finger !== finger) differing.push(id);
        expect(e?.fingerSource, id).toBe("inferred");
      }
      expect(expected.length).toBe(tl.events.length);
      expect(differing).toEqual(DOCUMENTED_DIFFERENCES[name] ?? []);
    });
  }

  for (const name of Object.keys(DERIVED_HANDS)) {
    test(`${name}: hand positions match derivation.md`, () => {
      expect(handPositions(compileFixture(name))).toEqual(DERIVED_HANDS[name]);
    });
  }
});
