/**
 * The text reader: tabs typed as text, like
 *
 *     e|-9-----7h9----12*---|
 *     B|-9------------------|
 *
 * Six lines of dashes and digits under one another are one system; a `|` inside a system is a bar line. The lines are
 * read from where the characters stand on the page, never from the order of the page's text: a tab is often typed in a
 * font whose letters differ in width, with a menu beside it, or with one system right under the other. Numbers that
 * stand under one another are a chord. Techniques: h and p (hammer-on, pull-off), / and \ (slides), b (bend, the next
 * number is the target fret), r (release), ~ (vibrato), x (dead), <12> or 12* (harmonic), (7) (ghost). A text tab says
 * nothing about rhythm: the beats are spaced as the columns are, and the report says so.
 */

import { Budget } from "./limits";
import { makeBar, makeBeat, makeNote, type Bar, type Note } from "./model";
import type { PageData } from "./page";
import { rowsOf, type Row } from "./rows";

const STRINGS = 6;

/** Everything a typed line uses for a dash, a bar line or an x that is not the plain one (word processors change them). */
const PLAIN: Readonly<Record<string, string>> = {
  "\u2010": "-",
  "\u2011": "-",
  "\u2012": "-",
  "\u2013": "-",
  "\u2014": "-",
  "\u2015": "-",
  "\u2212": "-",
  "\u00ad": "-",
  "\u2500": "-",
  "\u2502": "|",
  "\u00a6": "|",
  "\u00d7": "x",
  "\u0445": "x",
  "\u0425": "x",
};

