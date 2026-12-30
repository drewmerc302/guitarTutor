/**
 * The pdf.js side: turns a page's text and drawing operators into `PageData`. pdf.js itself is handed in (the app loads
 * it only when a PDF is opened), so this package carries no copy of it and names only the few parts it calls.
 */

import { Budget } from "./limits";
import { isMusicFont, makeGlyph, type Beam, type Drawn, type Glyph, type PageData, type Seg } from "./page";

/** Font box of an ordinary font, in em: what the text layer of other readers reports for most fonts. */
const ASCENT = 0.968;
const DESCENT = -0.251;

/** What this package uses of one page of a pdf.js document. */
export interface PdfJsPage {
  getViewport(options: { scale: number }): { transform: number[]; width: number; height: number };
  getTextContent(options: { disableNormalization: boolean }): Promise<{ items: readonly unknown[] }>;
  getOperatorList(): Promise<{ fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> }>;
  commonObjs: { get(id: string): unknown };
  cleanup?(): void;
}

/** What this package uses of a pdf.js document. */
export interface PdfJsDocument {
  numPages: number;
  getPage(n: number): Promise<PdfJsPage>;
}

/** What this package uses of the pdf.js module: `OPS` and `getDocument`. */
export interface PdfJsModule {
  OPS: Readonly<Record<string, number>>;
  getDocument(source: Record<string, unknown>): { promise: Promise<PdfJsDocument>; destroy(): Promise<void> };
}

/** Pages read at most: a tab that is longer than this is not one song's tab. */
export const MAX_PAGES = 60;

type Matrix = [number, number, number, number, number, number];

const mul = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const matrixOf = (v: unknown): Matrix | undefined => {
  if (!Array.isArray(v) && !ArrayBuffer.isView(v)) return undefined;
  const a = Array.from(v as ArrayLike<number>);
  return a.length >= 6 && a.slice(0, 6).every(isNum) ? [a[0] ?? 0, a[1] ?? 0, a[2] ?? 0, a[3] ?? 0, a[4] ?? 0, a[5] ?? 0] : undefined;
};

/** Path data, as pdf.js writes it: an opcode then its coordinates. */
const MOVE = 0;
const LINE = 1;
const CURVE = 2;
const QUAD = 3;
const CLOSE = 4;

interface Pt {
  x: number;
  y: number;
}

/** A subpath: its points, and whether it was closed. Curves keep only their end, flagged. */
interface Sub {
  pts: Pt[];
  /** For each point after the first: the segment that led to it was a curve, and where it started. */
  curveFrom: (Pt | undefined)[];
  closed: boolean;
}

/** Splits path data into subpaths of points, in page space (`m` is the matrix to page space). */
function subpaths(data: ArrayLike<number>, m: Matrix, budget: Budget): Sub[] {
  const out: Sub[] = [];
  let cur: Sub | undefined;
  const at = (x: number, y: number): Pt => ({ x: x * m[0] + y * m[2] + m[4], y: x * m[1] + y * m[3] + m[5] });
  let i = 0;
  while (i < data.length) {
    const op = data[i++];
    budget.addPoints(1);
    if (op === MOVE) {
      cur = { pts: [at(data[i] ?? 0, data[i + 1] ?? 0)], curveFrom: [], closed: false };
      out.push(cur);
      i += 2;
    } else if (op === LINE) {
      cur?.pts.push(at(data[i] ?? 0, data[i + 1] ?? 0));
      cur?.curveFrom.push(undefined);
      i += 2;
    } else if (op === CURVE) {
      const start = cur?.pts[cur.pts.length - 1];
      cur?.pts.push(at(data[i + 4] ?? 0, data[i + 5] ?? 0));
      cur?.curveFrom.push(start);
      i += 6;
    } else if (op === QUAD) {
      const start = cur?.pts[cur.pts.length - 1];
      cur?.pts.push(at(data[i + 2] ?? 0, data[i + 3] ?? 0));
      cur?.curveFrom.push(start);
      i += 4;
    } else if (op === CLOSE) {
      if (cur !== undefined) cur.closed = true;
    } else {
      break; // a path this version does not write: leave the rest
    }
  }
  return out;
}

