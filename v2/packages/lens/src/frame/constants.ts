import type { VibratoDepth } from "@gt/contracts";

/**
 * Vibrato cycle rate in Hz by depth (02 section 5.2: "5.5 or 6.5 Hz", read
 * in order with "0.2 (slight) or 0.35 (wide)"). An engine constant, not a
 * `FrameOptions` field; FR-7's "configured rate".
 * @public
 */
export const VIBRATO_RATE_HZ: Readonly<Record<VibratoDepth, number>> = Object.freeze({ slight: 5.5, wide: 6.5 });

/** Nominal vibrato deflection in string spacings by depth (02 section 5.2). */
export const VIBRATO_DEPTH: Readonly<Record<VibratoDepth, number>> = Object.freeze({ slight: 0.2, wide: 0.35 });

/** A re-strike of the same string and fret after less than this gap hides the earlier marker this long before it (02 section 5.2). */
export const RETRIGGER_SECONDS = 0.05;

/** Strikes closer than this on one string (more than 8 a second) form a trill or tremolo (02 section 11). */
export const TRILL_INTERVAL_SECONDS = 1 / 8;

/** A trill or tremolo needs at least this many fast strikes in a row. */
export const TRILL_MIN_STRIKES = 3;

/** Deflection cap in string spacings while a sounding marker sits on the neighbouring string (FR-16). */
export const NEIGHBOUR_DEFLECTION_CAP = 0.5;

/** A bend suppresses the neighbouring string's marker when its target is at least this many semitones (03 section 6.2 step 7). */
export const SUPPRESS_MIN_BEND = 1;

/** Strings 1 to this one deflect toward the higher-numbered (lower-pitched) neighbour; the rest toward the lower-numbered one. */
export const LAST_STRING_BENDING_DOWN = 3;

/** Frets the follow camera shows (04 section 3: 9 to 15 on a stand). At 10 it moves far less often than at 8 on real solos. */
export const CAMERA_FRETS = 10;

/** Tempo assumed when a tempo map has no points. */
export const DEFAULT_BPM = 120;
