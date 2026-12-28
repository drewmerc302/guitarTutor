/**
 * Page-side support for e2e/explore.spec.ts, loaded through the Vite dev server
 * (`import("/test/explore/support/mount.tsx")`): draws the Explore screen on a
 * fake session, for the states that are hard to reach with the real one, and
 * keeps the commands the screen sent.
 */
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { appSession } from "../../../src/app/session";
import { PracticeScreen } from "../../../src/screens/practice";
import { SessionProvider, type ExploreCommands, type ExploreState } from "../../../src/session";
import { fakeSession, type FakeCall } from "../../session/fake";
import { takeOver } from "../../support/takeover";

let root: Root | null = null;
let sent: FakeCall[] = [];

/** A command of the real session to run first, with its arguments. */
export type Step = { [K in keyof ExploreCommands]: [K, ...Parameters<ExploreCommands[K]>] }[keyof ExploreCommands];

export interface MountOptions {
  /** Commands of the page's own session that bring it to the state to start from. */
  steps?: Step[];
  /** Fields of the Explore state to replace on top of that. */
  patch?: Partial<ExploreState>;
  /** Hands the root of the first lens to the second pattern alone, which the engine does not do but the neck has to draw. */
  rootsInSecond?: boolean;
  /** Width of the panel in pixels; the whole window when left out. */
  width?: number;
}

export async function mountExplore({ steps = [], patch = {}, rootsInSecond = false, width }: MountOptions = {}): Promise<void> {
  takeOver();
  const real = appSession();
  await real.ready;
  for (const [name, ...args] of steps) (real.explore.commands[name] as (...a: unknown[]) => unknown)(...args);
  if (rootsInSecond) {
    const now = real.explore.getState();
    const second = Object.fromEntries(now.markers.filter((m) => m.role === "root").map((m) => [m.key, "b" as const]));
    patch = { ...patch, membership: { ...now.membership, ...second } };
  }
  const fake = await fakeSession({ from: real, state: { explore: patch } });
  sent = fake.calls;

  const host = document.createElement("div");
  host.className = "op";
  host.style.padding = "24px";
  if (width !== undefined) host.style.width = `${width}px`;
  document.body.style.margin = "0";
  document.body.replaceChildren(host);
  root?.unmount();
  root = createRoot(host);
  flushSync(() =>
    root?.render(
      <SessionProvider session={fake.session}>
        <PracticeScreen />
      </SessionProvider>,
    ),
  );
  await document.fonts.ready;
}

/** The commands of Explore the screen has sent so far. */
export const commandsSent = (): { command: string; args: readonly unknown[] }[] =>
  sent.filter((c) => c.screen === "explore").map(({ command, args }) => ({ command, args }));
