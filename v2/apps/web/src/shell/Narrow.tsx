import { useEffect, useRef, type ReactNode } from "react";
import { Heading } from "../design";
import { APP_NAME } from "./words";
import "./shell.css";

/** The title of the page while it shows the one screen: it says what is on it. */
export const NARROW_TITLE = `Turn your phone sideways | ${APP_NAME}`;

/**
 * A window under 600 px wide (a phone held upright, Slide Over, a narrow desktop window) is not laid out (CX-07): the
 * app says what would help, in its own type and colors, and nothing on it scrolls. The app itself stays mounted behind it,
 * hidden and inert (the shell does that), so that turning the phone back finds everything as it was. This screen has its own
 * title, and takes the focus when it appears.
 */
export function TurnSideways(): ReactNode {
  const screen = useRef<HTMLDivElement>(null);
  useEffect(() => {
    document.title = NARROW_TITLE;
    const heading = screen.current?.querySelector("h1");
    if (heading == null) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={screen} className="op shell" data-layout="narrow" data-part="narrow-screen">
      <main className="shell-narrow">
        <p className="shell-narrow-mark">{APP_NAME}</p>
        <Heading level={1} size={36}>
          Turn your phone sideways
        </Heading>
        <p>Guitar Tutor needs a wider screen for the neck and the tab. Turn your phone sideways, or make the window wider.</p>
      </main>
    </div>
  );
}
