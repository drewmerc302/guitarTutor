import type { ReactNode } from "react";
import { Button } from "../design";
import { useShell, type Screen } from "../session";
import "./shell.css";

const PLACES: readonly { screen: Screen; name: string }[] = [
  { screen: "play", name: "Play" },
  { screen: "explore", name: "Explore" },
  { screen: "practice", name: "Practice" },
  { screen: "library", name: "Library" },
];

/** Placeholder: the navigation, the messages and the screen. */
export function Shell({ children }: { readonly children: ReactNode }): ReactNode {
  const { state, commands } = useShell();
  return (
    <div className="op shell">
      <header className="shell-bar">
        <nav aria-label="Main">
          <ul className="shell-places">
            {PLACES.map(({ screen, name }) => (
              <li key={screen}>
                <a href={`#/${screen}`} aria-current={state.screen === screen ? "page" : undefined}>
                  {name}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <p>
          {state.context.vm.keyLabel}, {state.context.vm.tuningLabel}
        </p>
      </header>
      {state.storageNotice === null ? null : <p className="shell-notice">{state.storageNotice}</p>}
      <main className="shell-main">{children}</main>
      <div role="status">
        {state.toast === null ? null : (
          <p className="shell-notice">
            {state.toast.text} <Button onClick={commands.dismissToast}>Close</Button>
          </p>
        )}
      </div>
    </div>
  );
}
