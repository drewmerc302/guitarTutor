/**
 * The vector reader: PDFs whose fret numbers are text and whose staff is drawn as lines (Guitar Pro 6 to 8 exports and
 * engravers like them).
 *
 * Per page:
 *  1. horizontal lines make staves: six evenly spaced rows are a tab staff, five a notation staff (the one right above
 *     a tab staff belongs to it);
 *  2. bar lines are thin rectangles or lines that span the tab staff;
 *  3. fret numbers are digits sitting on a tab line (the commonest font there is the fret font, a smaller one marks
 *     grace notes); "(n)" is a tie, "X" a dead note, "<n>" a harmonic;
 *  4. rhythm comes from the notation staff: notehead kind, beams and flags on the stem, dots, tuplet numbers, rests
 *     (SMuFL code points); a tab-only export puts stems, beams and flags under the tab instead;
 *  5. techniques come from the text above the tab staff (H, P, sl., full, 1/2, 1/4, P.M., let ring), from the bend
 *     curves and slide lines, and from the wiggle glyphs.
 */

import { Budget, MAX_FRET } from "./limits";
import { makeBar, makeBeat, makeNote, type Bar, type Beat, type Note } from "./model";
import type { Beam, Drawn, Glyph, HLine, PageData, VLine } from "./page";

const HEADS: Readonly<Record<string, number>> = { "\ue0a2": 1, "\ue0a3": 2, "\ue0a4": 4, "\ue0a9": 4, "\ue0ad": 4, "\ue0a0": 1 };
const FLAGS: Readonly<Record<string, number>> = { "\ue240": 1, "\ue241": 1, "\ue242": 2, "\ue243": 2, "\ue244": 3, "\ue245": 3, "\ue246": 4, "\ue247": 4 };
const RESTS: Readonly<Record<string, number>> = { "\ue4e3": 1, "\ue4e4": 2, "\ue4e5": 4, "\ue4e6": 8, "\ue4e7": 16, "\ue4e8": 32, "\ue4e9": 64 };
const DOT = "\ue1e7";
const TS_DIGITS: Readonly<Record<string, number>> = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String.fromCharCode(0xe080 + i), i]));
/** The number that time signature digits make from left to right ("1" and "2" are 12); one drawn twice counts once. */
const numberOf = (digits: readonly Glyph[]): number =>
  [...digits]
    .sort((a, b) => a.cx - b.cx)
    .filter((d, i, all) => i === 0 || d.cx - (all[i - 1]?.cx ?? 0) > 1)
    .reduce((n, d) => n * 10 + (TS_DIGITS[d.c] ?? 0), 0);
const isWiggle = (c: string): boolean => c.charCodeAt(0) >= 0xeaa0 && c.charCodeAt(0) < 0xeb00;
const isDigit = (c: string): boolean => c >= "0" && c <= "9";
const isDead = (text: string): boolean => /^[Xx]+$/.test(text);

interface Staff {
  lines: number[];
  x0: number;
  x1: number;
}
const gapOf = (s: Staff): number => ((s.lines[s.lines.length - 1] ?? 0) - (s.lines[0] ?? 0)) / (s.lines.length - 1);
const topOf = (s: Staff): number => s.lines[0] ?? 0;
const bottomOf = (s: Staff): number => s.lines[s.lines.length - 1] ?? 0;

const round1 = (v: number): number => Math.round(v * 10) / 10;
const mean = (v: readonly number[]): number => v.reduce((a, b) => a + b, 0) / v.length;
const mostCommon = <T>(items: readonly T[], key: (t: T) => string): T | undefined => {
  const counts = new Map<string, { item: T; n: number }>();
  for (const item of items) {
    const k = key(item);
    const e = counts.get(k);
    if (e === undefined) counts.set(k, { item, n: 1 });
    else e.n++;
  }
  let best: { item: T; n: number } | undefined;
  for (const e of counts.values()) if (best === undefined || e.n > best.n) best = e;
  return best?.item;
};

/**
 * Six evenly spaced rows of thin horizontal lines are a tab staff, five a notation staff. Tab lines are broken around
 * every fret number, so rows are judged by their extent, not by segment length. Ledger lines can line up one gap away
 * from a staff; they are told apart by their short extent and because tab staves all share one gap.
 */
