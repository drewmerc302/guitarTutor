import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { FretboardFrame, ImportReport, Key, KeyMode, Timeline } from "@gt/contracts";
import { makeInstrument, TUNINGS } from "@gt/fretboard";
import { frameAt, lensTitle, resolveLens } from "@gt/lens";
import { fixturesDir, listFixtures, loadFixture } from "@gt/testkit";
import { getScale, parseNote } from "@gt/theory";
import { LENS_GRAMMAR, parseLensDescription } from "./lensDescription.js";
import { frameHeader, renderNeck } from "./neck.js";
import { CliError, compileTrack, importBytes, prepare, serialise } from "./pipeline.js";

/** Output sinks of {@link main}; a test collects them, the bin writes to the process. */
export interface Io {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

const HELP = `gt: headless guitarTutor CLI

  gt inspect <file>
      Print the import report of a score file.
  gt frames <file> [--track n] [--from-bar a] [--to-bar b] [--fps 30]
            [--format ascii|json] [--at <tick>[,<tick>...]] [--key <tonic> <mode>]
      Print fretboard frames. Bars are 1-based display bars (first bar is 1).
      Default: track 0, the whole piece, 30 frames a second, ascii.
      --at gives exact ticks and overrides --fps and the bars. --key overrides
      the key (else the file's key signature, else the detected key).
      --format json prints each frame as 2-space JSON, in tick order.
  gt lens ${LENS_GRAMMAR}
      Print a resolved lens as an ASCII neck. Examples:
        gt lens "B minor pentatonic box 1"
        gt lens "A minor pentatonic box 1 over Am7"
        gt lens "G major caged E"
      Without a position the neck shows frets 0 to 12.
  gt golden --update --reason "<text>" [--out <dir>]
      Regenerate the golden frames of every fixture and write the reason into
      v2/.golden-commit-msg. Refuses (exit 2) without a reason.

Exit codes: 0 ok, 1 import or usage failure, 2 refused.
`;

const REFUSED = 2;
const FAILED = 1;

interface Args {
  positional: string[];
  options: Map<string, string[]>;
  flags: Set<string>;
}

const VALUE_COUNT: Record<string, number> = {
  "--track": 1,
  "--from-bar": 1,
  "--to-bar": 1,
  "--fps": 1,
  "--format": 1,
  "--at": 1,
  "--key": 2,
  "--reason": 1,
  "--out": 1,
};
const FLAGS = new Set(["--update", "--help"]);

function parseArgs(argv: string[]): Args {
  const args: Args = { positional: [], options: new Map(), flags: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === "-h") {
      args.flags.add("--help");
    } else if (FLAGS.has(a)) {
      args.flags.add(a);
    } else if (a in VALUE_COUNT) {
      const n = VALUE_COUNT[a] as number;
      const values = argv.slice(i + 1, i + 1 + n);
      if (values.length < n) throw new CliError(`${a} needs ${n} value${n === 1 ? "" : "s"}`);
      args.options.set(a, values);
      i += n;
    } else if (a.startsWith("--")) {
      throw new CliError(`unknown option ${a}`);
    } else {
      args.positional.push(a);
    }
  }
  return args;
}

function intOption(args: Args, name: string, min: number): number | undefined {
  const v = args.options.get(name)?.[0];
  if (v === undefined) return undefined;
  if (!/^-?\d+$/.test(v) || Number(v) < min) throw new CliError(`${name} must be an integer >= ${min}, got "${v}"`);
  return Number(v);
}

function readSource(path: string | undefined): { bytes: Uint8Array; name: string } {
  if (path === undefined) throw new CliError("missing <file>");
  if (!existsSync(path)) throw new CliError(`file not found: ${path}`);
  return { bytes: new Uint8Array(readFileSync(path)), name: basename(path) };
}

// ---------------------------------------------------------------------------
// inspect
// ---------------------------------------------------------------------------

/** The import report as deterministic text (no paths, no timestamps). */
function formatReport(report: ImportReport, timeline: Timeline | undefined): string {
  const lines: string[] = [`format: ${report.format}`, `tracks: ${report.tracks.length}`];
  report.tracks.forEach((t, i) => {
    lines.push(
      `track ${i} id=${t.id} name=${JSON.stringify(t.name)} strings=${t.strings} tuning=${t.tuning.join(",")} ` +
        `capo=${t.capo} notes=${t.noteCount} percussion=${t.isPercussion} ` +
        `confidence=${fixed(t.confidence.sequence)}/${fixed(t.confidence.timing)}/${fixed(t.confidence.articulation)}`,
    );
  });
  const defaultIndex = report.tracks.findIndex((t) => t.id === report.defaultTrackId);
  lines.push(`default track: ${defaultIndex < 0 ? "none" : defaultIndex}`);
  if (timeline === undefined) {
    lines.push("bars: none", "tempo: none");
  } else {
    lines.push(`bars: ${timeline.bars.length}`, `tempo: ${timeline.tempo.points[0]?.bpm ?? 0} bpm`);
    if (timeline.tempo.points.length > 1) lines.push(`tempo changes: ${timeline.tempo.points.length - 1}`);
  }
  const c = report.confidence;
  lines.push(`confidence (sequence/timing/articulation): ${fixed(c.sequence)}/${fixed(c.timing)}/${fixed(c.articulation)}`);
  if (report.issues.length === 0) lines.push("issues: none");
  else lines.push(`issues: ${report.issues.length}`);
  for (const issue of report.issues) {
    const where = [
      issue.where?.track === undefined ? "" : ` track=${issue.where.track}`,
      issue.where?.bar === undefined ? "" : ` bar=${issue.where.bar}`,
    ].join("");
    lines.push(`issue ${issue.severity} ${issue.code}${where}: ${issue.message}`);
  }
  return `${lines.join("\n")}\n`;
}

