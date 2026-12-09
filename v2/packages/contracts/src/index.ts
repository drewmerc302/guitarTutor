/**
 * Contracts for the Guitar Tutor v2 engine: every type the engine packages
 * build against. Types only; this package emits no runtime code.
 *
 * Conventions (02 section 4.1): string 1 is the highest-pitched string;
 * frets are 0 to 24 relative to the capo; time is integer ticks at 960 per
 * quarter note; pitch offsets are fractional semitones; no `Date` objects
 * (times are numbers, local calendar days are ISO `YYYY-MM-DD` strings);
 * musical impossibilities return a typed `Result` failure instead of
 * throwing.
 *
 * @packageDocumentation
 */

export type * from "./result";
export type * from "./theory";
export type * from "./fretboard";
export type * from "./score";
export type * from "./import";
export type * from "./timeline";
export type * from "./transport";
export type * from "./lens";
export type * from "./frame";
export type * from "./generators";
export type * from "./practice";
export type * from "./audio";
export type * from "./viewmodels";
export type * from "./persistence";
export type * from "./cli";
