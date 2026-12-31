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
import { rowsOf, type Row } from "./rows";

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
const JUNK = /https?:\/\/|www\.|^page\s+\d+|^\d+\s*\/\s*\d+$|(?<![@\w.-])(?:[\w-]+\.)+(?:com|net|org)\b(?!@)|^\d{1,2}\/\d{1,2}\/\d{2,4}\b/i;
/** A part that is about the song and not of it: which chords it has, how to strum it. */
const ABOUT = /^(?:chords?(?: used)?|chord (?:shapes|diagrams|chart)|tuning|capo|key|tempo|basic pattern|strum\w*(?: pattern)?|legend|notes?)$/i;
const FINGERING = /(?:^|\s)[([]?(?:[xX0-9](?:[- ]?[xX0-9]){5})[)\]]?(?=\s|$)/;

/** A word held for long ("moon------!") is sung, and a line of nothing but dashes parts the song: neither is tab. */
const HELD = /^[^\d|]*[AEIOUaeiou][A-Za-z]*-{3,}[^\d]*$/;
const RULE = /^[-_=\u2010-\u2015\u2500\s]+$/;
/** How to strum: the word alone, or the strokes ("DD UU DU", "-d-u-d-"). */
const STRUMMING = /^\(?strumming(?: pattern)?\)?\s*:?[\sDUdux|/.-]*$/i;
const STROKES = /^(?=.*[Dd])(?=.*[Uu])[-\sDUduxX|/.]{5,}$/;

/** The least part of a page a font must fill to be the one the song is typed in. */
const SONG_SHARE = 0.25;
/** Letters without a wide gap between them that are words, not the name of a chord. */
const LEAST_WORDS = 12;
/** Different letters it takes to tell a font of even width: the one letter a music font is used for says nothing. */
const LEAST_LETTERS = 10;

/**
 * The page without what a web page prints around a song: its menu, the column beside it, and everything under it
 * (ratings, other songs, comments). The song is typed in a font of even width and the rest of such a page is not, so
 * what is not typed is left out where it stands beside the song or after its end. No word of it is looked at.
 */
function songOnly(pages: readonly PageData[], budget: Budget): readonly PageData[] {
  const family = (g: Glyph): string => g.font.replace(/^[A-Z]{6}\+/, "").replace(/[-,].*$/, "");
  const fonts = new Map<string, { n: number; least: number; most: number; letters: Set<string> }>();
  let all = 0;
  for (const g of pages.flatMap((p) => p.chars)) {
    budget.tick();
    all++;
    const f = fonts.get(family(g)) ?? { n: 0, least: Infinity, most: 0, letters: new Set<string>() };
    f.n++;
    if (/^[a-z]$/i.test(g.c)) {
      f.letters.add(g.c);
      f.least = Math.min(f.least, (g.x1 - g.x0) / g.size);
      f.most = Math.max(f.most, (g.x1 - g.x0) / g.size);
    }
    fonts.set(family(g), f);
  }
  const typed = new Set([...fonts].filter(([, f]) => f.letters.size >= LEAST_LETTERS && f.most - f.least < f.most * 0.05).map(([name]) => name));
  const song = [...fonts].filter(([name, f]) => typed.has(name) && f.n > all * SONG_SHARE).sort((a, b) => b[1].n - a[1].n)[0]?.[0];
  if (song === undefined || typed.size === fonts.size) return pages;
  let left = Infinity;
  let right = 0;
  let end = { page: 0, y: 0 };
  for (const p of pages) {
    for (const row of rowsOf({ ...p, chars: p.chars.filter((g) => family(g) === song) }, budget)) {
      let run = 0;
      row.glyphs.forEach((g, i) => {
        const before = row.glyphs[i - 1];
        if (before === undefined || g.x0 - before.x1 >= g.size * 1.5) run = 0;
        if (/\p{L}/u.test(g.c)) run++;
        // Only words tell how wide the song is: a chord diagram beside it has its name typed too.
        if (run >= LEAST_WORDS) right = Math.max(right, g.x1);
      });
      left = Math.min(left, row.glyphs[0]?.x0 ?? left);
      end = { page: p.number, y: row.base };
    }
  }
  if (right === 0) return pages;
  const beside = (g: Glyph): boolean => g.x0 >= right;
  return pages.map((p) => {
    const other = p.chars.filter((g) => !typed.has(family(g)));
    // The column beside the song starts where the first of it stands.
    const column = other.filter(beside).reduce((x, g) => Math.min(x, g.x0), Infinity);
    const after = (g: Glyph): boolean => p.number > end.page || (p.number === end.page && g.y0 > end.y);
    return { ...p, chars: p.chars.filter((g) => (g.x1 <= right || g.x0 < column - g.size) && (typed.has(family(g)) || !(g.x1 <= left || after(g)))) };
  });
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
  const rows = songOnly(pages, budget).flatMap((p) => rowsOf(p, budget).map(textRow)).filter((r) => !JUNK.test(r.text) && !STRUMMING.test(r.text) && !STROKES.test(r.text));
  const like = rows.map((r) => isTabLine(r.text) && !HELD.test(r.text));
  // An empty string of a tab is a line of dashes too, and has other strings beside it.
  const tab = rows.map((r, i) => like[i] === true && (!RULE.test(r.text) || like[i - 1] === true || like[i + 1] === true));
  // With headings the song starts at the first one: what stands above is about the song (its chords, how to strum it).
  // A plain one ("Verse 1:") starts it too, when a page mixes both kinds and has chords right under it.
  const bracketed = rows.findIndex((r) => HEADING.test(r.text) && headingOf(r) !== null);
  const typed = rows.findIndex((r, i) => PLAIN_HEADING.test(r.text) && rows.slice(i, i + 3).some((o) => chordRow(headingOf(o)?.rest ?? o) !== null));
  const headed = bracketed < 0 || typed < 0 ? bracketed : Math.min(bracketed, typed);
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
      if (FINGERING.test(row.text) || CAPO.test(row.text) || RULE.test(row.text)) continue;
      into().lines.push({ words: row.text, chords: [] });
      lines++;
      continue;
    }
    const next = rows[i + 1];
    // The chords over a line of tab belong to the tab.
    if (tab[i + 1] === true) continue;
    const near = next !== undefined && (next.page !== row.page || next.base - row.base < row.size * 2.6);
    const under = next !== undefined && near && heading === null && headingOf(next) === null && chordRow(next) === null && !FINGERING.test(next.text) && !RULE.test(next.text) ? next : null;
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
  // A page whose only heading is "Chords" has its song under it.
  const about = (s: SheetSection): boolean => ABOUT.test(s.name) && sections.some((o) => !ABOUT.test(o.name) && o.lines.some((l) => l.chords.length > 0));
  const whole = sections.flatMap((s) => {
    if (about(s)) return [];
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
