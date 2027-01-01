import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EVERY_PUSH, MATRIX, isMatrix, specsFor, unknownSpecs } from "../../scripts/e2e-areas";
import { lineOf } from "../../scripts/passed";

const SPECS = [
  "added-note.spec.ts",
  "app.spec.ts",
  "audio.spec.ts",
  "built.spec.ts",
  "controls.spec.ts",
  "explore-chart.spec.ts",
  "explore-help.spec.ts",
  "explore-roots.spec.ts",
  "explore.spec.ts",
  "fit-explore.spec.ts",
  "fit-play.spec.ts",
  "fit-practice.spec.ts",
  "fit-shell.spec.ts",
  "harness.spec.ts",
  "hostile.spec.ts",
  "hub.spec.ts",
  "jam.spec.ts",
  "library-bulk.spec.ts",
  "library.spec.ts",
  "licks.spec.ts",
  "mount-takeover.spec.ts",
  "neck.spec.ts",
  "parts.spec.ts",
  "pdf.spec.ts",
  "play.spec.ts",
  "practice.spec.ts",
  "session.spec.ts",
  "shell.spec.ts",
  "sizes.spec.ts",
  "start.spec.ts",
  "tracks.spec.ts",
  "transport.spec.ts",
  "words.spec.ts",
];

describe("the list of what passed", () => {
  it("names a test as Playwright reads it from a list: its project, its file and its titles", () => {
    expect(lineOf(["", "core", "play.spec.ts", "the loop", "goes round"])).toBe("[core] › play.spec.ts › the loop › goes round");
  });
});

const run = (changed: string[], sizes = false) => specsFor(changed, SPECS, { sizes });

describe("which specs are the size matrix", () => {
  it("counts the fit specs and sizes as the matrix, and nothing else", () => {
    expect(SPECS.filter(isMatrix)).toEqual([
      "fit-explore.spec.ts",
      "fit-play.spec.ts",
      "fit-practice.spec.ts",
      "fit-shell.spec.ts",
      "sizes.spec.ts",
    ]);
    expect(MATRIX.test("play.spec.ts")).toBe(false);
  });
});

