import { Component, Fragment, createRef, type ReactNode } from "react";
import { Button, TextLink } from "../design";
import type { Screen } from "../session";
import { placeName } from "./words";

interface Props {
  screen: Screen;
  children: ReactNode;
  /** Called when a new try has drawn the screen, so that the frame can put the focus on it. */
  onRecovered?: (() => void) | undefined;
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
  private readonly retry = createRef<HTMLButtonElement>();

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  override componentDidUpdate(before: Props, was: State): void {
    const { failed, attempt } = this.state;
    if (before.screen !== this.props.screen || was.attempt === attempt) return;
    if (failed) this.retry.current?.focus();
    else this.props.onRecovered?.();
  }

  override render(): ReactNode {
    const { screen, children } = this.props;
    const { failed, attempt } = this.state;
    if (!failed) return <Fragment key={attempt}>{children}</Fragment>;
    return (
      <div role="alert" className="shell-failed">
        {/* Another try that fails is said in other words: an alert with the same text is not read out again. */}
        <p>{attempt === 0 ? `${placeName(screen)} stopped while it was being drawn.` : `${placeName(screen)} stopped again (try ${String(attempt + 1)}).`}</p>
        <Button ref={this.retry} onClick={() => this.setState({ failed: false, attempt: attempt + 1 })}>
          Try again
        </Button>
        {screen === "library" ? null : <TextLink href="#/library">Go to the Library</TextLink>}
      </div>
    );
  }
}