export function findStaves(hs: readonly HLine[], digits: readonly { x: number; y: number }[] = []): { tabs: Staff[]; notes: Staff[] } {
  const segs = hs.filter((h) => h.x1 - h.x0 > 1.5 && h.w <= 0.8).sort((a, b) => a.y - b.y || a.x0 - b.x0 || a.x1 - b.x1 || a.w - b.w);
  interface Row {
    y: number;
    x0: number;
    x1: number;
    /** How much of the row is drawn: the lengths of its segments, overlaps counted once. */
    drawn: number;
    segs: [number, number][];
  }
  let rows: Row[] = [];
  for (const h of segs) {
    const last = rows[rows.length - 1];
    if (last !== undefined && h.y - last.y <= 0.3) {
      last.x0 = Math.min(last.x0, h.x0);
      last.x1 = Math.max(last.x1, h.x1);
      last.segs.push([h.x0, h.x1]);
    } else {
      rows.push({ y: h.y, x0: h.x0, x1: h.x1, drawn: 0, segs: [[h.x0, h.x1]] });
    }
  }
  for (const r of rows) {
    let end = -Infinity;
    for (const [a, b] of r.segs.sort((p, q) => p[0] - q[0])) {
      r.drawn += Math.max(0, b - Math.max(a, end));
      end = Math.max(end, b);
    }
  }
  const widest = Math.max(0, ...rows.map((r) => r.x1 - r.x0));
  rows = rows.filter((r) => r.x1 - r.x0 > Math.min(60, widest * 0.3));

  const runs = (n: number): { i: number; run: typeof rows; gap: number }[] => {
    const out: { i: number; run: typeof rows; gap: number }[] = [];
    for (let i = 0; i + n <= rows.length; i++) {
      const run = rows.slice(i, i + n);
      const d = run.slice(1).map((q, k) => q.y - (run[k]?.y ?? 0));
      const ext = run.map((r) => r.x1 - r.x0);
      const first = d[0] ?? 0;
      // Ledger lines of a notation staff can sit at one height in every bar, so they look as wide as a staff when merged: a
      // row that is mostly empty is one of those, not a string.
      const solid = run.every((r) => r.drawn >= (r.x1 - r.x0) * 0.25);
      if (Math.max(...d) - Math.min(...d) < 0.35 && first > 2.5 && first < 12 && Math.min(...ext) > 0.6 * Math.max(...ext) && solid) out.push({ i, run, gap: mean(d) });
    }
    return out;
  };

  // The tab gap is the 6-line spacing whose lines carry the most digits (fret numbers).
  const gaps = new Map<number, number>();
  for (const { run, gap } of runs(6)) {
    const k = round1(gap);
    const onLines = digits.filter(({ x, y }) => run.some((r) => Math.abs(y - r.y) < gap * 0.3 && r.x0 <= x && x <= r.x1)).length;
    gaps.set(k, (gaps.get(k) ?? 0) + 1 + onLines);
  }
  let tabGap: number | undefined;
  let bestN = 0;
  for (const [k, n] of gaps) {
    if (n > bestN) {
      bestN = n;
      tabGap = k;
    }
  }
  const tabs: Staff[] = [];
  const notes: Staff[] = [];
  const used = new Set<number>();
  const free = (i: number, n: number): boolean => Array.from({ length: n }, (_, k) => i + k).every((j) => !used.has(j));
  const take = (i: number, n: number): void => {
    for (let k = 0; k < n; k++) used.add(i + k);
  };
  for (const { i, run, gap } of runs(6)) {
    if (tabGap !== undefined && Math.abs(gap - tabGap) < 0.3 && free(i, 6)) {
      tabs.push({ lines: run.map((r) => r.y), x0: Math.min(...run.map((r) => r.x0)), x1: Math.max(...run.map((r) => r.x1)) });
      take(i, 6);
    }
  }
  for (const { i, run, gap } of runs(5)) {
    if (free(i, 5) && (tabGap === undefined || Math.abs(gap - tabGap) >= 0.3)) {
      notes.push({ lines: run.map((r) => r.y), x0: Math.min(...run.map((r) => r.x0)), x1: Math.max(...run.map((r) => r.x1)) });
      take(i, 5);
    }
  }
  return { tabs, notes };
}

function stringAt(tab: Staff, y: number): number | null {
  let best = 0;
  for (let k = 1; k < 6; k++) if (Math.abs((tab.lines[k] ?? 0) - y) < Math.abs((tab.lines[best] ?? 0) - y)) best = k;
  return Math.abs((tab.lines[best] ?? 0) - y) < gapOf(tab) * 0.4 ? best + 1 : null;
}

