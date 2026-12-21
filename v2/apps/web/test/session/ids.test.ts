import { describe, expect, it } from "vitest";
import { createIds } from "../../src/session/ids";

const times = (ids: string[]): number[] => ids.map((id) => Number(id.split("-")[0]));

describe("ids of library items", () => {
  it("sort in the order they were made, also within one millisecond", () => {
    const random = [9, 1, 5];
    const next = createIds(
      () => 1000,
      () => random.shift() ?? 0,
    );
    expect(times([next(), next(), next()])).toEqual([1000, 1001, 1002]);
  });

  it("still go up when the clock is set back", () => {
    const clock = [5000, 4000, 6000];
    const next = createIds(
      () => clock.shift() ?? 0,
      () => 7,
    );
    expect([next(), next(), next()]).toEqual(["5000-7", "5001-7", "6000-7"]);
  });
});
