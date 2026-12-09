import { describe, expect, test } from "vitest";
import { listFixtures, loadFixture } from "@gt/testkit";
import { compileFixture, projectTimeline } from "./helpers.js";

const FIXTURES = listFixtures();

describe("compile: WP-04 golden tables", () => {
  test("TL-1 the fixture set is present (28 fixtures)", () => {
    expect(FIXTURES.length).toBe(28);
  });

  for (const name of FIXTURES) {
    test(`TL-1 ${name} compiles to exactly its hand-written event table`, () => {
      const expected = loadFixture(name).expected;
      const tl = compileFixture(name);
      expect(projectTimeline(tl, expected)).toStrictEqual(expected);
    });
  }
});