const fixed = (n: number): string => n.toFixed(2);

function inspect(args: Args, io: Io): number {
  const { bytes, name } = readSource(args.positional[1]);
  const { score, report } = importBytes(bytes, name);
  const defaultId = report.defaultTrackId;
  const timeline = defaultId === null ? undefined : compileTrack(score, defaultId);
  io.stdout(formatReport(report, timeline));
  return 0;
}

// ---------------------------------------------------------------------------
// frames
// ---------------------------------------------------------------------------

function parseKey(values: string[] | undefined): Key | undefined {
  if (values === undefined) return undefined;
  const [tonicText, mode] = values as [string, string];
  const tonic = parseNote(tonicText);
  if (!tonic.ok) throw new CliError(`--key: "${tonicText}" is not a note`);
  const def = getScale(mode);
  if (!def.ok || def.value.parent === undefined) throw new CliError(`--key: "${mode}" is not a seven-note mode`);
  return { tonic: tonic.value, mode: mode as KeyMode };
}

function secondsAt(timeline: Timeline, tick: number): number {
  const points = timeline.tempo.points;
  let p = points[0];
  for (const q of points) if (q.tick <= tick) p = q;
  return p === undefined ? 0 : p.seconds + ((tick - p.tick) / timeline.ppq) * (60 / p.bpm);
}

/** Ticks of `fps` frames a second over [from, to), converted through the tempo map; consecutive duplicates dropped. */
function sampledTicks(timeline: Timeline, fromTick: number, toTick: number, fps: number): number[] {
  const out: number[] = [];
  const startSec = secondsAt(timeline, fromTick);
  const endSec = secondsAt(timeline, toTick);
  const points = timeline.tempo.points;
  for (let i = 0; ; i++) {
    const sec = startSec + i / fps;
    if (sec >= endSec) break;
    let p = points[0];
    for (const q of points) if (q.seconds <= sec) p = q;
    const tick = p === undefined ? 0 : Math.round(p.tick + ((sec - p.seconds) * p.bpm * timeline.ppq) / 60);
    if (out[out.length - 1] !== tick) out.push(tick);
  }
  return out;
}

function frames(args: Args, io: Io): number {
  const { bytes, name } = readSource(args.positional[1]);
  const format = args.options.get("--format")?.[0] ?? "ascii";
  if (format !== "ascii" && format !== "json") throw new CliError(`--format must be ascii or json, got "${format}"`);
  const fps = intOption(args, "--fps", 1) ?? 30;
  const fromBar = intOption(args, "--from-bar", 1);
  const toBar = intOption(args, "--to-bar", 1);
  const p = prepare(bytes, name, intOption(args, "--track", 0) ?? 0, parseKey(args.options.get("--key")));
  const { timeline } = p;

  let ticks: number[];
  const at = args.options.get("--at")?.[0];
  if (at !== undefined) {
    ticks = at.split(",").map((t) => {
      if (!/^-?\d+$/.test(t.trim())) throw new CliError(`--at: "${t}" is not a tick`);
      return Number(t);
    });
  } else {
    const first = fromBar ?? 1;
    const last = toBar ?? timeline.bars.length;
    const a = timeline.bars[first - 1];
    const b = timeline.bars[last - 1];
    if (a === undefined || b === undefined || last < first) {
      throw new CliError(`bars ${first} to ${last} are not inside the piece (it has ${timeline.bars.length})`);
    }
    ticks = sampledTicks(timeline, a.startTick, b.endTick, fps);
  }

  const chunks = ticks.map((tick, i) => {
    const frame: FretboardFrame = frameAt(timeline, p.track, p.resolved, tick, { lookahead: "next" });
    if (format === "json") return serialise(frame);
    const text = [frameHeader(frame), ...renderNeck(frame, timeline.instrument)].join("\n");
    return i === 0 ? `${text}\n` : `\n${text}\n`;
  });
  io.stdout(chunks.join(""));
  return 0;
}

// ---------------------------------------------------------------------------
// lens
// ---------------------------------------------------------------------------

