import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import type { ImportFailure } from "@gt/contracts";
import { fcParams } from "@gt/testkit";
import { importScore } from "../src/index.js";
import { fixtureBytes, fixtureGp7, spyOnConsole } from "./helpers.js";

const FAILURES: readonly ImportFailure[] = [
  "unrecognised-format",
  "unsupported-format",
  "corrupt-file",
  "file-too-large",
  "import-timeout",
  "no-tracks",
];

const TEX = fixtureBytes("blues-12bar-bm");
const GP7 = fixtureGp7("blues-12bar-bm");

const truncationOf = (whole: Uint8Array): fc.Arbitrary<Uint8Array> =>
  fc.integer({ min: 0, max: whole.length }).map((n) => whole.slice(0, n));

const bytes = fc.oneof(fc.uint8Array({ maxLength: 2048 }), truncationOf(TEX), truncationOf(GP7));
const filename = fc.constantFrom(undefined, "song.gp", "song.gp5", "song.gpx", "song.atex", "song.musicxml", "song.pdf");

describe("untrusted input", () => {
  const consoleCalls = spyOnConsole();

  it("random bytes and truncated files never throw, return ok or a typed failure, and write nothing to the console", () => {
    fc.assert(
      fc.property(bytes, filename, (data, name) => {
        const result = importScore(data, name === undefined ? {} : { filename: name });
        if (result.ok) {
          expect(result.value.report.tracks).toHaveLength(result.value.score.tracks.length);
        } else {
          expect(FAILURES).toContain(result.reason);
          expect(result.message ?? "").not.toContain(String.fromCharCode(0));
        }
      }),
      fcParams,
    );
    expect(consoleCalls()).toBe(0);
  });
});
