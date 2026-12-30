/**
 * A lesson on paper: its name and settings, then what there is to play, in rows across the page so that all of it is in
 * sight at once. What a lesson has is given as parts, one under the other; this file knows how each is drawn.
 */

import type { BarSpan, ChordDiagramVM, FretWindow, MarkerVM, StrumSlotVM, Timeline } from "@gt/contracts";
import { tabRibbonVM } from "@gt/viewmodels";
import { PAPER, Page, pdfOf, widthOf } from "./pdf";

/** The place in the tab where something begins: a key, a box, a chord. */
export interface SheetMark {
  tick: number;
  name: string;
  /** Said after the name in lighter print: "Box 4". */
  where?: string | undefined;
}

export interface SheetBox {
  diagram: ChordDiagramVM;
  name: string;
  /** Under the box: "1st inversion". */
  label?: string | undefined;
  /** The one the lesson is on, among several. */
  chosen?: boolean;
}

export interface SheetBar {
  chord: string;
  numeral: string;
  /** The first bar of its chord; the others show its name in lighter print. */
  first: boolean;
  slots: readonly StrumSlotVM[];
}

export type SheetPart =
  | { kind: "neck"; frets: FretWindow; strings: readonly string[]; capo: number; markers: readonly MarkerVM[] }
  | { kind: "boxes"; heading: string; boxes: readonly SheetBox[]; /** The boxes are of an interval: the root and this degree. */ interval?: string | undefined }
  | { kind: "tab"; heading: string; timeline: Timeline; strings: readonly string[]; marks: readonly SheetMark[] }
  | { kind: "bars"; heading: string; bars: readonly SheetBar[] }
  | { kind: "words"; words: string };

export interface LessonSheet {
  title: string;
  /** What is set up, each in a few words: "76 bpm", "Standard tuning". */
  facts: readonly string[];
  /** The day it was printed. */
  date: string;
  parts: readonly SheetPart[];
}

const MARGIN = 36;
const LEFT = MARGIN;
const RIGHT = PAPER.width - MARGIN;
const WIDE = RIGHT - LEFT;
/** Nothing of a lesson goes under this: the foot of the page is there. */
const BOTTOM = PAPER.height - 50;

const FAINT = 0.55;
const SOFT = 0.35;

/** The pages as they fill up, and how far down the last one is. */
class Paper {
  readonly pages: Page[] = [];
  y = 0;

  constructor(private readonly title: string) {
    this.turn();
  }

  get page(): Page {
    return this.pages[this.pages.length - 1] as Page;
  }

  private turn(): void {
    this.pages.push(new Page());
    this.y = MARGIN;
    if (this.pages.length === 1) return;
    this.page.text(LEFT, this.y + 8, this.title, { size: 9, bold: true, gray: SOFT });
    this.y += 24;
  }

  /** Goes to the next page unless there is this much room on the one under the pen. */
  room(height: number): void {
    if (this.y + height > BOTTOM) this.turn();
  }

  /** The name of a part, never alone at the foot of a page: `next` is what has to fit under it. */
  heading(words: string, next: number): void {
    this.room(18 + next);
    this.page.text(LEFT, this.y + 9, words, { size: 10.5, bold: true });
    this.y += 18;
  }
}

/** The words in as many lines as they need. */
function linesOf(words: readonly string[], size: number, between: string): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const longer = line === "" ? word : `${line}${between}${word}`;
    if (line !== "" && widthOf(longer, size) > WIDE) {
      lines.push(line);
      line = word;
    } else line = longer;
  }
  return line === "" ? lines : [...lines, line];
}

// ---------------------------------------------------------------------------
// The neck

/** The frets with a dot on the fretboard, by their place in the octave; the twelfth has two. */
const DOTTED: ReadonlySet<number> = new Set([0, 3, 5, 7, 9]);

