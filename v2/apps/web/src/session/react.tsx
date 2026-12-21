/** The session in React. A component re-renders only when what it reads changes. */

import type { ReactNode } from "react";
import type {
  ExploreCommands,
  ExploreFacade,
  Facade,
  LibraryCommands,
  LibraryFacade,
  PlayCommands,
  PlayFacade,
  PlayFrame,
  PracticeBeat,
  PracticeCommands,
  PracticeFacade,
  ScreenSession,
  ShellCommands,
  ShellFacade,
} from "./types";

/** What a facade hook returns without a selector. */
export interface FacadeView<State, Commands> {
  state: State;
  commands: Commands;
}

type Equal<T> = (a: T, b: T) => boolean;

/**
 * A hook for one facade. Without arguments it gives the whole state and the
 * commands; with a selector only that slice, and the component is rendered
 * again only when the slice changes (`isEqual`, `Object.is` by default).
 */
export interface FacadeHook<State, Commands> {
  (): FacadeView<State, Commands>;
  <T>(selector: (state: State) => T, isEqual?: Equal<T>): T;
}

type HookOf<F> = F extends Facade<infer State, infer Commands> ? FacadeHook<State, Commands> : never;

/** The commands of every screen; the same object for the life of the session. */
export interface AllCommands {
  readonly play: PlayCommands;
  readonly explore: ExploreCommands;
  readonly practice: PracticeCommands;
  readonly library: LibraryCommands;
  readonly shell: ShellCommands;
}

const missing = (): never => {
  throw new Error("the React bindings are not built yet");
};

/** Gives the session to everything below it. */
export function SessionProvider(props: { readonly session: ScreenSession; readonly children?: ReactNode }): ReactNode {
  return missing() ?? props.children;
}

/** Play: transport, now playing, form grid, tracks, neck settings. */
export const usePlay = missing as HookOf<PlayFacade>;
/** Explore: lens, overlay, position, detail, voicings, designer. */
export const useExplore = missing as HookOf<ExploreFacade>;
/** Practice: metronome, exercise, strumming, log. */
export const usePractice = missing as HookOf<PracticeFacade>;
/** Library: rows, import, progression builder. */
export const useLibrary = missing as HookOf<LibraryFacade>;
/** Shell: context bar, settings, messages, layout class. */
export const useShell = missing as HookOf<ShellFacade>;

/** A slice of the moving picture of Play: read it in the one component that draws it, never in a whole screen. */
export const usePlayFrame = missing as <T>(selector: (frame: PlayFrame | null) => T, isEqual?: Equal<T>) => T;
/** A slice of what moves with the clicks of Practice. */
export const usePracticeBeat = missing as <T>(selector: (beat: PracticeBeat) => T, isEqual?: Equal<T>) => T;
/** True for a moment at each calibration click. */
export const useCalibrationFlash = missing as () => boolean;
/** Every command, for a component that only acts: it is never rendered again for a change of state. */
export const useCommands = missing as () => AllCommands;