function beamY(p: Beam, x: number): number {
  return p.x1 - p.x0 < 0.01 ? p.yl : p.yl + ((p.yr - p.yl) * (x - p.x0)) / (p.x1 - p.x0);
}

/** A tuplet bracket: short vertical end ticks left and right of the number. */
function bracketOf(vs: readonly VLine[], t: Glyph, g: number): [number, number] | undefined {
  const ticks = vs.filter((v) => v.y1 - v.y0 < g * 1.2 && Math.abs((v.y0 + v.y1) / 2 - t.cy) < g * 1.5);
  const left = ticks.filter((v) => v.x < t.cx && t.cx - v.x < g * 20).map((v) => v.x);
  const right = ticks.filter((v) => v.x > t.cx && v.x - t.cx < g * 20).map((v) => v.x);
  return left.length > 0 && right.length > 0 ? [Math.max(...left), Math.min(...right)] : undefined;
}

interface Token {
  string: number;
  x0: number;
  x1: number;
  text: string;
  grace: boolean;
  paren: boolean;
  harmonic: boolean;
  note?: Note;
}

/** What the reader noticed on the way, for the report. */
export interface ReadNotes {
  /** Tab staves found, over all pages. */
  systems: number;
}

/** Reads the tab of every page into bars. */
export function readVector(pages: readonly PageData[], budget: Budget = new Budget()): { bars: Bar[]; tempo: number | null; notes: ReadNotes } {
  const bars: Bar[] = [];
  let systems = 0;
  for (const page of pages) {
    const read = readPage(page, budget);
    systems += read.systems;
    bars.push(...read.bars);
  }
  const first = pages[0];
  const tempo = first === undefined ? undefined : /=\s*(\d{2,3})/.exec(first.text)?.[1];
  return { bars, tempo: tempo === undefined ? null : Number(tempo), notes: { systems } };
}

function readPage(page: PageData, budget: Budget): { bars: Bar[]; systems: number } {
  const { chars, drawn } = page;
  const { tabs, notes: nstaves } = findStaves(
    drawn.hs,
    chars.filter((c) => isDigit(c.c)).map((c) => ({ x: c.cx, y: c.cy })),
  );
  budget.addSystems(tabs.length);
  const out: Bar[] = [];
  for (const tab of [...tabs].sort((a, b) => topOf(a) - topOf(b))) {
    budget.checkTime();
    const above = nstaves.filter((n) => bottomOf(n) < topOf(tab) && topOf(tab) - bottomOf(n) < 90);
    const nst = above.length > 0 ? above.reduce((a, b) => (bottomOf(b) > bottomOf(a) ? b : a)) : undefined;
    const read = readSystem(tab, nst, chars, drawn, page.number, budget);
    budget.addBars(read.length);
    out.push(...read);
  }
  return { bars: out, systems: tabs.length };
}

