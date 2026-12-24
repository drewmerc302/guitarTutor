/**
 * Fixture lint (WP-04). Checks the shape and internal consistency of every
 * fixture folder under `v2/fixtures/` without compiling anything:
 *
 *   pnpm --dir v2 exec tsx fixtures/lint.ts
 *
 * It never imports alphaTab and never runs the timeline compiler: the
 * expected tables are hand-derived, and this script only checks that they are
 * well formed (sorted, ids derivable, pitches consistent with tuning, no
 * overlaps on a string, curves anchored, bars contiguous, frames inside the
 * piece, groups pointing at real events). Exits 1 with one line per violation.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  BarSpan,
  EventGroup,
  Finger,
  FretEvent,
  FretEventId,
  Instrument,
  Key,
  Lens,
  TempoPoint,
  Tick,
} from "@gt/contracts";

interface Meta {
  name: string;
  description: string;
  features: string[];
  track: number;
  key?: Key;
  frames: { tick: number; why: string }[];
}

interface Expected {
  ppq: 960;
  instrument: Instrument;
  tempo: TempoPoint[];
  bars: BarSpan[];
  events: FretEvent[];
  groups: EventGroup[];
}

interface ExpectedFingering {
  events: { id: FretEventId; finger: Finger }[];
}

interface ExpectedLens {
  segments: { startTick: Tick; endTick: Tick; title: string; lens: Lens }[];
}

const MIN_FRAMES = 3;
/** derivation.md is the proof that the expected numbers were worked out by hand and not copied from the compiler. */
const REQUIRED = ["source.atex", "meta.json", "expected.events.json", "derivation.md"] as const;
/** Folders under `v2/fixtures/` that are not fixtures. */
const NOT_FIXTURES = new Set(["real", "node_modules"]);

const root = fileURLToPath(new URL(".", import.meta.url));
const violations: string[] = [];

function fail(fixture: string, message: string): void {
  violations.push(`${fixture}: ${message}`);
}

function isInt(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n);
}

function readJson(fixture: string, file: string): unknown {
  try {
    return JSON.parse(readFileSync(join(root, fixture, file), "utf8"));
  } catch (e) {
    fail(fixture, `${file} does not parse: ${e instanceof Error ? e.message : String(e)}`);
    return undefined;
  }
}

function lintTempo(name: string, tempo: TempoPoint[]): void {
  if (!Array.isArray(tempo) || tempo.length === 0) {
    fail(name, "tempo must be a non-empty array");
    return;
  }
  const first = tempo[0];
  if (first === undefined || first.tick !== 0 || first.seconds !== 0) {
    fail(name, "tempo must start at tick 0, seconds 0");
  }
  for (let i = 0; i < tempo.length; i++) {
    const p = tempo[i];
    if (p === undefined) continue;
    if (!isInt(p.tick) || !(p.bpm > 0)) fail(name, `tempo[${i}] needs an integer tick and bpm > 0`);
    const prev = tempo[i - 1];
    if (prev === undefined) continue;
    if (p.tick <= prev.tick) fail(name, `tempo[${i}] tick ${p.tick} is not after ${prev.tick}`);
    const want = prev.seconds + ((p.tick - prev.tick) / 960) * (60 / prev.bpm);
    if (Math.abs(p.seconds - want) > 1e-9) {
      fail(name, `tempo[${i}] seconds ${p.seconds} should be ${want} (continuous tempo map)`);
    }
  }
}

function lintBars(name: string, bars: BarSpan[]): number {
  if (!Array.isArray(bars) || bars.length === 0) {
    fail(name, "bars must be a non-empty array");
    return 0;
  }
  bars.forEach((b, i) => {
    if (b.index !== i) fail(name, `bars[${i}].index is ${b.index}, expected ${i}`);
    if (!isInt(b.sourceBar) || b.sourceBar < 0) fail(name, `bars[${i}].sourceBar must be a non-negative integer`);
    if (!isInt(b.startTick) || !isInt(b.endTick) || b.endTick <= b.startTick) {
      fail(name, `bars[${i}] needs integer ticks with endTick > startTick`);
    }
    const want = i === 0 ? 0 : bars[i - 1]?.endTick;
    if (b.startTick !== want) fail(name, `bars[${i}].startTick ${b.startTick} should be ${want} (contiguous, in order)`);
    if (!Array.isArray(b.timeSig) || b.timeSig.length !== 2) fail(name, `bars[${i}].timeSig must be [beats, unit]`);
    else {
      const [beats, unit] = b.timeSig;
      const len = (beats * 4 * 960) / unit;
      if (b.endTick - b.startTick !== len) {
        fail(name, `bars[${i}] length ${b.endTick - b.startTick} does not match time signature ${beats}/${unit} (${len})`);
      }
    }
  });
  return bars[bars.length - 1]?.endTick ?? 0;
}

