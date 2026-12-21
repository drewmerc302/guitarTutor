import { useEffect, useLayoutEffect, type ComponentType, type ReactNode } from "react";
import { Harness } from "../harness";
import { ReferenceGallery } from "../reference";
import { ExploreScreen } from "../screens/explore";
import { LibraryScreen } from "../screens/library";
import { PlayScreen } from "../screens/play";
import { PracticeScreen } from "../screens/practice";
import { SessionProvider, type Screen } from "../session";
import { connectPage } from "../session/browser";
import { Shell } from "../shell";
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
      <Shell>
        <Current />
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

function NotFoundView({ path }: { readonly path: string }) {
  return (
    <section>
      <h2>Page not found</h2>
      <p>
        Not found: <code>{path}</code>
      </p>
      <p>
        <a href="#/library">Go to the Library</a>
      </p>
    </section>
  );
}

export function App() {
  const route = useRoute();
  switch (route.kind) {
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
      return (
        <Workbench>
          <NotFoundView path={route.path} />
        </Workbench>
      );
  }
}
