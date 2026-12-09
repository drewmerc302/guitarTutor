import { describe, expect, test } from "vitest";
import { listFixtures } from "@gt/testkit";
import { frameAt } from "../../src/frame/index.js";
import { prepare, serialise } from "./helpers.js";

/**
 * FR-1: golden frames at each fixture's meta.json frame ticks, lookahead
 * `next` (the default), no loop. Files are `golden/<fixture>@<tick>.json`,
 * the frame as 2-space JSON with a final newline (see `serialise`).
 */
describe("golden frames", () => {
  for (const name of listFixtures()) {
    test(`FR-1 golden frames for ${name}`, async () => {
      const p = prepare(name);
      expect(p.frames.length).toBeGreaterThanOrEqual(3);
      for (const tick of p.frames) {
        const f = frameAt(p.timeline, p.track, p.resolved, tick, { lookahead: "next" });
        await expect(serialise(f)).toMatchFileSnapshot(`./golden/${name}@${tick}.json`);
      }
    });
  }
});
