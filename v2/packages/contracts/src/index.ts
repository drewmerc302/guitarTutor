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
 * Bar-number conventions (three, each documented on its field):
 *
 * | Convention | Base | Where | Count-in |
 * | --- | --- | --- | --- |
 * | Engine index | 0-based unrolled bar | `BarSpan.index`, `EventGroup.bar`, `EventSource.bar`, `FretboardFrame.bar.index`, `TransportPosition.bar`, `SeekTarget.bar` | -countIn to -1 |
 * | Display | 1-based unrolled bar (engine index + 1) | `TransportVM.bar` and `loop`, `NowPlayingVM`, CLI `--from-bar` / `--to-bar` | not shown |
 * | Metronome | 1-based bar | `Click.bar` | 0 and below |
 *
 * Source bars (`BarSpan.sourceBar`, `ImportIssue.where.bar`) are 0-based
 * master-bar indices before unrolling.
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