/** Is this subpath an axis-aligned rectangle (closed, or four points and a way back)? */
function rectOf(s: Sub): { x0: number; y0: number; x1: number; y1: number } | undefined {
  let pts = s.pts;
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (first !== undefined && last !== undefined && pts.length === 5 && Math.abs(first.x - last.x) < 0.01 && Math.abs(first.y - last.y) < 0.01) pts = pts.slice(0, 4);
  if (pts.length !== 4 || s.curveFrom.some((c) => c !== undefined)) return undefined;
  const [a, b, c, d] = pts;
  if (a === undefined || b === undefined || c === undefined || d === undefined) return undefined;
  const flat = (p: Pt, q: Pt): boolean => Math.abs(p.x - q.x) < 0.01 || Math.abs(p.y - q.y) < 0.01;
  if (!(flat(a, b) && flat(b, c) && flat(c, d) && flat(d, a))) return undefined;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** What a painting operator does: fill, stroke, or both. */
function paintOf(ops: Readonly<Record<string, number>>, op: number): "f" | "s" | "fs" | undefined {
  const is = (...names: string[]): boolean => names.some((n) => ops[n] === op);
  if (is("fill", "eoFill")) return "f";
  if (is("stroke", "closeStroke")) return "s";
  if (is("fillStroke", "eoFillStroke", "closeFillStroke", "closeEOFillStroke")) return "fs";
  return undefined;
}

/** The graphics state the reader follows: the matrix, the line width and the text settings. */
interface State {
  ctm: Matrix;
  lineWidth: number;
  font: string;
  size: number;
  charSpace: number;
  wordSpace: number;
  hScale: number;
  leading: number;
  rise: number;
}

/** A glyph as the operator list holds it: its character and its advance in thousandths of an em. */
interface OpGlyph {
  unicode?: unknown;
  width?: unknown;
  isSpace?: unknown;
}

const isGlyph = (v: unknown): v is OpGlyph => typeof v === "object" && v !== null;

/** What the reader needs of a font: its real name, and the size of the unit its widths are in, in ems. */
interface FontFacts {
  name: string;
  unit: number;
}

const THOUSANDTH = 1 / 1000;

/** The facts of a font as pdf.js has loaded it. A font drawn by the file itself (Type 3) has a unit of its own; all others count in thousandths. */
function factsOf(font: unknown, id: string): FontFacts {
  const f = typeof font === "object" && font !== null ? (font as { name?: unknown; isType3Font?: unknown; fontMatrix?: unknown }) : {};
  const own = f.isType3Font === true ? matrixOf(f.fontMatrix)?.[0] : undefined;
  return { name: typeof f.name === "string" ? f.name : id, unit: own !== undefined && own > 0 ? own : THOUSANDTH };
}

/** What one pass over a page's operators found: the drawing, the characters, and the number of pictures. */
function readOps(ops: Readonly<Record<string, number>>, fn: ArrayLike<number>, args: ArrayLike<unknown>, view: Matrix, fonts: ReadonlyMap<string, FontFacts>, budget: Budget): { drawn: Drawn; images: number; chars: Glyph[] } {
  const drawn: Drawn = { hs: [], vs: [], beams: [], curves: [], diag: [] };
  const chars: Glyph[] = [];
  let images = 0;
  let span = 0;
  let lastBase = 0;
  let st: State = { ctm: view, lineWidth: 1, font: "", size: 0, charSpace: 0, wordSpace: 0, hScale: 1, leading: 0, rise: 0 };
  const stack: State[] = [];
  let tm: Matrix = [1, 0, 0, 1, 0, 0];
  let tlm: Matrix = [1, 0, 0, 1, 0, 0];
  const imageOps = new Set([ops.paintImageXObject, ops.paintInlineImageXObject, ops.paintImageMaskXObject, ops.paintImageXObjectRepeat].filter((v): v is number => v !== undefined));
  const num = (a: unknown, i = 0): number | undefined => (Array.isArray(a) && isNum(a[i]) ? a[i] : undefined);
  for (let k = 0; k < fn.length; k++) {
    budget.tick();
    const op = fn[k];
    const a = args[k];
    if (op === undefined) continue;
    if (op === ops.save) {
      stack.push({ ...st });
    } else if (op === ops.restore) {
      st = stack.pop() ?? st;
    } else if (op === ops.transform) {
      const m = matrixOf(a);
      if (m !== undefined) st.ctm = mul(m, st.ctm);
    } else if (op === ops.paintFormXObjectBegin) {
      stack.push({ ...st });
      const m = Array.isArray(a) ? matrixOf(a[0]) : undefined;
      if (m !== undefined) st.ctm = mul(m, st.ctm);
    } else if (op === ops.paintFormXObjectEnd) {
      st = stack.pop() ?? st;
    } else if (op === ops.setLineWidth) {
      st.lineWidth = num(a) ?? st.lineWidth;
    } else if (imageOps.has(op)) {
      images++;
    } else if (op === ops.constructPath && Array.isArray(a)) {
      const paint = typeof a[0] === "number" ? paintOf(ops, a[0]) : undefined;
      const data = Array.isArray(a[1]) ? (a[1][0] as ArrayLike<number> | null | undefined) : undefined;
      if (paint === undefined || data === undefined || data === null || typeof data !== "object") continue;
      const scale = Math.sqrt(Math.abs(st.ctm[0] * st.ctm[3] - st.ctm[1] * st.ctm[2]));
      collect(subpaths(data, st.ctm, budget), drawn, paint, paint === "f" ? 0 : st.lineWidth * scale);
    } else if (op === ops.beginText) {
      tm = [1, 0, 0, 1, 0, 0];
      tlm = tm;
    } else if (op === ops.setFont) {
      if (Array.isArray(a) && typeof a[0] === "string") st.font = a[0];
      st.size = num(a, 1) ?? st.size;
    } else if (op === ops.setCharSpacing) {
      st.charSpace = num(a) ?? 0;
    } else if (op === ops.setWordSpacing) {
      st.wordSpace = num(a) ?? 0;
    } else if (op === ops.setHScale) {
      st.hScale = (num(a) ?? 100) / 100;
    } else if (op === ops.setLeading) {
      st.leading = num(a) ?? 0;
    } else if (op === ops.setTextRise) {
      st.rise = num(a) ?? 0;
    } else if (op === ops.setTextMatrix) {
      const m = matrixOf(a) ?? (Array.isArray(a) ? matrixOf(a[0]) : undefined);
      if (m !== undefined) {
        tm = m;
        tlm = m;
      }
    } else if (op === ops.moveText) {
      tlm = mul([1, 0, 0, 1, num(a, 0) ?? 0, num(a, 1) ?? 0], tlm);
      tm = tlm;
    } else if (op === ops.setLeadingMoveText) {
      st.leading = -(num(a, 1) ?? 0);
      tlm = mul([1, 0, 0, 1, num(a, 0) ?? 0, num(a, 1) ?? 0], tlm);
      tm = tlm;
    } else if (op === ops.nextLine) {
      tlm = mul([1, 0, 0, 1, 0, -st.leading], tlm);
      tm = tlm;
    } else if (op === ops.showText && Array.isArray(a) && Array.isArray(a[0])) {
      const { name: font, unit } = fonts.get(st.font) ?? { name: st.font, unit: THOUSANDTH };
      const music = isMusicFont(font);
      for (const item of a[0] as unknown[]) {
        if (typeof item === "number") {
          // a gap in a text run, in thousandths of an em
          tm = mul([1, 0, 0, 1, (-item / 1000) * st.size * st.hScale, 0], tm);
          continue;
        }
        if (!isGlyph(item)) continue;
        const width = isNum(item.width) ? item.width : 0;
        const full = mul(tm, st.ctm);
        const px = st.rise * full[2] + full[4];
        const py = st.rise * full[3] + full[5];
        const size = st.size * Math.hypot(full[2], full[3]);
        const adv = (width * unit * st.size + st.charSpace + (item.isSpace === true ? st.wordSpace : 0)) * st.hScale;
        const reach = width * unit * st.size * st.hScale * Math.hypot(full[0], full[1]);
        const text = typeof item.unicode === "string" ? item.unicode : "";
        budget.addGlyphs(1);
        // Not `isSpace`: that is the code 32, which a font made for one page may give to any letter.
        if (text.trim() !== "") {
          // Characters that follow one another on one baseline, in one font and size, are one run (a word, a number).
          const prev = chars[chars.length - 1];
          const gap = prev === undefined ? 0 : px - prev.x1;
          const joins = prev !== undefined && prev.font === font && Math.abs(prev.size - size) < 0.15 && Math.abs(py - lastBase) < 0.5 && gap > -size * 0.3 && gap < size * 0.5;
          if (!joins) span++;
          lastBase = py;
          chars.push(makeGlyph(text, font, size, px, music ? py : py - ASCENT * size, px + reach, music ? py : py - DESCENT * size, span));
        }
        tm = mul([1, 0, 0, 1, adv, 0], tm);
      }
    }
  }
  return { drawn, images, chars };
}

/** Sorts what one painted path drew into lines, thin rectangles, beams and curves. */
function collect(subs: readonly Sub[], drawn: Drawn, paint: "f" | "s" | "fs", w: number): void {
  for (const s of subs) {
    const rect = rectOf(s);
    if (rect !== undefined) {
      const width = rect.x1 - rect.x0;
      const height = rect.y1 - rect.y0;
      if (width < 1.6 && height > 3) drawn.vs.push({ x: (rect.x0 + rect.x1) / 2, y0: rect.y0, y1: rect.y1, w: width });
      else if (height < 0.6 && width > 2) drawn.hs.push({ y: (rect.y0 + rect.y1) / 2, x0: rect.x0, x1: rect.x1, w: height });
      if (paint === "f" && width > 1.5 && height >= 0.6 && height < 3) {
        drawn.beams.push({ x0: rect.x0, x1: rect.x1, yl: (rect.y0 + rect.y1) / 2, yr: (rect.y0 + rect.y1) / 2 });
      }
      continue;
    }
    const segs: { a: Pt; b: Pt; curve: boolean }[] = [];
    s.pts.forEach((p, i) => {
      const prev = i === 0 ? undefined : (s.curveFrom[i - 1] ?? s.pts[i - 1]);
      if (prev !== undefined) segs.push({ a: prev, b: p, curve: s.curveFrom[i - 1] !== undefined });
    });
    const first = s.pts[0];
    const last = s.pts[s.pts.length - 1];
    if (s.closed && first !== undefined && last !== undefined && (Math.abs(first.x - last.x) > 0.01 || Math.abs(first.y - last.y) > 0.01)) segs.push({ a: last, b: first, curve: false });
    for (const { a, b, curve } of segs) {
      if (curve) {
        drawn.curves.push({ x0: a.x, y0: a.y, x1: b.x, y1: b.y });
        continue;
      }
      if (Math.abs(a.y - b.y) < 0.15 && Math.abs(a.x - b.x) > 2 && paint !== "f") {
        drawn.hs.push({ y: a.y, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), w });
      } else if (Math.abs(a.x - b.x) < 0.15 && Math.abs(a.y - b.y) > 1) {
        drawn.vs.push({ x: a.x, y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y), w });
      } else if (Math.abs(a.x - b.x) > 1 && Math.abs(a.y - b.y) > 0.4 && paint !== "f") {
        const [l, r] = a.x < b.x ? [a, b] : [b, a];
        drawn.diag.push({ x0: l.x, y0: l.y, x1: r.x, y1: r.y } satisfies Seg);
      }
    }
    if (paint === "f" && segs.length >= 3 && segs.every((g) => !g.curve)) {
      const pts = [...segs.map((g) => g.a), segs[segs.length - 1]?.b].filter((p): p is Pt => p !== undefined);
      const x0 = Math.min(...pts.map((p) => p.x));
      const x1 = Math.max(...pts.map((p) => p.x));
      const left = pts.filter((p) => p.x - x0 < 0.3);
      const right = pts.filter((p) => x1 - p.x < 0.3);
      const mean = (v: readonly Pt[]): number => v.reduce((t, p) => t + p.y, 0) / Math.max(v.length, 1);
      drawn.beams.push({ x0, x1, yl: mean(left), yr: mean(right) } satisfies Beam);
    }
  }
}

