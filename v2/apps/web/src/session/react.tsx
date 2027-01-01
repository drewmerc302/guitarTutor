/** The session in React. A component re-renders only when what it reads changes. */

import { createContext, useContext, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import type {
  ExploreCommands,
  Facade,
  JamCommands,
  LicksCommands,
  RiffNow,
  TechniqueCommands,
  LibraryCommands,
  PlayCommands,
  PlayFrame,
  PracticeBeat,
  PracticeCommands,
  PracticeState,
  ScreenSession,
  ShellCommands,
  TunerCommands,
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

/** The commands of every screen; the same object for the life of the session. */
export interface AllCommands {
  readonly play: PlayCommands;
  readonly explore: ExploreCommands;
  readonly practice: PracticeCommands;
  readonly library: LibraryCommands;
  readonly shell: ShellCommands;
  readonly tuner: TunerCommands;
  readonly jam: JamCommands;
  readonly licks: LicksCommands;
  readonly technique: TechniqueCommands;
}

const SessionContext = createContext<ScreenSession | null>(null);

/** Gives the session to everything below it. */
export function SessionProvider({ session, children }: { readonly session: ScreenSession; readonly children?: ReactNode }): ReactNode {
  return <SessionContext value={session}>{children}</SessionContext>;
}

/** What is under it finds `part` in place of that much of the state of Practice: for a picture of a page, which is made inert. */
export function PracticePicture({ part, children }: { readonly part: Partial<PracticeState>; readonly children: ReactNode }): ReactNode {
  const session = useSession();
  const shown = useMemo((): ScreenSession => {
    const state = { ...session.practice.getState(), ...part };
    return { ...session, practice: { ...session.practice, getState: () => state, subscribe: () => () => undefined } };
  }, [session, part]);
  return <SessionContext value={shown}>{children}</SessionContext>;
}

function useSession(): ScreenSession {
  const session = useContext(SessionContext);
  if (session === null) throw new Error("The session hooks work only inside a SessionProvider.");
  return session;
}

/** A slice of a store, by the rules of `useRuntimeSelector`: the previous slice is returned while the new one equals it. */
function useSlice<S, T>(subscribe: (listener: () => void) => () => void, get: () => S, selector: (state: S) => T, isEqual: Equal<T>): T {
  const last = useRef<{ state: S; selector: (state: S) => T; value: T } | undefined>(undefined);
  const select = (): T => {
    const state = get();
    const prev = last.current;
    if (prev !== undefined && prev.state === state && prev.selector === selector) return prev.value;
    const next = selector(state);
    const value = prev !== undefined && isEqual(prev.value, next) ? prev.value : next;
    last.current = { state, selector, value };
    return value;
  };
  return useSyncExternalStore(subscribe, select, select);
}

const all = (state: unknown): unknown => state;

function facadeHook<State, Commands>(pick: (session: ScreenSession) => Facade<State, Commands>): FacadeHook<State, Commands> {
  function useFacade(selector?: (state: State) => unknown, isEqual: Equal<unknown> = Object.is): unknown {
    const facade = pick(useSession());
    const slice = useSlice(facade.subscribe, facade.getState, selector ?? all, isEqual);
    return selector === undefined ? { state: slice, commands: facade.commands } : slice;
  }
  return useFacade as FacadeHook<State, Commands>;
}

/** Play: transport, now playing, form grid, tracks, neck settings. */
export const usePlay = facadeHook((s) => s.play);
/** The view on the neck of Practice: lens, position, detail, voicings, designer. */
export const useExplore = facadeHook((s) => s.explore);
/** Practice: metronome, exercise, strumming, log. */
export const usePractice = facadeHook((s) => s.practice);
/** Library: rows, import. */
export const useLibrary = facadeHook((s) => s.library);
/** Shell: context bar, settings, messages, layout class. */
export const useShell = facadeHook((s) => s.shell);

/** The tuner. */
export const useTuner = facadeHook((s) => s.tuner);

/** The band to play over. */
export const useJam = facadeHook((s) => s.jam);

/** One lick, or a solo from them. */
export const useLicks = facadeHook((s) => s.licks);
/** Exercises for the hands. */
export const useTechnique = facadeHook((s) => s.technique);
/** Where a lick or an exercise is at this moment, and how far a string is bent; to be asked with every frame, they render nothing. */
export const useLicksNow = (): (() => RiffNow) => useSession().licks.now;
export const useTechniqueNow = (): (() => RiffNow) => useSession().technique.now;
export const useBent = (): (() => number | null) => useSession().technique.bent;

/** Where the band is at this moment, to be asked with every frame: it renders nothing. */
export const useJamNow = (): (() => { round: number; left: number; solo: number | null }) => useSession().jam.now;

/** A slice of the moving picture of Play: read it in the one component that draws it, never in a whole screen. */
export function usePlayFrame<T>(selector: (frame: PlayFrame | null) => T, isEqual: Equal<T> = Object.is): T {
  const { frame } = useSession().play;
  return useSlice(frame.subscribe, frame.get, selector, isEqual);
}

/** A slice of what moves with the clicks of Practice. */
export function usePracticeBeat<T>(selector: (beat: PracticeBeat) => T, isEqual: Equal<T> = Object.is): T {
  const { beat } = useSession().practice;
  return useSlice(beat.subscribe, beat.get, selector, isEqual);
}

/** A slice of the moving picture of the exercise in Practice: read it in the one component that draws it, never in a whole screen. */
export function usePracticeFrame<T>(selector: (frame: PlayFrame | null) => T, isEqual: Equal<T> = Object.is): T {
  const { frame } = useSession().practice;
  return useSlice(frame.subscribe, frame.get, selector, isEqual);
}

/** True for a moment at each calibration click. */
export function useCalibrationFlash(): boolean {
  const { flash } = useSession().shell;
  return useSyncExternalStore(flash.subscribe, flash.get, flash.get);
}

const commandsOf = new WeakMap<ScreenSession, AllCommands>();

/** Every command, for a component that only acts: it is never rendered again for a change of state. */
export function useCommands(): AllCommands {
  const session = useSession();
  let commands = commandsOf.get(session);
  if (commands === undefined) {
    const { play, explore, practice, library, shell, tuner, jam, licks, technique } = session;
    commands = { play: play.commands, explore: explore.commands, practice: practice.commands, library: library.commands, shell: shell.commands, tuner: tuner.commands, jam: jam.commands, licks: licks.commands, technique: technique.commands };
    commandsOf.set(session, commands);
  }
  return commands;
}
