import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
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

/** `meta.json` of a fixture. */
export interface FixtureMeta {
  name: string;
  description: string;
  features: string[];
  /** Track index to compile. */
  track: number;
  key?: Key;
  /** Ticks at which golden frames are taken, with the reason each is interesting. */
  frames: { tick: number; why: string }[];
}

/** `expected.events.json` of a fixture: the hand-derived timeline. */
export interface ExpectedTimeline {
  ppq: 960;
  instrument: Instrument;
  tempo: TempoPoint[];
  bars: BarSpan[];
  events: FretEvent[];
  groups?: EventGroup[];
}

/** Optional `expected.fingering.json`. */
export interface ExpectedFingering {
  events: { id: FretEventId; finger: Finger }[];
}

/** Optional `expected.lens.json`. */
export interface ExpectedLens {
  segments: { startTick: Tick; endTick: Tick; title: string; lens: Lens }[];
}

/** A loaded fixture folder. */
export interface Fixture {
  name: string;
  /** alphaTex text of `source.atex`. */
  source: string;
  meta: FixtureMeta;
  expected: ExpectedTimeline;
  fingering?: ExpectedFingering;
  lens?: ExpectedLens;
}

/**
 * Absolute path of `v2/fixtures`. Precedence: the `dir` argument, then env
 * `GT_FIXTURES_DIR`, then the directory resolved from this file's location.
 */
export function fixturesDir(dir?: string): string {
  if (dir !== undefined) return resolve(dir);
  const env = process.env["GT_FIXTURES_DIR"];
  if (env !== undefined && env !== "") return resolve(env);
  return resolve(fileURLToPath(new URL("../../../fixtures", import.meta.url)));
}

/** Sorted names of fixture folders (those containing `source.atex`); skips `real`. */
export function listFixtures(dir?: string): string[] {
  const root = fixturesDir(dir);
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter(
      (n) =>
        n !== "real" &&
        statSync(join(root, n)).isDirectory() &&
        existsSync(join(root, n, "source.atex")),
    )
    .sort();
}

function readText(name: string, root: string, file: string): string {
  const path = join(root, name, file);
  if (!existsSync(path)) {
    throw new Error(`fixture "${name}": missing file ${file} (${path})`);
  }
  return readFileSync(path, "utf8");
}

function readJson<T>(name: string, root: string, file: string, required: boolean): T | undefined {
  if (!required && !existsSync(join(root, name, file))) return undefined;
  const text = readText(name, root, file);
  try {
    return JSON.parse(text) as T;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(`fixture "${name}": malformed JSON in ${file}: ${msg}`, { cause: e });
  }
}

/** Loads `v2/fixtures/<name>/` with a clear error naming the fixture and file on any problem. */
export function loadFixture(name: string, dir?: string): Fixture {
  const root = fixturesDir(dir);
  if (!existsSync(join(root, name))) {
    throw new Error(`fixture "${name}": folder not found in ${root}`);
  }
  const source = readText(name, root, "source.atex");
  const meta = readJson<FixtureMeta>(name, root, "meta.json", true) as FixtureMeta;
  const expected = readJson<ExpectedTimeline>(name, root, "expected.events.json", true) as ExpectedTimeline;
  if (!Array.isArray(expected.events)) {
    throw new Error(`fixture "${name}": expected.events.json has no events array`);
  }
  const fixture: Fixture = { name, source, meta, expected };
  const fingering = readJson<ExpectedFingering>(name, root, "expected.fingering.json", false);
  if (fingering !== undefined) fixture.fingering = fingering;
  const lens = readJson<ExpectedLens>(name, root, "expected.lens.json", false);
  if (lens !== undefined) fixture.lens = lens;
  return fixture;
}

/** Bytes of `fixtures/real/<fileName>`, or `null` when absent (owner-supplied files may be missing). */
export function loadRealFixture(fileName: string, dir?: string): Uint8Array | null {
  const path = join(fixturesDir(dir), "real", fileName);
  if (!existsSync(path)) return null;
  return new Uint8Array(readFileSync(path));
}
