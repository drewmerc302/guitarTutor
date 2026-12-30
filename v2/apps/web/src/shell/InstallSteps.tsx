import type { ReactNode } from "react";
import { APP_NAME } from "./words";

/** The signs of the Share menu, as iOS draws them. */
const SIGNS = {
  share: <path d="M8 9H4V22H20V9H16M12 15V2M7.5 6.5L12 2L16.5 6.5" />,
  add: <path d="M3 3H21V21H3ZM12 7.5V16.5M7.5 12H16.5" />,
} as const;

export function Sign({ of }: { readonly of: keyof typeof SIGNS }): ReactNode {
  return (
    <svg className="shell-install-sign" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {SIGNS[of]}
    </svg>
  );
}

/** How the site is made an app on an iPhone or an iPad: no page can do it, or open the menu it is in. */
export function InstallSteps(): ReactNode {
  return (
    <div className="shell-install">
      <p>{APP_NAME} gets an icon of its own on the Home Screen, and opens with no browser bars around it.</p>
      <ol>
        <li>
          <span>
            Press <strong>Share</strong> <Sign of="share" /> in the bar of the browser. No Share there? It is behind the three dots.
          </span>
        </li>
        <li>
          <span>
            Scroll down and press <strong>Add to Home Screen</strong> <Sign of="add" />
          </span>
        </li>
        <li>
          <span>
            Press <strong>Add</strong>. If there is a switch called Open as Web App, leave it on.
          </span>
        </li>
      </ol>
      <p>The app starts fresh: it does not share songs or settings with this browser. Add your song files again there. To take your settings, practice log and best tempos along, press Save a copy to a file in Settings here, then Load a saved copy in the app.</p>
    </div>
  );
}
