/**
 * Page-side support for e2e/neck.spec.ts, loaded through the Vite dev server:
 * mounts the primitives whose behaviour needs a real browser.
 */
import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { Choice, Stepper } from "../../../src/design";
import { takeOver } from "../../support/takeover";

let root: Root | null = null;

const OPTIONS = ["Degree", "Note name", "Finger", "Interval", "Nothing"].map((label) => ({ value: label, label }));

function Primitives({ onStep }: { onStep(value: number): void }) {
  const [tempo, setTempo] = useState(190);
  const [labels, setLabels] = useState("Degree");
  return (
    <>
      <Stepper
        label="Tempo"
        value={tempo}
        min={180}
        max={200}
        step={10}
        onChange={(v) => {
          onStep(v);
          setTempo(v);
        }}
      />
      <Choice<string> legend="Labels" options={OPTIONS} value={labels} onChange={setLabels} />
    </>
  );
}

/** Replaces the page with the primitives in a panel `width` pixels wide; every value the stepper reports is added to `window.__steps`. */
export function mountPrimitives(width: number): void {
  takeOver();
  root?.unmount();
  const steps: number[] = [];
  (window as Window & { __steps?: number[] }).__steps = steps;
  const host = document.createElement("div");
  host.className = "op";
  host.style.width = `${width}px`;
  document.body.replaceChildren(host);
  const next = createRoot(host);
  root = next;
  flushSync(() => next.render(<Primitives onStep={(v) => steps.push(v)} />));
}
