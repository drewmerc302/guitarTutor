import type { SessionDeps } from "./deps";
import type { Session } from "./types";

/** Builds the app's one session on its dependencies. */
export function createSession(deps: SessionDeps): Session {
  void deps;
  throw new Error("the session is not built yet");
}
