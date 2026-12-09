import type {
  BarSpan,
  ChordCardVM,
  ChordDiagramVM,
  ChordSpan,
  ChordSymbol,
  Finger,
  NowNextVM,
  Tick,
  Timeline,
  ToneRole,
  Voicing,
} from "@gt/contracts";
import { voicings } from "@gt/fretboard";
import { MIN_DIAGRAM_ROWS } from "./constants.js";
import { chordText, deepFreeze } from "./util.js";

/**
 * A chord diagram for one voicing. Rows are numbered from 1 at `baseFret`
 * downward (fret `baseFret + 1` is row 2), so a dot's row is its fret minus
 * `baseFret` plus 1. `open` and `muted` list string numbers; a dot is flagged
 * as the root when the voicing's tone role there is `root` (a doubled root is
 * a `doubling`, not flagged). `index` and `count` read "n of N".
 * @public
 */
export function chordDiagramVM(chord: ChordSymbol, voicing: Voicing, index = 1, count = 1): ChordDiagramVM {
  const dots: ChordDiagramVM["dots"] = [];
  const open: number[] = [];
  const muted: number[] = [];
  let lastRow = 0;
  voicing.frets.forEach((fret, i) => {
    const string = i + 1;
    if (fret === null) {
      muted.push(string);
    } else if (fret === 0) {
      open.push(string);
    } else {
      const row = fret - voicing.baseFret + 1;
      lastRow = Math.max(lastRow, row);
      const role: ToneRole = voicing.toneRoles[i] ?? "doubling";
      const finger: Finger | null | undefined = voicing.fingers[i];
      dots.push({
        string,
        row,
        role,
        isRoot: role === "root",
        ...(finger !== undefined && finger !== null && finger > 0 ? { finger } : {}),
      });
    }
  });
  const barres = voicing.barres.map((b) => {
    const row = b.fret - voicing.baseFret + 1;
    lastRow = Math.max(lastRow, row);
    return { row, fromString: b.fromString, toString: b.toString, finger: b.finger };
  });
  return deepFreeze({
    name: chordText(chord),
    strings: voicing.frets.length,
    baseFret: voicing.baseFret,
    rows: Math.max(MIN_DIAGRAM_ROWS, lastRow),
    dots,
    barres,
    open,
    muted,
    index,
    count,
  });
}

/** Bars (possibly fractional) between two ticks, counting each bar by its own length. */
function barsBetween(bars: readonly BarSpan[], from: Tick, to: Tick): number {
  if (to <= from) return 0;
  if (bars.length === 0) return (to - from) / 3840;
  let total = 0;
  for (const b of bars) {
    const overlap = Math.min(to, b.endTick) - Math.max(from, b.startTick);
    if (overlap > 0 && b.endTick > b.startTick) total += overlap / (b.endTick - b.startTick);
  }
  return total;
}

function card(timeline: Timeline, span: ChordSpan): ChordCardVM {
  const found = voicings(timeline.instrument, span.chord);
  const first = found.ok ? found.value[0] : undefined;
  return first === undefined
    ? { name: chordText(span.chord) }
    : { name: chordText(span.chord), diagram: chordDiagramVM(span.chord, first, 1, found.ok ? found.value.length : 1) };
}

/**
 * The chord sounding at `tick` and the next different chord, each with a
 * diagram (the finder's first voicing), and the bars until that change,
 * which may be fractional. Without a chord track the pair is empty and
 * `barsRemaining` is 0.
 * @public
 */
export function nowNextVM(timeline: Timeline, tick: Tick): NowNextVM {
  const spans = timeline.chords;
  const now = spans.find((s) => s.startTick <= tick && tick < s.endTick);
  const nowName = now === undefined ? undefined : chordText(now.chord);
  const next = spans.find(
    (s) =>
      s.startTick > tick &&
      (now === undefined || s.startTick >= now.endTick) &&
      (nowName === undefined || chordText(s.chord) !== nowName),
  );
  return deepFreeze({
    now: now === undefined ? null : card(timeline, now),
    next: next === undefined ? null : card(timeline, next),
    barsRemaining: next === undefined ? 0 : barsBetween(timeline.bars, tick, next.startTick),
  });
}