/** A string's name and what stands between it and the first dash: `e|`, `F#|`, `B -`, `G-|`, `D:|`. */
const LABEL = /^\s*([A-Ga-g][#♯b♭]?)(?=\s|[|:-])\s?[:-]?\|?/;
/** Marks a line of tab is made of. */
const MARKS = /[-0-9|xXhHpPbBrRsStTvV/\\~()<>[\]{}*.,:^=+'"_`]/g;
/** The least dashes of a line that has a name or a bar line, and of one that has neither. */
const LEAST_DASHES = 4;
const LEAST_BARE_DASHES = 10;

const count = (s: string, ch: string): number => s.split(ch).length - 1;
const plain = (s: string): string => [...s].map((c) => PLAIN[c] ?? c).join("");

/** How much of a line of tab is left without what stands after its last bar line: "x2", "play twice". */
function lengthOf(text: string): number {
  const at = text.lastIndexOf("|") + 1;
  const tail = text.slice(at);
  return at > (LABEL.exec(text)?.[0].length ?? 1) && tail.trim() !== "" && count(tail, "-") < tail.length * 0.3 ? at : text.length;
}

/** Is this text a line of tab? */
export function isTabLine(s: string): boolean {
  const whole = plain(s).trim();
  const t = whole.slice(0, lengthOf(whole));
  const label = LABEL.exec(t);
  // "|o" and "o|" are repeat signs; any other o belongs to a word.
  const body = t.slice(label?.[0].length ?? 0).replace(/\s+/g, "").replace(/(?<=\|)[o*]|[o*](?=\|)/g, "");
  const dashes = count(body, "-");
  const marked = label !== null || t.includes("|");
  if (dashes < (marked ? LEAST_DASHES : LEAST_BARE_DASHES)) return false;
  // A fast run is nearly all numbers and letters: "14h16p14h16p14".
  return dashes >= body.length * (marked ? 0.08 : 0.3) && body.replace(MARKS, "").length <= body.length * 0.25;
}

/** The end of a line of tab that was too long for the page, printed on a line of its own: `--3--|`. */
const REST_OF_LINE = /^[-0-9|xXhpbrsv/\\~()<>*.^ ]*[-0-9|][-0-9|xXhpbrsv/\\~()<>*.^ ]*$/;

interface Cell {
  c: string;
  x0: number;
  x1: number;
}

/** One line of tab on the page. */
interface TabLine {
  cells: Cell[];
  /** The string's name; empty when the line has none. */
  name: string;
  /** The left edge of the line, and of what comes after the string's name. */
  left: number;
  start: number;
  right: number;
  y: number;
  size: number;
  /** Too short to be a line of tab but for its neighbors. */
  weak: boolean;
}

/** The cells of a row, split where a gap is too wide to be part of a line: a menu or a second tab stands beside it. */
function piecesOf(row: Row): Cell[][] {
  const out: Cell[][] = [];
  let before: Cell | undefined;
  for (const g of row.glyphs) {
    // The same letter painted twice, a hair apart, is how some pages print bold.
    if (before !== undefined && before.c === g.c && Math.abs(before.x0 - g.x0) < g.size * 0.1) continue;
    const letters = [...g.c];
    const width = (g.x1 - g.x0) / letters.length;
    letters.forEach((c, i) => {
      const cell = { c: PLAIN[c] ?? c, x0: g.x0 + i * width, x1: g.x0 + (i + 1) * width };
      const gap = before === undefined ? Infinity : cell.x0 - before.x1;
      if (gap > row.size * 1.6) out.push([]);
      else if (before !== undefined && gap > row.size * 0.15) out[out.length - 1]?.push({ c: " ", x0: before.x1, x1: cell.x0 });
      out[out.length - 1]?.push(cell);
      before = cell;
    });
  }
  return out;
}

/** The line of tab a piece of a row is, or `null`. */
function tabLine(cells: Cell[], row: Row): TabLine | null {
  const text = cells.map((c) => c.c).join("");
  const strong = isTabLine(text);
  if (!strong && !REST_OF_LINE.test(text)) return null;
  const label = LABEL.exec(text);
  const end = strong ? lengthOf(text) : cells.length;
  const from = label?.[0].length ?? 0;
  const first = cells[0];
  const last = cells[end - 1];
  if (first === undefined || last === undefined) return null;
  return {
    cells: cells.slice(from, end),
    name: label?.[1] ?? "",
    left: first.x0,
    start: cells[from]?.x0 ?? last.x1,
    right: last.x1,
    y: row.base,
    size: row.size,
    weak: !strong,
  };
}

/** Lines of tab right under one another, with nothing between them. */
interface Chain {
  lines: TabLine[];
  open: boolean;
}

function chainsOf(page: PageData, budget: Budget): Chain[] {
  const chains: Chain[] = [];
  let open: Chain[] = [];
  for (const row of rowsOf(page, budget)) {
    for (const cells of piecesOf(row)) {
      budget.tick();
      const line = tabLine(cells, row);
      const left = cells[0]?.x0 ?? 0;
      const right = cells[cells.length - 1]?.x1 ?? 0;
      let home: Chain | undefined;
      for (const chain of open) {
        const last = chain.lines[chain.lines.length - 1];
        if (last === undefined) continue;
        if (line !== null && row.base > last.y && row.base - last.y < row.size * 3.5 && Math.abs(last.left - left) < row.size * 1.7) home ??= chain;
        // Words between two lines part them; what stands beside them does not.
        else if (line === null && left < last.right && right > last.left) chain.open = false;
      }
      if (line === null) continue;
      if (home !== undefined) home.lines.push(line);
      else if (!line.weak) {
        home = { lines: [line], open: true };
        chains.push(home);
        open.push(home);
      }
    }
    open = open.filter((c) => c.open && row.base - (c.lines[c.lines.length - 1]?.y ?? 0) < row.size * 3.5);
  }
  return chains;
}

const PITCH: Readonly<Record<string, number>> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const pitchOf = (name: string): number => (PITCH[(name[0] ?? "").toLowerCase()] ?? 0) + (/[#♯]/.test(name) ? 1 : /[b♭]/.test(name.slice(1)) ? -1 : 0);
const keyOf = (names: readonly string[]): string => names.map((n) => String((pitchOf(n) + 12) % 12)).join(" ");
const nameKey = (lines: readonly TabLine[]): string => keyOf(lines.map((l) => l.name));
const named = (lines: readonly TabLine[]): boolean => lines.every((l) => l.name !== "");
const unnamed = (lines: readonly TabLine[]): boolean => lines.every((l) => l.name === "");

/** No two neighbors of a guitar are tuned to the same note; the last string of one system and the first of the next often are. */
const apart = (lines: readonly TabLine[]): boolean =>
  lines.every((l, i) => {
    const above = lines[i - 1];
    return above === undefined || (((pitchOf(above.name) - pitchOf(l.name)) % 12) + 12) % 12 !== 0;
  });

/** The names of a guitar in standard tuning, top string first. */
const STANDARD = keyOf(["e", "B", "G", "D", "A", "E"]);

/** For each line of a chain, whether more space than usual parts it from the one above. */
function partedAt(lines: readonly TabLine[]): boolean[] {
  const gaps = lines.slice(1).map((l, i) => l.y - (lines[i]?.y ?? 0));
  const usual = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] ?? 0;
  return lines.map((_, i) => i === 0 || (gaps[i - 1] ?? 0) > usual * 1.3);
}

/** Six lines with space (or the chain's end) on both sides and none between them. */
const standsAlone = (parted: readonly boolean[], i: number): boolean =>
  parted[i] === true && (parted[i + STRINGS] ?? true) && !parted.slice(i + 1, i + STRINGS).includes(true);

/** The tunings the strings of this file are named in: those of the first lines of a run and of systems that stand alone. */
function tuningsOf(pages: readonly Chain[][]): Set<string> {
  const known = new Set([STANDARD]);
  pages.forEach((chains, p) => {
    chains.forEach((chain, c) => {
      const parted = partedAt(chain.lines);
      for (let i = 0; i + STRINGS <= chain.lines.length; i++) {
        const six = chain.lines.slice(i, i + STRINGS);
        // The first lines of a page may be the end of a system that began on the page before.
        const starts = i === 0 && (c > 0 || p === 0);
        if ((starts || standsAlone(parted, i)) && named(six) && apart(six)) known.add(nameKey(six));
      }
    });
  });
  return known;
}

/** Six lines of tab, and the further lines that carry them on where they were too long for the page. */
interface System {
  lines: TabLine[];
  more: TabLine[][];
  page: number;
}

const rightOf = (lines: readonly TabLine[]): number => Math.max(...lines.map((l) => l.right));

/** Are these six the rest of the system above them, cut off at `edge`, as far right as any line of the file reaches? */
function carriesOn(above: System, six: readonly TabLine[], edge: number): boolean {
  const last = above.more[above.more.length - 1] ?? above.lines;
  const size = last[0]?.size ?? 0;
  if (six.length < STRINGS || !unnamed(six) || last.filter((l) => l.cells[l.cells.length - 1]?.c === "|").length >= STRINGS / 2) return false;
  return named(above.lines) ? rightOf(six) <= rightOf(last) + size : rightOf(last) > edge - size && rightOf(six) < edge - size;
}

/** Six lines without names that end at one place, where the line after them (if any) ends at another. */
function endTogether(lines: readonly TabLine[], i: number): boolean {
  const first = lines[i];
  const after = lines[i + STRINGS];
  if (first === undefined) return false;
  const same = (l: TabLine): boolean => Math.abs(l.right - first.right) < first.size * 1.2;
  return lines.slice(i, i + STRINGS).every(same) && (after === undefined || !same(after));
}

/** Six names with one typed wrong. */
const nearly = (six: readonly TabLine[], known: ReadonlySet<string>): boolean =>
  [...known].some((k) => k.split(" ").filter((p, i) => keyOf([six[i]?.name ?? ""]) === p).length === STRINGS - 1);

/** Cuts lines into systems. `left` is what stands after the last one and makes none. */
function systemsOf(lines: readonly TabLine[], parted: readonly boolean[], known: ReadonlySet<string>, edge: number, page: number): { systems: System[]; left: TabLine[] } {
  const systems: System[] = [];
  let left: TabLine[] = [];
  let i = 0;
  while (i < lines.length) {
    const six = lines.slice(i, i + STRINGS);
    const above = systems[systems.length - 1];
    if (above !== undefined && left.length === 0 && carriesOn(above, six, edge)) {
      above.more.push(six);
      i += STRINGS;
      continue;
    }
    // Without names on every line, only the space around them tells which six belong together, or that they come in sixes.
    const bare = (): boolean => (left.length === 0 && endTogether(lines, i)) || (lines.length % STRINGS === 0 && !parted.slice(1).includes(true));
    const typo = (): boolean => left.length === 0 && nearly(six, known) && !six.some((_, k) => k > 0 && known.has(nameKey(lines.slice(i + k, i + k + STRINGS))));
    const fits = standsAlone(parted, i) || (named(six) ? known.has(nameKey(six)) || typo() : bare());
    if (six.length === STRINGS && fits && six.some((l) => !l.weak)) {
      left = [];
      systems.push({ lines: six, more: [], page });
      i += STRINGS;
      continue;
    }
    const line = lines[i];
    if (line !== undefined) left.push(line);
    i++;
  }
  return { systems, left };
}

/** Every system of the pages, in reading order. One that is cut in two by the end of a page is put together again. */
function allSystems(pages: readonly PageData[], budget: Budget): System[] {
  const chained = pages.map((p) => chainsOf(p, budget));
  const known = tuningsOf(chained);
  const edge = chained.flat().reduce((x, c) => Math.max(x, rightOf(c.lines)), 0);
  const out: System[] = [];
  let cut: TabLine[] = [];
  chained.forEach((chains, p) => {
    const number = pages[p]?.number ?? p + 1;
    let end: TabLine[] = [];
    chains.forEach((chain, c) => {
      budget.checkTime();
      const parted = partedAt(chain.lines);
      let read = systemsOf(chain.lines, parted, known, edge, number);
      if (c === 0 && cut.length > 0 && cut.length < STRINGS) {
        // The lines left at the foot of the page before may be the first of a system whose others are at the top of this one.
        const joined = systemsOf([...cut, ...chain.lines], [true, ...cut.slice(1).map(() => false), false, ...parted.slice(1)], known, edge, number);
        if (joined.systems[0]?.lines[0] === cut[0]) read = joined;
      }
      out.push(...read.systems);
      end = read.left.slice(Math.max(0, read.left.findIndex((l) => !l.weak)));
    });
    cut = end;
  });
  return out;
}

type Pending = "hammer" | "pull" | "slide" | "bend" | "release" | null;

/** A note and where its number stands. */
interface Placed {
  note: Note;
  string: number;
  x0: number;
  x1: number;
}

/** A word in the line ("palm-muted"): its letters are no techniques. */
const WORD = /^[A-Za-z]{3,}/;
const NO_WORD = /^[xXhpbrsv]+$/;

/** The notes of one string. */
function notesOf(cells: readonly Cell[], string: number, budget: Budget): Placed[] {
  const text = cells.map((c) => c.c).join("");
  const out: Placed[] = [];
  let prev: Note | undefined;
  // Where the last note or the mark after it ended: a mark further on is not its own.
  let near = -1;
  let pending: Pending = null;
  /** A mark before the next number, with no note it could belong to: a slide or a bend into that number. */
  let into: "/" | "\\" | "b" | null = null;
  let c = 0;
  while (c < cells.length) {
    budget.tick();
    const ch = text[c] ?? " ";
    const word = WORD.exec(text.slice(c, c + 20))?.[0];
    if (word !== undefined && !NO_WORD.test(word)) {
      c += word.length;
      continue;
    }
    const dead = ch === "x" || ch === "X";
    if (dead || (ch >= "0" && ch <= "9")) {
      // No fret is above 24: "77" is two notes, "12" is one.
      const txt = dead ? ch : (/^(?:1\d|2[0-4]|\d)/.exec(text.slice(c, c + 2))?.[0] ?? ch);
      const at = c;
      c += txt.length;
      const fret = dead ? 0 : Number(txt);
      if (prev !== undefined && !dead && pending === "bend" && fret >= prev.fret && fret <= prev.fret + 5) {
        // The fret the bend goes up to; the fret it started from says it comes back down.
        if (fret === prev.fret) prev.release = true;
        else prev.bend = fret - prev.fret;
        pending = null;
        near = c;
        continue;
      }
      if (prev !== undefined && !dead && pending === "release" && fret === prev.fret) {
        pending = null;
        near = c;
        continue;
      }
      // "12--b14": the string that was just played at 12 is bent up to 14.
      const from = into === "b" && prev !== undefined && prev.bend === null && !prev.dead && fret > prev.fret && fret <= prev.fret + 3 ? prev.fret : fret;
      const note = makeNote(string, from, { dead, ghost: text[at - 1] === "(", harmonic: text[at - 1] === "<" || text[c] === "*" });
      if (prev !== undefined && (pending === "hammer" || pending === "pull" || pending === "slide")) prev.link = pending;
      if (into === "b") note.bend = dead ? null : from < fret ? fret - from : 2;
      else if (into !== null) note.slideIn = into === "/" ? "below" : "above";
      pending = null;
      into = null;
      out.push({ note, string, x0: cells[at]?.x0 ?? 0, x1: cells[c - 1]?.x1 ?? 0 });
      prev = note;
      near = c;
      continue;
    }
    const own = prev !== undefined && c - near <= 1;
    if (ch === "-" || ch === "|" || ch === " ") {
      if (pending === "slide" && prev !== undefined && c === near) prev.slideOut = text[c - 1] === "\\" ? "down" : "up";
      if (pending !== "hammer" && pending !== "pull") pending = null;
      // One dash between a number and an h, as in "5-h-7", still joins the two; more do not.
      else if (c - near > 1) pending = null;
      into = null;
    } else {
      if (ch === "/" || ch === "\\") {
        if (own && c === near) pending = "slide";
        else into = ch;
      } else if (ch === "b" && !own) into = "b";
      else if (prev !== undefined && own) {
        if (ch === "h") pending = "hammer";
        else if (ch === "p") pending = "pull";
        else if (ch === "s") pending = "slide";
        else if (ch === "b" && c === near) {
          pending = "bend";
          prev.bend = 2;
        } else if (ch === "b") into = "b";
        else if (ch === "r") {
          prev.release = prev.bend !== null;
          pending = "release";
        } else if (ch === "~" || ch === "v") prev.vibrato = true;
      }
      if (own) near = c + 1;
    }
    c++;
  }
  return out;
}

const median = (v: readonly number[]): number => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;

/** The six strings of a system, each as one run of cells, with what was carried over to further lines put on the end. */
function stringsOf(system: System): { strings: Cell[][]; digit: number; even: boolean } {
  const all = system.lines.flatMap((l) => l.cells);
  const digit = median(all.filter((c) => c.c >= "0" && c.c <= "9").map((c) => c.x1 - c.x0)) || (system.lines[0]?.size ?? 10) * 0.55;
  const dash = median(all.filter((c) => c.c === "-").map((c) => c.x1 - c.x0));
  const even = Math.abs(dash - digit) < digit * 0.05;
  const left = median(system.lines.map((l) => l.start));
  // In a font of uneven widths the names push their lines about: the lines agree from the first dash on.
  const strings = system.lines.map((l) => l.cells.map((c) => (even ? c : { ...c, x0: c.x0 - l.start + left, x1: c.x1 - l.start + left })));
  for (const six of system.more) {
    const shift = Math.max(...strings.map((s) => s[s.length - 1]?.x1 ?? 0)) - Math.min(...six.map((l) => l.left));
    six.forEach((l, i) => strings[i]?.push(...l.cells.map((c) => ({ ...c, x0: c.x0 + shift, x1: c.x1 + shift }))));
  }
  return { strings, digit, even };
}

function readSystem(system: System, budget: Budget): Bar[] {
  const { strings, digit, even } = stringsOf(system);
  const start = Math.min(...strings.map((s) => s[0]?.x0 ?? Infinity));
  const end = Math.max(...strings.map((s) => s[s.length - 1]?.x1 ?? 0));
  // Bar lines: places where at least four strings have a '|'.
  const marks = strings.flatMap((s, i) => s.filter((c) => c.c === "|").map((c) => ({ x: c.x0, i }))).sort((a, b) => a.x - b.x);
  const lines: number[] = [];
  for (let i = 0; i < marks.length; ) {
    budget.tick();
    const x = marks[i]?.x ?? 0;
    let j = i;
    const on = new Set<number>();
    while (j < marks.length && (marks[j]?.x ?? 0) - x < digit * 0.9) on.add(marks[j++]?.i ?? 0);
    if (on.size >= 4 && x > start + digit) lines.push(x);
    i = j;
  }
  // Notes that stand under one another, or under any part of a wider number, are struck together.
  const notes = strings.flatMap((s, i) => notesOf(s, i + 1, budget)).sort((a, b) => a.x0 - b.x0 || a.string - b.string);
  const together = (chord: readonly Placed[], n: Placed): boolean => {
    const first = chord[0];
    const last = chord[chord.length - 1];
    if (first === undefined || last === undefined || chord.some((m) => m.string === n.string)) return false;
    if (n.x0 < first.x1 - digit * (even ? 0.45 : 0.1)) return true;
    // In a font of uneven widths they were lined up by eye, and a chord may lean.
    return !even && chord.length > 1 && n.x0 < last.x1 - digit * 0.3 && n.x0 < first.x1 + digit * 0.3;
  };
  const chords: Placed[][] = [];
  for (const n of notes) {
    budget.tick();
    const chord = chords[chords.length - 1];
    if (chord !== undefined && together(chord, n)) chord.push(n);
    else chords.push([n]);
  }
  const edges = [start, ...lines, ...((lines[lines.length - 1] ?? 0) < end - digit * 1.5 ? [end] : [])];
  const bars: Bar[] = [];
  let k = 0;
  edges.slice(0, -1).forEach((a, e) => {
    const b = edges[e + 1] ?? a;
    const bar = makeBar(a, b, system.page);
    while (k < chords.length && (e === edges.length - 2 || (chords[k]?.[0]?.x0 ?? 0) < b)) {
      const chord = chords[k++] ?? [];
      bar.beats.push(makeBeat(chord[0]?.x0 ?? a, chord.map((n) => n.note).sort((p, q) => p.string - q.string)));
    }
    if (bar.beats.length > 0) bars.push(bar);
  });
  return bars;
}

/** Reads the text tabs of every page. `names` are the string names most systems have, top string first. */
export function readText(pages: readonly PageData[], budget: Budget = new Budget()): { bars: Bar[]; names: string[] | null } {
  const bars: Bar[] = [];
  const tunings = new Map<string, { names: string[]; n: number }>();
  for (const system of allSystems(pages, budget)) {
    budget.checkTime();
    budget.addSystems(1);
    const read = readSystem(system, budget);
    budget.addBars(read.length);
    bars.push(...read);
    if (!named(system.lines)) continue;
    const names = system.lines.map((l) => l.name);
    const key = names.join(" ");
    const entry = tunings.get(key) ?? { names, n: 0 };
    entry.n++;
    tunings.set(key, entry);
  }
  let most: { names: string[]; n: number } | undefined;
  for (const entry of tunings.values()) if (most === undefined || entry.n > most.n) most = entry;
  return { bars, names: most?.names ?? null };
}
