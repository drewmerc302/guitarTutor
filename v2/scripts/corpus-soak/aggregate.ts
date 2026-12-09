// Pure aggregation for the corpus soak (WP-35). Nothing here touches the
// file system except through the injected `isDirectory`, and nothing here keeps
// a file name or path: results carry typed causes and scrubbed text only.

/** The design-time baseline with bare alphaTab: 1,846 of 1,858 files parse. */
export const BASELINE = { parsed: 1846, total: 1858 } as const;

/** Bend sizes are in quarter tones: the contract's semitones times two. */
export const MAX_BEND_QUARTER_TONES = 12;
const BEND_EPSILON = 1e-6;

export type Stage = "import" | "compile" | "pipeline";

/** What running one file produced. No name, no path, no title. */
export interface FileResult {
  /** Extension class (gp3, gp4, gp5, gpx, gp). */
  format: string;
  /** `importScore` succeeded. */
  parsed: boolean;
  /** A typed, non-exception failure (import failure code, compile failure code, timeout). */
  failure?: { stage: Stage; cause: string };
  /** An uncaught exception, counted and never fatal. */
  exception?: { stage: string; errorClass: string; message: string };
  /** The importer reported `bend-units-rescaled`. */
  bendGuard: boolean;
  /** Per bend of the score (all tracks): the largest point, in quarter tones. */
  bendPeaksQt: number[];
  /** Bends with a point below zero (a dip below the string's pitch). */
  bendDips: number;
  /** Pairs of events on one string whose time spans overlap. */
  overlaps: number;
  /** `frameAt` calls that threw. */
  frameThrows: number;
  framesRun: number;
  /** Wall time of the whole file in milliseconds. */
  ms: number;
}

export interface Aggregate {
  total: number;
  parsed: number;
  byFormat: Record<string, number>;
  parsedByFormat: Record<string, number>;
  failuresByCause: Record<string, number>;
  /** Files rejected by a size or structure cap, by cause then format. */
  capRejections: Record<string, Record<string, number>>;
  /** Parsed files whose default track compiled and had frames run. */
  framed: number;
  bendGuardFiles: number;
  bendCount: number;
  bendHistogram: Record<string, number>;
  bendOverLimit: number;
  bendDips: number;
  overlapFiles: number;
  overlapPairs: number;
  frameThrowFiles: number;
  frameThrows: number;
  framesRun: number;
  exceptions: Record<string, number>;
  exceptionCount: number;
  timing: { totalMs: number; p50Ms: number; p95Ms: number; maxMs: number };
}

export interface Criterion {
  id: "parse-rate" | "invariants" | "exceptions";
  title: string;
  pass: boolean;
  detail: string;
}

const CAP_CAUSES = new Set(["file-too-large", "too-complex"]);

/**
 * Makes an error message safe to keep: removes the given literal strings
 * (file names, titles), quoted text, anything that looks like a path or a Guitar
 * Pro file name, collapses digits, and truncates.
 */
export function scrubMessage(message: string, secrets: readonly string[] = []): string {
  let out = message;
  for (const s of [...secrets].filter((x) => x.length > 0).sort((a, b) => b.length - a.length)) {
    out = out.split(s).join("<name>");
  }
  out = out.replace(/"[^"]*"|'[^']*'|`[^`]*`/g, "<text>");
  out = out
    .split(/\s+/)
    .map((tok) => (/[\\/]/.test(tok) || /\.gp[0-9a-z]*/i.test(tok) ? "<path>" : tok))
    .join(" ");
  out = out.replace(/[\\/]/g, " ").replace(/\.gp/gi, " gp");
  out = out.replace(/[0-9]+/g, "N");
  return out.trim().slice(0, 120);
}

function bump(map: Record<string, number>, key: string, by = 1): void {
  map[key] = (map[key] ?? 0) + by;
}

function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
}

/** Histogram bin of one bend: its peak rounded to a whole quarter tone, or ">12". */
export function bendBin(peakQt: number): string {
  if (!(peakQt <= MAX_BEND_QUARTER_TONES + BEND_EPSILON)) return `>${MAX_BEND_QUARTER_TONES}`;
  return String(Math.max(0, Math.min(MAX_BEND_QUARTER_TONES, Math.round(peakQt))));
}

