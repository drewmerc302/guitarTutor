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
import { SessionProvider, type PlayState } from "../../../src/session";
import { fakeSession, type FakeCall } from "../../session/fake";

let root: Root | null = null;
let host: HTMLElement | null = null;
let recorded: FakeCall[] = [];

export interface MountOptions {
  /** Play state to set by hand on top of what the app's session says. */
  play?: Partial<PlayState>;
  /** What `pinLens` answers when it refuses, for a screen that has to announce a refusal. */
  refusePin?: string;
  /** `unclear`: a file whose timing cannot be trusted, so that Step is the only way to play it. */
  timing?: "unclear";
}

/** Shows the screen where the shell would: inside an `op` panel with the shell's padding. */
export async function mountPlay({ play = {}, refusePin, timing }: MountOptions = {}): Promise<void> {
  const app = appSession();
  const now = app.play.getState().transport;
  const unclear: Partial<PlayState> =
    timing === "unclear" && now !== null ? { transport: { ...now, clockMode: "step", enabled: { ...now.enabled, speed: false, "count-in": false, "clock-metric": false } } } : {};
  const results = refusePin === undefined ? {} : { play: { pinLens: () => refuse("no-lens", refusePin) } };
  const fake = await fakeSession({ from: app, state: { play: { ...unclear, ...(refusePin === undefined ? {} : { message: refusePin }), ...play } }, results });
  recorded = fake.calls;
  if (root === null || host === null) {
    host = document.createElement("div");
    host.className = "op";
    host.style.padding = "24px";
    document.body.style.margin = "0";
    document.body.replaceChildren(host);
    root = createRoot(host);
  }
  flushSync(() =>
    root?.render(
      <SessionProvider session={fake.session}>
        <PlayScreen />
      </SessionProvider>,
    ),
  );
}

/** The Play commands called through the fake session, by name. */
export const calls = (): string[] => recorded.filter((c) => c.screen === "play").map((c) => c.command);
