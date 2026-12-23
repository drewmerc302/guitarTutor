/**
 * Page-side support for e2e/play.spec.ts, loaded through the Vite dev server
 * (`import("/test/play/support/mount.tsx")`): puts the Play screen on a fake
 * session built on top of the app's own, so that a piece really plays while the
 * state around it is whatever the test says (a file whose timing cannot be
 * trusted, a refusal, a warning count).
 */
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { appSession } from "../../../src/app/session";
import { PlayScreen } from "../../../src/screens/play";
import { refuse } from "../../../src/session/core";
import { SessionProvider, type LibraryState, type PlayState, type ShellState } from "../../../src/session";
import { Shell } from "../../../src/shell";
import { fakeSession, type FakeCall } from "../../session/fake";
import { takeOver } from "../../support/takeover";

let root: Root | null = null;
let host: HTMLElement | null = null;
let recorded: FakeCall[] = [];

export interface MountOptions {
  /** Play state to set by hand on top of what the app's session says. */
  play?: Partial<PlayState>;
  /** What `pinLens` answers when it refuses, for a screen that has to announce a refusal. */
  refusePin?: string;
  /** What the header is told the piece is called, and by whom. */
  names?: { title: string; artist: string | null };
  /** Puts the screen in the real shell, with this much of the shell's state set by hand (a notice, sound held back). */
  shell?: Partial<ShellState>;
  /** `unclear`: a file whose timing cannot be trusted, so that Step is the only way to play it. */
  timing?: "unclear";
  /** The Library as the screen with nothing open lists it, by hand. */
  library?: Partial<LibraryState>;
}

/** Shows the screen where the shell would: inside an `op` panel with the shell's padding. */
export async function mountPlay({ play = {}, refusePin, timing, shell, names, library }: MountOptions = {}): Promise<void> {
  takeOver();
  const app = appSession();
  const now = app.play.getState().transport;
  const unclear: Partial<PlayState> =
    timing === "unclear" && now !== null ? { transport: { ...now, clockMode: "step", enabled: { ...now.enabled, speed: false, "count-in": false, "clock-metric": false } } } : {};
  const was = app.play.getState().nowPlaying;
  const named: Partial<PlayState> = names === undefined || was === null ? {} : { nowPlaying: { ...was, ...names } };
  const results = refusePin === undefined ? {} : { play: { pinLens: () => refuse("no-lens", refusePin) } };
  const fake = await fakeSession({
    from: app,
    state: { play: { ...unclear, ...(refusePin === undefined ? {} : { message: refusePin }), ...named, ...play }, ...(shell === undefined ? {} : { shell }), ...(library === undefined ? {} : { library }) },
    results,
  });
  recorded = fake.calls;
  if (root === null || host === null || (shell === undefined) !== (host.className === "op")) {
    root?.unmount();
    host = document.createElement("div");
    // In the shell the shell is the page; alone, an `op` panel with the shell's padding.
    if (shell === undefined) {
      host.className = "op";
      host.style.padding = "24px";
    }
    document.body.style.margin = "0";
    document.body.replaceChildren(host);
    root = createRoot(host);
  }
  const screen = <PlayScreen />;
  flushSync(() =>
    root?.render(
      <SessionProvider session={fake.session}>
        {shell === undefined ? screen : <Shell>{screen}</Shell>}
      </SessionProvider>,
    ),
  );
}

/** The Play commands called through the fake session, by name. */
export const calls = (): string[] => recorded.filter((c) => c.screen === "play").map((c) => c.command);