function lensCommand(args: Args, io: Io): number {
  const description = args.positional[1];
  if (description === undefined || args.positional.length > 2) throw new CliError(`usage: gt lens ${LENS_GRAMMAR}`);
  const lens = parseLensDescription(description);
  const made = makeInstrument(TUNINGS.standard.tuning, 0, 24);
  if (!made.ok) throw new CliError(`instrument failed: ${made.reason}`);
  const inst = made.value;
  const resolved = resolveLens(inst, lens);
  if (!resolved.ok) throw new CliError(`cannot resolve lens "${description}": ${resolved.reason}`);
  const markers = resolved.value;

  let lo = 0;
  let hi = 12;
  if (lens.position !== undefined && markers.length > 0) {
    lo = Math.min(...markers.map((m) => m.fret));
    hi = Math.max(...markers.map((m) => m.fret));
  }
  const title = lensTitle(lens, inst);
  const frame: FretboardFrame = {
    tick: 0,
    seconds: 0,
    segment: 0,
    title,
    context: markers.map((m) => ({ ...m })),
    dimmed: [],
    suppressed: [],
    visiting: [],
    active: [],
    upcoming: [],
    bar: { index: 0, beat: 1 },
    camera: { loFret: lo, hiFret: hi },
  };
  io.stdout(`${[title, ...renderNeck(frame, inst)].join("\n")}\n`);
  return 0;
}

// ---------------------------------------------------------------------------
// golden
// ---------------------------------------------------------------------------

const COMMIT_MSG_FILE = ".golden-commit-msg";

function golden(args: Args, io: Io): number {
  if (!args.flags.has("--update")) throw new CliError("usage: gt golden --update --reason \"<text>\" [--out <dir>]");
  const reason = args.options.get("--reason")?.[0]?.trim() ?? "";
  if (reason === "") {
    io.stderr("gt golden --update refuses to run without a reason: pass --reason \"<why the goldens change>\"; it goes into the commit message.\n");
    return REFUSED;
  }
  const v2 = dirname(fixturesDir());
  const custom = args.options.get("--out")?.[0];
  const outDir = custom ?? join(v2, "packages/lens/test/frame/golden");
  const msgFile = custom === undefined ? join(v2, COMMIT_MSG_FILE) : join(custom, COMMIT_MSG_FILE);
  mkdirSync(outDir, { recursive: true });

  const changed: string[] = [];
  for (const name of listFixtures()) {
    const fixture = loadFixture(name);
    const p = prepare(new TextEncoder().encode(fixture.source), `${name}.atex`, fixture.meta.track, fixture.meta.key);
    for (const { tick } of fixture.meta.frames) {
      const frame = frameAt(p.timeline, p.track, p.resolved, tick, { lookahead: "next" });
      const file = `${name}@${tick}.json`;
      const path = join(outDir, file);
      const text = serialise(frame);
      if (!existsSync(path) || readFileSync(path, "utf8") !== text) {
        writeFileSync(path, text);
        changed.push(custom === undefined ? `packages/lens/test/frame/golden/${file}` : file);
      }
    }
  }

  const list = changed.length === 0 ? ["(none)"] : changed.map((f) => `- ${f}`);
  writeFileSync(msgFile, ["test(lens): regenerate golden frames", "", `Reason: ${reason}`, "", "Changed files:", ...list, ""].join("\n"));
  if (custom === undefined) {
    const ignore = join(v2, ".gitignore");
    const text = existsSync(ignore) ? readFileSync(ignore, "utf8") : "";
    if (!text.split("\n").includes(COMMIT_MSG_FILE)) appendFileSync(ignore, `${text === "" || text.endsWith("\n") ? "" : "\n"}${COMMIT_MSG_FILE}\n`);
  }
  io.stdout(`golden frames: ${changed.length} file(s) changed; commit message written to ${msgFile}\n`);
  return 0;
}

// ---------------------------------------------------------------------------
// entry
// ---------------------------------------------------------------------------

/**
 * Runs `gt` with `argv` (without the node and script entries) and returns the
 * exit code: 0 ok, 1 import or usage failure (message on stderr), 2 refused.
 */
export function main(argv: string[], io: Io): number {
  try {
    const args = parseArgs(argv);
    const command = args.positional[0];
    if (args.flags.has("--help") || command === "help") {
      io.stdout(HELP);
      return 0;
    }
    switch (command) {
      case "inspect":
        return inspect(args, io);
      case "frames":
        return frames(args, io);
      case "lens":
        return lensCommand(args, io);
      case "golden":
        return golden(args, io);
      case undefined:
        io.stderr(HELP);
        return FAILED;
      default:
        io.stderr(`gt: unknown command "${command}" (try gt --help)\n`);
        return FAILED;
    }
  } catch (e) {
    if (e instanceof CliError) {
      io.stderr(`gt: ${e.message}\n`);
      return FAILED;
    }
    throw e;
  }
}
