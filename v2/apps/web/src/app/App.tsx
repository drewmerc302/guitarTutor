import { lazy, Suspense, useEffect, useLayoutEffect, type ReactNode } from "react";
import { LibraryScreen } from "../screens/library";
import { PlayScreen } from "../screens/play";
import { BasicsScreen, JamPage, LicksPage, TechniquePage, PracticeScreen, ProgressPage } from "../screens/practice";
import { SessionProvider, type BasicsPage, type PracticePlace, type Screen, type Shelf, type Topic } from "../session";
import { connectPage } from "../session/browser";
import { NotFound, Shell } from "../shell";
import { basicsHash, navigate, screenHash, topicHash, useRoute } from "./router";
import { appSession } from "./session";
import { countPage } from "./visits";

/** The pages for developers are loaded only in development: a production build has neither. */
const Harness = import.meta.env.DEV ? lazy(() => import("../harness").then((m) => ({ default: m.Harness }))) : null;
const ReferenceGallery = import.meta.env.DEV ? lazy(() => import("../reference").then((m) => ({ default: m.ReferenceGallery }))) : null;

/** The three screens in the shell, on the page's session. */
function ScreenView({ screen, link, topic, own, shelf, progress, plays, basics, song }: { readonly screen: Screen; readonly link: string | undefined; readonly topic: Topic | undefined; readonly own: boolean; readonly shelf: Shelf; readonly progress: boolean; readonly plays: PracticePlace | undefined; readonly basics: BasicsPage | undefined; readonly song: string | undefined }) {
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
    if (basics !== undefined) {
      session.enterScreen("cards");
      session.turnTo("lessons");
      session.shell.commands.dismissRestored();
      // An address with a song there is none of goes to the list of them.
      if (song !== undefined && !session.openFirstSong(song).ok) navigate(basicsHash(basics), "replace");
      return () => session.turnTo("practice");
    }
    session.enterScreen(screen === "practice" && topic === undefined && link === undefined ? "cards" : screen);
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
  }, [session, screen, link, topic, own, basics, song]);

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

  const place = progress ? "progress" : plays !== undefined ? `practice/${plays}` : basics !== undefined ? `practice/${basics}${song === undefined ? "" : `/${song}`}` : screen === "practice" && link === undefined ? `practice/${topic ?? ""}` : screen === "library" && shelf === "saved" ? "saved" : screen;
  useEffect(() => countPage(place), [place]);

  return (
    <SessionProvider session={session}>
      <Shell route={screen} place={place}>
        {progress ? <ProgressPage /> : plays === "jam" ? <JamPage /> : plays === "licks" ? <LicksPage /> : plays === "technique" ? <TechniquePage /> : basics !== undefined ? <Lessons page={basics} song={song} /> : screen === "practice" ? <PracticeScreen {...(link === undefined ? { at: topic ?? null } : {})} /> : screen === "play" ? <PlayScreen /> : <LibraryScreen key={shelf} shelf={shelf} />}
      </Shell>
    </SessionProvider>
  );
}

/** A page for who has just begun, on the drills that such pages have to themselves. */
function Lessons({ page, song }: { readonly page: BasicsPage; readonly song: string | undefined }) {
  return (
    <SessionProvider session={appSession().lessons()}>
      <BasicsScreen page={page} song={song} />
    </SessionProvider>
  );
}

/** A bare address draws nothing of its own: it goes on to what the last visit ended on, as it was left (UX-07b), and on a first visit to the page all practice starts from. */
function Reopen() {
  const session = appSession();
  useEffect(() => {
    let live = true;
    void session.restore().then((place) => {
      // Replaced, so that going back does not come to the bare address again.
      if (live) navigate(place === "practice" ? topicHash(session.practice.getState().topic) : screenHash(place === "cards" ? "practice" : place), "load");
    });
    return () => {
      live = false;
    };
  }, [session]);
  return null;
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
    case "bare":
      return <Reopen />;
    case "screen":
      return <ScreenView screen={route.screen} link={route.link} topic={route.topic} own={route.own ?? false} shelf={route.shelf ?? "songs"} progress={route.progress ?? false} plays={route.plays} basics={route.basics} song={route.song} />;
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
