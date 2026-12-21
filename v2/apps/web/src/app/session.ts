import type { Session } from "../session";
import { browserDeps } from "../session/browser";
import { createSession } from "../session/session";
import { navigate, screenHash } from "./router";

let session: Session | undefined;

/** The page's one session, made when a screen is first shown and kept for good. */
export function appSession(): Session {
  session ??= createSession(
    browserDeps({
      navigate: (screen) => navigate(screenHash(screen)),
      linkTo: (screen, code) => new URL(screenHash(screen, code), window.location.href).href,
    }),
  );
  return session;
}
