import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { watchScale } from "../design/scale";
import { App } from "./App";

// The UI scale is on the page before the first paint, and follows the window from then on (CX-09).
watchScale();

const container = document.getElementById("root");
if (!container) throw new Error("Missing #root element");

const root = createRoot(container);
root.render(
  <StrictMode>
    <App />
  </StrictMode>,
);

/** Stops this app and empties its container. A test harness that takes the page over calls it first, so the app does not keep running off the page beside the screen under test. */
export function stopApp(): void {
  root.unmount();
}
