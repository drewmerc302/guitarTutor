import type { Session } from "../session";
import { browserDeps } from "../session/browser";
import { createSession } from "../session/session";
import { navigate, placeHash, screenHash, topicHash } from "./router";

let session: Session | undefined;

/** The page's one session, made when a screen is first shown and kept for good. */
export function appSession(): Session {
  session ??= createSession(
    browserDeps({
      // What was opened in Practice is on the page that is for it.
      navigate: (screen, page) => navigate(page !== undefined ? placeHash(page) : screen === "practice" && session !== undefined ? topicHash(session.practice.getState().topic) : screenHash(screen)),
      linkTo: (screen, code) => new URL(screenHash(screen, code), window.location.href).href,
    }),
  );
  return session;
}
