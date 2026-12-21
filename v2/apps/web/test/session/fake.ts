/**
 * A session for screen tests: chosen state in, commands out. Nothing sounds
 * and no command does anything but be written down. It uses nothing of Node, so
 * a browser test can load it from the dev server and render a screen with it.
 */

import type { ScreenSession } from "../../src/session";

export type ScreenName = keyof ScreenSession;
type StateOf<S extends ScreenName> = ReturnType<ScreenSession[S]["getState"]>;
type CommandsOf<S extends ScreenName> = ScreenSession[S]["commands"];

export interface FakeOptions {
  /** State to show, field by field, on top of that of `from`. */
  state?: { [S in ScreenName]?: Partial<StateOf<S>> };
  /** What commands answer; by default all goes well. */
  results?: { [S in ScreenName]?: Partial<CommandsOf<S>> };
  /** The session whose state is the starting point, for example one with a song open; a new and empty one when left out. */
  from?: ScreenSession;
}

export interface FakeCall {
  screen: ScreenName;
  command: string;
  args: readonly unknown[];
}

export interface FakeSession {
  /** Give this to `SessionProvider`. */
  session: ScreenSession;
  /** Every command so far, in order. */
  calls: FakeCall[];
  /** Changes state fields and tells the readers. */
  set<S extends ScreenName>(screen: S, patch: Partial<StateOf<S>>): void;
}

export function fakeSession(options: FakeOptions = {}): Promise<FakeSession> {
  return Promise.reject(new Error(`the fake session is not built yet (${Object.keys(options).join()})`));
}