/** The page's text as pdf.js lines it up: its runs, a line break where it says a line ends. */
function textOf(items: readonly unknown[]): string {
  let text = "";
  for (const raw of items) {
    if (typeof raw !== "object" || raw === null || !("str" in raw)) continue;
    const item = raw as { str: unknown; hasEOL?: unknown };
    if (typeof item.str === "string") text += item.str;
    if (item.hasEOL === true) text += "\n";
  }
  return text;
}

/** The biggest picture pdf.js may decode, in pixels (width times height): a tab has none that matter. */
export const MAX_IMAGE_PIXELS = 4_194_304;

/** The most memory pdf.js may spend on one canvas, bytes (it draws none here; a picture is never decoded this large). */
export const MAX_CANVAS_BYTES = 16_777_216;

/** Reads the PDF's first `MAX_PAGES` pages into `PageData`; `budget` stops it when the file asks for too much. */
export async function readPages(
  pdfjs: PdfJsModule,
  bytes: Uint8Array,
  documentOptions: Record<string, unknown> = {},
  budget: Budget = new Budget(),
): Promise<{ pages: PageData[]; total: number }> {
  const loading = pdfjs.getDocument({
    // A copy: pdf.js takes the buffer it is given.
    data: bytes.slice(),
    // No code made from the file, no outside fetches: the page's policy allows neither.
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
    useWasm: false,
    enableXfa: false,
    // A picture bigger than this is dropped, never decoded (a tab has none that large; a bomb would fill the memory).
    maxImageSize: MAX_IMAGE_PIXELS,
    canvasMaxAreaInBytes: MAX_CANVAS_BYTES,
    fontExtraProperties: true,
    verbosity: 0,
    ...documentOptions,
  });
  try {
    const doc = await loading.promise;
    const pages: PageData[] = [];
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
      budget.checkTime();
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      const view = matrixOf(viewport.transform) ?? [1, 0, 0, -1, 0, viewport.height];
      const ol = await page.getOperatorList();
      // Counted before any of it is read: a page with more than a tab page can hold is not read at all.
      budget.addOps(ol.fnArray.length);
      const content = await page.getTextContent({ disableNormalization: true });
      budget.addGlyphs(content.items.length);
      // The text's length, added up before it is joined into one string.
      let letters = 0;
      for (const item of content.items) {
        budget.tick();
        const str = typeof item === "object" && item !== null && "str" in item ? (item as { str: unknown }).str : undefined;
        if (typeof str === "string") letters += str.length;
      }
      budget.addText(letters);
      // The real name of each font: only known once the operator list has loaded them.
      const fonts = new Map<string, FontFacts>();
      for (let k = 0; k < ol.fnArray.length; k++) {
        budget.tick();
        const a = ol.argsArray[k];
        if (ol.fnArray[k] !== pdfjs.OPS.setFont || !Array.isArray(a) || typeof a[0] !== "string" || fonts.has(a[0])) continue;
        try {
          const font = page.commonObjs.get(a[0]);
          fonts.set(a[0], factsOf(font, a[0]));
        } catch {
          // a font that did not load keeps its id
        }
      }
      const { chars, drawn, images } = readOps(pdfjs.OPS, ol.fnArray, ol.argsArray, view, fonts, budget);
      const text = textOf(content.items);
      pages.push({ number: n, width: viewport.width, height: viewport.height, chars, drawn, images, text });
      page.cleanup?.();
    }
    return { pages, total: doc.numPages };
  } finally {
    // On every path, a refusal and a file that did not open as well: pdf.js lets go of the file and stops its worker's work.
    try {
      await loading.destroy();
    } catch {
      // already gone
    }
  }
}