/** Folds file results into counts. `secrets` are literal strings to strip from messages. */
export function aggregate(results: readonly FileResult[], secrets: readonly string[] = []): Aggregate {
  const a: Aggregate = {
    total: results.length,
    parsed: 0,
    byFormat: {},
    parsedByFormat: {},
    failuresByCause: {},
    capRejections: {},
    framed: 0,
    bendGuardFiles: 0,
    bendCount: 0,
    bendHistogram: {},
    bendOverLimit: 0,
    bendDips: 0,
    overlapFiles: 0,
    overlapPairs: 0,
    frameThrowFiles: 0,
    frameThrows: 0,
    framesRun: 0,
    exceptions: {},
    exceptionCount: 0,
    timing: { totalMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0 },
  };
  for (let i = 0; i <= MAX_BEND_QUARTER_TONES; i++) a.bendHistogram[String(i)] = 0;
  a.bendHistogram[`>${MAX_BEND_QUARTER_TONES}`] = 0;

  const times: number[] = [];
  for (const r of results) {
    bump(a.byFormat, r.format);
    if (r.parsed) {
      a.parsed++;
      bump(a.parsedByFormat, r.format);
    }
    if (r.failure !== undefined) {
      bump(a.failuresByCause, `${r.failure.stage}: ${r.failure.cause}`);
      if (CAP_CAUSES.has(r.failure.cause)) {
        const byFormat = (a.capRejections[r.failure.cause] ??= {});
        bump(byFormat, r.format);
      }
    }
    if (r.exception !== undefined) {
      a.exceptionCount++;
      const text = scrubMessage(r.exception.message, secrets);
      bump(a.exceptions, `${r.exception.stage}: ${scrubMessage(r.exception.errorClass, secrets)}: ${text}`);
    }
    if (r.framesRun > 0) a.framed++;
    if (r.bendGuard) a.bendGuardFiles++;
    for (const p of r.bendPeaksQt) {
      a.bendCount++;
      bump(a.bendHistogram, bendBin(p));
      if (!(p <= MAX_BEND_QUARTER_TONES + BEND_EPSILON)) a.bendOverLimit++;
    }
    a.bendDips += r.bendDips;
    if (r.overlaps > 0) a.overlapFiles++;
    a.overlapPairs += r.overlaps;
    if (r.frameThrows > 0) a.frameThrowFiles++;
    a.frameThrows += r.frameThrows;
    a.framesRun += r.framesRun;
    times.push(r.ms);
  }
  times.sort((x, y) => x - y);
  a.timing = {
    totalMs: times.reduce((s, x) => s + x, 0),
    p50Ms: quantile(times, 0.5),
    p95Ms: quantile(times, 0.95),
    maxMs: times[times.length - 1] ?? 0,
  };
  return a;
}

/** Pass or fail per criterion against the baseline (05, WP-35). */
export function evaluate(a: Aggregate, baseline: { parsed: number; total: number } = BASELINE): Criterion[] {
  const pct = (n: number, d: number): string => (d === 0 ? "0.00%" : `${((100 * n) / d).toFixed(2)}%`);
  const parseOk = a.total > 0 && a.parsed * baseline.total >= baseline.parsed * a.total;
  const violations = a.overlapFiles + a.frameThrowFiles + a.bendOverLimit;
  return [
    {
      id: "parse-rate",
      title: "Parse rate no lower than the bare-alphaTab baseline",
      pass: parseOk,
      detail: `${a.parsed} of ${a.total} files parse (${pct(a.parsed, a.total)}); baseline ${baseline.parsed} of ${baseline.total} (${pct(baseline.parsed, baseline.total)})`,
    },
    {
      id: "invariants",
      title: "Zero invariant violations in files that parse",
      pass: violations === 0,
      detail: `${a.overlapFiles} files with overlapping events, ${a.frameThrowFiles} files with a throwing frame, ${a.bendOverLimit} bends over ${MAX_BEND_QUARTER_TONES} quarter tones`,
    },
    {
      id: "exceptions",
      title: "Zero uncaught exceptions",
      pass: a.exceptionCount === 0,
      detail: `${a.exceptionCount} uncaught exceptions`,
    },
  ];
}

export type CorpusDir = { kind: "ok"; dir: string } | { kind: "blocked"; reason: string };

/** Reads `GT_CORPUS_DIR`; the reason never contains the path. */
export function resolveCorpusDir(
  env: Readonly<Record<string, string | undefined>>,
  isDirectory: (path: string) => boolean,
): CorpusDir {
  const dir = env["GT_CORPUS_DIR"];
  if (dir === undefined || dir === "") return { kind: "blocked", reason: "GT_CORPUS_DIR is not set" };
  if (!isDirectory(dir)) return { kind: "blocked", reason: "GT_CORPUS_DIR is not a mounted directory" };
  return { kind: "ok", dir };
}
