import { describe, expect, it } from "vitest";
import { oracleChordPcs, oracleIntervalName, oracleScalePcs } from "../src/index";

describe("tonal oracles", () => {
  it("C major scale pcs", () => {
    expect(oracleScalePcs("C", "major")).toEqual([0, 2, 4, 5, 7, 9, 11]);
  });
  it("sorts pcs for a non-C tonic", () => {
    expect(oracleScalePcs("A", "minor pentatonic")).toEqual([0, 2, 4, 7, 9]);
  });
  it("Cmaj7 chord pcs", () => {
    expect(oracleChordPcs("Cmaj7")).toEqual([0, 4, 7, 11]);
  });
  it("interval names", () => {
    expect(oracleIntervalName(7)).toBe("5P");
    expect(oracleIntervalName(3)).toBe("3m");
  });
  it("throws on unknown input", () => {
    expect(() => oracleScalePcs("C", "nonsense")).toThrow();
    expect(() => oracleChordPcs("Hxyz")).toThrow();
  });
});
