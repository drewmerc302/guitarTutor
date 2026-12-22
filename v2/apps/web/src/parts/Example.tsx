import type { ReactNode } from "react";
import "./example.css";

export interface ExampleProps {
  /** What the picture is an example of: "a tab", "an entry in the log". It is printed under the picture. */
  of: string;
  /** The picture: made of text and plain shapes, never controls. */
  children: ReactNode;
}

/**
 * A faded picture of what an empty screen looks like once it is filled (UX-06a), in a dashed frame and labeled as
 * an example. It is not real data, so it is hidden from screen readers, and it is inert: it cannot be focused or pressed.
 */
export function Example({ of, children }: ExampleProps): ReactNode {
  return (
    <figure className="op-example" data-part="example" aria-hidden="true" inert>
      <div className="op-example-picture">{children}</div>
      <figcaption className="op-example-label">{`Example of ${of}`}</figcaption>
    </figure>
  );
}
