import { Component, type ReactNode } from "react";
import { DETAIL_MAX_CHARS, clipText } from "../session/host/protocol";

interface Props {
  children: ReactNode;
  /** Called once when a child throws while rendering: the page disposes its runtime and worker here. */
  onError(error: unknown): void;
  /** Called by the reset button, after the boundary has cleared its own error. */
  onReset(): void;
}

interface State {
  error: { message: string } | null;
}

/**
 * Catches a render error in the report or the player so one bad value cannot
 * blank the whole page: shows a typed message (`render-error`) and a reset
 * button, and lets the page dispose the runtime and the worker.
 */
export class Boundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: { message: error instanceof Error ? error.message : String(error) } };
  }

  override componentDidCatch(error: unknown): void {
    this.props.onError(error);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (error === null) return this.props.children;
    return (
      <div role="alert" data-testid="render-error">
        <p>
          The page hit an error: <strong>render-error</strong>. {clipText(error.message, DETAIL_MAX_CHARS)}
        </p>
        <button
          type="button"
          onClick={() => {
            this.setState({ error: null });
            this.props.onReset();
          }}
        >
          Reset the page
        </button>
      </div>
    );
  }
}