function readSystem(tab: Staff, nst: Staff | undefined, chars: readonly Glyph[], drawn: Drawn, pageNumber: number, budget: Budget): Bar[] {
  const g = gapOf(tab);
  // bar lines
  const bx = [
    ...new Set(
      drawn.vs
        .filter((v) => v.y0 <= topOf(tab) + 0.5 && v.y1 >= bottomOf(tab) - 0.5 && tab.x0 - 2 <= v.x && v.x <= tab.x1 + 2)
        .map((v) => round1(v.x)),
    ),
  ].sort((a, b) => a - b);
  const merged: number[][] = [];
  for (const x of bx) {
    const last = merged[merged.length - 1];
    if (last !== undefined && x - (last[last.length - 1] ?? 0) < 4) last.push(x);
    else merged.push([x]);
  }
  const edges = [tab.x0, ...merged.map((m) => m[0] ?? 0).filter((x) => x > tab.x0 + 3)];
  if ((edges[edges.length - 1] ?? 0) < tab.x1 - 4) edges.push(tab.x1);

  // fret glyphs on the tab lines
  const onTab = chars.filter((c) => topOf(tab) - g * 0.6 < c.cy && c.cy < bottomOf(tab) + g * 0.6 && tab.x0 - 2 < c.cx && c.cx < tab.x1 + 2 && c.c.trim() !== "");
  const digitFonts = onTab.filter((c) => isDigit(c.c));
  const main = mostCommon(digitFonts, (c) => `${c.font}|${String(c.size)}`);
  if (main === undefined) return [];
  const bySpan = new Map<number, Glyph[]>();
  for (const c of onTab) {
    budget.tick();
    if (!isDigit(c.c) && !"()<>Xx".includes(c.c)) continue;
    const run = bySpan.get(c.span);
    if (run === undefined) bySpan.set(c.span, [c]);
    else run.push(c);
  }
  const tokens: Token[] = [];
  for (const cs of bySpan.values()) {
    cs.sort((a, b) => a.x0 - b.x0);
    const groups: Glyph[][] = [];
    for (const c of cs) {
      budget.tick();
      const lastGroup = groups[groups.length - 1];
      const prev = lastGroup?.[lastGroup.length - 1];
      const joins = prev !== undefined && c.x0 - prev.x1 < c.size * 0.05;
      // a dead-note X never shares a number with digits
      if (lastGroup !== undefined && prev !== undefined && joins && (("Xx".includes(c.c) ? 1 : 0) === ("Xx".includes(prev.c) ? 1 : 0) || !/[\p{L}\p{N}]/u.test(c.c))) lastGroup.push(c);
      else groups.push([c]);
    }
    for (const grp of groups) {
      const text = grp.map((c) => c.c).join("");
      const digits = text.replace(/[^0-9Xx]/g, "");
      if (digits === "") continue;
      // A long run of digits is no fret.
      if (!isDead(digits) && !(Number(digits) <= MAX_FRET)) continue;
      const st = stringAt(tab, mean(grp.map((c) => c.cy)));
      const first = grp[0];
      const last = grp[grp.length - 1];
      if (st === null || first === undefined || last === undefined) continue;
      const grace = (first.font !== main.font || first.size !== main.size) && first.size < main.size * 0.9;
      tokens.push({ string: st, x0: first.x0, x1: last.x1, text: digits, grace, paren: text.includes("("), harmonic: text.includes("<") });
    }
  }
  // beats
  const mains = tokens.filter((t) => !t.grace).sort((a, b) => (a.x0 + a.x1) / 2 - (b.x0 + b.x1) / 2);
  const beats: Beat[] = [];
  for (const t of mains) {
    const cx = (t.x0 + t.x1) / 2;
    const n = makeNote(t.string, isDead(t.text) ? 0 : Number(t.text), { tie: t.paren, dead: isDead(t.text), harmonic: t.harmonic });
    t.note = n;
    const last = beats[beats.length - 1];
    if (last !== undefined && Math.abs(last.x - cx) < g * 0.6) {
      if (last.notes.every((m) => m.string !== n.string)) last.notes.push(n);
    } else {
      beats.push(makeBeat(cx, [n]));
    }
  }
  for (const t of tokens.filter((x) => x.grace).sort((a, b) => a.x0 - b.x0)) {
    const n = makeNote(t.string, isDead(t.text) ? 0 : Number(t.text));
    t.note = n;
    beats.find((b) => b.x > t.x1)?.grace.push(n);
  }

  techniques(tab, chars, beats, tokens, drawn);
  if (nst !== undefined) rhythmFromNotation(nst, tab, chars, drawn, beats);
  else rhythmFromTab(tab, chars, drawn, beats);

  const bars: Bar[] = [];
  edges.slice(0, -1).forEach((a, k) => {
    const b = edges[k + 1] ?? a;
    const bar = makeBar(a, b, pageNumber);
    bar.beats = beats.filter((bt) => a <= bt.x && bt.x < b);
    if (nst !== undefined) {
      const ts = chars.filter((c) => c.c in TS_DIGITS && a - 2 <= c.cx && c.cx < Math.min(b, a + 40) && topOf(nst) - 2 <= c.cy && c.cy <= bottomOf(nst) + 2);
      if (ts.length >= 2) {
        const middle = (topOf(nst) + bottomOf(nst)) / 2;
        const num = numberOf(ts.filter((c) => c.cy < middle));
        const den = numberOf(ts.filter((c) => c.cy >= middle));
        if (num > 0 && num <= 32 && [1, 2, 4, 8, 16, 32].includes(den)) {
          bar.timeSig = [num, den];
          bar.timeSigRead = true;
        }
      }
    }
    bars.push(bar);
  });
  // a sliver after the last bar line is not a bar
  const sliver = bars[bars.length - 1];
  if (sliver !== undefined && sliver.beats.length === 0 && sliver.x1 - sliver.x0 < g * 3) bars.pop();
  return bars;
}