describe("specsFor", () => {
  it("runs nothing when nothing changed", () => {
    expect(run([])).toEqual({ specs: [], all: false, slow: false });
  });

  it("maps a Play screen file to Play's specs, without the size checks", () => {
    expect(run(["src/screens/play/Header.tsx"])).toEqual({ specs: ["added-note.spec.ts", "pdf.spec.ts", "play.spec.ts", "practice.spec.ts", "tracks.spec.ts"], all: false, slow: false });
  });

  it("adds the screen's size checks with --sizes", () => {
    expect(run(["src/screens/play/Header.tsx"], true).specs).toEqual(["added-note.spec.ts", "fit-play.spec.ts", "pdf.spec.ts", "play.spec.ts", "practice.spec.ts", "sizes.spec.ts", "tracks.spec.ts"]);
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

  it("keeps a change to the neck's lenses to Practice: the session's explore file does not run Play or the Library", () => {
    expect(run(["src/session/explore.ts", "src/session/types.ts", "src/screens/explore/words.ts"], true)).toEqual({
      specs: ["explore-chart.spec.ts", "explore-help.spec.ts", "explore-roots.spec.ts", "explore.spec.ts", "fit-explore.spec.ts", "fit-practice.spec.ts", "hub.spec.ts", "jam.spec.ts", "licks.spec.ts", "pdf.spec.ts", "practice.spec.ts", "session.spec.ts", "sizes.spec.ts"],
      all: false,
      slow: false,
    });
  });

  it("runs the spec of the song page for a change to the drill or to Play", () => {
    for (const file of ["src/screens/practice/SongPage.tsx", "src/screens/play/BarField.tsx"]) expect(run([file]).specs, file).toContain("pdf.spec.ts");
  });

  it("runs every screen for what every screen stands on", () => {
    expect(run(["src/session/core.ts"]).specs).toEqual(expect.arrayContaining(["explore.spec.ts", "library.spec.ts", "play.spec.ts", "practice.spec.ts", "session.spec.ts", "shell.spec.ts", "start.spec.ts"]));
  });

  it("runs a screen's own spec for what it takes from another screen's folder", () => {
    const screens = new URL("../../src/screens/", import.meta.url);
    const found: string[] = [];
    for (const file of readdirSync(screens, { recursive: true, encoding: "utf8" })) {
      const screen = file.split("/")[0] ?? "";
      if (!/\.tsx?$/.test(file)) continue;
      for (const [, other] of readFileSync(new URL(file, screens), "utf8").matchAll(/from "\.\.\/(\w+)(?:\/[^"]*)?"/g)) {
        if (other === undefined || other === screen || !existsSync(new URL(`${other}/`, screens))) continue;
        found.push(`${other} in ${screen}`);
        expect(run([`src/screens/${other}/index.tsx`]).specs, `${file} uses ${other}`).toContain(`${screen}.spec.ts`);
      }
    }
    expect(found).toContain("setup in practice");
  });

  it("maps an engine package to the screens that read it, and its own unit tests to none", () => {
    expect(run(["../../packages/fretboard/src/positions/positions.ts"]).specs).toEqual(["explore-chart.spec.ts", "explore-help.spec.ts", "explore-roots.spec.ts", "explore.spec.ts", "practice.spec.ts"]);
    expect(run(["../../packages/fretboard/test/positions/positions.test.ts"])).toEqual({ specs: [], all: false, slow: false });
  });

  it("adds the slow tests where their own code changed, and only there", () => {
    for (const file of ["src/audio/sink.ts", "src/transport/runtime.ts", "src/session/host/importHost.ts", "../../packages/importers/src/report.ts", "src/neck/NeckView.tsx"]) expect(run([file]).slow, file).toBe(true);
    for (const file of ["src/screens/play/Header.tsx", "src/session/play.ts", "src/design/forms.tsx"]) expect(run([file]).slow, file).toBe(false);
  });

  it("names only specs that exist", () => {
    const real = readdirSync(new URL("../../e2e/", import.meta.url)).filter((f) => f.endsWith(".spec.ts"));
    expect(unknownSpecs(real)).toEqual([]);
    expect([...SPECS].sort()).toEqual(real.sort());
  });

  it("joins the specs of several areas without repeats", () => {
    expect(run(["src/screens/explore/Explore.tsx", "src/screens/explore/Info.tsx", "src/neck/layout.ts"]).specs).toEqual([
      "explore-chart.spec.ts",
      "explore-help.spec.ts",
      "explore-roots.spec.ts",
      "explore.spec.ts",
      "hub.spec.ts",
      "jam.spec.ts",
      "licks.spec.ts",
      "neck.spec.ts",
      "parts.spec.ts",
      "pdf.spec.ts",
      "practice.spec.ts",
    ]);
  });

  it("ignores docs and unit tests that no browser spec reads", () => {
    expect(run(["README.md", "test/play/play.test.ts", "test/session/tracks.test.ts", "scripts/e2e-areas.ts"])).toEqual({ specs: [], all: false, slow: false });
  });

  it("falls back to every spec outside the matrix for a file it cannot place", () => {
    expect(run(["src/screens/play/Header.tsx", "vite.config.ts"])).toEqual({ specs: [], all: true, slow: false, unplaced: "vite.config.ts" });
    expect(run(["e2e/support/app.ts"]).all).toBe(true);
    expect(run(["test/support/takeover.ts"]).all).toBe(true);
    expect(run(["../../packages/contracts/src/index.ts"]).all).toBe(true);
  });

  it("runs the specs that import a helper of the browser tests for a change to it", () => {
    const e2e = new URL("../../e2e/", import.meta.url);
    const read = (path: string): string => readFileSync(new URL(path, e2e), "utf8");
    const helpers = readdirSync(new URL("support/", e2e)).map((f) => f.replace(/\.ts$/, ""));
    /** The helpers a file imports, and the ones those import. */
    const uses = (text: string): string[] => helpers.filter((h) => new RegExp(`"\\./(?:support/)?${h}"`).test(text)).flatMap((h) => [h, ...uses(read(`support/${h}.ts`))]);
    for (const spec of readdirSync(e2e).filter((f) => f.endsWith(".spec.ts"))) {
      for (const helper of uses(read(spec))) {
        const plan = run([`e2e/support/${helper}.ts`]);
        expect(plan.all || plan.specs.includes(spec), `${spec} uses ${helper}`).toBe(true);
      }
    }
  });

  it("adds the size checks and the look at the whole app before a push, but nothing for docs alone", () => {
    const push = (changed: string[]) => specsFor(changed, SPECS, { sizes: false, push: true });
    expect(push(["src/screens/practice/SongBand.tsx"]).specs).toEqual(expect.arrayContaining([...EVERY_PUSH, "fit-practice.spec.ts", "sizes.spec.ts"]));
    expect(EVERY_PUSH.filter((s) => !SPECS.includes(s))).toEqual([]);
    expect(push(["README.md"]).specs).toEqual([]);
  });

  it("drops a spec that no longer exists", () => {
    expect(specsFor(["src/screens/play/Header.tsx"], ["play.spec.ts"], { sizes: true }).specs).toEqual(["play.spec.ts"]);
  });
});
