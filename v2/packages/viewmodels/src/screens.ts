import type {
  ActiveMarker,
  BendGaugeVM,
  ChordSymbol,
  ContextVM,
  ExerciseInput,
  ExercisePattern,
  ExerciseVM,
  ImportFailure,
  ImportReport,
  ImportVM,
  Instrument,
  IsoDate,
  ItemStatsMap,
  Key,
  Lens,
  LensDetailVM,
  LensPickerVM,
  LibraryEntry,
  LibraryVM,
  NeckVM,
  NowPlayingVM,
  Point,
  PositionVM,
  PracticeLog,
  PracticeLogVM,
  ProgressionVM,
  Position,
  Seconds,
  Tick,
  Timeline,
} from "@gt/contracts";
import { TUNINGS, outline, positions } from "@gt/fretboard";
import { lensTitle } from "@gt/lens";
import { heatmap, streak } from "@gt/practice";
import { CHORDS, SCALES, degreeLabels, romanNumeral, spellScale } from "@gt/theory";
import { FORM_GRID_COLUMNS, FORM_GRID_MAX_BARS, FORM_GRID_MIN_BARS, HEATMAP_WEEKS, OPEN_COLUMN_WIDTH } from "./constants.js";
import { acrossAt, layoutOf, transform, wireAlong, type Layout } from "./geometry.js";
import { bendAmountText } from "./ribbon.js";
import { barIndexAt, chordText, deepFreeze, keyText, noteText } from "./util.js";

const PATTERN_NAMES: Readonly<Record<ExercisePattern, string>> = {
  straight: "Straight",
  "double-pick": "Double pick",
  "groups-of-3": "Groups of 3",
  "groups-of-4": "Groups of 4",
  "groups-of-5": "Groups of 5",
  "groups-of-6": "Groups of 6",
  thirds: "Thirds",
  fourths: "Fourths",
  "diatonic-triads": "Diatonic triads",
  "string-skip": "String skipping",
  "one-per-string": "One per string",
  spider: "Spider",
};

/**
 * Exercise summary: the lens's title and the pattern as the title, the
 * settings echoed, and the length of the generated piece (`summary` is its
 * compiled timeline, or any value with its events and bars).
 * @public
 */
export function exerciseVM(input: ExerciseInput, summary: Pick<Timeline, "events" | "bars">): ExerciseVM {
  return deepFreeze({
    title: `${lensTitle(input.lens, input.instrument)}: ${PATTERN_NAMES[input.pattern]}`,
    pattern: input.pattern,
    rhythm: input.rhythm,
    direction: input.direction,
    bpm: input.bpm,
    noteCount: summary.events.length,
    bars: summary.bars.length,
  });
}

/**
 * Practice log summary: today's minutes, the current and best streaks, a
 * heatmap of the last `weeks` weeks (default 12) ending today, minutes per
 * focus (most first), and the note to self.
 * @public
 */
export function practiceLogVM(log: PracticeLog, today: IsoDate, weeks: number = HEATMAP_WEEKS): PracticeLogVM {
  const day = Object.prototype.hasOwnProperty.call(log.days, today) ? log.days[today] : undefined;
  const focus = Object.entries(log.focusMinutes)
    .map(([name, minutes]) => ({ focus: name, minutes }))
    .sort((a, b) => b.minutes - a.minutes || a.focus.localeCompare(b.focus));
  return deepFreeze({
    todayMinutes: day?.minutes ?? 0,
    streak: streak(log, today),
    bestStreak: log.bestStreak,
    heatmap: heatmap(log, weeks, today),
    focus,
    nextNote: log.nextNote ?? null,
  });
}

/**
 * The library list: each entry with the best tempo and last played date from
 * the per-item stats, when there are any.
 * @public
 */
export function libraryVM(entries: readonly LibraryEntry[], stats: ItemStatsMap): LibraryVM {
  return deepFreeze({
    items: entries.map((e) => {
      const s = Object.prototype.hasOwnProperty.call(stats, e.id) ? stats[e.id] : undefined;
      return {
        id: e.id,
        title: e.title,
        artist: e.artist ?? null,
        format: e.format,
        bestBpm: s?.bestBpm ?? null,
        lastPlayed: s?.lastPlayed ?? null,
      };
    }),
  });
}