function drawNeck(paper: Paper, { frets, strings, capo, markers }: Extract<SheetPart, { kind: "neck" }>): void {
  const GAP = 16;
  const R = 6.6;
  // The rest of the notes on the neck, faint on the screen, would be taken for dots of the fretboard here.
  const shown = markers.filter((m) => m.kind === "context" && m.tier !== "dimmed");
  // Only the frets of the lesson and one more on each side, however much of the neck the screen has room for. Low on the neck it begins at the nut.
  const held = shown.map((m) => m.fret);
  const low = Math.min(...held, frets.hiFret);
  const open = low <= 2;
  const first = open ? 1 : low - 1;
  const last = Math.max(first + 4, Math.min(frets.hiFret, Math.max(...held, 0) + 1));
  const count = last - first + 1;
  const x0 = LEFT + 12 + (open ? 18 : 0);
  const cell = Math.min(52, (RIGHT - x0) / count);
  const tall = GAP * (strings.length - 1);
  paper.room(tall + 44);
  const { page } = paper;
  const top = paper.y + 10;
  const yOf = (string: number): number => top + GAP * (string - 1);
  const xOf = (fret: number): number => (fret === 0 ? x0 - 11 : x0 + cell * (fret - first + 0.5));
  for (let f = first; f <= last; f++) {
    const onNeck = f + capo;
    if (DOTTED.has(onNeck % 12)) for (const place of onNeck % 12 === 0 ? [0.3, 0.7] : [0.5]) page.disc(xOf(f), top + tall * place, 3, { fill: 0.86 });
    page.text(xOf(f), top + tall + 18, String(f), { size: 7.5, align: "center", gray: DOTTED.has(onNeck % 12) ? 0 : FAINT, bold: DOTTED.has(onNeck % 12) });
  }
  for (let i = 0; i <= count; i++) {
    const nut = i === 0 && open;
    page.line(x0 + i * cell, top, x0 + i * cell, top + tall, nut ? 3 : 0.6, nut ? 0 : 0.5);
  }
  strings.forEach((name, i) => {
    page.line(x0, yOf(i + 1), x0 + count * cell, yOf(i + 1), 0.5 + i * 0.12, 0.3);
    page.text(LEFT, yOf(i + 1) + 2.6, name, { size: 7.5, gray: FAINT });
  });
  for (const m of shown) {
    const root = m.role === "root";
    page.disc(xOf(m.fret), yOf(m.string), R, { fill: root ? 0 : 1, stroke: 0, width: 1.1 });
    if (m.label !== null) page.text(xOf(m.fret), yOf(m.string) + 2.7, m.label, { size: m.label.length > 2 ? 6 : 7.5, bold: true, align: "center", gray: root ? 1 : 0 });
  }
  paper.y = top + tall + 36;
}

// ---------------------------------------------------------------------------
// Chord boxes

const BOX = { string: 9.5, fret: 13, across: WIDE / 6 } as const;

function drawBox(page: Page, { diagram, name, label, chosen = false }: SheetBox, middle: number, y: number, interval: string | undefined): void {
  const wide = BOX.string * (diagram.strings - 1);
  const left = middle - wide / 2;
  const top = y + 26;
  const xOf = (string: number): number => left + BOX.string * (diagram.strings - string);
  const yOf = (row: number): number => top + BOX.fret * (row - 0.5);
  page.text(middle, y + 10, name, { size: Math.min(11, (11 * (BOX.across - 14)) / Math.max(1, widthOf(name, 11, true))), bold: true, align: "center" });
  for (let i = 0; i <= diagram.rows; i++) {
    const nut = i === 0 && diagram.baseFret <= 1;
    page.line(left, top + i * BOX.fret, left + wide, top + i * BOX.fret, nut ? 2.4 : 0.5);
  }
  for (let s = 1; s <= diagram.strings; s++) page.line(xOf(s), top, xOf(s), top + BOX.fret * diagram.rows, 0.5);
  // A shape that is drawn from the nut but lies further down is not counted by eye: each row that holds a finger is numbered.
  const held = new Set([...diagram.dots, ...diagram.barres].map((d) => d.row));
  const numbered = diagram.baseFret > 1 ? [1] : [...held].some((row) => row >= 4) ? [...held] : [];
  for (const row of numbered) page.text(left - 7, yOf(row) + 2.6, String(Math.max(1, diagram.baseFret) + row - 1), { size: 7.5, align: "right" });
  for (const b of diagram.barres) page.line(xOf(b.toString), yOf(b.row), xOf(b.fromString), yOf(b.row), 6);
  /** The root solid and the other note open, as on the neck. */
  const tone = (x: number, at: number, root: boolean): void => {
    page.disc(x, at, 4.4, { fill: root ? 0 : 1, stroke: 0, width: 0.8 });
    page.text(x, at + 2, root ? "1" : (interval ?? ""), { size: 5.6, bold: true, align: "center", gray: root ? 1 : 0 });
  };
  for (const d of diagram.dots) {
    if (interval !== undefined) tone(xOf(d.string), yOf(d.row), d.isRoot);
    else {
      page.disc(xOf(d.string), yOf(d.row), 4.4, { fill: 0 });
      if (d.finger !== undefined && d.finger !== 0) page.text(xOf(d.string), yOf(d.row) + 2.2, String(d.finger), { size: 6.2, bold: true, align: "center", gray: 1 });
    }
  }
  // The root is the lower string of two open ones.
  let rooted = diagram.dots.some((d) => d.isRoot);
  for (const s of [...diagram.open].sort((a, b) => b - a)) {
    if (interval === undefined) page.disc(xOf(s), top - 5.5, 2.4, { stroke: 0, width: 0.8 });
    else tone(xOf(s), top - 6, !rooted);
    rooted = true;
  }
  if (interval === undefined) for (const s of diagram.muted) page.text(xOf(s), top - 3, "x", { size: 7.5, align: "center" });
  const under = top + BOX.fret * diagram.rows + 10;
  if (label !== undefined) page.text(middle, under, label, { size: 7.5, align: "center", gray: SOFT });
  const line = label === undefined ? under - 3 : under + 4;
  if (chosen) page.line(middle - wide / 2, line, middle + wide / 2, line, 1.6);
}