const LINK_OF: Readonly<Record<string, Note["link"]>> = { H: "hammer", P: "pull", "sl.": "slide", sl: "slide" };
const BEND_AMOUNT: Readonly<Record<string, number>> = { full: 2, "½": 1, "1/2": 1, "¼": 0.5, "1/4": 0.5, "¾": 1.5, "2": 4 };

function techniques(tab: Staff, chars: readonly Glyph[], beats: readonly Beat[], tokens: readonly Token[], drawn: Drawn): void {
  const g = gapOf(tab);
  const nb = beats.filter((b) => b.notes.length > 0);
  const above = chars.filter((c) => topOf(tab) - g * 4 < c.cy && c.cy < topOf(tab) - g * 0.3 && tab.x0 <= c.cx && c.cx <= tab.x1);
  const words = new Map<number, Glyph[]>();
  for (const c of above) words.set(c.span, [...(words.get(c.span) ?? []), c]);
  for (const cs of words.values()) {
    cs.sort((a, b) => a.x0 - b.x0);
    const text = cs.map((c) => c.c).join("").trim();
    const first = cs[0];
    const last = cs[cs.length - 1];
    if (first === undefined || last === undefined) continue;
    const x = (first.x0 + last.x1) / 2;
    const link = LINK_OF[text];
    if (link !== undefined) {
      const before = nb.filter((b) => b.x < x);
      const after = nb.filter((b) => b.x >= x);
      const a = before[before.length - 1];
      if (a === undefined) continue;
      const gTok = tokens.filter((t) => t.grace && t.note !== undefined && x - t.x1 >= 0 && x - t.x1 < g * 1.5);
      const lastGrace = gTok[gTok.length - 1];
      if (lastGrace?.note !== undefined && a.x < lastGrace.x0) {
        lastGrace.note.link = link;
        continue;
      }
      const next = after[0];
      const common = a.notes.filter((n) => next !== undefined && next.notes.some((m) => m.string === n.string));
      const target = common[0] ?? a.notes[0];
      if (target !== undefined) target.link = link;
    } else if (/^(full|½|¼|1\/2|1\/4|1 ?½|1½|¾|2)$/.test(text)) {
      const amount = BEND_AMOUNT[text] ?? 3;
      // the bend curve runs from just right of the bent fret number up to an arrow under the amount label
      const y1 = Math.max(...cs.map((c) => c.y1));
      const src = drawn.curves.filter((cv) => Math.abs(cv.x1 - x) < g * 1.2 && cv.y1 - y1 > -g * 0.5 && cv.y1 - y1 < g * 3 && cv.y0 > cv.y1 + g);
      let hit: Note | undefined;
      for (const cv of src) {
        const st = stringAt(tab, cv.y0);
        const cand = tokens.find((t) => t.note !== undefined && t.string === st && cv.x0 - t.x1 > -1.5 && cv.x0 - t.x1 < g * 1.5);
        if (cand?.note !== undefined) {
          hit = cand.note;
          break;
        }
      }
      if (hit !== undefined) {
        hit.bend = amount;
        continue;
      }
      const before = nb.filter((b) => b.x < x + g * 0.5);
      const b = before[before.length - 1];
      if (b !== undefined) {
        // held or repeated bends print the amount again over the tied note: skip ties
        const n = b.notes.reduce((p, q) => (q.string < p.string ? q : p));
        if (!n.tie) n.bend = amount;
      }
    } else if (cs.every((c) => isWiggle(c.c))) {
      const near = nb.find((b) => first.x0 - g <= b.x && b.x <= first.x0 + g * 2);
      for (const n of near?.notes ?? []) n.vibrato = true;
    }
  }
  // slides: a short slanted line between two fret numbers on one string (legato or shift slide), or touching only one
  // number (slide in, slide out)
  const toks = tokens.filter((t) => t.note !== undefined);
  for (const s of drawn.diag) {
    if (!(topOf(tab) - g * 0.5 < Math.min(s.y0, s.y1) && Math.max(s.y0, s.y1) < bottomOf(tab) + g * 0.5)) continue;
    if (s.x1 - s.x0 > g * 4 || Math.abs(s.y1 - s.y0) > g * 0.9) continue;
    const st = stringAt(tab, (s.y0 + s.y1) / 2);
    const left = toks.filter((t) => t.string === st && s.x0 - t.x1 >= -1.5 && s.x0 - t.x1 < g * 1.2);
    const right = toks.filter((t) => t.string === st && t.x0 - s.x1 >= -1.5 && t.x0 - s.x1 < g * 1.2);
    const l = left[left.length - 1]?.note;
    const r = right[0]?.note;
    if (l !== undefined && r !== undefined) {
      if (l.link === null) l.link = "slide";
    } else if (r !== undefined) {
      r.slideIn = s.y1 < s.y0 ? "below" : "above";
    } else if (l !== undefined) {
      l.slideOut = s.y1 > s.y0 ? "down" : "up";
    }
  }
  // P.M. and let ring: text with a dashed extension, above or below the tab staff
  for (const cs of wordsAround(chars, tab)) {
    const text = cs.map((c) => c.c).join("").replace(/ /g, "");
    const palm = text.startsWith("P.M");
    if (!palm && !text.toLowerCase().startsWith("letring")) continue;
    const first = cs[0];
    const last = cs[cs.length - 1];
    if (first === undefined || last === undefined) continue;
    const x0 = first.x0;
    let x1 = last.x1 + g * 0.5;
    const cy = mean(cs.map((c) => c.cy));
    // the span runs on as a dashed line after the text
    for (const h of [...drawn.hs].sort((a, b) => a.x0 - b.x0)) {
      if (Math.abs(h.y - cy) < g && x1 - g * 2 <= h.x0 && h.x0 <= x1 + g * 2) x1 = Math.max(x1, h.x1);
    }
    for (const b of nb) {
      if (x0 - g <= b.x && b.x <= x1) for (const n of b.notes) if (palm) n.palmMute = true;
      else n.letRing = true;
    }
  }
}