/**
 * State of the import flow, what `importVM` turns into display data.
 * @public
 */
export interface ImportState {
  status: ImportVM["status"];
  report: ImportReport | null;
  failure: ImportFailure | null;
  /** The track chosen to play, `null` for none yet. */
  selectedTrackId: string | null;
}

const FAILURE_MESSAGES: Readonly<Record<ImportFailure, string>> = {
  "unrecognised-format": "This file is not a score format we can read.",
  "unsupported-format": "This format is recognised but not supported yet.",
  "corrupt-file": "The file looks damaged and could not be read.",
  "file-too-large": "The file is too large to import.",
  "import-timeout": "Reading the file took too long.",
  "no-tracks": "The file has no tracks.",
  "too-complex": "The file is too complex to import.",
};

/**
 * Import flow: status, the report, a message (the failure in words, or how many
 * issues the import found), and the playable tracks with the default one marked
 * and the selected one flagged. Percussion tracks are left out.
 * @public
 */
export function importVM(state: ImportState): ImportVM {
  const report = state.report;
  const issues = report?.issues.length ?? 0;
  let message: string | null = null;
  if (state.status === "reading") message = "Reading the file";
  else if (state.status === "failed") {
    message = state.failure === null ? "The import failed." : FAILURE_MESSAGES[state.failure];
  } else if (state.status === "done" && issues > 0) message = issues === 1 ? "1 issue found" : `${issues} issues found`;
  return deepFreeze({
    status: state.status,
    report,
    failure: state.failure,
    message,
    tracks: (report?.tracks ?? [])
      .filter((t) => !t.isPercussion)
      .map((t) => ({
        id: t.id,
        label: `${t.name}, ${t.strings} strings`,
        isDefault: t.id === report?.defaultTrackId,
        selected: t.id === state.selectedTrackId,
      })),
  });
}

/**
 * Progression builder: each chord with its roman numeral in the key, its beats,
 * and whether it is the current one.
 * @public
 */
export function progressionVM(
  key: Key,
  chords: readonly { chord: ChordSymbol; beats: number }[],
  current: number | null,
): ProgressionVM {
  return deepFreeze({
    keyLabel: keyText(key),
    chords: chords.map((c, i) => ({
      name: chordText(c.chord),
      numeral: romanNumeral(key, c.chord).text,
      beats: c.beats,
      current: i === current,
    })),
  });
}

const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;

function tuningLabel(instrument: Instrument): string {
  const same = Object.values(TUNINGS).find(
    (t) => t.tuning.length === instrument.tuning.length && t.tuning.every((m, i) => m === instrument.tuning[i]),
  );
  if (same !== undefined) return same.name;
  return [...instrument.tuning]
    .reverse()
    .map((m) => SHARP_NAMES[((m % 12) + 12) % 12] ?? "")
    .join(" ");
}

/**
 * Context bar: the key, the tuning (its preset name, or the open-string notes
 * from the lowest), the capo, and where the instrument came from.
 * @public
 */
export function contextVM(key: Key, instrument: Instrument, instrumentSource: ContextVM["instrumentSource"]): ContextVM {
  return deepFreeze({
    keyLabel: keyText(key),
    tuningLabel: tuningLabel(instrument),
    capo: instrument.capo,
    instrumentSource,
  });
}

/**
 * Lens picker: the lens's key, scale, chord and position as labels, the
 * scales to pick from, and the positions of the lens's position system for its
 * scale (none for a plain fret window).
 * @public
 */
export function lensPickerVM(lens: Lens, instrument: Instrument): LensPickerVM {
  const scale = lens.scale ?? lens.key.mode;
  const pos = lens.position;
  let list: { id: string; label: string }[] = [];
  let positionLabel: string | null = null;
  if (pos !== undefined && pos.system !== "window") {
    const found = positions(instrument, lens.key.tonic, scale, pos.system);
    if (found.ok) {
      list = found.value.map((p) => ({ id: p.id, label: p.label }));
      positionLabel = found.value.find((p) => p.id === pos.id)?.label ?? null;
    }
  } else if (pos !== undefined) {
    positionLabel = `frets ${pos.loFret ?? 0} to ${pos.hiFret ?? instrument.frets}`;
  }
  return deepFreeze({
    keyLabel: keyText(lens.key),
    scale: lens.scale ?? null,
    chordName: lens.chord === undefined ? null : chordText(lens.chord),
    positionLabel,
    scales: Object.values(SCALES).map((d) => ({ id: d.id, name: d.name })),
    positions: list,
  });
}

