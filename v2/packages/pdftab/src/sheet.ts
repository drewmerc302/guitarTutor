/**
 * The chord sheet reader: the words of a song with the names of its chords above them, under headings like [Chorus].
 *
 *     [Verse 1]
 *     G              D
 *     Here is the first line of it
 *
 * Which word a chord stands on is read from where both sit on the page, never from the order the page's text comes in:
 * a page may paint all its chords first. Nothing is known here of what a chord is but the look of its name.
 */

import { isTabLine } from "./ascii";
import { Budget } from "./limits";
import type { Glyph, PageData } from "./page";

/** A chord over a line of words. */
export interface SheetChord {
  /** As it is written ("Dsus", "G/B"). */
  name: string;
  /** The character of the line's words it stands on; the length of the words when it stands after the last one. */
  at: number;
}

/** One line of a song: its words, and the chords over them from left to right. Either may be missing, never both. */
export interface SheetLine {
  words: string;
  chords: SheetChord[];
}

export interface SheetSection {
  /** "Verse 1"; empty for lines that stand before any heading. */
  name: string;
  lines: SheetLine[];
}

/** A song as its chord sheet has it. */
export interface ChordSheet {
  title: string;
  artist: string;
  /** The fret the sheet asks for a capo on, 0 for none. */
  capo: number;
  sections: SheetSection[];
}

/** What one sheet may hold: more is not one song. */
export const MAX_SHEET_LINES = 1000;
export const MAX_SHEET_CHORDS = 1000;

/** The least chord lines that make a page of text a chord sheet. */
const LEAST_CHORD_LINES = 3;

const CHORD = /^[A-G][#b♯♭]?(?:maj|min|dim|aug|sus|add|no|omit|alt|M|m|°|ø|Δ|\+|-(?=\d|$)|[#b♯♭]?\d+|\((?:maj|min|sus|add|no|[#b♯♭+-])*\d+\)|,|\/\d+)*(?:\/[A-G][#b♯♭]?)?$/;
/** What stands between chords and is not one: bar lines, dashes, repeats, a bar without a chord. */
const FILLER = /^(?:[|:/\\.,%*~=_–—-]+|\(?[x×]\s?\d+\)?|\(?\d+[x×]\)?|N\.?C\.?|\(?(?:hold|stop|pause|let|ring|riff|fill|staccato|repeat)\)?)$/i;
const HEADING = /^\[\s*([^\]]{1,60}?)\s*\]\s*(.*)$/;
/** A heading without brackets: one of the names that parts of songs have, alone on its line or before a colon. */
const PLAIN_HEADING = /^((?:intro|verse|pre[- ]?chorus|chorus|post[- ]?chorus|refrain|bridge|solo|guitar solo|interlude|instrumental|break|hook|outro|ending|coda|tag)(?:\s*\d{1,2})?)\s*(?::\s*(.*))?$/i;
/** What a browser prints on a page, and what a tab site adds to one. */
const JUNK = /https?:\/\/|www\.|^page\s+\d+|^\d+\s*\/\s*\d+$|^\d{1,2}\/\d{1,2}\/\d{2,4}\b/i;
/** A part that is about the song and not of it: which chords it has, how to strum it. */
const ABOUT = /^(?:chords?(?: used)?|chord (?:shapes|diagrams|chart)|tuning|capo|key|tempo|basic pattern|strum\w*(?: pattern)?|legend|notes?)$/i;
const FINGERING = /(?:^|\s)[([]?(?:[xX0-9](?:[- ]?[xX0-9]){5})[)\]]?(?=\s|$)/;

/** A row of characters on one baseline. */
interface Row {
  glyphs: Glyph[];
  base: number;
  size: number;
  page: number;
}

/** The part of the row's text a word takes, with where it starts on the page. */
interface Word {
  text: string;
  x: number;
}

interface TextRow extends Row {
  text: string;
  /** The left and right edge of each character of `text`; a space has those of the gap. */
  edges: [number, number][];
  words: Word[];
}

/** Letters that mean something only in the font they came in: a mark drawn beside a chord. */
const PRIVATE = /[\u{E000}-\u{F8FF}]/u;

/** The rows of a page from the top down, each from left to right. */
function rowsOf(page: PageData, budget: Budget): Row[] {
  const rows: Row[] = [];
  const sorted = page.chars.filter((g) => g.c.trim() !== "" && !PRIVATE.test(g.c)).sort((a, b) => a.y1 - b.y1);
  for (const g of sorted) {
    budget.tick();
    const row = rows[rows.length - 1];
    if (row !== undefined && Math.abs(g.y1 - row.base) < Math.min(row.size, g.size) * 0.35) row.glyphs.push(g);
    else rows.push({ glyphs: [g], base: g.y1, size: g.size, page: page.number });
  }
  for (const row of rows) row.glyphs.sort((a, b) => a.x0 - b.x0);
  return rows;
}

