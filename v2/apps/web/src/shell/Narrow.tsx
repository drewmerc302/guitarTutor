import type { ReactNode } from "react";
import { Heading } from "../design";
import { APP_NAME } from "./words";
import "./shell.css";

/**
 * A window under 600 px wide (a phone held upright, Slide Over, a narrow desktop window) is not laid out (CX-07): the
 * app says what would help, in its own type and colors, and nothing on it scrolls. Nothing of the app is mounted behind it.
 */
export function TurnSideways(): ReactNode {
  return (
    <div className="op shell" data-layout="narrow">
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
