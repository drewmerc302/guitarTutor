/**
 * Makes test PDFs: a tab laid out the way a Guitar Pro export lays one out (tab staff with fret numbers as text, bar
 * lines, stems, beams, flags, dots and rests under it, technique marks above it). Built from a score the repo's own
 * importer read from its own fixtures, so no real PDF or file of anyone's is involved.
 */

import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFOperator,
  PDFOperatorNames,
  PDFString,
  appendBezierCurve,
  beginText,
  endText,
  fill,
  lineTo,
  moveTo,
  moveText,
  rectangle,
  setDashPattern,
  setFontAndSize,
  setLineWidth,
  showText,
  stroke,
  type PDFPage,
} from "pdf-lib";
import type { Score } from "@gt/contracts";

const PAGE_W = 595;
const PAGE_H = 842;
const GAP = 6;
const BARS_PER_SYSTEM = 3;
const BAR_W = 160;
const X0 = 50;
const SYSTEM_H = 110;
const FIRST_SYSTEM_Y = 140;
const SYSTEMS_PER_PAGE = 6;

/** The SMuFL code points the reader looks for. */
export const SMUFL = {
  restWhole: "\ue4e3",
  restHalf: "\ue4e4",
  restQuarter: "\ue4e5",
  rest8: "\ue4e6",
  rest16: "\ue4e7",
  rest32: "\ue4e8",
  flag8: "\ue240",
  flag16: "\ue242",
  flag32: "\ue244",
  dot: "\ue1e7",
  wiggle: "\ueaa4",
} as const;

const MUSIC_CHARS = Object.values(SMUFL);

/** How one beat looks on the page. */
export interface DrawBeat {
  tick: number;
  duration: number;
  rest: boolean;
  base: number;
  dots: number;
  tuplet: boolean;
  notes: DrawNote[];
}

export interface DrawNote {
  string: number;
  fret: number;
  dead: boolean;
  link?: "hammer" | "pull" | "slide";
  slideIn?: "below" | "above";
  slideOut?: "up" | "down";
  /** Peak of a bend, in semitones. */
  bend?: number;
  vibrato: boolean;
  palmMute: boolean;
  letRing: boolean;
}

export interface DrawBar {
  length: number;
  beats: DrawBeat[];
}

export interface PdfOptions {
  title?: string;
  artist?: string;
  /** Printed as "Tuning: ..." when given. */
  tuning?: string;
  tempo?: number;
  /** The text of the first page only, not its tab: another page is not read when this is true. */
  noTab?: boolean;
}

/** A beat's duration as note value, dots and triplet. */
export function valueOf(duration: number): { base: number; dots: number; tuplet: boolean } {
  for (const tuplet of [false, true]) {
    for (const dots of [0, 1]) {
      for (const base of [1, 2, 4, 8, 16, 32, 64]) {
        const t = (3840 / base) * (dots === 1 ? 1.5 : 1) * (tuplet ? 2 / 3 : 1);
        if (Math.abs(t - duration) < 0.5) return { base, dots, tuplet };
      }
    }
  }
  throw new Error(`no note value for ${String(duration)} ticks`);
}

/** What to draw for the first track of a score. */
export function barsOf(score: Score): DrawBar[] {
  const track = score.tracks[0];
  if (track === undefined) throw new Error("score has no track");
  return track.bars.map((bar, i) => {
    const master = score.masterBars[i];
    const sig = master?.timeSig ?? [4, 4];
    const voice = bar.voices[0] ?? [];
    return {
      length: (3840 / sig[1]) * sig[0],
      beats: voice.map((b) => ({
        tick: b.tick,
        duration: b.duration,
        rest: b.rest,
        ...valueOf(b.duration),
        notes: b.notes.map((n) => ({
          string: n.string,
          fret: n.fret,
          dead: n.dead,
          ...(n.link === undefined ? {} : { link: n.link === "hammer" ? ("hammer" as const) : n.link === "pull" ? ("pull" as const) : ("slide" as const) }),
          ...(n.slideIn === undefined ? {} : { slideIn: n.slideIn }),
          ...(n.slideOut === undefined ? {} : { slideOut: n.slideOut }),
          ...(n.bend === undefined ? {} : { bend: Math.max(...n.bend.points.map((p) => p.semitones)) }),
          vibrato: n.vibrato !== undefined,
          palmMute: n.palmMute,
          letRing: n.letRing,
        })),
      })),
    };
  });
}