function lintEvents(name: string, ex: Expected, endTick: number): void {
  const inst = ex.instrument;
  const strings = inst.tuning.length;
  const events = ex.events;
  if (!Array.isArray(events)) {
    fail(name, "events must be an array");
    return;
  }
  const lastOnString = new Map<number, FretEvent>();
  events.forEach((e, i) => {
    const at = `events[${i}] (${String(e.id)})`;
    if (!isInt(e.tick) || e.tick < 0) fail(name, `${at} tick must be a non-negative integer`);
    if (!isInt(e.duration) || e.duration <= 0) fail(name, `${at} duration must be a positive integer`);
    if (e.id !== `${e.tick}/${e.string}`) fail(name, `${at} id should be "${e.tick}/${e.string}"`);
    if (!isInt(e.string) || e.string < 1 || e.string > strings) fail(name, `${at} string ${e.string} outside 1..${strings}`);
    if (!isInt(e.fret) || e.fret < 0 || e.fret > inst.frets) fail(name, `${at} fret ${e.fret} outside 0..${inst.frets}`);
    const open = inst.tuning[e.string - 1];
    if (open !== undefined && e.midi !== open + inst.capo + e.fret) {
      fail(name, `${at} midi ${e.midi} != tuning[${e.string - 1}] ${open} + capo ${inst.capo} + fret ${e.fret}`);
    }
    if (e.tick + e.duration > endTick) fail(name, `${at} ends at ${e.tick + e.duration}, after the last bar (${endTick})`);
    if ((e.finger === undefined) !== (e.fingerSource === undefined)) {
      fail(name, `${at} finger and fingerSource must be present together`);
    }
    if (e.flags === undefined) fail(name, `${at} has no flags`);
    if (e.src === undefined || !isInt(e.src.bar) || e.src.bar < 0 || e.src.bar >= ex.bars.length) {
      fail(name, `${at} src.bar must index bars`);
    }

    const prev = events[i - 1];
    if (prev !== undefined && (e.tick < prev.tick || (e.tick === prev.tick && e.string <= prev.string))) {
      fail(name, `${at} is out of order (sort by tick, then string)`);
    }

    const before = lastOnString.get(e.string);
    if (before !== undefined && before.tick + before.duration > e.tick) {
      fail(name, `${at} overlaps ${before.id} on string ${e.string} (that one ends at ${before.tick + before.duration})`);
    }
    lastOnString.set(e.string, e);

    if (e.pitch !== undefined) {
      const pts = e.pitch.points;
      if (!Array.isArray(pts) || pts.length < 2) fail(name, `${at} pitch curve needs at least 2 points`);
      else {
        if (pts[0]?.tick !== 0) fail(name, `${at} pitch curve must start at tick 0`);
        if (pts[pts.length - 1]?.tick !== e.duration) {
          fail(name, `${at} pitch curve must end at the duration ${e.duration}, ends at ${pts[pts.length - 1]?.tick}`);
        }
        pts.forEach((p, k) => {
          if (!isInt(p.tick)) fail(name, `${at} pitch point ${k} tick must be an integer`);
          const q = pts[k - 1];
          if (q !== undefined && p.tick < q.tick) fail(name, `${at} pitch curve ticks decrease at point ${k}`);
        });
      }
    }
    if (e.vibrato !== undefined && (!isInt(e.vibrato.startTick) || e.vibrato.startTick < 0 || e.vibrato.startTick >= e.duration)) {
      fail(name, `${at} vibrato.startTick must lie inside the event`);
    }
    if (e.slide !== undefined) {
      const sl = e.slide;
      if (!isInt(sl.startTick) || !isInt(sl.endTick) || sl.startTick < 0 || sl.endTick <= sl.startTick || sl.endTick > e.duration) {
        fail(name, `${at} slide needs integer ticks with 0 <= startTick < endTick <= duration`);
      }
      if (!isInt(sl.fromFret) || !isInt(sl.toFret) || sl.fromFret < 0 || sl.toFret < 0 || sl.fromFret > inst.frets || sl.toFret > inst.frets) {
        fail(name, `${at} slide fromFret and toFret must be frets on the neck`);
      }
      if ((sl.kind === "legato" || sl.kind === "shift" || sl.kind === "out") && (sl.fromFret !== e.fret || sl.endTick !== e.duration)) {
        fail(name, `${at} ${sl.kind} slide must start from the event's fret and end at its duration`);
      }
      if (sl.kind === "in" && (sl.toFret !== e.fret || sl.startTick !== 0)) {
        fail(name, `${at} slide in must arrive at the event's fret and start at tick 0`);
      }
    }
    if (e.strum !== undefined && (e.strum.index < 0 || e.strum.index >= e.strum.of)) {
      fail(name, `${at} strum.index must be in 0..of-1`);
    }
  });

  const groups = ex.groups;
  if (!Array.isArray(groups)) {
    fail(name, "groups must be an array");
    return;
  }
  const seen = new Array<number>(events.length).fill(0);
  groups.forEach((g, gi) => {
    const prev = groups[gi - 1];
    if (prev !== undefined && g.tick <= prev.tick) fail(name, `groups[${gi}] tick ${g.tick} is not after ${prev.tick}`);
    if (!Array.isArray(g.events) || g.events.length === 0) {
      fail(name, `groups[${gi}] has no events`);
      return;
    }
    g.events.forEach((idx, k) => {
      const ev = events[idx];
      if (!isInt(idx) || ev === undefined) {
        fail(name, `groups[${gi}] references missing event index ${idx}`);
        return;
      }
      seen[idx] = (seen[idx] ?? 0) + 1;
      if (ev.tick !== g.tick) fail(name, `groups[${gi}] (tick ${g.tick}) contains ${ev.id}, which starts at ${ev.tick}`);
      if (ev.src.bar !== g.bar) fail(name, `groups[${gi}].bar ${g.bar} differs from ${ev.id} src.bar ${ev.src.bar}`);
      const before = g.events[k - 1];
      if (before !== undefined && idx <= before) fail(name, `groups[${gi}] indices are not ascending`);
    });
  });
  seen.forEach((n, i) => {
    if (n !== 1) fail(name, `events[${i}] (${events[i]?.id}) is in ${n} groups, expected exactly 1`);
  });
}

