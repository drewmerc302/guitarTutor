/**
 * What the screens and the shell see of the session: the hooks and the types
 * of their state and commands. `types.ts` is the contract; start there. The
 * app frame builds the session itself, from `browser.ts`.
 */

export {
  PracticePicture,
  SessionProvider,
  useCalibrationFlash,
  useCommands,
  useExplore,
  useJam,
  useJamNow,
  useLicks,
  useLicksNow,
  useTechnique,
  useTechniqueNow,
  useBent,
  useLibrary,
  usePlay,
  usePlayFrame,
  usePractice,
  usePracticeBeat,
  usePracticeFrame,
  useShell,
  useTuner,
} from "./react";
export { BALANCE_STEP, balanceWords, setBalance, useBalance } from "./balance";
export { BAND_STEP } from "./band";
export { focusOf } from "./focus";
export { CLICK_SOUNDS, useClickSound, type ClickSound } from "./clickSound";
export { GUITAR_FINISHES, setGuitarFinish, useGuitarFinish, type GuitarFinish } from "./guitarFinish";
export { setInstallAsked, useInstallAsked } from "./installAsked";
export { noSoundSeen, noSoundTold, sawNoSound, silentSongs, useNoSoundTold, useSilentSongs } from "./noSound";
export { progressSeen, useProgressSeen } from "./progressSeen";
export { TOUR_STEPS, tour, useTour } from "./tour";
export { setVolume, useVolume, VOLUME_STEP } from "./volume";
export { playableCount, trackRows } from "./trackChoice";
export type { TrackRow } from "./trackChoice";
export type { AllCommands, FacadeHook, FacadeView } from "./react";
export type * from "./types";
export { MAX_BARS } from "./progression";
export { FASTEST_JAM, SLOWEST_JAM } from "./jam";
export { FASTEST_RIFF, SLOWEST_RIFF } from "./loop";
export type { ProgressionFit } from "./fits";
export { LIST_NAME_CHARS } from "./lists";
export { namesFromFolders, type FolderNames } from "./folderNames";
export { artistKey, fileKey, songKey } from "./songKey";
export { BAR_CHORDS, lessonBox, lessonChord, lessonShape, OPEN_CHORDS, type FirstChord } from "./basics";
export { firstSongs, WARM_UP } from "./firstSongs";
export { chordOfBar, partsByBar } from "./timing";
export { fingerless, LABEL_OPTIONS } from "./defaults";
export { noteMs, toastMs } from "./toast";
export { CHORD_LINES, DOT_LINES, LABEL_LINES, SCALE_LINES, WORDS, type DotLineId } from "./glossary";