function textRow(row: Row): TextRow {
  let text = "";
  const edges: [number, number][] = [];
  const words: Word[] = [];
  let before: Glyph | undefined;
  for (const g of row.glyphs) {
    // The same letter painted twice, a hair apart, is how some pages print bold.
    if (before !== undefined && before.c === g.c && Math.abs(before.x0 - g.x0) < g.size * 0.1) continue;
    const gap = before === undefined ? 0 : g.x0 - before.x1;
    const apart = before === undefined || gap > g.size * 0.15;
    if (before !== undefined && apart) {
      text += " ";
      edges.push([before.x1, g.x0]);
    }
    const last = words[words.length - 1];
    if (apart || last === undefined) words.push({ text: g.c, x: g.x0 });
    else last.text += g.c;
    text += g.c;
    // A ligature is one glyph of several letters.
    for (let i = 0; i < g.c.length; i++) edges.push([g.x0, g.x1]);
    before = g;
  }
  return { ...row, text, edges, words };
}

/** What is said of a chord in brackets right after it: "Em(hold)". */
const NOTED = /\((?!(?:maj|min|sus|add|no)\d|[#b♯♭+-]?\d)[^()]*\)$/i;

/** A chord name without what is written round it: brackets, a star, a trailing comma. `null` when it is none. */
function chordName(word: string): string | null {
  const bare = word.replace(/^[[({|]+(?=[A-G])/, "").replace(/[\]}|*',.:]+$/, "").replace(NOTED, "");
  const open = bare.split("(").length;
  const name = open < bare.split(")").length ? bare.replace(/\)$/, "") : bare;
  return CHORD.test(name) ? name : null;
}

/** The chords of a word: more than one when they are run together ("G-D", "D/A-C/A"). */
function chordsOf(word: Word, width: number): Word[] | null {
  const one = chordName(word.text);
  if (one !== null) return [{ text: one, x: word.x }];
  const parts = word.text.split(/[-–|>]+/);
  if (parts.length < 2) return null;
  const out: Word[] = [];
  let from = 0;
  for (const part of parts) {
    const at = word.text.indexOf(part, from);
    from = at + part.length;
    if (part === "") continue;
    const name = chordName(part);
    if (name === null) return null;
    out.push({ text: name, x: word.x + at * width });
  }
  return out.length === 0 ? null : out;
}

/** The chords of a row that holds nothing else to speak of; `null` for a row of words. */
function chordRow(row: TextRow): Word[] | null {
  const chords: Word[] = [];
  let others = 0;
  const first = row.glyphs[0];
  const width = first === undefined ? 0 : first.x1 - first.x0;
  for (const word of row.words) {
    if (FILLER.test(word.text)) continue;
    const found = chordsOf(word, width);
    if (found === null) others++;
    else chords.push(...found);
  }
  return chords.length > others && !FINGERING.test(row.text) ? chords : null;
}

/** The words of the row from the one at `x` on. */
function restOf(row: TextRow, words: number): TextRow {
  const x = row.words[words]?.x;
  return textRow({ ...row, glyphs: x === undefined ? [] : row.glyphs.filter((g) => g.x0 >= x) });
}

/** A heading and what stands on its line after it. */
function headingOf(row: TextRow): { name: string; rest: TextRow } | null {
  const m = HEADING.exec(row.text) ?? PLAIN_HEADING.exec(row.text);
  if (m === null) return null;
  // A chord in brackets is a chord.
  if (chordName(m[1] ?? "") !== null) return null;
  const after = (m[2] ?? "").split(" ").filter((w) => w !== "").length;
  return { name: m[1] ?? "", rest: restOf(row, row.words.length - after) };
}

/** Puts chords over words by where both sit on the page. */
function lineOf(chords: readonly Word[], words: TextRow | null): SheetLine {
  const text = words?.text ?? "";
  return {
    words: text,
    chords: chords.map((c) => {
      // The first character that reaches past the chord's left edge by more than a sliver.
      const at = words === null ? -1 : words.edges.findIndex(([x0, x1]) => x0 + (x1 - x0) * 0.6 > c.x);
      return { name: c.text, at: at < 0 ? text.length : at };
    }),
  };
}

const CAPO = /\bcapo\b\D{0,20}?(\d{1,2})/i;

/** Title and artist: from a file called "Artist - Song - chords", else the file's name or the largest text on the page. */
function namesOf(fileTitle: string, rows: readonly TextRow[]): { title: string; artist: string } {
  const parts = fileTitle.split(/\s+[-–]\s+/).map((p) => p.trim()).filter((p) => p !== "");
  const named = parts.filter((p, i) => i === 0 || !/^(?:chords?|tabs?|lyrics|official|ver(?:sion)?\s*\d*|\W|\d)+$/i.test(p));
  if (named.length >= 2) return { artist: named[0] ?? "", title: named.slice(1).join(" - ").replace(/\s+chords?$/i, "") };
  const plain = (named[0] ?? "").replace(/\s+chords?(?:\s*\(?\d*\)?)?$/i, "");
  if (plain !== "") return { title: plain, artist: "" };
  const largest = rows.reduce<TextRow | undefined>((best, r) => (best === undefined || r.size > best.size + 0.5 ? r : best), undefined);
  return { title: largest?.text.replace(/\s+chords?$/i, "") ?? "", artist: "" };
}

/** Reads the pages as a chord sheet; `null` when they are not one. `title` is the name of the file. */
export function readSheet(pages: readonly PageData[], title = "", budget: Budget = new Budget()): ChordSheet | null {
  const rows = pages.flatMap((p) => rowsOf(p, budget).map(textRow)).filter((r) => !JUNK.test(r.text));
  const tab = rows.map((r) => isTabLine(r.text));
  // With headings the song starts at the first one: what stands above is about the song (its chords, how to strum it).
  const headed = rows.findIndex((r) => HEADING.test(r.text) && headingOf(r) !== null);
  const sections: SheetSection[] = [];
  const into = (): SheetSection => {
    const last = sections[sections.length - 1];
    if (last !== undefined) return last;
    const first: SheetSection = { name: "", lines: [] };
    sections.push(first);
    return first;
  };
  let chordLines = 0;
  let count = 0;
  let lines = 0;
  for (let i = Math.max(0, headed); i < rows.length && lines < MAX_SHEET_LINES && count < MAX_SHEET_CHORDS; i++) {
    budget.tick();
    let row = rows[i];
    if (row === undefined || tab[i] === true) continue;
    const heading = headingOf(row);
    if (heading !== null) {
      sections.push({ name: heading.name, lines: [] });
      row = heading.rest;
      if (row.words.length === 0) continue;
    }
    const chords = chordRow(row)?.slice(0, MAX_SHEET_CHORDS - count) ?? null;
    if (chords === null) {
      // Words before the first chord of a sheet without headings are about the song.
      if (headed < 0 && chordLines === 0) continue;
      if (FINGERING.test(row.text) || CAPO.test(row.text)) continue;
      into().lines.push({ words: row.text, chords: [] });
      lines++;
      continue;
    }
    const next = rows[i + 1];
    // The chords over a line of tab belong to the tab.
    if (tab[i + 1] === true) continue;
    const near = next !== undefined && (next.page !== row.page || next.base - row.base < row.size * 2.6);
    const under = next !== undefined && near && heading === null && headingOf(next) === null && chordRow(next) === null && !FINGERING.test(next.text) ? next : null;
    into().lines.push(lineOf(chords, under));
    chordLines++;
    lines++;
    count += chords.length;
    if (under !== null) i++;
  }
  if (chordLines < LEAST_CHORD_LINES) return null;
  // A heading with nothing under it asks for that part again, as it was written out before.
  const written = new Map<string, SheetLine[]>();
  // As long as a song may be, the parts written out again counted in.
  let room = MAX_SHEET_LINES - lines;
  let more = MAX_SHEET_CHORDS - count;
  const whole = sections.flatMap((s) => {
    if (ABOUT.test(s.name)) return [];
    const key = s.name.toLowerCase().replace(/\s*[(x×].*$/, "");
    if (s.lines.length > 0) {
      if (!written.has(key)) written.set(key, s.lines);
      return [s];
    }
    const again = written.get(key);
    if (again === undefined) return [];
    room -= again.length;
    more -= again.reduce((n, l) => n + l.chords.length, 0);
    return room < 0 || more < 0 ? [] : [{ name: s.name, lines: again.map((l) => ({ words: l.words, chords: l.chords.map((c) => ({ ...c })) })) }];
  });
  const capo = rows.map((r) => CAPO.exec(r.text)?.[1]).find((c) => c !== undefined);
  return { ...namesOf(title, rows), capo: capo === undefined || Number(capo) > 12 ? 0 : Number(capo), sections: whole };
}
