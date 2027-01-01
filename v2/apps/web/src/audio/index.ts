/**
 * The web audio sink (02 section 7, WP-41): renders `@gt/audioplan` plans
 * into a BaseAudioContext. What the transport runtime (WP-42) uses:
 *
 * - `createSink(ctx, buffers, opts)`: `schedule(events, origin, { strumOf })`,
 *   `stopAll`, `cancelAfter`, `setGain`, `setBuffers`, `setClicks`.
 * - `synthSampleSet(ctx)` to start playing at once, `loadSampleSet(ctx)` for
 *   the sample files: recorded electric guitar (or `{ guitar: "nylon" }`),
 *   bass and drum kit, synthesized clicks (falls back to the synthesized set
 *   on failure).
 * - `unlockAudio(ctx)` for the first-gesture resume and the iOS audio session.
 * - `visualAudioTime`, `deviceOutputLatency`, `clampLatencyOffsetMs`,
 *   `calibrateTaps`, `userOffsetFromCalibration` for the latency offset.
 */

export {
  ATTACK_SECONDS,
  CUT_SECONDS,
  DEAD_MAX_SECONDS,
  MAX_LATE_SECONDS,
  MAX_NOTE_SECONDS,
  PALM_CUTOFF_HZ,
  PALM_DECAY_SECONDS,
  RELEASE_SECONDS,
  STROKE,
  STRUM_SPREAD_SECONDS,
  createSink,
} from "./sink";
export type { Balance, Mix, ScheduleOptions, Sink, SinkOptions } from "./sink";
export { DEFAULT_GUITAR_SOUND, DRUM_KIT_PIECE, KIT_PIECES, drumGain, loadSampleSet, nearestSampleMidi, synthClicks, synthSampleSet } from "./samples";
export type { GuitarSound, KitPiece, LoadOptions, PitchedSample, SampleEntry, SampleKind, SampleLayer, SampleManifest, SampleSet } from "./samples";
export {
  DEFAULT_SEED,
  PLUCK_SAMPLE_MIDIS,
  SAMPLE_RATE,
  midiToHz,
  pluckSeconds,
  synthClick,
  synthClickSound,
  synthDeadNoise,
  synthDrum,
  synthPluck,
} from "./synth";
export type { ClickSound, PluckOptions } from "./synth";
export { openMicrophone } from "./microphone";
export type { Microphone, NoMicrophone } from "./microphone";
export { PITCH_SAMPLES, pitchOf } from "./pitch";
export { setPlaybackAudioSession, unlockAudio } from "./unlock";
export type { AudioUnlock, UnlockOptions } from "./unlock";
export {
  LATENCY_OFFSET_MAX_MS,
  LATENCY_OFFSET_MIN_MS,
  calibrateTaps,
  clampLatencyOffsetMs,
  deviceOutputLatency,
  userOffsetFromCalibration,
  visualAudioTime,
} from "./latency";
export type { TapCalibration } from "./latency";
export { createBand } from "./band";
export type { Band, BandNote, BandPart, BandParts } from "./band";
export { loadKeys } from "./keysSamples";
export type { KeysSample } from "./keysSamples";