function drawBoxes(paper: Paper, { heading, boxes, interval }: Extract<SheetPart, { kind: "boxes" }>): void {
  const rows = Math.max(...boxes.map((b) => b.diagram.rows));
  const tall = 26 + BOX.fret * rows + 24;
  paper.heading(heading, tall);
  for (let i = 0; i < boxes.length; i += 6) {
    paper.room(tall);
    boxes.slice(i, i + 6).forEach((box, k) => drawBox(paper.page, box, LEFT + BOX.across * (k + 0.5), paper.y, interval));
    paper.y += tall;
  }
  paper.y += 6;
}

// ---------------------------------------------------------------------------
// Tab

const TAB = { gap: 9.5, names: 16, digits: 8.5, inset: 11, over: 27, under: 27 } as const;

/** The least room between two notes that follow each other, so that two frets of two figures can be told apart. */
const CLOSEST = 13;
const MOST_BARS = 4;

/** How many bars go in a row: as many as the busiest of them leaves room for. */
export function barsAcross(timeline: Timeline): number {
  const room = WIDE - TAB.names;
  let most = MOST_BARS;
  for (const bar of timeline.bars) {
    const starts = timeline.groups.filter((g) => g.tick >= bar.startTick && g.tick < bar.endTick).map((g) => g.tick);
    const closest = Math.min(bar.endTick - bar.startTick, ...starts.slice(1).map((t, i) => t - (starts[i] as number)));
    const needs = ((bar.endTick - bar.startTick) / Math.max(1, closest)) * CLOSEST + TAB.inset;
    most = Math.min(most, Math.floor(room / needs));
  }
  return Math.max(1, most);
}

