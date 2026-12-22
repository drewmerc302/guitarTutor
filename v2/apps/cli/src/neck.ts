import type { FretboardFrame, Instrument } from "@gt/contracts";

const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const MIN_CELL = 5;

const noteName = (midi: number): string => SHARP_NAMES[((midi % 12) + 12) % 12] ?? "?";

/** Pads `content` with dashes to `width`; the extra dash of an odd gap goes on the left. */
function cell(content: string, width: number): string {
  const gap = width - content.length;
  const left = Math.ceil(gap / 2);
  return "-".repeat(left) + content + "-".repeat(gap - left);
}

/**
 * The ASCII neck of 03 section 12 without a header: a fret-number row, then
 * one line per string, string 1 on top, `<name> |<cell>|<cell>|...`.
 *
 * A cell is 5 wide (wider only when its label needs it), content centered in
 * dashes. Content, first match wins: `[x]` for an active marker (`[x]>` while
 * its bend is in progress); `(x)` for a bend ghost; a blank for a context
 * marker covered right now (`-- --`); otherwise the degree of a context,
 * visiting or dimmed marker. Trailing notes follow three spaces after a
 * string line: `bend <offset> of <target>, <phase>` and `(<n> suppressed)`.
 */
export function renderNeck(frame: FretboardFrame, instrument: Instrument): string[] {
  const { loFret, hiFret } = frame.camera;
  const strings = instrument.tuning.length;
  const frets: number[] = [];
  for (let f = loFret; f <= hiFret; f++) frets.push(f);

  const key = (s: number, f: number): string => `${s}:${f}`;
  const inCamera = (f: number): boolean => f >= loFret && f <= hiFret;
  const isSuppressed = (m: { string: number; fret: number }): boolean =>
    frame.suppressed.some((p) => p.string === m.string && p.fret === m.fret);

  const contents = new Map<string, string>();
  const set = (s: number, f: number, text: string): void => {
    contents.set(key(s, f), text);
  };
  const notes = new Map<number, string[]>();
  const addNote = (s: number, text: string): void => {
    notes.set(s, [...(notes.get(s) ?? []), text]);
  };

  // Lowest priority first so later writes win.
  for (const m of [...frame.dimmed, ...frame.visiting]) {
    if (isSuppressed(m) || !inCamera(m.fret)) continue;
    set(m.string, m.fret, m.labels.degree);
  }
  const blank: { string: number; fret: number }[] = [];
  for (const m of frame.context) {
    if (!inCamera(m.fret)) continue;
    if (isSuppressed(m)) {
      blank.push(m);
      set(m.string, m.fret, " ");
    } else {
      set(m.string, m.fret, m.labels.degree);
    }
  }
  for (const a of frame.active) {
    if (a.bend && inCamera(a.bend.ghost.fret)) {
      set(a.bend.ghost.string, a.bend.ghost.fret, `(${a.bend.ghost.label})`);
    }
  }
  for (const a of frame.active) {
    if (!inCamera(a.fret)) continue;
    const bending = a.bend !== undefined && a.bend.phase !== "pre";
    set(a.string, a.fret, `[${a.labels.degree}]${bending ? ">" : ""}`);
    if (a.bend) addNote(a.string, `bend ${a.pitchOffset.toFixed(2)} of ${a.bend.target.toFixed(2)}, ${a.bend.phase}`);
  }
  const hidden = new Map<number, number>();
  for (const m of blank) {
    if (contents.get(key(m.string, m.fret)) === " ") hidden.set(m.string, (hidden.get(m.string) ?? 0) + 1);
  }
  for (const [s, n] of [...hidden.entries()].sort((x, y) => x[0] - y[0])) addNote(s, `(${n} suppressed)`);

  const widths = frets.map((f) =>
    Math.max(MIN_CELL, ...Array.from({ length: strings }, (_, i) => (contents.get(key(i + 1, f)) ?? "").length)),
  );

  const lowest = instrument.tuning[strings - 1] ?? 0;
  const labels = instrument.tuning.map((midi, i) => {
    const name = noteName(midi + instrument.capo);
    return i === 0 && (midi - lowest) % 12 === 0 ? name.toLowerCase() : name;
  });
  const labelWidth = Math.max(...labels.map((l) => l.length));

  // Fret numbers start at the column of the closing `|` of their cell.
  let fretRow = "";
  let col = labelWidth + 2;
  frets.forEach((f, i) => {
    col += widths[i] ?? MIN_CELL;
    fretRow = fretRow.padEnd(col, " ") + String(f);
    col += 1;
  });

  const lines = [fretRow.trimEnd()];
  for (let s = 1; s <= strings; s++) {
    const body = frets.map((f, i) => cell(contents.get(key(s, f)) ?? "", widths[i] ?? MIN_CELL)).join("|");
    let line = `${(labels[s - 1] ?? "").padEnd(labelWidth, " ")} |${body}|`;
    const trailing = notes.get(s);
    if (trailing) line += `   ${trailing.join("; ")}`;
    lines.push(line.trimEnd());
  }
  return lines;
}

/** The header line of a frame: `tick N  bar B beat X.Y  <title>` (bar is 1-based). */
export function frameHeader(frame: FretboardFrame): string {
  return `tick ${frame.tick}  bar ${frame.bar.index + 1} beat ${frame.bar.beat.toFixed(1)}  ${frame.title}`;
}
