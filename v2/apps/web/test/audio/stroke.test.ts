import { describe, expect, it } from "vitest";
import type { EventStrum } from "@gt/contracts";
import { STROKE, strokeLevel } from "../../src/audio/sink";

const levels = (dir: EventStrum["dir"], of: number): number[] => Array.from({ length: of }, (_, index) => strokeLevel({ dir, index, of }));

describe("a downstroke and an upstroke", () => {
  it("lean on the strings they meet first, the upstroke lighter all the way", () => {
    for (const of of [2, 3, 6]) {
      const down = levels("down", of);
      const up = levels("up", of);
      expect(down).toEqual([...down].sort((a, b) => b - a));
      expect(up).toEqual([...up].sort((a, b) => b - a));
      for (const [i, level] of up.entries()) expect(level).toBeLessThan(down[i] as number);
      expect([down[0], down.at(-1), up[0], up.at(-1)].map((x) => Number(x?.toFixed(6)))).toEqual([STROKE.down.first, STROKE.down.last, STROKE.up.first, STROKE.up.last]);
    }
  });

  it("leave a single string as it is", () => {
    expect(strokeLevel({ dir: "up", index: 0, of: 1 })).toBe(1);
    expect(strokeLevel({ dir: "down", index: 0, of: 1 })).toBe(1);
  });
});
