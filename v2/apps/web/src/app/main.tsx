import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { watchScale } from "../design/scale";
import { App } from "./App";

// The UI scale is on the page before the first paint, and follows the window from then on (CX-09).
watchScale();

const container = document.getElementById("root");
if (!container) throw new Error("Missing #root element");

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
