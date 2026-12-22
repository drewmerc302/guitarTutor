/**
 * What the readers see of a page: the characters with their fonts and places, the straight lines, thin rectangles and
 * filled shapes that were drawn, and how many pictures there are. All in points with y growing downward from the top of
 * the page. `readPages` builds it with pdf.js; the readers know nothing of pdf.js.
 */

/** One character of the page's text. For a music font the box is the baseline (y0 = y1); for others it is the font box. */
export interface Glyph {
  c: string;
  font: string;
  /** Font size, rounded to a tenth of a point. */
  size: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Characters of one run of text share a span. */
  span: number;
  readonly cx: number;
  readonly cy: number;
}

/** A horizontal line at `y` from `x0` to `x1`, drawn `w` wide. */
export interface HLine {
  y: number;
  x0: number;
  x1: number;
  w: number;
}

/** A vertical line at `x` from `y0` to `y1`, drawn `w` wide. */
export interface VLine {
  x: number;
  y0: number;
  y1: number;
  w: number;
}

/** A filled shape reduced to a beam: from `x0` to `x1`, at height `yl` on the left and `yr` on the right. */
export interface Beam {
  x0: number;
  x1: number;
  yl: number;
  yr: number;
}

/** A line, as its two ends, left end first. */
export interface Seg {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Drawn {
  hs: HLine[];
  vs: VLine[];
  beams: Beam[];
  /** Curves, as the ends of each, start first. */
  curves: Seg[];
  /** Short slanted lines (slides, and so on). */
  diag: Seg[];
}

export interface PageData {
  /** 1-based. */
  number: number;
  width: number;
  height: number;
  chars: Glyph[];
  drawn: Drawn;
  /** Pictures painted on the page. */
  images: number;
  /** The page's text as pdf.js lines it up. */
  text: string;
}

/** A glyph from its parts; `cx` and `cy` are the middle of the box. */
export function makeGlyph(c: string, font: string, size: number, x0: number, y0: number, x1: number, y1: number, span: number): Glyph {
  return {
    c,
    font,
    size: Math.round(size * 10) / 10,
    x0,
    y0,
    x1,
    y1,
    span,
    get cx() {
      return (this.x0 + this.x1) / 2;
    },
    get cy() {
      return (this.y0 + this.y1) / 2;
    },
  };
}

/** A music font (SMuFL): its glyphs sit on the baseline, and the font box says nothing about where the glyph is. */
export const isMusicFont = (font: string): boolean => font.includes("Bravura");
