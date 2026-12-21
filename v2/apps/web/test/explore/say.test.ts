import { describe, expect, it } from "vitest";
import { degreeWords, designerSay, endWords, placeWords, rangeWords } from "../../src/screens/explore/say";

describe("what Explore says after a move", () => {
  it("names the frets now in view, and says so at the ends of the neck", () => {
    expect(rangeWords(5, 10, 24)).toBe("Frets 5 to 10");
    expect(rangeWords(0, 5, 24)).toBe("Open strings and frets 1 to 5");
    expect(rangeWords(19, 24, 24)).toBe("Frets 19 to 24, last fret");
    expect(rangeWords(1, 6, 24)).toBe("Frets 1 to 6");
  });

  it("says which end a push ran into", () => {
    expect(endWords("high")).toBe("Last fret");
    expect(endWords("low")).toBe("Open strings");
  });

  it("names the new place of a stepper once: the name, then which of how many", () => {
    expect(placeWords("A shape", 3, 6)).toBe("A shape, 3 of 6");
    expect(placeWords("Box 1", 1, 5)).toBe("Box 1, 1 of 5");
  });

  it("counts the degrees shown", () => {
    expect(degreeWords(3, 5)).toBe("3 of 5 degrees shown");
    expect(degreeWords(5, 5)).toBe("All 5 degrees shown");
    expect(degreeWords(0, 5)).toBe("No degrees shown");
  });

  it("reads what the chord builder made, the name and what else it is called, in one line", () => {
    expect(designerSay({ headline: "Tap notes on the neck", detail: "One note on each string" })).toBe("Tap notes on the neck. One note on each string");
    expect(designerSay({ headline: "C", detail: null })).toBe("C");
    expect(designerSay({ headline: "Cmaj7", detail: "Also Em/C" })).toBe("Cmaj7. Also Em/C");
  });
});
