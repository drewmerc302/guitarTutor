import { useEffect, useLayoutEffect, type ComponentType, type ReactNode } from "react";
import { Harness } from "../harness";
import { ReferenceGallery } from "../reference";
import { ExploreScreen } from "../screens/explore";
import { LibraryScreen } from "../screens/library";
import { PlayScreen } from "../screens/play";
import { PracticeScreen } from "../screens/practice";
import { StartScreen } from "../screens/start";
import { SessionProvider, type Screen } from "../session";
import { connectPage } from "../session/browser";
import { NotFound, Shell } from "../shell";
import { navigate, screenHash, useRoute } from "./router";
import { appSession } from "./session";

const SCREENS: Record<Screen, ComponentType> = {
  play: PlayScreen,
  explore: ExploreScreen,
  practice: PracticeScreen,
  library: LibraryScreen,
};

/** The four screens in the shell, on the page's session. */
function ScreenView({ screen, link }: { readonly screen: Screen; readonly link: string | undefined }) {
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
    if (link === undefined || (screen !== "explore" && screen !== "practice")) return;
    session[screen].commands.openLink(link);
    // The link has done its work. Left in the address, going back would undo what was changed since.
    navigate(screenHash(screen), "replace");
  }, [session, screen, link]);

  const Current = SCREENS[screen];
  return (
    <SessionProvider session={session}>
      <Shell route={screen}>
        <Current />
      </Shell>
    </SessionProvider>
  );
}

/**
 * The start page (UX-05a). A bare address shows it only while nothing has been saved on the device; after that the
 * screen the last visit ended on opens, as it was left (UX-07b), and the page is reached by the wordmark.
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
      if (live) navigate(screenHash(screen), "replace");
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
      <main>{children}</main>
    </>
  );
}

export function App() {
  const route = useRoute();
  switch (route.kind) {
    case "start":
      return <StartView bare={route.bare} />;
    case "screen":
      return <ScreenView screen={route.screen} link={route.link} />;
    case "harness":
      return (
        <Workbench>
          <Harness />
        </Workbench>
      );
    case "reference":
      return (
        <Workbench>
          <ReferenceGallery name={route.name} />
        </Workbench>
      );
    case "not-found":
      return <NotFound key={route.path} path={route.path} />;
  }
}
