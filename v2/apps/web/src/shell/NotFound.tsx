import { useLayoutEffect, useRef, type ReactNode } from "react";
import { TextLink } from "../design";
import { safeText } from "../design/text";
import { APP_NAME } from "./words";
import "./shell.css";

/** A page that is not there: a page of its own, with a title, a heading that has the focus, and the way back. */
export function NotFound({ path }: { readonly path: string }): ReactNode {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    document.title = `Page not found | ${APP_NAME}`;
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="op shell shell-gone">
      <main className="shell-main" tabIndex={-1}>
        <h1 ref={heading} tabIndex={-1} className="op-heading op-heading-56">
          Page not found
        </h1>
        <p>
          There is nothing at <bdi>{safeText(path, 80)}</bdi>.
        </p>
        <p className="shell-links">
          <TextLink href="#/practice">Go to Practice</TextLink>
          <TextLink href="#/library">Go to your songs</TextLink>
        </p>
      </main>
    </div>
  );
}
