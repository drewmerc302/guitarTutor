// Engine benchmarks (05 section 5, Gate E): frameAt on the 12-bar blues
// fixture, the voicing finder, and compile. Run with `pnpm --dir v2 bench`.
// Exits non-zero when a budget is missed:
//   frameAt   median < 0.5 ms and p99 < 2 ms (02 section 10)
//   voicings  median per chord < 20 ms (02 section 10)
// compile is reported, not gated (its budget is for a 5-minute, 6-track file).
import { performance } from "node:perf_hooks";
import type { ChordSymbol, Score, Timeline } from "@gt/contracts";
import { makeInstrument, TUNINGS, voicings } from "../packages/fretboard/src/index.js";
import { importScore } from "../packages/importers/src/index.js";
import { frameAt } from "../packages/lens/src/frame/index.js";
import { autoLens, resolveLens } from "../packages/lens/src/resolve/index.js";
import { loadFixture } from "../packages/testkit/src/index.js";
import { compile, handPositions, inferFingers } from "../packages/timeline/src/index.js";

const FIXTURE = "blues-12bar-bm";
const FRAME_SAMPLES = 20_000;
const FRAME_MEDIAN_MS = 0.5;
const FRAME_P99_MS = 2;
const VOICING_MEDIAN_MS = 20;
const VOICING_ROUNDS = 5;
const COMPILE_ROUNDS = 200;

function quantile(sorted: readonly number[], q: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? Number.NaN;
}

function time(run: () => void): number {
  const start = performance.now();
  run();
  return performance.now() - start;
}

function summary(samples: number[]): { median: number; p99: number } {
  const sorted = [...samples].sort((a, b) => a - b);
  return { median: quantile(sorted, 0.5), p99: quantile(sorted, 0.99) };
}

const ms = (x: number): string => `${x.toFixed(4)} ms`;

function loadBlues(): { score: Score; trackId: string } {
  const fixture = loadFixture(FIXTURE);
  const imported = importScore(new TextEncoder().encode(fixture.source), { filename: `${FIXTURE}.atex` });
  if (!imported.ok) throw new Error(`import failed: ${imported.reason}`);
  const score = imported.value.score;
  const trackId = score.tracks[fixture.meta.track]?.id ?? imported.value.report.defaultTrackId;
  if (trackId === null || trackId === undefined) throw new Error("no track");
  return { score, trackId };
}

function playTimeline(score: Score, trackId: string): Timeline {
  const compiled = compile(score, trackId);
  if (!compiled.ok) throw new Error(`compile failed: ${compiled.reason}`);
  const hands = handPositions(compiled.value);
  return inferFingers({ ...compiled.value, hands }, hands);
}

let failed = false;
function check(name: string, ok: boolean): void {
  console.log(`  ${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) failed = true;
}

// frameAt
const { score, trackId } = loadBlues();
const timeline = playTimeline(score, trackId);
const key = loadFixture(FIXTURE).meta.key ?? timeline.key;
if (key === undefined) throw new Error("blues fixture has no key");
const track = autoLens(timeline, key);
const resolved = track.map((s) => {
  const r = resolveLens(timeline.instrument, s.lens);
  if (!r.ok) throw new Error(`resolveLens failed: ${r.reason}`);
  return r.value;
});
const ticks = Array.from({ length: FRAME_SAMPLES }, (_, i) => (i * timeline.endTick) / FRAME_SAMPLES);
for (const t of ticks) frameAt(timeline, track, resolved, t, { lookahead: "next" });
const frames = summary(ticks.map((t) => time(() => frameAt(timeline, track, resolved, t, { lookahead: "next" }))));
console.log(`frameAt (${FIXTURE}, ${FRAME_SAMPLES} evenly spaced ticks, lookahead next)`);
console.log(`  median ${ms(frames.median)}  p99 ${ms(frames.p99)}`);
check(`median < ${FRAME_MEDIAN_MS} ms`, frames.median < FRAME_MEDIAN_MS);
check(`p99 < ${FRAME_P99_MS} ms`, frames.p99 < FRAME_P99_MS);

// Voicing finder
const standard = makeInstrument(TUNINGS.standard.tuning, 0, 24);
if (!standard.ok) throw new Error(`makeInstrument failed: ${standard.reason}`);
const chords: ChordSymbol[] = [
  { root: { letter: "C", accidental: 0 }, quality: "maj" },
  { root: { letter: "A", accidental: 0 }, quality: "m" },
  { root: { letter: "G", accidental: 0 }, quality: "7" },
  { root: { letter: "F", accidental: 0 }, quality: "maj7" },
  { root: { letter: "B", accidental: 0 }, quality: "m7b5" },
  { root: { letter: "E", accidental: 0 }, quality: "9" },
  { root: { letter: "D", accidental: 1 }, quality: "dim7" },
  { root: { letter: "B", accidental: -1 }, quality: "13" },
  { root: { letter: "F", accidental: 1 }, quality: "m11" },
  { root: { letter: "A", accidental: -1 }, quality: "7#9" },
  { root: { letter: "D", accidental: 0 }, quality: "sus4" },
  { root: { letter: "E", accidental: 0 }, quality: "add9" },
];
const perChord: number[] = [];
for (const c of chords) {
  voicings(standard.value, c);
  const rounds = Array.from({ length: VOICING_ROUNDS }, () => time(() => voicings(standard.value, c)));
  perChord.push(summary(rounds).median);
}
const voicing = summary(perChord);
console.log(`voicings (${chords.length} chords, standard tuning, median of ${VOICING_ROUNDS} runs each)`);
console.log(`  median ${ms(voicing.median)}  max ${ms(Math.max(...perChord))}`);
check(`median per chord < ${VOICING_MEDIAN_MS} ms`, voicing.median < VOICING_MEDIAN_MS);

// compile
for (let i = 0; i < 10; i++) compile(score, trackId);
const compiles = summary(Array.from({ length: COMPILE_ROUNDS }, () => time(() => compile(score, trackId))));
console.log(`compile (${FIXTURE}, ${COMPILE_ROUNDS} runs)`);
console.log(`  median ${ms(compiles.median)}  p99 ${ms(compiles.p99)}`);

if (failed) {
  console.log("bench: FAILED");
  process.exitCode = 1;
} else {
  console.log("bench: OK");
}
