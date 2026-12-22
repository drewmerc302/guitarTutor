/**
 * What one PDF may cost. A tab is a few pages of text and lines; a file that asks for more than these limits is
 * refused with a plain reason, early (while it is being read, not after), so a hostile or broken file cannot hold the
 * reader for long or fill its memory. The clock is handed in (this package reads none of its own).
 */

import type { PdfTabFailureKind } from "./convert";

/** The most bars one PDF may hold: a file with more is not one song's tab. */
export const MAX_BARS = 2000;

/** The highest fret a note may have: more is not a fret number (a guitar has 24 at most, some have 30). */
export const MAX_FRET = 30;

/** The limits, each a count over the whole file unless it says otherwise. */
export interface PdfTabLimits {
  /** Operators of one page's drawing. */
  opsPerPage: number;
  /** Operators over all pages. */
  ops: number;
  /** Characters (text items on a page, glyphs shown) over all pages. */
  glyphs: number;
  /** Characters of text over all text items of a page (their lengths added up). */
  textChars: number;
  /** Points of drawn paths over all pages. */
  points: number;
  /** Tab staves over all pages. */
  systems: number;
  /** Bars over all pages. */
  bars: number;
}

export const DEFAULT_LIMITS: Readonly<PdfTabLimits> = {
  opsPerPage: 400_000,
  ops: 1_500_000,
  glyphs: 300_000,
  textChars: 3_000_000,
  points: 3_000_000,
  systems: 1200,
  bars: MAX_BARS,
};

/** How long a read may take when the caller hands in a clock, ms. */
export const DEFAULT_TIME_LIMIT_MS = 25_000;

/** A read that stops for a reason: caught at the edge of the package and turned into a refusal. */
export class Refusal extends Error {
  constructor(readonly kind: PdfTabFailureKind) {
    super(kind);
  }
}

/** Counts what a read has used, and stops it (by throwing a `Refusal`) when a limit is passed. */
export class Budget {
  readonly limits: Readonly<PdfTabLimits>;
  private readonly now: (() => number) | undefined;
  private readonly started: number;
  private readonly timeLimit: number;
  private used = { ops: 0, glyphs: 0, points: 0, systems: 0, bars: 0 };
  private steps = 0;

  constructor(limits: Partial<PdfTabLimits> = {}, now?: () => number, timeLimitMs: number = DEFAULT_TIME_LIMIT_MS) {
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    this.now = now;
    this.timeLimit = timeLimitMs;
    this.started = now?.() ?? 0;
  }

  /** Stops the read when its time is up (never, when no clock was handed in). */
  checkTime(): void {
    if (this.now !== undefined && this.now() - this.started > this.timeLimit) throw new Refusal("timeout");
  }

  /** One step of a loop: the clock is read every so many steps, not every one. */
  tick(): void {
    if (++this.steps % 64 === 0) this.checkTime();
  }

  /** A page about to be read has this many operators. */
  addOps(n: number): void {
    this.checkTime();
    if (n > this.limits.opsPerPage) throw new Refusal("heavy");
    this.used.ops += n;
    if (this.used.ops > this.limits.ops) throw new Refusal("heavy");
  }

  addGlyphs(n: number): void {
    this.used.glyphs += n;
    if (this.used.glyphs > this.limits.glyphs) throw new Refusal("heavy");
  }

  addText(n: number): void {
    if (n > this.limits.textChars) throw new Refusal("heavy");
  }

  addPoints(n: number): void {
    this.used.points += n;
    if (this.used.points > this.limits.points) throw new Refusal("heavy");
  }

  addSystems(n: number): void {
    this.used.systems += n;
    if (this.used.systems > this.limits.systems) throw new Refusal("heavy");
  }

  addBars(n: number): void {
    this.used.bars += n;
    if (this.used.bars > this.limits.bars) throw new Refusal("too-big");
  }
}