/** One row. What it returns is the place that did not fit at its end: the next row says it first. */
function drawTabRow(page: Page, top: number, bars: readonly BarSpan[], across: number, last: boolean, carried: string | null, { timeline, strings, marks }: Extract<SheetPart, { kind: "tab" }>): string | null {
  const x0 = LEFT + TAB.names;
  const wide = (RIGHT - x0) / across;
  const startTick = (bars[0] as BarSpan).startTick;
  const endTick = (bars[bars.length - 1] as BarSpan).endTick;
  const end = x0 + wide * bars.length;
  const xOf = (tick: number): number => {
    if (tick >= endTick) return end;
    const i = Math.max(0, bars.findIndex((b) => tick < b.endTick));
    const { startTick: from, endTick: to } = bars[i] as BarSpan;
    return x0 + wide * i + TAB.inset + ((tick - from) / (to - from)) * (wide - TAB.inset);
  };
  /** From the ribbon's own measure, 0 to 1 across the row. */
  const across01 = (x: number): number => xOf(startTick + x * (endTick - startTick));
  const yOf = (string: number): number => top + TAB.gap * (string - 1);
  const foot = yOf(strings.length);
  strings.forEach((name, i) => {
    page.line(x0, yOf(i + 1), end, yOf(i + 1), 0.45, 0.45);
    page.text(LEFT, yOf(i + 1) + 2.5, name, { size: 7, gray: FAINT });
  });
  bars.forEach((bar, i) => {
    page.line(x0 + wide * i, top, x0 + wide * i, foot, 0.8);
    page.text(x0 + wide * i + 1, top - 5, String(bar.index + 1), { size: 6.5, gray: FAINT });
    const beat = (4 * timeline.ppq) / bar.timeSig[1];
    for (let b = 0; b < bar.timeSig[0]; b++) page.text(xOf(bar.startTick + b * beat), foot + 14, String(b + 1), { size: 6.5, align: "center", gray: FAINT });
  });
  if (last) page.line(end - 4, top, end - 4, foot, 0.8);
  page.line(end, top, end, foot, last ? 2.4 : 0.8);

  const { bars: drawn, glyphs } = tabRibbonVM(timeline, { startTick, endTick, tick: startTick });
  for (const { frets, tick } of drawn.flatMap((b) => b.columns)) {
    for (const { string, text } of frets) {
      const half = widthOf(text, TAB.digits, true) / 2 + 0.8;
      const [x, y] = [xOf(tick), yOf(string)];
      page.path([[x - half, y - 3.6], [x + half, y - 3.6], [x + half, y + 3.6], [x - half, y + 3.6]], { fill: 1 });
      page.text(x, y + 3, text, { size: TAB.digits, bold: true, align: "center" });
    }
  }
  for (const g of glyphs) {
    if (g.string === undefined) continue;
    const y = yOf(g.string);
    const x = across01(g.x);
    const x2 = g.x2 === undefined ? x : across01(g.x2);
    if (g.kind === "slur") page.arc(x + 1, y - 4.5, x2 - 1, y - 4.5, 4);
    else if (g.kind === "slide") page.line(Math.min(x + 6, x2 - 7), y + (g.text === "/" ? 2.5 : -2.5), x2 - 6, y + (g.text === "/" ? -2.5 : 2.5), 0.8);
    else if (g.kind === "bend") {
      page.arc(x + 6, y - 1, x + 11, top - 5, 0);
      page.path([[x + 8.8, top - 4], [x + 13.2, top - 4], [x + 11, top - 8]], { fill: 0 });
      page.text(x + 14.5, top - 3.5, g.text ?? "", { size: 6.5 });
    } else if (g.kind === "vibrato") {
      const from = x + 7;
      const steps = Math.max(2, Math.floor((x2 - from - 4) / 2.5));
      page.path(Array.from({ length: steps }, (_, i) => [from + i * 2.5, y - 5 + (i % 2) * 2] as const), { stroke: 0 });
    }
  }
  // A name that would run into the next one leaves out where it is, and then gets smaller.
  const here = marks.filter((m) => m.tick >= startTick && m.tick < endTick);
  const [opening] = here;
  if (carried !== null && xOf(startTick) + widthOf(carried, 8) < (opening === undefined ? RIGHT : xOf(opening.tick) - 8)) page.text(xOf(startTick) - 4, top - 13, carried, { size: 8, gray: SOFT });
  let left: string | null = null;
  here.forEach((m, i) => {
    const next = here[i + 1];
    // At the end of a row the name moves back a little to stay on the page.
    const x = Math.min(xOf(m.tick) - 4, next === undefined ? RIGHT - widthOf(m.name, 10, true) - 3 : Infinity);
    const room = (next === undefined ? RIGHT : xOf(next.tick) - 4) - x - 3;
    const size = Math.min(10, (10 * room) / Math.max(1, widthOf(m.name, 10, true)));
    page.text(x, top - 13, m.name, { size, bold: true });
    const after = widthOf(m.name, size, true) + 4;
    if (m.where === undefined) return;
    if (after + widthOf(m.where, 8) <= room) page.text(x + after, top - 13, m.where, { size: 8, gray: SOFT });
    else if (next === undefined) left = m.where;
  });
  return left;
}

function drawTab(paper: Paper, part: Extract<SheetPart, { kind: "tab" }>): void {
  const { bars } = part.timeline;
  const across = barsAcross(part.timeline);
  const staff = TAB.gap * (part.strings.length - 1);
  const tall = TAB.over + staff + TAB.under;
  paper.heading(part.heading, tall);
  let carried: string | null = null;
  for (let i = 0; i < bars.length; i += across) {
    // The white under the last row of a page can go over the foot.
    paper.room(tall - 8);
    carried = drawTabRow(paper.page, paper.y + TAB.over, bars.slice(i, i + across), across, i + across >= bars.length, carried, part);
    paper.y += tall;
  }
}

// ---------------------------------------------------------------------------
// Bars to strum

const STRUM = { across: 4, tall: 74 } as const;

const STRIKES: Readonly<Partial<Record<StrumSlotVM["strike"], string>>> = { chuck: "x", palm: "pm", bass: "bass" };

