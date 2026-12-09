import type {
  BarSpan,
  FretEvent,
  LoopRange,
  RibbonBar,
  RibbonColumn,
  RibbonFret,
  RibbonGlyph,
  RibbonGlyphKind,
  RibbonWindow,
  Semitones,
  TabRibbonVM,
  Tick,
  Timeline,
} from "@gt/contracts";
import { barIndexAt, clamp, deepFreeze } from "./util.js";

/**
 * A bend's size as guitarists say it: 1/4, 1/2, 3/4, `full`, `1 1/4`,
 * `1 1/2`, `1 3/4`, `2` and so on, rounded to the nearest quarter step (a step
 * is two semitones). Empty below an eighth of a step.
 * @public
 */
export function bendAmountText(semitones: Semitones): string {
  const quarters = Math.round(Math.abs(semitones) * 2);
  if (quarters < 1) return "";
  if (quarters === 4) return "full";
  const whole = Math.floor(quarters / 4);
  const fraction = ["", "1/4", "1/2", "3/4"][quarters % 4] as string;
  if (whole === 0) return fraction;
  return fraction === "" ? String(whole) : `${whole} ${fraction}`;
}

/** The fret as printed on a tab line. */
function fretText(e: FretEvent): string {
  if (e.flags.dead) return "x";
  if (e.flags.ghost || e.via === "tie") return `(${e.fret})`;
  if (e.flags.harmonic !== undefined) return `<${e.fret}>`;
  return String(e.fret);
}

/**
 * The tab ribbon under the board for a tick window.
 *
 * `x` is 0 to 1 across the window and linear in ticks, so columns are
 * proportional to ticks inside every bar and the playhead is monotonic in
 * tick (clamped to the window's edges). Bars are those overlapping the window;
 * their `x0` and `x1` are clamped to 0 and 1, columns are the groups of events
 * that start inside the window. Glyphs: a bend arrow with its amount ("full",
 * "1/2") where the pitch starts to rise and a release arrow where it falls, and
 * for the other techniques the glyph kinds of `RibbonGlyphKind`; span glyphs
 * have `x2`. `loop` is the A to B span of a loop that overlaps the window.
 * @public
 */
