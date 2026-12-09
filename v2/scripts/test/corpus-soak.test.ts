import { describe, expect, it } from "vitest";
import {
  BASELINE,
  aggregate,
  evaluate,
  resolveCorpusDir,
  scrubMessage,
  type FileResult,
} from "../corpus-soak/aggregate.js";
import { renderBlocked, renderReport } from "../corpus-soak/report.js";

const clean = (over: Partial<FileResult> = {}): FileResult => ({
  format: "gp5",
  parsed: true,
  bendGuard: false,
  bendPeaksQt: [],
  bendDips: 0,
  overlaps: 0,
  frameThrows: 0,
  framesRun: 20,
  ms: 10,
  ...over,
});

const META = { node: "v0.0.0", date: "2026-01-01", totalMs: 1234 };

describe("corpus soak aggregation", () => {
  it("counts formats, parses and failures by cause", () => {
    const results: FileResult[] = [
      clean({ format: "gp3" }),
      clean({ format: "gp5" }),
      clean({ format: "gp5", bendGuard: true, bendPeaksQt: [0.4, 2, 4, 12, 12.0000001] }),
      clean({ format: "gpx", parsed: false, failure: { stage: "import", cause: "corrupt-file" } }),
      clean({ format: "gp4", parsed: false, failure: { stage: "import", cause: "file-too-large" } }),
      clean({ format: "gp4", parsed: false, failure: { stage: "import", cause: "too-complex" } }),
      clean({ format: "gp4", parsed: false, failure: { stage: "import", cause: "too-complex" } }),
    ];
    const a = aggregate(results);
    expect(a.total).toBe(7);
    expect(a.parsed).toBe(3);
    expect(a.byFormat).toEqual({ gp3: 1, gp4: 3, gp5: 2, gpx: 1 });
    expect(a.failuresByCause["import: too-complex"]).toBe(2);
    expect(a.failuresByCause["import: corrupt-file"]).toBe(1);
    expect(a.capRejections).toEqual({ "file-too-large": { gp4: 1 }, "too-complex": { gp4: 2 } });
    expect(a.bendGuardFiles).toBe(1);
    expect(a.bendCount).toBe(5);
    expect(a.bendOverLimit).toBe(0);
    expect(a.bendHistogram["0"]).toBe(1);
    expect(a.bendHistogram["12"]).toBe(2);
  });

  it("counts violations and exceptions and fails the criteria", () => {
    const a = aggregate([
      clean({ overlaps: 3 }),
      clean({ frameThrows: 2 }),
      clean({ bendPeaksQt: [13] }),
      clean({ parsed: false, exception: { stage: "import", errorClass: "RangeError", message: "boom" } }),
    ]);
    expect(a.overlapFiles).toBe(1);
    expect(a.overlapPairs).toBe(3);
    expect(a.frameThrowFiles).toBe(1);
    expect(a.bendOverLimit).toBe(1);
    expect(a.bendHistogram[">12"]).toBe(1);
    expect(a.exceptionCount).toBe(1);
    const verdicts = Object.fromEntries(evaluate(a).map((c) => [c.id, c.pass]));
    expect(verdicts).toEqual({ "parse-rate": false, invariants: false, exceptions: false });
  });

  it("passes when the parse rate meets the baseline and nothing is violated", () => {
    const results = [
      ...Array.from({ length: BASELINE.parsed }, () => clean()),
      ...Array.from({ length: BASELINE.total - BASELINE.parsed }, () =>
        clean({ parsed: false, failure: { stage: "import", cause: "corrupt-file" } }),
      ),
    ];
    const criteria = evaluate(aggregate(results));
    expect(criteria.every((c) => c.pass)).toBe(true);
    const one = evaluate(aggregate([...results, clean({ parsed: false, failure: { stage: "import", cause: "x" } })]));
    expect(one.find((c) => c.id === "parse-rate")?.pass).toBe(false);
  });

  it("reports timing quantiles", () => {
    const a = aggregate([1, 2, 3, 4, 100].map((ms) => clean({ ms })));
    expect(a.timing.maxMs).toBe(100);
    expect(a.timing.p50Ms).toBe(3);
    expect(a.timing.p95Ms).toBe(100);
  });
});

describe("corpus soak scrubbing", () => {
  const secret = "Secret Song Title - Some Artist";
  const message = `cannot read /Volumes/4TB_Media/Guitar/Music/Some Artist/${secret}.gp5 at C:\\Users\\x\\${secret}.gpx "${secret}" near '${secret}'`;

  it("removes paths, file names, quoted text", () => {
    const out = scrubMessage(message, [`${secret}.gp5`, secret]);
    expect(out).not.toContain("/");
    expect(out).not.toContain("\\");
    expect(out).not.toContain(".gp");
    expect(out).not.toContain("Secret");
    expect(out).not.toContain("Artist");
  });

  it("never lets a path or file name into the report", () => {
    const results = [
      clean({
        parsed: false,
        failure: { stage: "import", cause: "corrupt-file" },
        exception: { stage: "import", errorClass: "Error", message },
      }),
    ];
    const agg = aggregate(results, [`${secret}.gp5`, secret]);
    const text = renderReport(agg, evaluate(agg), META);
    expect(text).not.toContain("/");
    expect(text).not.toContain("\\");
    expect(text).not.toContain(".gp");
    expect(text).not.toContain("Secret");
    expect(text).not.toContain("Artist");
    expect(text).toContain("Error");
  });
});

describe("corpus soak blocking", () => {
  const isDir = (): boolean => true;
  it("is BLOCKED when GT_CORPUS_DIR is unset or empty", () => {
    for (const env of [{}, { GT_CORPUS_DIR: "" }]) {
      const r = resolveCorpusDir(env, isDir);
      expect(r.kind).toBe("blocked");
      if (r.kind === "blocked") expect(renderBlocked(r.reason)).toMatch(/^BLOCKED/);
    }
  });

  it("is BLOCKED when the folder is not a directory, without naming it", () => {
    const r = resolveCorpusDir({ GT_CORPUS_DIR: "/Volumes/gone/place" }, () => false);
    expect(r.kind).toBe("blocked");
    if (r.kind === "blocked") expect(r.reason).not.toContain("gone");
  });

  it("resolves when the folder exists", () => {
    expect(resolveCorpusDir({ GT_CORPUS_DIR: "/x" }, isDir)).toEqual({ kind: "ok", dir: "/x" });
  });
});
