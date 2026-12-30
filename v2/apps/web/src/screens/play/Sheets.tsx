import type { BendDepiction, CameraPolicy, ColorBy, Confidence, ImportIssue, LabelMode, Lookahead } from "@gt/contracts";
import { useEffect, useRef, type ReactNode } from "react";
import { Choice, ChoiceButton } from "../../design";
import { Sheet } from "../../parts";
import { useCommands, usePlay, useShell } from "../../session";
import { useSay } from "./Announce";

// ---------------------------------------------------------------------------
// Neck options
// ---------------------------------------------------------------------------

const COLOR: readonly { value: Extract<ColorBy, "finger" | "role">; label: string }[] = [
  { value: "finger", label: "Finger" },
  { value: "role", label: "Role" },
];
const AHEAD: readonly { value: Lookahead; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "next", label: "Next notes" },
  { value: "bar", label: "Next bar" },
];
const BENDS: readonly { value: BendDepiction; label: string }[] = [
  { value: "across", label: "Across the strings" },
  { value: "along", label: "Along the string" },
];
const CAMERA: readonly { value: CameraPolicy; label: string }[] = [
  { value: "follow", label: "Follow the hand" },
  { value: "full", label: "Whole neck" },
];
const LABELS: readonly { value: LabelMode; label: string }[] = [
  { value: "degree", label: "Degree" },
  { value: "note", label: "Note name" },
  { value: "finger", label: "Finger number" },
  { value: "none", label: "None" },
];

/** What the neck shows and how it moves. Kept out of the way until asked for. */
export function NeckOptions({ open, onClose }: { open: boolean; onClose: () => void }): ReactNode {
  const neck = usePlay((s) => s.neck);
  const labels = useShell((s) => s.settings.labels.chords);
  const { play, shell } = useCommands();
  return (
    <Sheet open={open} onClose={onClose} title="Neck options">
      <div className="play-options">
        <Choice<Extract<ColorBy, "finger" | "role">> legend="Color by" options={COLOR} value={neck.colorBy === "finger" ? "finger" : "role"} onChange={play.setColorBy} />
        <Choice<Lookahead> legend="Show what comes next" options={AHEAD} value={neck.lookahead} onChange={play.setLookahead} />
        <Choice<BendDepiction> legend="Bends" options={BENDS} value={neck.depiction} onChange={play.setBendDepiction} />
        <Choice<CameraPolicy> legend="Neck view" options={CAMERA} value={neck.camera} onChange={play.setCameraPolicy} />
        <Choice<LabelMode> legend="Marker labels" options={LABELS} value={labels} onChange={(mode) => shell.setLabelMode(mode, "chords")} />
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Track
// ---------------------------------------------------------------------------

/**
 * Which track of the file to play. Each track is a button: a radio group would
 * choose with the first arrow key, and choosing closes the sheet, so that a
 * file with four tracks could not be gone through. Tab goes through them and
 * Enter or a tap chooses.
 */
export function TrackSheet(): ReactNode {
  const open = usePlay((s) => s.trackPickerOpen);
  const tracks = usePlay((s) => s.tracks);
  const { play } = useCommands();
  const chosen = tracks.find((t) => t.selected)?.id ?? "";
  const say = useSay();
  // A list that opened by itself, on a file's first play, has no button of the player's to go back to: when it closes the focus goes to the Track button.
  const was = useRef(false);
  useEffect(() => {
    const closed = was.current && !open;
    was.current = open;
    if (!closed) return undefined;
    const timer = window.setTimeout(() => {
      const button = [...document.querySelectorAll<HTMLElement>(".play-info [aria-label^='Track:']")].find((b) => b.checkVisibility());
      if (button !== undefined && !(document.activeElement instanceof HTMLElement && document.activeElement.closest(".play") !== null && document.activeElement !== document.body)) button.focus();
    });
    return () => window.clearTimeout(timer);
  }, [open]);
  return (
    <Sheet open={open} onClose={play.closeTrackPicker} title="Track">
      <div role="group" aria-label="Play this track" className="play-tracks">
        {tracks.map((t) => (
          // A track with no notes keeps its place at the end and says why it does nothing: it is not a stop that is skipped.
          <ChoiceButton
            key={t.id}
            pressed={t.id === chosen}
            aria-disabled={t.choosable ? undefined : true}
            onClick={() => {
              if (t.choosable)
                void play.chooseTrack(t.id).then((r) => {
                  if (r.ok) say(`Track: ${t.name}`);
                });
            }}
          >
            {t.label}
          </ChoiceButton>
        ))}
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Import notes
// ---------------------------------------------------------------------------

/** A fidelity of 0 to 1, in a word. */
export function fidelityWord(value: number): string {
  return value >= 0.8 ? "Good" : value >= 0.5 ? "Fair" : "Poor";
}

const SEVERITY: Record<ImportIssue["severity"], string> = { error: "Problem", warn: "Warning", info: "Note" };
const ORDER: readonly ImportIssue["severity"][] = ["error", "warn", "info"];

/** What the import found: how far to trust the notes, the timing and the techniques, and every issue. */
export function ReportBody(): ReactNode {
  const report = usePlay((s) => s.report);
  const inner = report?.report ?? null;
  const selected = report?.tracks.find((t) => t.selected)?.id;
  const confidence: Confidence | undefined = inner?.tracks.find((t) => t.id === selected)?.confidence ?? inner?.confidence;
  const issues = [...(inner?.issues ?? [])].sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity));
  return (
    <>
      {confidence === undefined ? null : (
        <dl className="play-report-trust">
          <div>
            <dt>Notes</dt>
            <dd>{fidelityWord(confidence.sequence)}</dd>
          </div>
          <div>
            <dt>Timing</dt>
            <dd>{fidelityWord(confidence.timing)}</dd>
          </div>
          <div>
            <dt>Techniques</dt>
            <dd>{fidelityWord(confidence.articulation)}</dd>
          </div>
        </dl>
      )}
      {issues.length === 0 ? (
        <p>Nothing to report.</p>
      ) : (
        <ul className="play-report-issues">
          {issues.map((issue, i) => (
            <li key={i}>
              <strong>{SEVERITY[issue.severity]}</strong> {issue.message}
              {issue.where?.bar === undefined ? "" : ` (bar ${String(issue.where.bar + 1)})`}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** The import notes in a sheet, from the header. */
export function ReportSheet({ open, onClose }: { open: boolean; onClose: () => void }): ReactNode {
  return (
    <Sheet open={open} onClose={onClose} title="Import notes">
      <ReportBody />
    </Sheet>
  );
}
