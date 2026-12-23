import { describe, expect, it } from "vitest";
import { MATRIX, isMatrix, specsFor } from "../../scripts/e2e-areas";

const SPECS = [
  "added-note.spec.ts",
  "app.spec.ts",
  "audio.spec.ts",
  "built.spec.ts",
  "controls.spec.ts",
  "explore-chart.spec.ts",
  "explore-roots.spec.ts",
  "explore.spec.ts",
  "fit-explore.spec.ts",
  "fit-play.spec.ts",
  "fit-practice.spec.ts",
  "fit-shell.spec.ts",
  "harness.spec.ts",
  "hostile.spec.ts",
  "library-bulk.spec.ts",
  "library.spec.ts",
  "mount-takeover.spec.ts",
  "neck.spec.ts",
  "parts.spec.ts",
  "pdf.spec.ts",
  "play.spec.ts",
  "practice.spec.ts",
  "reference.spec.ts",
  "session.spec.ts",
  "shell.spec.ts",
  "sizes.spec.ts",
  "start.spec.ts",
  "tracks.spec.ts",
  "transport.spec.ts",
  "words.spec.ts",
];

const run = (changed: string[], sizes = false) => specsFor(changed, SPECS, { sizes });

describe("which specs are the size matrix", () => {
  it("counts the fit specs, sizes, reference and hostile as the matrix, and nothing else", () => {
    expect(SPECS.filter(isMatrix)).toEqual([
      "fit-explore.spec.ts",
      "fit-play.spec.ts",
      "fit-practice.spec.ts",
      "fit-shell.spec.ts",
      "hostile.spec.ts",
      "reference.spec.ts",
      "sizes.spec.ts",
    ]);
    expect(MATRIX.test("play.spec.ts")).toBe(false);
  });
});

describe("specsFor", () => {
  it("runs nothing when nothing changed", () => {
    expect(run([])).toEqual({ specs: [], all: false });
  });

  it("maps a Play screen file to Play's specs, without the size checks", () => {
    expect(run(["src/screens/play/Header.tsx"])).toEqual({ specs: ["added-note.spec.ts", "play.spec.ts", "tracks.spec.ts"], all: false });
  });

  it("adds the screen's size checks with --sizes", () => {
    expect(run(["src/screens/play/Header.tsx"], true).specs).toEqual(["added-note.spec.ts", "fit-play.spec.ts", "play.spec.ts", "sizes.spec.ts", "tracks.spec.ts"]);
  });

  it("maps a page-side harness to the specs that use it", () => {
    expect(run(["test/library/support/mount.tsx"]).specs).toEqual(["added-note.spec.ts", "built.spec.ts", "library-bulk.spec.ts", "library.spec.ts"]);
  });

  it("runs a changed spec itself, even one in the matrix", () => {
    expect(run(["e2e/fit-play.spec.ts", "e2e/words.spec.ts"]).specs).toEqual(["fit-play.spec.ts", "words.spec.ts"]);
  });

  it("runs the spec whose screenshot baselines changed", () => {
    expect(run(["e2e/__screenshots__/library.spec.ts/list.png"]).specs).toEqual(["library.spec.ts"]);
  });

  it("runs the reference gallery when its source changed, without --sizes", () => {
    expect(run(["src/reference/Gallery.tsx"]).specs).toContain("reference.spec.ts");
  });

  it("joins the specs of several areas without repeats", () => {
    expect(run(["src/screens/explore/Explore.tsx", "src/screens/explore/Info.tsx", "src/neck/layout.ts"]).specs).toEqual([
      "explore-chart.spec.ts",
      "explore-roots.spec.ts",
      "explore.spec.ts",
      "neck.spec.ts",
      "parts.spec.ts",
    ]);
  });

  it("ignores docs and unit tests that no browser spec reads", () => {
    expect(run(["README.md", "test/play/play.test.ts", "test/session/tracks.test.ts", "scripts/e2e-areas.ts"])).toEqual({ specs: [], all: false });
  });

  it("falls back to every spec outside the matrix for a file it cannot place", () => {
    expect(run(["src/screens/play/Header.tsx", "vite.config.ts"])).toEqual({ specs: [], all: true, unplaced: "vite.config.ts" });
    expect(run(["e2e/support/fit.ts"]).all).toBe(true);
    expect(run(["test/support/takeover.ts"]).all).toBe(true);
    expect(run(["../../packages/importers/src/report.ts"]).all).toBe(true);
  });

  it("drops a spec that no longer exists", () => {
    expect(specsFor(["src/screens/play/Header.tsx"], ["play.spec.ts"], { sizes: true }).specs).toEqual(["play.spec.ts"]);
  });
});
