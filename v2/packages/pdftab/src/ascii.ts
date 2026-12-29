/**
 * The text reader: tabs typed in monospaced text, like
 *
 *     e|-9-----7h9----12*---|
 *     B|-9------------------|
 *
 * Six consecutive lines of dashes and digits are one system; a `|` inside a system is a bar line. A number is a note
 * at its first column; numbers that start in the same column are a chord. Techniques: h and p (hammer-on, pull-off),
 * / and \ (slides), b (bend, the next number is the target fret), r (release), ~ (vibrato), x (dead), <12> or 12*
 * (harmonic), (7) (ghost). A text tab says nothing about rhythm: the beats are spaced as the columns are, and the
 * report says so.
 */

import { Budget, MAX_FRET } from "./limits";
import { makeBar, makeBeat, makeNote, type Bar, type Note } from "./model";
import type { PageData } from "./page";

const LINE = /^\s*([A-Ga-g][#b]?)?\s*[|:]?([-0-9a-zA-Z/\\~()<>*.|^ ]*)$/;

const count = (s: string, ch: string): number => s.split(ch).length - 1;

export function isTabLine(s: string): boolean {
  const t = s.trimEnd();
  if (!LINE.test(t)) return false;
  return (count(t, "-") >= 8 && t.includes("|")) || count(t, "-") >= 16;
}

/** Every run of exactly six tab lines on a page's text. */
export function textSystems(text: string): string[][] {
  const lines = text.split("\n");
  const out: string[][] = [];
  let i = 0;
  while (i < lines.length) {
    const block: string[] = [];
    while (i < lines.length && isTabLine(lines[i] ?? "")) {
      block.push((lines[i] ?? "").trimEnd());
      i++;
    }
    if (block.length === 6) out.push(block);
    i++;
  }
  return out;
}

/** String name, content, and the column where the content starts (just after the first bar line). */
function splitLabel(line: string): { name: string; start: number } {
  const bar = /^\s*([A-Ga-g][#b]?)?\s*\|/.exec(line);
  if (bar !== null) return { name: bar[1] ?? "", start: bar[0].length };
  const plain = /^\s*([A-Ga-g][#b]?)\s*/.exec(line);
  if (plain !== null) return { name: plain[1] ?? "", start: plain[0].length };
  return { name: "", start: 0 };
}

type Pending = "hammer" | "pull" | "slide" | "bend" | null;

function readSystem(block: readonly string[], page: number, budget: Budget): { names: string[]; bars: Bar[] } {
  const labels = block.map(splitLabel);
  const width = Math.max(...block.map((l) => l.length));
  const start = Math.max(...labels.map((l) => l.start));
  const grid = block.map((l) => l.padEnd(width));
  // bar lines: columns where at least four strings have a '|'
  const barCols: number[] = [];
  for (let c = start; c < width; c++) {
    budget.tick();
    if (grid.filter((g) => g[c] === "|").length >= 4) barCols.push(c);
  }
  const notesAt = new Map<number, Note[]>();
  grid.forEach((g, s) => {
    let prev: Note | undefined;
    let pending: Pending = null;
    let c = start;
    while (c < width) {
      budget.tick();
      const ch = g[c] ?? " ";
      if (/[0-9xX]/.test(ch)) {
        const dead = ch === "x" || ch === "X";
        let j = c;
        if (dead) j = c + 1;
        else while (j < width && j - c < 2 && /[0-9]/.test(g[j] ?? "")) j++;
        const txt = g.slice(c, j);
        const paren = c > 0 && g[c - 1] === "(";
        const harmonic = (c > 0 && g[c - 1] === "<") || (j < width && g[j] === "*");
        if (pending === "bend" && prev !== undefined) {
          prev.bend = /^[0-9]+$/.test(txt) ? Math.max(Number(txt) - prev.fret, 1) : 2;
          pending = null;
          c = j;
          continue;
        }
        if (!dead && Number(txt) > MAX_FRET) {
          c = j;
          continue;
        }
        const n = makeNote(s + 1, dead ? 0 : Number(txt), { dead, ghost: paren, harmonic });
        if (pending !== null && pending !== "bend" && prev !== undefined) prev.link = pending;
        pending = null;
        notesAt.set(c, [...(notesAt.get(c) ?? []), n]);
        prev = n;
        c = j;
        continue;
      }
      if (prev !== undefined) {
        if (ch === "h") pending = "hammer";
        else if (ch === "p") pending = "pull";
        else if (ch === "/" || ch === "\\" || ch === "s") pending = "slide";
        else if (ch === "b") {
          pending = "bend";
          prev.bend = prev.bend ?? 2;
        } else if (ch === "r") prev.release = true;
        else if (ch === "~" || ch === "v") prev.vibrato = true;
        else if (ch === "-" && pending === "bend") pending = null;
      }
      c++;
    }
  });
  const edges = [start, ...barCols.filter((c) => c > start + 1), ...(barCols.length === 0 || (barCols[barCols.length - 1] ?? 0) < width - 2 ? [width] : [])];
  const bars: Bar[] = [];
  edges.slice(0, -1).forEach((a, k) => {
    const b = edges[k + 1] ?? a;
    const bar = makeBar(a, b, page);
    for (const col of [...notesAt.keys()].filter((x) => a <= x && x < b).sort((p, q) => p - q)) {
      const seen = new Set<number>();
      const ns = (notesAt.get(col) ?? []).filter((n) => !seen.has(n.string) && seen.add(n.string));
      bar.beats.push(makeBeat(col, ns));
    }
    if (bar.beats.length > 0) bars.push(bar);
  });
  return { names: labels.map((l) => l.name), bars };
}

/** Reads the text tabs of every page. `names` are the string names of the first system, top string first. */
export function readText(pages: readonly PageData[], budget: Budget = new Budget()): { bars: Bar[]; names: string[] | null } {
  const bars: Bar[] = [];
  let names: string[] | null = null;
  for (const page of pages) {
    for (const block of textSystems(page.text)) {
      budget.checkTime();
      const read = readSystem(block, page.number, budget);
      names = names ?? read.names;
      budget.addBars(read.bars.length);
      bars.push(...read.bars);
    }
  }
  return { bars, names };
}
