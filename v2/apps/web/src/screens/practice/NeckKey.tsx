import type { MarkerRole } from "@gt/contracts";
import type { ReactNode } from "react";
import { Swatch } from "../../neck";
import { FingerLegend } from "../../parts";
import { usePractice, useShell } from "../../session";

const ROOT = { role: "root", label: "Root" } as const;
const ROLES: readonly { role: MarkerRole; label: string }[] = [ROOT, { role: "chordTone", label: "Chord tone" }, { role: "scaleTone", label: "Scale tone" }];

/**
 * What the circles on the neck mean: the root is black at rest, and the note that sounds takes the color of the finger
 * that plays it (or of its role, where Color by says so or the fingers are not known). It says the same from the first
 * note to the last, so nothing round the neck moves while the drill plays. Nothing for a drill with no neck.
 */
export function NeckKey(): ReactNode {
  const colors = usePractice((s) => (s.drill.problem === null ? s.neckColors : null));
  const numbered = useNumbered();
  // The colors of triads are in the info row, those of the keys beside their names.
  if (colors === null || colors === "triad" || colors === "key") return null;
  const roles = colors === "finger" ? [ROOT] : ROLES;
  return (
    <div className="practice-key" data-part="neck-key" role="group" aria-label="What the circles mean">
      <ul className="practice-key-roles">
        {roles.map(({ role, label }) => (
          <li key={role}>
            <Swatch colorKey={`role:${role}`} role={role} fingers={numbered} />
            {label}
          </li>
        ))}
      </ul>
      {colors === "finger" ? <Fingers /> : null}
    </div>
  );
}

/** The numbers on the neck are fingers. */
function useNumbered(): boolean {
  const group = usePractice((s) => s.labelGroup);
  return useShell((s) => s.settings.labels[group]) === "finger";
}

function Fingers(): ReactNode {
  const numbered = useNumbered();
  return (
    <>
      <span className="practice-key-label">{numbered ? "Number and color: the finger" : "Playing now, by finger"}</span>
      <FingerLegend compact />
    </>
  );
}

/** The fingers alone, beside a key that has the notes already. */
export function FingerKey(): ReactNode {
  const shown = usePractice((s) => s.drill.problem === null && s.neckColors === "finger");
  if (!shown) return null;
  return (
    <div className="practice-key" data-part="neck-key" role="group" aria-label="What the colors mean while it plays">
      <Fingers />
    </div>
  );
}