/** An arrow the way the hand goes: solid where it strikes the strings, a thin outline where it swings past them. */
function drawStroke(page: Page, x: number, top: number, slot: StrumSlotVM): void {
  const small = slot.strike === "light" ? 3 : 0;
  const [a, b] = [top + small, top + 22 - small];
  const [tail, neck, tip] = slot.dir === "down" ? [a, b - 6, b] : [b, a + 6, a];
  const [shaft, head] = [slot.accent ? 1.7 : 1, slot.accent ? 4 : 3.2];
  const arrow = [[x - shaft, tail], [x - shaft, neck], [x - head, neck], [x, tip], [x + head, neck], [x + shaft, neck], [x + shaft, tail]] as const;
  if (slot.contact) page.path(arrow, { fill: 0 });
  else page.path([...arrow, arrow[0]], { stroke: 0.72, width: 0.5 });
  const word = STRIKES[slot.strike];
  if (word !== undefined && slot.contact) page.text(x, top + 29, word, { size: 5.5, align: "center" });
}

function drawBars(paper: Paper, { heading, bars }: Extract<SheetPart, { kind: "bars" }>): void {
  paper.heading(heading, STRUM.tall);
  const wide = WIDE / STRUM.across;
  bars.forEach((bar, i) => {
    const k = i % STRUM.across;
    if (k === 0) paper.room(STRUM.tall);
    const { page } = paper;
    const [x, y] = [LEFT + wide * k, paper.y];
    const [top, foot] = [y + 2, y + STRUM.tall - 12];
    page.line(x, top, x, foot, 0.9);
    page.text(x + 6, top + 13, bar.chord, { size: 13, bold: true, gray: bar.first ? 0 : 0.6 });
    if (bar.first) page.text(x + 9 + widthOf(bar.chord, 13, true), top + 13, bar.numeral, { size: 8, gray: FAINT });
    if (bars.length > 1) page.text(x + wide - 7, top + 7, String(i + 1), { size: 6.5, gray: FAINT, align: "right" });
    const step = (wide - 12) / Math.max(1, bar.slots.length);
    bar.slots.forEach((slot, s) => {
      const middle = x + 6 + step * (s + 0.5);
      drawStroke(page, middle, top + 20, slot);
      page.text(middle, foot - 2, slot.countLabel, { size: 6.5, align: "center", gray: SOFT });
    });
    const last = i === bars.length - 1;
    if (last || k === STRUM.across - 1) {
      if (last) page.line(x + wide - 4, top, x + wide - 4, foot, 0.9);
      page.line(x + wide, top, x + wide, foot, last ? 2.4 : 0.9);
      paper.y += STRUM.tall;
    }
  });
  paper.y += 6;
}

// ---------------------------------------------------------------------------

/** The lesson as a PDF, ready to print. */
export function lessonPdf({ title, facts, date, parts }: LessonSheet): Uint8Array<ArrayBuffer> {
  const paper = new Paper(title);
  for (const line of linesOf(title.split(" "), 18, " ")) {
    // The lines are measured in the plain letters: the bold ones are wider, by less than what is taken off here.
    paper.page.text(LEFT, paper.y + 15, line, { size: Math.min(18, (18 * WIDE) / Math.max(1, widthOf(line, 18, true))), bold: true });
    paper.y += 21;
  }
  for (const line of linesOf(facts, 9.5, "  \u00b7  ")) {
    paper.page.text(LEFT, paper.y + 10, line, { size: 9.5, gray: SOFT });
    paper.y += 13;
  }
  paper.y += 14;
  for (const part of parts) {
    if (part.kind === "neck") drawNeck(paper, part);
    else if (part.kind === "boxes") drawBoxes(paper, part);
    else if (part.kind === "tab") drawTab(paper, part);
    else if (part.kind === "bars") drawBars(paper, part);
    else {
      const lines = linesOf(part.words.split(" "), 10, " ");
      paper.room(lines.length * 13);
      for (const line of lines) paper.page.text(LEFT, (paper.y += 13) - 3, line, { size: 10 });
      paper.y += 10;
    }
  }
  paper.pages.forEach((page, i) => {
    page.text(LEFT, PAPER.height - 28, `Guitar Tutor, ${date}`, { size: 8, gray: FAINT });
    page.text(RIGHT, PAPER.height - 28, `Page ${String(i + 1)} of ${String(paper.pages.length)}`, { size: 8, gray: FAINT, align: "right" });
  });
  return pdfOf(title, paper.pages);
}