class Page {
  readonly ops: PDFOperator[] = [];
  constructor(
    readonly page: PDFPage,
    readonly fonts: Readonly<Record<string, PDFName>>,
  ) {}
  y(v: number): number {
    return PAGE_H - v;
  }
  line(x0: number, y0: number, x1: number, y1: number, w: number): void {
    this.ops.push(setLineWidth(w), moveTo(x0, this.y(y0)), lineTo(x1, this.y(y1)), stroke());
  }
  dashed(x0: number, x1: number, y: number): void {
    this.ops.push(setLineWidth(0.5), setDashPattern([2, 2], 0), moveTo(x0, this.y(y)), lineTo(x1, this.y(y)), stroke(), setDashPattern([], 0));
  }
  rect(x0: number, y0: number, x1: number, y1: number): void {
    this.ops.push(rectangle(x0, this.y(y1), x1 - x0, y1 - y0), fill());
  }
  curve(x0: number, y0: number, x1: number, y1: number): void {
    const cx = x0 + (x1 - x0) * 0.8;
    this.ops.push(setLineWidth(0.5), moveTo(x0, this.y(y0)), appendBezierCurve(cx, this.y(y0), x1, this.y(y0 + (y1 - y0) * 0.5), x1, this.y(y1)), stroke());
  }
  /** Text of a text font, its baseline at `baseline`. */
  text(font: "Digits" | "Marks" | "Italic" | "Title", size: number, x: number, baseline: number, str: string): void {
    const f = this.fonts[font];
    if (f === undefined) throw new Error(font);
    this.ops.push(beginText(), setFontAndSize(f, size), moveText(x, this.y(baseline)), PDFOperator.of(PDFOperatorNames.ShowText, [PDFString.of(str)]), endText());
  }
  /** A music glyph, its baseline at `baseline`. */
  glyph(ch: string, x: number, baseline: number, size = 14): void {
    const f = this.fonts["Bravura"];
    const code = MUSIC_CHARS.indexOf(ch as (typeof MUSIC_CHARS)[number]) + 1;
    if (f === undefined || code === 0) throw new Error(ch);
    this.ops.push(beginText(), setFontAndSize(f, size), moveText(x, this.y(baseline)), showText(PDFHexString.of(code.toString(16).padStart(2, "0"))), endText());
  }
}