function lintFixture(name: string): void {
  const dir = join(root, name);
  const missing = REQUIRED.filter((f) => !existsSync(join(dir, f)));
  for (const f of missing) fail(name, `missing ${f}`);
  if (missing.length > 0) return;

  const meta = readJson(name, "meta.json") as Meta | undefined;
  const ex = readJson(name, "expected.events.json") as Expected | undefined;
  if (meta === undefined || ex === undefined) return;

  if (meta.name !== name) fail(name, `meta.name "${meta.name}" differs from the folder name`);
  if (typeof meta.description !== "string" || meta.description === "") fail(name, "meta.description is empty");
  if (!Array.isArray(meta.features) || meta.features.length === 0) fail(name, "meta.features is empty");
  if (!isInt(meta.track) || meta.track < 0) fail(name, "meta.track must be a non-negative integer");

  if (ex.ppq !== 960) fail(name, `ppq is ${String(ex.ppq)}, expected 960`);
  const inst = ex.instrument;
  if (inst === undefined || !Array.isArray(inst.tuning) || inst.tuning.length < 4 || inst.tuning.length > 8) {
    fail(name, "instrument.tuning must list 4 to 8 strings");
    return;
  }
  if (!isInt(inst.capo) || inst.capo < 0 || !isInt(inst.frets) || inst.frets < 1 || inst.frets > 24) {
    fail(name, "instrument needs an integer capo >= 0 and frets 1..24");
  }

  lintTempo(name, ex.tempo);
  const endTick = lintBars(name, ex.bars);
  lintEvents(name, ex, endTick);

  if (!Array.isArray(meta.frames) || meta.frames.length < MIN_FRAMES) {
    fail(name, `meta.frames needs at least ${MIN_FRAMES} ticks`);
  } else {
    meta.frames.forEach((f, i) => {
      if (!isInt(f.tick) || f.tick < 0 || f.tick >= endTick) fail(name, `frames[${i}] tick ${f.tick} is outside 0..${endTick - 1}`);
      if (typeof f.why !== "string" || f.why === "") fail(name, `frames[${i}] needs a "why"`);
    });
  }

  const ids = new Set(ex.events.map((e) => e.id));
  if (existsSync(join(dir, "expected.fingering.json"))) {
    const fing = readJson(name, "expected.fingering.json") as ExpectedFingering | undefined;
    if (fing !== undefined) {
      if (!Array.isArray(fing.events)) fail(name, "expected.fingering.json has no events array");
      else
        for (const f of fing.events) {
          if (!ids.has(f.id)) fail(name, `expected.fingering.json references missing event ${f.id}`);
          if (![0, 1, 2, 3, 4].includes(f.finger)) fail(name, `expected.fingering.json finger ${f.finger} for ${f.id} is not 0..4`);
        }
    }
  }
  if (existsSync(join(dir, "expected.lens.json"))) {
    const lens = readJson(name, "expected.lens.json") as ExpectedLens | undefined;
    if (lens !== undefined) {
      if (!Array.isArray(lens.segments) || lens.segments.length === 0) fail(name, "expected.lens.json has no segments");
      else
        lens.segments.forEach((s, i) => {
          const prev = lens.segments[i - 1];
          if (s.endTick <= s.startTick) fail(name, `lens segment ${i} is empty`);
          if (prev !== undefined && s.startTick !== prev.endTick) fail(name, `lens segment ${i} does not start where segment ${i - 1} ends`);
          if (typeof s.title !== "string" || s.title === "") fail(name, `lens segment ${i} has no title`);
        });
    }
  }
}

const fixtures = readdirSync(root)
  .filter((n) => !NOT_FIXTURES.has(n) && statSync(join(root, n)).isDirectory())
  .sort();

if (fixtures.length === 0) {
  console.log("fixture lint: no fixtures found in v2/fixtures/");
  process.exit(0);
}

for (const name of fixtures) lintFixture(name);

if (violations.length > 0) {
  for (const v of violations) console.error(v);
  console.error(`fixture lint: ${violations.length} violation(s) in ${fixtures.length} fixture(s)`);
  process.exit(1);
}
console.log(`fixture lint: ${fixtures.length} fixture(s) OK`);