/** Along coordinate of a position outline's fret-wire coordinate (the open cell spans -1 to 0). */
function outlineAlong(l: Layout, w: number): number {
  return w >= 0 ? wireAlong(l, w) : wireAlong(l, 0) + OPEN_COLUMN_WIDTH * w;
}

/**
 * A scale position for pickers: its label and fret range, and its outline
 * polygons mapped onto `neck`'s unit box (orientation and handedness applied).
 * Parts outside the neck's fret window lie outside the box.
 * @public
 */
export function positionVM(position: Position, neck: NeckVM): PositionVM {
  const l = layoutOf(neck);
  const polygons: Point[][] = outline(position).polygons.map((poly) =>
    poly.vertices.map((v) => transform(l, outlineAlong(l, v.x), acrossAt(l, v.y + 0.5))),
  );
  return deepFreeze({
    system: position.system,
    id: position.id,
    label: position.label,
    loFret: position.loFret,
    hiFret: position.hiFret,
    outline: polygons,
  });
}

/**
 * Detail panel of a lens: its title, the scale's degrees and notes in the key,
 * the characteristic degrees, the mood word, and the chords the scale fits.
 * A lens without a scale shows the key's own scale.
 * @public
 */
export function lensDetailVM(lens: Lens): LensDetailVM {
  const id = lens.scale ?? lens.key.mode;
  const def = SCALES[id];
  const degrees = degreeLabels(id);
  const spelled = spellScale(lens.key.tonic, def);
  return deepFreeze({
    title: lensTitle(lens),
    degrees,
    notes: spelled.ok ? spelled.value.map(noteText) : [],
    characteristic: degrees.filter((_, i) => def.characteristic?.includes(def.intervals[i] ?? -1) === true),
    mood: def.mood ?? null,
    fitsChords: (def.fitsChords ?? []).map((q) => `${noteText(lens.key.tonic)}${CHORDS[q].symbol}`),
  });
}

/**
 * The bend gauge of an active marker, or `null` when it is not bending. It
 * shows the true bend even where the marker's deflection is clamped.
 * @public
 */
export function bendGaugeVM(active: ActiveMarker): BendGaugeVM | null {
  const bend = active.bend;
  if (bend === undefined) return null;
  return deepFreeze({
    eventId: active.eventId,
    amount: bend.amount,
    target: bend.target,
    current: active.pitchOffset,
    phase: bend.phase,
    label: bendAmountText(bend.target),
  });
}

/**
 * The now-playing header: title, artist, the section of the current bar,
 * 1-based bar n of N, the time, and the form grid (the chord of each bar, four
 * to a row, the current bar flagged) for a piece of 12 to 32 bars with a
 * chord track.
 * @public
 */
export function nowPlayingVM(
  meta: { title: string; artist: string | null },
  timeline: Timeline,
  tick: Tick,
  seconds: Seconds,
): NowPlayingVM {
  const index = tick <= 0 ? 0 : barIndexAt(timeline.bars, tick);
  const count = timeline.bars.length;
  const grid = count >= FORM_GRID_MIN_BARS && count <= FORM_GRID_MAX_BARS && timeline.chords.length > 0;
  return deepFreeze({
    title: meta.title,
    artist: meta.artist,
    section: timeline.bars[index]?.section ?? null,
    bar: index + 1,
    barCount: count,
    seconds,
    formGrid: grid
      ? {
          columns: FORM_GRID_COLUMNS,
          cells: timeline.bars.map((b, i) => {
            const span = timeline.chords.find((c) => c.startTick <= b.startTick && b.startTick < c.endTick);
            return { bar: i + 1, chordName: span === undefined ? "" : chordText(span.chord), current: i === index };
          }),
        }
      : null,
  });
}
