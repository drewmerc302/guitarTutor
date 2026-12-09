import type { VibratoDepth } from "@gt/contracts";

/**
 * Vibrato cycle rate in Hz at speed 1, by depth. The same numbers `frameAt`
 * uses for the neck (`VIBRATO_RATE_HZ` in `@gt/lens`, 02 section 5.2). The
 * layering in 02 section 3 does not let `audioplan` depend on `lens`, so the
 * values are duplicated here and a test asserts they are equal.
 * @public
 */
export const VIBRATO_RATE_HZ: Readonly<Record<VibratoDepth, number>> = Object.freeze({ slight: 5.5, wide: 6.5 });

/**
 * Peak vibrato deviation in semitones, by depth. The neck shows vibrato as
 * 0.2 (slight) or 0.35 (wide) string spacings and bends at exactly 0.5 string
 * spacing per semitone (02 section 5.2), so the same deflection is 0.4 and
 * 0.7 semitones: the audio wobbles as far as the marker does. A test checks
 * the ratio against the depth `frameAt` reports.
 * @public
 */
export const VIBRATO_DEPTH_SEMITONES: Readonly<Record<VibratoDepth, number>> = Object.freeze({
  slight: 0.4,
  wide: 0.7,
});

/**
 * Longest a dead note sounds, in playback seconds (03 section 9, AP-4). It is
 * a noise burst, not a musical duration, so speed does not stretch it past
 * this.
 * @public
 */
export const DEAD_MAX_SECONDS = 0.06;

/** A staccato note sounds this fraction of its written duration. */
export const STACCATO_FRACTION = 0.5;

/** How long a click sounds, in playback seconds (a click has no musical length). */
export const CLICK_SECONDS = 0.03;

/** How long a drum hit is scheduled for, in playback seconds (a hit has no musical length). */
export const DRUM_SECONDS = 0.1;

/** Playback seconds between the starts of successive notes of one comping strum at speed 1 (divided by speed like every musical time). */
export const COMPING_SPREAD_SECONDS = 0.012;

/** Longest a note of a `chuck` comping strike sounds, in playback seconds (a muted scratch has no musical length). */
export const CHUCK_MAX_SECONDS = 0.06;

/** Click velocity by audible level. */
export const CLICK_VELOCITY = Object.freeze({ accent: 1, normal: 0.75, soft: 0.45 });

/** Slowest and fastest playback speed (02 section 5.4). */
export const MIN_SPEED = 0.25;
export const MAX_SPEED = 1;

/** Ticks per quarter note of every tempo map (02 section 4.1). */
export const TEMPO_PPQ = 960;
