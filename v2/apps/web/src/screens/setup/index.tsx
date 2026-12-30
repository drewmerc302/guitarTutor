import type { LabelMode } from "@gt/contracts";
import type { ReactNode } from "react";
import { Choice, LinkButton } from "../../design";
import { useCommands, usePractice, useShell } from "../../session";
import "./setup.css";

const LABELS: readonly { value: LabelMode; label: string }[] = [
  { value: "degree", label: "Degrees" },
  { value: "note", label: "Notes" },
  { value: "finger", label: "Fingers" },
  { value: "none", label: "None" },
];

/** What the markers say: one preference for chords, triads and songs and one for the rest, the same choices as in Settings (UX-02a). */
export function LabelsRow(): ReactNode {
  const group = usePractice((s) => s.labelGroup);
  const labels = useShell((s) => s.settings.labels[group]);
  const { shell } = useCommands();
  return (
    <div className="setup-labels">
      <Choice<LabelMode> legend="Labels" options={LABELS} value={labels} onChange={(mode) => shell.setLabelMode(mode, group)} />
    </div>
  );
}

/**
 * A small readout beside a neck that is not in standard tuning with no capo ("Drop D, capo 2"); it opens Settings,
 * where tuning and capo are set. Nothing at all for a standard neck.
 */
export function TuningReadout(): ReactNode {
  const { words, standard } = useShell((s) => s.instrument);
  const { shell } = useCommands();
  if (standard) return null;
  return (
    <p className="setup-tuning" data-part="tuning-readout">
      <LinkButton aria-haspopup="dialog" aria-label={`${words}. Change in Settings`} onClick={shell.openSettings}>
        {words}
      </LinkButton>
    </p>
  );
}

/** What sits beside every neck: the labels row, unless what is on it has its own labels, and the tuning readout when it is not the standard one. */
export function NeckSetup({ labels = true }: { readonly labels?: boolean }): ReactNode {
  return (
    <div className="setup-neck">
      {labels ? <LabelsRow /> : null}
      <TuningReadout />
    </div>
  );
}