export function tabRibbonVM(timeline: Timeline, window: RibbonWindow, loop?: LoopRange | null): TabRibbonVM {
  const { startTick, endTick } = window;
  const length = endTick - startTick;
  const xOf = (tick: Tick): number => (length > 0 ? (tick - startTick) / length : 0);
  const x01 = (tick: Tick): number => clamp(xOf(tick), 0, 1);
  const inWindow = (tick: Tick): boolean => tick >= startTick && tick < endTick;

  const bars: RibbonBar[] = [];
  const columnsOf = new Map<number, RibbonColumn[]>();
  timeline.bars.forEach((b: BarSpan) => {
    if (b.endTick <= startTick || b.startTick >= endTick) return;
    const columns: RibbonColumn[] = [];
    columnsOf.set(b.index, columns);
    bars.push({
      index: b.index,
      sourceBar: b.sourceBar,
      label: b.index === b.sourceBar ? String(b.index + 1) : `${b.index + 1} (${b.sourceBar + 1})`,
      x0: x01(b.startTick),
      x1: x01(b.endTick),
      columns,
    });
  });

  // Columns: events that start inside the window, grouped by start tick.
  const column = new Map<number, RibbonColumn>();
  for (const e of timeline.events) {
    if (!inWindow(e.tick)) continue;
    const bar = timeline.bars[barIndexAt(timeline.bars, e.tick)];
    const columns = bar === undefined ? undefined : columnsOf.get(bar.index);
    if (columns === undefined) continue;
    let c = column.get(e.tick);
    if (c === undefined) {
      c = { tick: e.tick, x: xOf(e.tick), frets: [] };
      column.set(e.tick, c);
      columns.push(c);
    }
    const fret: RibbonFret = { string: e.string, text: fretText(e), eventId: e.id };
    c.frets.push(fret);
  }
  for (const c of column.values()) c.frets.sort((a, b) => a.string - b.string);

  const glyphs: RibbonGlyph[] = [];
  const point = (kind: RibbonGlyphKind, tick: Tick, string?: number, text?: string): void => {
    if (!inWindow(tick)) return;
    glyphs.push({
      kind,
      ...(string === undefined ? {} : { string }),
      x: xOf(tick),
      ...(text === undefined || text === "" ? {} : { text }),
    });
  };
  const span = (kind: RibbonGlyphKind, from: Tick, to: Tick, string?: number, text?: string): void => {
    if (to <= startTick || from >= endTick) return;
    const x = x01(from);
    const x2 = x01(to);
    if (x2 <= x) return;
    glyphs.push({ kind, ...(string === undefined ? {} : { string }), x, x2, ...(text === undefined ? {} : { text }) });
  };

  const lastOnString = new Map<number, FretEvent>();
  for (const e of timeline.events) {
    const curve = e.pitch?.points ?? [];
    const peak = curve.reduce((m, p) => Math.max(m, p.semitones), 0);
    if (peak > 0) {
      const rise = curve.findIndex((p) => p.semitones > 0);
      const from = rise > 0 ? (curve[rise - 1]?.tick ?? 0) : 0;
      point("bend", e.tick + from, e.string, bendAmountText(peak));
      const lastPeak = curve.map((p) => p.semitones).lastIndexOf(peak);
      const after = curve[lastPeak + 1];
      if (after !== undefined && after.semitones < peak) point("release", e.tick + (curve[lastPeak]?.tick ?? 0), e.string);
    }
    if (e.vibrato !== undefined) span("vibrato", e.tick + e.vibrato.startTick, e.tick + e.duration, e.string);
    const prev = lastOnString.get(e.string);
    if ((e.via === "hammer" || e.via === "pull") && prev !== undefined) {
      span("slur", prev.tick, e.tick, e.string, e.via === "hammer" ? "H" : "P");
    }
    if (e.slide !== undefined) {
      span("slide", e.tick + e.slide.startTick, e.tick + e.slide.endTick, e.string, e.slide.toFret >= e.slide.fromFret ? "/" : "\\");
    }
    if (e.flags.harmonic !== undefined) point("harmonic", e.tick, e.string);
    if (e.flags.dead) point("dead", e.tick, e.string);
    if (e.flags.ghost) point("ghost", e.tick, e.string);
    if (e.via === "tap") point("tap", e.tick, e.string);
    lastOnString.set(e.string, e);
  }

  // Palm mute and let ring run across consecutive groups that carry the flag.
  for (const kind of ["palm-mute", "let-ring"] as const) {
    let from: Tick | null = null;
    let to: Tick = 0;
    const close = (): void => {
      if (from !== null) span(kind, from, to);
      from = null;
    };
    for (const g of timeline.groups) {
      const events = g.events.map((i) => timeline.events[i]).filter((e): e is FretEvent => e !== undefined);
      const flagged = events.filter((e) => (kind === "palm-mute" ? e.flags.palmMute : e.flags.letRing));
      if (flagged.length === 0) {
        close();
        continue;
      }
      if (from === null) from = g.tick;
      to = Math.max(...flagged.map((e) => e.tick + e.duration));
    }
    close();
  }

  glyphs.sort((a, b) => a.x - b.x || a.kind.localeCompare(b.kind) || (a.string ?? 0) - (b.string ?? 0));

  const looped =
    loop !== undefined && loop !== null && loop.b > startTick && loop.a < endTick
      ? { x1: x01(loop.a), x2: x01(loop.b) }
      : null;

  return deepFreeze({
    lines: timeline.instrument.tuning.length,
    bars,
    glyphs,
    playheadX: x01(window.tick),
    loop: looped,
  });
}
