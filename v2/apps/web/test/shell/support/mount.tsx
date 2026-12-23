/**
 * Page-side support for e2e/shell.spec.ts, loaded through the Vite dev server
 * (`import("/test/shell/support/mount.tsx")`): the shell round a stand-in
 * screen on the fake session, for the states that are hard to reach in the
 * real app (a notice, a song's own tuning, a very long name, a crash).
 */
import { useSyncExternalStore, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { SessionProvider, type LayoutClass, type Screen, type ShellState } from "../../../src/session";
import { Shell } from "../../../src/shell";
import { fakeSession, type FakeCall, type FakeSession } from "../../session/fake";
import { takeOver } from "../../support/takeover";

export interface MountOptions {
  screen?: Screen;
  layout?: LayoutClass;
  shell?: Partial<ShellState>;
  instrument?: Partial<ShellState["instrument"]>;
  /** Whether the stand-in screen brings an `h1` of its own; it does when left out. */
  heading?: boolean;
  /** Whether the stand-in screen has a button called Play, as Play's transport has. */
  playButton?: boolean;
  /** The screen of the address, which the app frame hands to the shell; it may be ahead of the session. */
  route?: Screen;
}

let root: Root | null = null;
let fake: FakeSession | null = null;
let crashing = false;
let heading = true;
let playButton = false;
let route: Screen | undefined;
const listeners = new Set<() => void>();

/** A stand-in screen that fails on request. */
function Stand(): ReactNode {
  const crash = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => crashing,
  );
  if (crash) throw new Error("the stand-in screen failed");
  return (
    <>
      {heading ? <h1>A screen</h1> : null}
      <p>What the screen shows goes here.</p>
      {playButton ? <button type="button">Play</button> : null}
    </>
  );
}

export async function mountShell(options: MountOptions = {}): Promise<void> {
  takeOver();
  const { screen = "play", layout = "stand", shell = {}, instrument = {} } = options;
  crashing = false;
  heading = options.heading ?? true;
  playButton = options.playButton ?? false;
  route = options.route;
  fake = await fakeSession();
  const base = fake.session.shell.getState();
  fake.set("shell", { screen, layout, ...shell, instrument: { ...base.instrument, ...instrument } });
  document.body.replaceChildren();
  const host = document.createElement("div");
  document.body.append(host);
  root?.unmount();
  root = createRoot(host);
  flushSync(() =>
    root?.render(
      fake === null ? null : (
        <SessionProvider session={fake.session}>
          <Shell {...(route === undefined ? {} : { route })}>
            <Stand />
          </Shell>
        </SessionProvider>
      ),
    ),
  );
  await document.fonts.ready;
}

/** Changes the shell state of the fake, and tells the readers. */
export function patchShell(patch: Partial<ShellState>): void {
  fake?.set("shell", patch);
}

/** Makes the stand-in screen fail (or not) the next time it is drawn. */
export function crashScreen(on: boolean): void {
  crashing = on;
  for (const l of [...listeners]) l();
}

export const calls = (): FakeCall[] => fake?.calls ?? [];