function wordsAround(chars: readonly Glyph[], tab: Staff): Glyph[][] {
  const g = gapOf(tab);
  const near = chars.filter((c) => Math.abs(c.cy - topOf(tab)) < g * 6 || Math.abs(c.cy - bottomOf(tab)) < g * 6);
  const words = new Map<number, Glyph[]>();
  for (const c of near) {
    if (!(topOf(tab) - g * 0.6 < c.cy && c.cy < bottomOf(tab) + g * 0.6)) words.set(c.span, [...(words.get(c.span) ?? []), c]);
  }
  return [...words.values()].map((v) => v.sort((a, b) => a.x0 - b.x0));
}

/** Rests and dots near a place: a dot just after it, level with it. */
function dotted(dots: readonly Glyph[], after: number, level: number, reach: number, tolerance: number): boolean {
  return dots.some((d) => d.x0 > after - 0.5 && d.x0 - after < reach && Math.abs(d.cy - level) < tolerance);
}

function rhythmFromNotation(nst: Staff, tab: Staff, chars: readonly Glyph[], drawn: Drawn, beats: Beat[]): void {
  const g = gapOf(nst);
  const lo = topOf(nst) - g * 6;
  const hi = bottomOf(nst) + g * 6;
  let heads = chars.filter((c) => c.c in HEADS && lo < c.cy && c.cy < hi);
  const rests = chars.filter((c) => c.c in RESTS && topOf(nst) - g * 2 < c.cy && c.cy < bottomOf(nst) + g * 2);
  const flags = chars.filter((c) => c.c in FLAGS && lo - g * 4 < c.cy && c.cy < hi + g * 4);
  const dots = chars.filter((c) => c.c === DOT && lo < c.cy && c.cy < hi);
  const stems = drawn.vs.filter((v) => v.w > 0.3 && v.w < 0.7 && lo - g * 4 < v.y0 && v.y1 < hi + g * 4 && v.y1 - v.y0 > g * 2);
  const beams = drawn.beams.filter((p) => p.x1 - p.x0 > 1.5 && lo - g * 6 < Math.min(p.yl, p.yr) && Math.max(p.yl, p.yr) < hi + g * 6);
  // tuplet numbers are italic digits (bar numbers are upright)
  const tupDigits = chars.filter((c) => isDigit(c.c) && c.font.includes("Italic") && lo - g * 6 < c.cy && c.cy < Math.min(hi + g * 6, topOf(tab) - gapOf(tab)));
  // grace noteheads are cue-size: drop them from the rhythm
  const size = mostCommon(heads, (h) => String(h.size))?.size;
  if (size !== undefined) heads = heads.filter((h) => h.size > size * 0.8);
  // a notehead with no fret under it is a tied continuation (tab often hides tied notes)
  const xs: number[] = [];
  for (const h of [...heads].sort((a, b) => a.cx - b.cx)) {
    const last = xs[xs.length - 1];
    if (last !== undefined && h.cx - last < g * 0.9) continue;
    xs.push(h.cx);
  }
  for (const x of xs) {
    if (beats.some((b) => Math.abs(b.x - x) < g * 1.6)) continue;
    const prev = beats.filter((b) => b.x < x && b.notes.length > 0);
    const p = prev[prev.length - 1];
    if (p !== undefined) beats.push(makeBeat(x, p.notes.map((n) => ({ ...n, tie: true, link: null, bend: null }))));
  }
  beats.sort((a, b) => a.x - b.x);
  for (const b of beats) {
    const hs = heads.filter((h) => Math.abs(h.cx - b.x) < g * 1.6);
    const h0 = hs.reduce<Glyph | undefined>((best, h) => (best === undefined || Math.abs(h.cx - b.x) < Math.abs(best.cx - b.x) ? h : best), undefined);
    if (h0 === undefined) continue;
    const kind = Math.min(...hs.map((h) => HEADS[h.c] ?? 4));
    b.base = kind;
    if (kind >= 4) {
      const st = stems.filter((v) => h0.x0 - 1 <= v.x && v.x <= h0.x1 + 1 && v.y0 - 1 <= h0.cy && h0.cy <= v.y1 + 1);
      let nbeam = 0;
      if (st.length > 0) {
        const v = st.reduce((p, q) => (q.y1 - q.y0 > p.y1 - p.y0 ? q : p));
        // the free end of the stem is the one farther from every head of the chord
        const dist = (y: number): number => Math.min(...hs.map((h) => Math.abs(y - h.cy)));
        const far = dist(v.y1) > dist(v.y0) ? v.y1 : v.y0;
        const ys = new Set(beams.filter((p) => p.x0 - 0.6 <= v.x && v.x <= p.x1 + 0.6 && Math.abs(beamY(p, v.x) - far) < g * 2.6).map((p) => Math.round(beamY(p, v.x))));
        nbeam = ys.size;
        const fl = flags.filter((f) => Math.abs(f.x0 - v.x) < g * 1.2 && Math.min(Math.abs(f.y0 - far), Math.abs(f.y1 - far)) < g * 3);
        if (fl.length > 0) nbeam = Math.max(nbeam, ...fl.map((f) => FLAGS[f.c] ?? 0));
      }
      b.base = 4 * 2 ** nbeam;
    }
    if (hs.some((h) => dots.some((d) => d.x0 > h.x1 - 0.5 && d.x0 - h.x1 < g * 1.5 && Math.abs(d.cy - h.cy) < g * 0.8))) b.dots = 1;
  }
  for (const r of rests) {
    if (beats.some((b) => Math.abs(b.x - r.cx) < g * 1.2)) continue;
    const rb = makeBeat(r.cx, [], { rest: true, base: RESTS[r.c] ?? 4 });
    if (dotted(dots, r.x1, r.cy, g * 1.5, g * 1.2)) rb.dots = 1;
    beats.push(rb);
  }
  beats.sort((a, b) => a.x - b.x);
  // tuplets: a small number above or below a beam group (or bracket) applies to the beats the nearest beam covers
  for (const t of tupDigits) {
    if (!"35679".includes(t.c)) continue;
    const br = bracketOf(drawn.vs, t, g);
    const cand = beams.filter((p) => p.x0 - 1 <= t.cx && t.cx <= p.x1 + 1);
    let x0: number;
    let x1: number;
    if (br !== undefined) {
      [x0, x1] = br;
    } else if (cand.length > 0) {
      const p = cand.reduce((a, b) => (Math.abs(beamY(b, t.cx) - t.cy) < Math.abs(beamY(a, t.cx) - t.cy) ? b : a));
      if (Math.abs(beamY(p, t.cx) - t.cy) > g * 4.5) continue;
      x0 = p.x0;
      x1 = p.x1;
      // widen to the whole beam group (the number may sit by a secondary beam)
      for (let pass = 0; pass < 3; pass++) {
        for (const q of beams) {
          if (q.x0 <= x1 + 0.5 && q.x1 >= x0 - 0.5 && Math.abs(beamY(q, t.cx) - beamY(p, t.cx)) < g * 3) {
            x0 = Math.min(x0, q.x0);
            x1 = Math.max(x1, q.x1);
          }
        }
      }
    } else {
      x0 = t.cx - g * 3;
      x1 = t.cx + g * 3;
    }
    for (const b of beats) if (x0 - g * 0.8 <= b.x && b.x <= x1 + g * 0.8) b.tuplet = Number(t.c);
  }
}