const hex4 = (c: string): string => (c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0");

function toUnicodeMap(): string {
  const lines = MUSIC_CHARS.map((c, i) => `<${(i + 1).toString(16).padStart(2, "0")}> <${hex4(c)}>`);
  return [
    "/CIDInit /ProcSet findresource begin 12 dict begin begincmap",
    "/CMapName /Adobe-Identity-UCS def /CMapType 2 def",
    "1 begincodespacerange <01> <ff> endcodespacerange",
    `${String(lines.length)} beginbfchar`,
    ...lines,
    "endbfchar endcmap CMapName currentdict /CMap defineresource pop end end",
  ].join("\n");
}

/** Where a beat's number is drawn: its x inside the bar. */
function beatX(barX: number, bar: DrawBar, beat: DrawBeat): number {
  const pad = 14;
  return barX + pad + (beat.tick / bar.length) * (BAR_W - pad * 2);
}

const REST_GLYPH: Readonly<Record<number, string>> = {
  1: SMUFL.restWhole,
  2: SMUFL.restHalf,
  4: SMUFL.restQuarter,
  8: SMUFL.rest8,
  16: SMUFL.rest16,
  32: SMUFL.rest32,
};

function drawSystem(p: Page, bars: readonly DrawBar[], top: number, first: boolean): void {
  const bottom = top + GAP * 5;
  const x1 = X0 + bars.length * BAR_W;
  for (let k = 0; k < 6; k++) p.line(X0, top + k * GAP, x1, top + k * GAP, 0.5);
  for (let i = 0; i <= bars.length; i++) p.line(X0 + i * BAR_W, top, X0 + i * BAR_W, bottom, 0.8);
  const stemLen = GAP * 3;
  const stemTop = bottom + 3;
  const stemEnd = stemTop + stemLen;
  bars.forEach((bar, i) => {
    const barX = X0 + i * BAR_W;
    const xs = bar.beats.map((b) => beatX(barX, bar, b));
    const stemmed: { x: number; beat: DrawBeat }[] = [];
    bar.beats.forEach((beat, j) => {
      const x = xs[j] ?? barX;
      if (beat.rest) {
        const glyph = REST_GLYPH[beat.base] ?? SMUFL.restQuarter;
        p.glyph(glyph, x - 3, top + GAP * 2.5);
        if (beat.dots > 0) p.glyph(SMUFL.dot, x + 5, top + GAP * 2.5);
        return;
      }
      for (const n of beat.notes) {
        const lineY = top + (n.string - 1) * GAP;
        const label = n.dead ? "X" : String(n.fret);
        p.text("Digits", 6, x - label.length * 1.7, lineY + 0.358 * 6, label);
      }
      if (beat.base >= 2) {
        const x0 = x;
        // half notes get a short stem, the rest a full one
        p.line(x0, stemTop, x0, beat.base === 2 ? stemTop + stemLen * 0.5 : stemEnd, 0.5);
        stemmed.push({ x: x0, beat });
      }
      if (beat.dots > 0) p.glyph(SMUFL.dot, x + 3, beat.base === 2 ? stemTop + stemLen * 0.5 : stemEnd);
    });
    // beams: runs of short notes inside one quarter beat; a lone short note gets a flag
    const shorts = stemmed.filter((s) => s.beat.base >= 8);
    const groups: { x: number; beat: DrawBeat }[][] = [];
    for (const s of shorts) {
      const prev = groups[groups.length - 1];
      const last = prev?.[prev.length - 1];
      const sameBeat = last !== undefined && Math.floor(last.beat.tick / 960) === Math.floor(s.beat.tick / 960) && s.beat.tick === last.beat.tick + last.beat.duration;
      if (prev !== undefined && sameBeat) prev.push(s);
      else groups.push([s]);
    }
    for (const grp of groups) {
      if (grp.length === 1) {
        const only = grp[0];
        if (only === undefined) continue;
        const flag = only.beat.base >= 32 ? SMUFL.flag32 : only.beat.base === 16 ? SMUFL.flag16 : SMUFL.flag8;
        p.glyph(flag, only.x, stemEnd);
        continue;
      }
      const levels = (b: DrawBeat): number => Math.round(Math.log2(b.base / 4));
      const maxLevel = Math.max(...grp.map((s) => levels(s.beat)));
      for (let level = 1; level <= maxLevel; level++) {
        let k = 0;
        while (k < grp.length) {
          const a = grp[k];
          if (a === undefined) break;
          if (levels(a.beat) < level) {
            k++;
            continue;
          }
          let e = k;
          while (grp[e + 1] !== undefined && levels((grp[e + 1] as { beat: DrawBeat }).beat) >= level) e++;
          const last = grp[e] ?? a;
          const y = stemEnd - (level - 1) * 3;
          if (e === k) {
            // a lone short note inside a longer run: a stub on the side that has a neighbor
            const stubLeft = k > 0 && e === grp.length - 1;
            p.rect(stubLeft ? a.x - 4 : a.x, y - 1.6, stubLeft ? a.x : a.x + 4, y);
          } else {
            p.rect(a.x, y - 1.6, last.x, y);
          }
          k = e + 1;
        }
      }
    }
    // triplet numbers: an italic 3 under the beam
    const tup = bar.beats.filter((b) => b.tuplet && !b.rest);
    const firstTup = tup[0];
    const lastTup = tup[tup.length - 1];
    if (firstTup !== undefined && lastTup !== undefined) {
      const xa = beatX(barX, bar, firstTup);
      const xb = beatX(barX, bar, lastTup);
      for (let t = 0; t < tup.length; t += 3) {
        const a = tup[t];
        const e = tup[Math.min(t + 2, tup.length - 1)];
        if (a === undefined || e === undefined) continue;
        const mid = (beatX(barX, bar, a) + beatX(barX, bar, e)) / 2;
        p.text("Italic", 6, mid - 1.7, stemEnd + GAP * 1.2, "3");
      }
      void xa;
      void xb;
    }
    // technique marks
    const markY = top - GAP * 1.4;
    bar.beats.forEach((beat, j) => {
      const x = xs[j] ?? barX;
      const nextX = xs[j + 1] ?? x + 14;
      for (const n of beat.notes) {
        const lineY = top + (n.string - 1) * GAP;
        const w = String(n.fret).length * 3.4;
        if (n.link === "hammer" || n.link === "pull") p.text("Marks", 5, (x + nextX) / 2 - 1.5, markY, n.link === "hammer" ? "H" : "P");
        if (n.link === "slide") {
          const next = bar.beats[j + 1]?.notes.find((m) => m.string === n.string);
          const up = next !== undefined && next.fret < n.fret ? 1 : -1;
          p.line(x + w / 2 + 1.5, lineY + 1.5 * up, nextX - w / 2 - 1.5, lineY - 1.5 * up, 0.5);
        }
        if (n.slideIn !== undefined) {
          const up = n.slideIn === "below";
          p.line(x - w / 2 - 7, lineY + (up ? 2 : -2), x - w / 2 - 1.5, lineY - (up ? 2 : -2), 0.5);
        }
        if (n.slideOut !== undefined) {
          const down = n.slideOut === "down";
          p.line(x + w / 2 + 1.5, lineY - (down ? 2 : -2), x + w / 2 + 7, lineY + (down ? 2 : -2), 0.5);
        }
        if (n.bend !== undefined) {
          const label = n.bend >= 2 ? "full" : n.bend >= 1 ? "1/2" : "1/4";
          const lx = x + w / 2 + 12;
          p.text("Marks", 5, lx - label.length * 1.3, markY - GAP * 0.4, label);
          p.curve(x + w / 2 + 1, lineY - 1, lx, markY + 1.6);
        }
        if (n.vibrato) {
          p.glyph(SMUFL.wiggle, x - 2, markY);
          p.glyph(SMUFL.wiggle, x + 4, markY);
        }
      }
    });
    // palm mute and let ring: a label and a dashed run to the last note of the span
    for (const [flag, label, y] of [
      ["palmMute", "P.M.", top - GAP * 2.6],
      ["letRing", "let ring", bottom + GAP * 5],
    ] as const) {
      const hits = bar.beats.map((b, j) => ({ b, x: xs[j] ?? barX })).filter(({ b }) => b.notes.some((n) => n[flag]));
      const a = hits[0];
      const z = hits[hits.length - 1];
      if (a === undefined || z === undefined) continue;
      p.text("Marks", 5, a.x - 3, y, label);
      p.dashed(a.x + label.length * 2.6, z.x + 3, y - 1.8);
    }
  });
  void first;
}

/** Builds the PDF's bytes. */
export async function makePdf(bars: readonly DrawBar[], options: PdfOptions = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const textFont = (base: string): ReturnType<typeof ctx.register> =>
    ctx.register(
      ctx.obj({
        Type: "Font",
        Subtype: "Type1",
        BaseFont: base,
        FirstChar: 32,
        LastChar: 126,
        Widths: Array.from({ length: 95 }, (_, i) => (i === 0 ? 278 : 556)),
        Encoding: "WinAnsiEncoding",
      }),
    );
  const bravura = ctx.register(
    ctx.obj({
      Type: "Font",
      Subtype: "Type1",
      BaseFont: "Bravura",
      FirstChar: 1,
      LastChar: MUSIC_CHARS.length,
      Widths: MUSIC_CHARS.map(() => 400),
      ToUnicode: ctx.register(ctx.stream(toUnicodeMap())),
    }),
  );
  const refs = { Digits: textFont("Montserrat-Regular"), Marks: textFont("Montserrat-Regular"), Italic: textFont("Montserrat-SemiBoldItalic"), Title: textFont("Montserrat-Bold"), Bravura: bravura };
  const perPage = BARS_PER_SYSTEM * SYSTEMS_PER_PAGE;
  const pageCount = Math.max(1, Math.ceil(bars.length / perPage));
  for (let pg = 0; pg < pageCount; pg++) {
    const page = doc.addPage([PAGE_W, PAGE_H]);
    const fonts: Record<string, PDFName> = {};
    for (const [key, ref] of Object.entries(refs)) fonts[key] = page.node.newFontDictionary(key, ref);
    const p = new Page(page, fonts);
    if (pg === 0) {
      p.text("Title", 18, X0, 60, options.title ?? "Round trip");
      p.text("Marks", 10, X0, 78, options.artist ?? "Test Artist");
      if (options.tuning !== undefined) p.text("Marks", 8, X0, 92, `Tuning: ${options.tuning}`);
      p.text("Marks", 8, X0, 110, `q = ${String(options.tempo ?? 120)}`);
    }
    if (options.noTab !== true) {
      const mine = bars.slice(pg * perPage, (pg + 1) * perPage);
      for (let s = 0; s * BARS_PER_SYSTEM < mine.length; s++) {
        drawSystem(p, mine.slice(s * BARS_PER_SYSTEM, (s + 1) * BARS_PER_SYSTEM), FIRST_SYSTEM_Y + s * SYSTEM_H + (pg === 0 ? 0 : -60), pg === 0 && s === 0);
      }
    }
    page.pushOperators(...p.ops);
  }
  return doc.save();
}

/** A PDF of a few kilobytes that makes pdf.js expand millions of operators: one small form, drawn thousands of times. */
export async function makeBombPdf(draws = 2000, strokes = 500): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const form = ctx.register(ctx.stream("0 0 m 10 10 l S\n".repeat(strokes), { Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 100] }));
  const page = doc.addPage([595, 842]);
  page.node.setXObject(PDFName.of("F"), form);
  const call = PDFOperator.of(PDFOperatorNames.DrawObject, [PDFName.of("F")]);
  page.pushOperators(...Array.from({ length: draws }, () => call));
  return doc.save();
}

/** A one page PDF whose only content is a picture that says it is 30,000 by 30,000 pixels (and is a few bytes). */
export async function makeHugeImagePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const image = ctx.register(ctx.stream(new Uint8Array(16), { Type: "XObject", Subtype: "Image", Width: 30000, Height: 30000, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
  const page = doc.addPage([595, 842]);
  page.node.setXObject(PDFName.of("I"), image);
  page.pushOperators(PDFOperator.of(PDFOperatorNames.PushGraphicsState), PDFOperator.of(PDFOperatorNames.ConcatTransformationMatrix, [ctx.obj(500), ctx.obj(0), ctx.obj(0), ctx.obj(500), ctx.obj(20), ctx.obj(20)]), PDFOperator.of(PDFOperatorNames.DrawObject, [PDFName.of("I")]), PDFOperator.of(PDFOperatorNames.PopGraphicsState));
  return doc.save();
}
