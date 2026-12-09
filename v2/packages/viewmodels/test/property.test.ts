import { describe, expect, test } from "vitest";
import fc from "fast-check";
import type {
  ColorBy,
  ExerciseInput,
  FretboardFrame,
  Handedness,
  ImportReport,
  ItemStatsMap,
  LabelMode,
  LibraryEntry,
  Lookahead,
  MetronomeConfig,
  Orientation,
  PracticeLog,
  StrumPattern,
} from "@gt/contracts";
import { authoredOpenShapes, positions, voicings } from "@gt/fretboard";
import { STRUM_PATTERNS, clicks, parsePattern, resolveMetronome } from "@gt/generators";
import { importScore } from "@gt/importers";
import { frameAt } from "@gt/lens";
import { addSession, emptyLog } from "@gt/practice";
import { fcParams, listFixtures, loadFixture } from "@gt/testkit";
import { parseChord } from "@gt/theory";
import { initialTransport, positionAt, transport } from "@gt/timeline";
import {
  bendGaugeVM,
  chordDiagramVM,
  contextVM,
  exerciseVM,
  importVM,
  lensDetailVM,
  lensPickerVM,
  libraryVM,
  markerVMs,
  metronomeVM,
  neckVM,
  nowNextVM,
  nowPlayingVM,
  positionVM,
  practiceLogVM,
  progressionVM,
  stringVMs,
  strumGridVM,
  tabRibbonVM,
  transportVM,
} from "../src/index.js";
import { hasDecimal, prepare, type Piece } from "./helpers.js";

const pieces: Piece[] = listFixtures().map(prepare);
const ORIENTATIONS: readonly Orientation[] = ["horizontal", "vertical"];
const HANDEDNESS: readonly Handedness[] = ["right", "left"];
const LABELS: readonly LabelMode[] = ["degree", "note", "finger", "none"];
const COLORS: readonly ColorBy[] = ["role", "finger", "inversion", "shape"];
const LOOKAHEADS: readonly Lookahead[] = ["off", "next", "bar"];

/** Walks a view-model: every number is finite and no string holds a decimal number. */
function check(vm: unknown, path = "vm"): void {
  if (typeof vm === "number") {
    if (!Number.isFinite(vm)) throw new Error(`${path} is not finite: ${vm}`);
  } else if (typeof vm === "string") {
    if (hasDecimal(vm)) throw new Error(`${path} has a decimal number: ${vm}`);
  } else if (Array.isArray(vm)) {
    vm.forEach((v, i) => check(v, `${path}[${i}]`));
  } else if (typeof vm === "object" && vm !== null) {
    for (const [k, v] of Object.entries(vm)) check(v, `${path}.${k}`);
  }
}

const chordOf = (text: string) => {
  const r = parseChord(text);
  if (!r.ok) throw new Error(`bad chord ${text}`);
  return r.value;
};

const report: ImportReport = (() => {
  const fixture = loadFixture("bend-full");
  const r = importScore(new TextEncoder().encode(fixture.source), { filename: "bend-full.atex" });
  if (!r.ok) throw new Error("import failed");
  return r.value.report;
})();

const strumPattern: StrumPattern = (() => {
  const preset = STRUM_PATTERNS.find((p) => p.id === "S05");
  if (preset === undefined) throw new Error("no preset");
  const r = parsePattern(preset.text, { meter: preset.meter, slotsPerBeat: preset.slotsPerBeat });
  if (!r.ok) throw new Error("bad pattern");
  return r.value;
})();

const metronome: MetronomeConfig = resolveMetronome({
  bpm: 100,
  beatsPerBar: 4,
  trainer: { step: 5, everyBars: 2, target: 140 },
});
const firstClick = [...clicks(metronome, 1, 2)][0] ?? null;

/** A 12-bar piece with a chord track, so the now-playing form grid is built. */
const formPiece = (() => {
  const timeline = (pieces.find((p) => p.name === "blues-12bar-bm") as Piece).timeline;
  const chords = timeline.bars.map((b, i) => ({
    startTick: b.startTick,
    endTick: b.endTick,
    chord: chordOf(i % 2 === 0 ? "Bm" : "G"),
    source: "file" as const,
  }));
  return { ...timeline, chords };
})();

const log: PracticeLog = addSession(addSession(emptyLog(), "2026-12-08", 25, "bends"), "2026-12-09", 45, "scales");
const entries: LibraryEntry[] = [
  { id: "a", title: "Song A", artist: "Someone", format: "gp5", size: 1000, addedOn: "2026-12-01", trackId: "t0" },
  { id: "b", title: "Song B", format: "alphatex", size: 10, addedOn: "2026-12-02", trackId: null },
];
const stats: ItemStatsMap = {
  a: { bestBpm: 92, lastPlayed: "2026-12-08", laps: 3, attempts: 4, correct: 3, loops: [] },
};