/** Tab-only exports: stems, beams and flags hang under the tab staff, rests sit inside it. */
function rhythmFromTab(tab: Staff, chars: readonly Glyph[], drawn: Drawn, beats: Beat[]): void {
  const g = gapOf(tab);
  const top = bottomOf(tab) - 1;
  const bot = bottomOf(tab) + g * 6;
  const stems = drawn.vs.filter((v) => v.y0 >= top && v.y1 < bot && v.y1 - v.y0 > g * 0.8 && v.w < 1);
  const beams = drawn.beams.filter((p) => p.x1 - p.x0 > 1.5 && top < Math.min(p.yl, p.yr) && Math.max(p.yl, p.yr) < bot + g);
  const flags = chars.filter((c) => c.c in FLAGS && top < c.cy && c.cy < bot + g * 2);
  const dots = chars.filter((c) => c.c === DOT && top < c.cy && c.cy < bot + g);
  const rests = chars.filter((c) => c.c in RESTS && topOf(tab) - g < c.cy && c.cy < bottomOf(tab) + g);
  const tupDigits = chars.filter((c) => isDigit(c.c) && c.font.includes("Italic") && top < c.cy && c.cy < bot + g * 3);
  const full = Math.max(0, ...stems.map((v) => v.y1 - v.y0));
  for (const b of beats) {
    const st = stems.filter((v) => Math.abs(v.x - b.x) < g * 0.9);
    if (st.length === 0) {
      b.base = 1;
      continue;
    }
    const v = st.reduce((p, q) => (q.y1 - q.y0 > p.y1 - p.y0 ? q : p));
    if (v.y1 - v.y0 < full * 0.6) {
      b.base = 2; // half notes get a short stem
    } else {
      const ys = new Set(beams.filter((p) => p.x0 - 0.6 <= v.x && v.x <= p.x1 + 0.6 && Math.abs(beamY(p, v.x) - v.y1) < g * 2.2).map((p) => Math.round(beamY(p, v.x))));
      let n = ys.size;
      const fl = flags.filter((f) => Math.abs(f.x0 - v.x) < g && Math.abs(f.cy - v.y1) < g * 2.5);
      if (fl.length > 0) n = Math.max(n, ...fl.map((f) => FLAGS[f.c] ?? 0));
      b.base = 4 * 2 ** n;
    }
    if (dots.some((d) => d.x0 > v.x && d.x0 - v.x < g * 1.5 && Math.abs(d.cy - v.y1) < g * 2)) b.dots = 1;
  }
  for (const r of rests) {
    if (beats.some((b) => Math.abs(b.x - r.cx) < g * 0.9)) continue;
    const rb = makeBeat(r.cx, [], { rest: true, base: RESTS[r.c] ?? 4 });
    if (dotted(dots, r.x1, r.cy, g * 1.5, g * 1.5)) rb.dots = 1;
    beats.push(rb);
  }
  beats.sort((a, b) => a.x - b.x);
  for (const t of tupDigits) {
    if (!"35679".includes(t.c)) continue;
    const br = bracketOf(drawn.vs, t, g);
    let x0: number;
    let x1: number;
    if (br !== undefined) {
      [x0, x1] = br;
    } else {
      const cand = beams.filter((p) => p.x0 - 1 <= t.cx && t.cx <= p.x1 + 1 && Math.abs(beamY(p, t.cx) - t.cy) < g * 3);
      if (cand.length === 0) continue;
      x0 = Math.min(...cand.map((p) => p.x0));
      x1 = Math.max(...cand.map((p) => p.x1));
    }
    for (const b of beats) if (x0 - g * 0.8 <= b.x && b.x <= x1 + g * 0.8) b.tuplet = Number(t.c);
  }
}
