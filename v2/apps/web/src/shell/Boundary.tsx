import { Component, Fragment, type ReactNode } from "react";
import { Button } from "../design";
import type { Screen } from "../session";
import { placeName } from "./words";

interface Props {
  screen: Screen;
  children: ReactNode;
}

interface State {
  failed: boolean;
  /** Counts the tries: a new one draws the screen from nothing. */
  attempt: number;
}

/**
 * Keeps a screen that fails while it is drawn from taking the shell with it:
 * the navigation stays, one line says what happened, and the player may try
 * again or go to the library. The shell gives it a new `key` for each screen,
 * so that moving on clears the failure.
 */
export class ScreenBoundary extends Component<Props, State> {
  override state: State = { failed: false, attempt: 0 };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  override render(): ReactNode {
    const { screen, children } = this.props;
    const { failed, attempt } = this.state;
    if (!failed) return <Fragment key={attempt}>{children}</Fragment>;
    return (
      <div role="alert" className="shell-failed">
        <p>{placeName(screen)} stopped while it was being drawn.</p>
        <Button kind="solid" onClick={() => this.setState({ failed: false, attempt: attempt + 1 })}>
          Try again
        </Button>
        {screen === "library" ? null : <a href="#/library">Go to the Library</a>}
      </div>
    );
  }
}