describe("view-model properties", () => {
  test("every builder returns finite coordinates and decimal-free labels for random frames of the fixtures", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: pieces.length - 1 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.constantFrom(...ORIENTATIONS),
        fc.constantFrom(...HANDEDNESS),
        fc.constantFrom<"across" | "along">("across", "along"),
        fc.constantFrom(...LABELS),
        fc.constantFrom(...COLORS),
        fc.constantFrom(...LOOKAHEADS),
        (which, where, orientation, handedness, depiction, labels, colorBy, lookahead) => {
          const p = pieces[which] as Piece;
          const tl = p.timeline;
          const tick = Math.round(where * tl.endTick);
          const frame: FretboardFrame = frameAt(tl, p.track, p.resolved, tick, { lookahead });
          const neck = neckVM({ instrument: tl.instrument, viewport: frame.camera, orientation, handedness });
          check(neck, "neck");
          const settings = { depiction, labels, colorBy };
          const markers = markerVMs(frame, neck, settings, { key: p.key, instrument: tl.instrument });
          check(markers, "markers");
          for (const m of markers) expect(m.a11yLabel.length).toBeGreaterThan(0);
          check(stringVMs(frame, neck, settings), "strings");
          check(
            tabRibbonVM(
              tl,
              { startTick: Math.max(0, tick - 7680), endTick: tick + 7680, tick },
              { a: tick, b: tick + 3840 },
            ),
            "ribbon",
          );
          check(nowNextVM(tl, tick), "nowNext");
          const state = transport(initialTransport(tl), { type: "seek", target: { kind: "tick", tick }, audioTime: 0 });
          check(transportVM(state, positionAt(state, 0), tl), "transport");
          check(strumGridVM(strumPattern, tick), "strum");
          check(metronomeVM(metronome, firstClick), "metronome");
          check(nowPlayingVM({ title: p.name, artist: null }, tl, tick, frame.seconds), "nowPlaying");
          const form = nowPlayingVM({ title: "Form", artist: "A" }, formPiece, tick % formPiece.endTick, frame.seconds);
          check(form, "nowPlaying form");
          expect(form.formGrid?.cells).toHaveLength(12);
          expect(form.formGrid?.cells.filter((c) => c.current)).toHaveLength(1);
          for (const a of frame.active) check(bendGaugeVM(a), "bendGauge");
          const lens = p.track[0]?.lens;
          if (lens !== undefined) {
            check(lensPickerVM(lens, tl.instrument), "lensPicker");
            check(lensDetailVM(lens), "lensDetail");
            const input: ExerciseInput = {
              lens,
              instrument: tl.instrument,
              pattern: "straight",
              rhythm: "eighths",
              direction: "up",
              accent: "beat",
              picking: "alternate",
              legato: false,
              bpm: 90,
            };
            check(exerciseVM(input, tl), "exercise");
          }
          check(contextVM(p.key, tl.instrument, "track"), "context");
          check(progressionVM(p.key, [{ chord: chordOf("Bm"), beats: 4 }, { chord: chordOf("G"), beats: 4 }], 1), "progression");
        },
      ),
      fcParams,
    );
  });

  test("the diagram, position, library, import and practice view-models are finite and decimal-free", () => {
    const c = chordOf("Am7");
    const piece = pieces[0] as Piece;
    const found = voicings(piece.timeline.instrument, c);
    if (!found.ok) throw new Error("no voicings");
    for (const [i, v] of found.value.entries()) check(chordDiagramVM(c, v, i + 1, found.value.length), "diagram");
    for (const v of authoredOpenShapes(chordOf("G"))) check(chordDiagramVM(chordOf("G"), v, 1, 1), "diagram");
    const neck = neckVM({
      instrument: piece.timeline.instrument,
      viewport: { loFret: 3, hiFret: 12 },
      orientation: "horizontal",
      handedness: "right",
    });
    const boxes = positions(piece.timeline.instrument, piece.key.tonic, "minor-pentatonic", "box");
    if (!boxes.ok) throw new Error("no positions");
    for (const b of boxes.value) check(positionVM(b, neck), "position");
    check(libraryVM(entries, stats), "library");
    check(importVM({ status: "done", report, failure: null, selectedTrackId: report.defaultTrackId }), "import");
    check(importVM({ status: "failed", report: null, failure: "corrupt-file", selectedTrackId: null }), "import");
    check(importVM({ status: "idle", report: null, failure: null, selectedTrackId: null }), "import");
    check(practiceLogVM(log, "2026-12-09"), "practice");
  });
});
