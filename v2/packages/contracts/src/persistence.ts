/**
 * Persistence: URL state, profile document, library schema and migrations
 * (02 section 9, 03 section 11).
 */

import type { CameraPolicy, Lookahead } from "./frame";
import type {
  AccentRule,
  ExerciseDirection,
  ExercisePattern,
  ExerciseRhythm,
  PickingStyle,
} from "./generators";
import type { ColorBy, LabelMode, Lens } from "./lens";
import type { IsoDate, ItemStatsMap, PracticeLog } from "./practice";
import type { ScoreFormat } from "./score";
import type { Key, MidiNote } from "./theory";
import type { CountInBars } from "./transport";
import type { BendDepiction, Handedness, Orientation } from "./viewmodels";

// ---------------------------------------------------------------------------
// URL state
// ---------------------------------------------------------------------------

/**
 * Version prefix of the URL codec; encoded text starts with `v1.`.
 * @public
 */
export type UrlCodecVersion = "v1";

/**
 * Exercise settings carried in shareable state (the lens and instrument are
 * carried separately).
 * @public
 */
export interface ExerciseSettings {
  pattern: ExercisePattern;
  rhythm: ExerciseRhythm;
  direction: ExerciseDirection;
  accent: AccentRule;
  picking: PickingStyle;
  legato: boolean;
  /** See `ExerciseInput.slides`; absent is off. */
  slides?: boolean;
  /** See `ExerciseInput.rootToRoot`; absent is off. Links do not carry it. */
  rootToRoot?: boolean;
}

/**
 * Shareable Explore and Practice state, round-tripped through the URL codec.
 * Imported songs are not shareable by URL.
 * @public
 */
export interface AppState {
  screen: "explore" | "practice";
  key: Key;
  /** MIDI numbers from string 1 to string N. */
  tuning: MidiNote[];
  capo: number;
  /** Includes the position filter. */
  lens: Lens;
  exercise?: ExerciseSettings;
  /** Strum pattern text. */
  strumPattern?: string;
  /** Quarter notes per minute. */
  bpm?: number;
}

/**
 * Failure codes of `encodeState`: `too-long` when the text would exceed
 * about 2,000 characters (the caller offers file export instead);
 * `not-representable` when the state holds a value the v1 codec cannot carry
 * so that it would decode back unchanged (out-of-range or non-integer number,
 * unknown enum member, over-long or non-ASCII text, an index wider than the
 * codec's field width).
 * @public
 */
export type EncodeStateFailure = "too-long" | "not-representable";

/**
 * Warning codes of `decodeState`. Decoding never throws; on any problem it
 * returns the defaults (or the defaults for the bad fields) with warnings.
 * @public
 */
export type DecodeWarningCode = "unknown-version" | "malformed" | "too-long" | "invalid-field";

/**
 * One decode warning.
 * @public
 */
export interface DecodeWarning {
  code: DecodeWarningCode;
  /** Field name, for `invalid-field`. */
  field?: string;
}

/**
 * Result of `decodeState`.
 * @public
 */
export interface DecodeResult {
  state: AppState;
  warnings: DecodeWarning[];
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

/**
 * The current profile schema version.
 * @public
 */
export type ProfileSchemaVersion = 1;

/**
 * Which keys work hands-free in Play: all of them, or only Space and the Page keys that pedals send. Without the
 * letters and arrows, dictated words do nothing and the arrows scroll.
 * @public
 */
export type ShortcutKeys = "all" | "pedal";

/**
 * Light or dark colours; `system` follows the device.
 * @public
 */
export type ThemeChoice = "system" | "light" | "dark";

/**
 * User settings.
 * @public
 */
export interface Settings {
  lookahead: Lookahead;
  camera: CameraPolicy;
  depiction: BendDepiction;
  /** What the notes of scales, arpeggios and intervals say. */
  labels: LabelMode;
  /** What the notes of chords, triads and songs say. Not in profiles saved before it existed; without it, `finger`. */
  chordLabels?: LabelMode;
  colorBy: ColorBy;
  orientation: Orientation;
  handedness: Handedness;
  /** Visual clock offset against audio for Bluetooth outputs, -300 to 300. */
  latencyMs: number;
  countIn: CountInBars;
  /** The user's own tuning; Play may adopt a track's instead. */
  tuning: MidiNote[];
  capo: number;
  /** Not in profiles saved before it existed; without it, `all`. */
  shortcutKeys?: ShortcutKeys;
  /** Not in profiles saved before it existed; without it, `system`. */
  theme?: ThemeChoice;
}

/**
 * A lens the user saved.
 * @public
 */
export interface SavedLens {
  id: string;
  name: string;
  lens: Lens;
  /** The open strings and capo it was saved in. Newer than some saved profiles: may be missing. */
  tuning?: readonly number[];
  capo?: number;
}

/**
 * Profile document, schema version 1.
 * @public
 */
export interface ProfileV1 {
  schemaVersion: 1;
  settings: Settings;
  practice: PracticeLog;
  items: ItemStatsMap;
  savedLenses: SavedLens[];
}

/**
 * The current profile document.
 * @public
 */
export type Profile = ProfileV1;

/**
 * Every profile schema version that has existed; `migrate` accepts any of
 * them and returns the current one. Grows by one member per version.
 * @public
 */
export type AnyProfile = ProfileV1;

/**
 * Failure codes of `migrate`.
 * @public
 */
export type MigrateFailure = "unknown-version" | "wrong-shape";

/**
 * Failure codes of `importProfile`; the current profile is left untouched.
 * @public
 */
export type ImportProfileFailure = "too-large" | "invalid-json" | "wrong-shape" | "unknown-version";

// ---------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------

/**
 * One imported file in the local library (IndexedDB). File bytes and the
 * compiled score are stored under `id` in their own stores.
 * @beta
 */
export interface LibraryEntry {
  id: string;
  title: string;
  artist?: string;
  format: ScoreFormat;
  /** File size in bytes. */
  size: number;
  addedOn: IsoDate;
  /** Track chosen for play. */
  trackId: string | null;
}
