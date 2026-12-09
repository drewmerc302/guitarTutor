import type { ActiveMarker, FretboardFrame, Instrument } from "@gt/contracts";

/** Options for {@link asciiNeck}. Reserved; none yet. */
export type AsciiNeckOptions = Record<string, never>;

const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const MIN_CELL = 5;

const noteName = (midi: number): string => SHARP_NAMES[((midi % 12) + 12) % 12] ?? "?";

/** Pads `content` with dashes to `width`; the extra dash of an odd gap goes on the left. */
const cell = (content: string, width: number): string => {
  const gap = width - content.length;
  const left = Math.ceil(gap / 2);
  return "-".repeat(left) + content + "-".repeat(gap - left);
};

/**
 * Renders a frame as the ASCII neck of 03 section 12.
 *
 * Format and the choices made where the spec example is silent:
 * - Header `tick N  bar B beat X.Y  <title>` (bar is 1-based, beat has one decimal).
 * - Second line: fret numbers, each starting at the column of the closing `|` of its cell.
 * - One line per string, string 1 on top, `<label> |<cell>|<cell>|...`. Labels come
 *   from the tuning plus capo (sharp spelling); string 1 is lowercase when it shares
 *   a pitch class with the lowest string. Labels are right-padded to the longest.
 * - A cell is at least 5 wide and grows to the widest content in its fret column.
 *   Content is padded with `-`; an odd leftover dash goes on the left
 *   (`1` is `--1--`, `b3` is `--b3-`, `b13` is `-b13-`, `[4]>` is `-[4]>`).
 * - Content per cell, first match wins: active marker `[x]` (x is its fretted-origin
 *   degree; `>` appended while a bend is in progress, any phase but `pre`); bend ghost
 *   `(x)`; a context marker whose position is in `frame.suppressed` as a single space
 *   (`-- --`); context, visiting or dimmed marker `x` (priority: context, then visiting,
 *   then dimmed; dimmed markers show their degree label); otherwise empty. A visiting
 *   or dimmed marker in `frame.suppressed` is skipped.
 * - Trailing notes sit after three spaces on a string line, joined by `; `:
 *   `bend <offset> of <target>, <phase>` on the bending string, and
 *   `(<n> suppressed)` on each string that has suppressed markers in the camera.
 * - Trailing spaces are trimmed.
 */
export function asciiNeck(frame: FretboardFrame, instrument: Instrument, opts?: AsciiNeckOptions): string {
  void opts;
  const { loFret, hiFret } = frame.camera;
  const strings = instrument.tuning.length;
  const frets: number[] = [];
  for (let f = loFret; f <= hiFret; f++) frets.push(f);

  const contents = new Map<string, string>();
  const key = (s: number, f: number): string => `${s}:${f}`;
  const suppressedMarkers: { string: number; fret: number }[] = [];
  const inCamera = (f: number): boolean => f >= loFret && f <= hiFret;
  const notes = new Map<number, string[]>();
  const set = (s: number, f: number, text: string): void => {
    contents.set(key(s, f), text);
  };

  const isSuppressed = (m: { string: number; fret: number }): boolean =>
    frame.suppressed.some((p) => p.string === m.string && p.fret === m.fret);

  // Lowest priority first so later writes win.
  for (const m of frame.dimmed) {
    if (isSuppressed(m) || !inCamera(m.fret)) continue;
    set(m.string, m.fret, m.labels.degree);
  }
  for (const m of frame.visiting) {
    if (isSuppressed(m) || !inCamera(m.fret)) continue;
    set(m.string, m.fret, m.labels.degree);
  }
  for (const m of frame.context) {
    if (!inCamera(m.fret)) continue;
    if (isSuppressed(m)) {
      suppressedMarkers.push({ string: m.string, fret: m.fret });
      set(m.string, m.fret, " ");
    } else {
      set(m.string, m.fret, m.labels.degree);
    }
  }
  const addNote = (s: number, text: string): void => {
    notes.set(s, [...(notes.get(s) ?? []), text]);
  };
  const activeOrigins: ActiveMarker[] = [];
  for (const a of frame.active) {
    if (a.bend && inCamera(a.bend.ghost.fret)) {
      set(a.bend.ghost.string, a.bend.ghost.fret, `(${a.bend.ghost.label})`);
    }
    if (inCamera(a.fret)) activeOrigins.push(a);
  }
  for (const a of activeOrigins) {
    const inProgress = a.bend !== undefined && a.bend.phase !== "pre";
    set(a.string, a.fret, `[${a.labels.degree}]${inProgress ? ">" : ""}`);
    if (a.bend) {
      addNote(a.string, `bend ${a.pitchOffset.toFixed(2)} of ${a.bend.target.toFixed(2)}, ${a.bend.phase}`);
    }
  }
  const suppressed = new Map<number, number>();
  for (const m of suppressedMarkers) {
    if (contents.get(key(m.string, m.fret)) !== " ") continue;
    suppressed.set(m.string, (suppressed.get(m.string) ?? 0) + 1);
  }
  for (const [s, n] of [...suppressed.entries()].sort((x, y) => x[0] - y[0])) {
    addNote(s, `(${n} suppressed)`);
  }

  const widths = frets.map((f) =>
    Math.max(MIN_CELL, ...Array.from({ length: strings }, (_, i) => (contents.get(key(i + 1, f)) ?? "").length)),
  );

  const lowest = instrument.tuning[strings - 1] ?? 0;
  const labels = instrument.tuning.map((midi, i) => {
    const name = noteName(midi + instrument.capo);
    return i === 0 && (midi - lowest) % 12 === 0 ? name.toLowerCase() : name;
  });
  const labelWidth = Math.max(...labels.map((l) => l.length));
  const prefixLen = labelWidth + 2;

  const header = `tick ${frame.tick}  bar ${frame.bar.index + 1} beat ${frame.bar.beat.toFixed(1)}  ${frame.title}`;

  let fretRow = "";
  let col = prefixLen;
  frets.forEach((f, i) => {
    col += widths[i] ?? MIN_CELL;
    fretRow = fretRow.padEnd(col, " ") + String(f);
    col += 1;
  });

  const lines = [header, fretRow.trimEnd()];
  for (let s = 1; s <= strings; s++) {
    const body = frets.map((f, i) => cell(contents.get(key(s, f)) ?? "", widths[i] ?? MIN_CELL)).join("|");
    let line = `${(labels[s - 1] ?? "").padEnd(labelWidth, " ")} |${body}|`;
    const trailing = notes.get(s);
    if (trailing) line += `   ${trailing.join("; ")}`;
    lines.push(line.trimEnd());
  }
  return lines.join("\n");
}
