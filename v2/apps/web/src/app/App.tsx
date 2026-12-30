import { lazy, Suspense, useEffect, useLayoutEffect, type ReactNode } from "react";
import { LibraryScreen } from "../screens/library";
import { PlayScreen } from "../screens/play";
import { PracticeScreen } from "../screens/practice";
import { StartScreen } from "../screens/start";
import { SessionProvider, type Screen, type Shelf, type Topic } from "../session";
import { connectPage } from "../session/browser";
import { NotFound, Shell } from "../shell";
import { navigate, screenHash, topicHash, useRoute } from "./router";
import { appSession } from "./session";

/** The pages for developers are loaded only in development: a production build has neither. */
const Harness = import.meta.env.DEV ? lazy(() => import("../harness").then((m) => ({ default: m.Harness }))) : null;
const ReferenceGallery = import.meta.env.DEV ? lazy(() => import("../reference").then((m) => ({ default: m.ReferenceGallery }))) : null;

/** The three screens in the shell, on the page's session. */
function ScreenView({ screen, link, topic, own, shelf }: { readonly screen: Screen; readonly link: string | undefined; readonly topic: Topic | undefined; readonly own: boolean; readonly shelf: Shelf }) {
  const session = appSession();

  useEffect(() => {
    const disconnect = connectPage(session);
    return () => {
      // On to the harness or the reference gallery: the player falls silent and its keys let go.
      session.play.commands.pause();
      session.practice.commands.stop();
      disconnect();
    };
  }, [session]);

  // Before the first paint, so that the shell never shows the wrong place.
  useLayoutEffect(() => {
    session.enterScreen(screen);
    if (screen !== "practice") return undefined;
    const { practice, explore, shell } = session;
    if (link !== undefined) {
      practice.commands.openLink(link);
      // The link has done its work. Left in the address, going back would undo what was changed since.
      navigate(topicHash(practice.getState().topic), "replace");
      return undefined;
    }
    if (topic === undefined) {
      // The page all of them start from has nothing to stop a sound with, and what came back is not on it.
      practice.commands.stop();
      explore.commands.stopLens();
      shell.commands.dismissRestored();
      return undefined;
    }
    if (own) {
      practice.commands.openOwnProgression();
      // As for a link: left in the address, it would bring back what the player has since put away.
      navigate(topicHash(topic), "replace");
      return undefined;
    }
    practice.commands.openTopic(topic);
    // A press on the page may bring up what is on another one (a chord that fits the scale): the address goes along, once
    // all of the change is made. The songs are a list to choose from while none is open.
    let on = true;
    const follow = (): void => {
      const now = practice.getState().topic;
      if (on && now !== topic && topic !== "songs") navigate(topicHash(now));
    };
    const off = practice.subscribe(() => queueMicrotask(follow));
    return () => {
      on = false;
      off();
    };
  }, [session, screen, link, topic, own]);

  // The player, and the page of a song sheet, with nothing open: the songs are where one is chosen. Not before the last visit's is back.
  const needsSong = screen === "play" || (screen === "practice" && topic === "songs");
  useEffect(() => {
    if (!needsSong) return undefined;
    let on = true;
    let off = (): void => undefined;
    void session.ready.then(() => {
      if (!on) return;
      const none = (): boolean => (screen === "play" ? session.play.getState().status === "empty" : session.practice.getState().strumming.progression.song === null);
      const look = (): void => {
        if (on && none()) navigate(screenHash("library"), "replace");
      };
      look();
      off = (screen === "play" ? session.play : session.practice).subscribe(() => queueMicrotask(look));
    });
    return () => {
      on = false;
      off();
    };
  }, [session, screen, needsSong]);

  return (
    <SessionProvider session={session}>
      <Shell route={screen} place={screen === "practice" && link === undefined ? `practice/${topic ?? ""}` : screen === "library" && shelf === "saved" ? "saved" : screen}>
        {screen === "practice" ? <PracticeScreen {...(link === undefined ? { at: topic ?? null } : {})} /> : screen === "play" ? <PlayScreen /> : <LibraryScreen key={shelf} shelf={shelf} />}
      </Shell>
    </SessionProvider>
  );
}

/**
 * The start page (UX-05a). A bare address shows it only while nothing has been saved on the device; after that the
 * screen the last visit ended on opens, as it was left (UX-07b). The page stays at its own address.
 */
function StartView({ bare }: { readonly bare: boolean }) {
  const session = appSession();
  const reopen = bare && session.left !== null;

  useEffect(() => {
    const disconnect = connectPage(session);
    return () => {
      session.play.commands.pause();
      session.practice.commands.stop();
      disconnect();
    };
  }, [session]);

  useEffect(() => {
    if (!reopen) return undefined;
    let live = true;
    void session.restore().then((screen) => {
      // Replaced, so that going back does not come to the bare address again.
      if (live) navigate(screen === "practice" ? topicHash(session.practice.getState().topic) : screenHash(screen), "replace");
    });
    return () => {
      live = false;
    };
  }, [session, reopen]);

  if (reopen) return null;
  return (
    <SessionProvider session={session}>
      <Shell route="start">
        <StartScreen />
      </Shell>
    </SessionProvider>
  );
}

/** The unstyled pages for developers. */
function Workbench({ children }: { readonly children: ReactNode }) {
  return (
    <>
      <header>
        <h1>Guitar Tutor harness</h1>
        <nav aria-label="Main">
          <a href="#/harness">Import harness</a> <a href="#/reference">Reference renderers</a>
        </nav>
      </header>
      <main>
        <Suspense fallback={null}>{children}</Suspense>
      </main>
    </>
  );
}

export function App() {
  const route = useRoute();
  switch (route.kind) {
    case "start":
      return <StartView bare={route.bare} />;
    case "screen":
      return <ScreenView screen={route.screen} link={route.link} topic={route.topic} own={route.own ?? false} shelf={route.shelf ?? "songs"} />;
    case "harness":
      return Harness === null ? (
        <NotFound path="#/harness" />
      ) : (
        <Workbench>
          <Harness />
        </Workbench>
      );
    case "reference":
      return ReferenceGallery === null ? (
        <NotFound path="#/reference" />
      ) : (
        <Workbench>
          <ReferenceGallery name={route.name} />
        </Workbench>
      );
    case "not-found":
      return <NotFound key={route.path} path={route.path} />;
  }
}
