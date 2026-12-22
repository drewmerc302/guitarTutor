import type { ReactNode } from "react";
import { Readout, Toggle } from "../../design";
import { FingerLegend } from "../../parts";
import { useCommands, usePlay } from "../../session";
import { useTell } from "./Announce";

/**
 * What the neck is showing in words, with the choice to keep it for the whole
 * piece or let it follow the music; and what the colours mean. Each has a place
 * of its own that is there whatever it says (a longer title is cut short, the
 * legend and the note about the colours are one place), so that the row is as
 * tall as it was at every moment of the piece. The bend gauge is in the transport.
 */
export function LensRow(): ReactNode {
  const lens = usePlay((s) => s.lens);
  const fingering = usePlay((s) => s.fingering);
  const inForce = usePlay((s) => s.colorByInForce);
  const chosen = usePlay((s) => s.neck.colorBy);
  const { play } = useCommands();
  const tell = useTell();
  const fingers = inForce === "finger" && fingering !== "none";
  return (
    <div className="play-lens">
      <div className="play-lens-title">
        <Readout caption="Lens" className="play-lens-name">
          <span className="play-lens-text" title={lens?.title ?? undefined}>
            {lens?.title ?? ""}
          </span>
        </Readout>
        {lens === null ? null : (
          <Toggle
            label="Keep this pattern"
            checked={lens.pinned}
            onChange={(on) => {
              if (!on) play.unpinLens();
              else if (!play.pinLens().ok) tell();
            }}
          />
        )}
      </div>
      <div className="play-lens-aside">
        {fingers ? <FingerLegend suggested={fingering === "suggested"} /> : null}
        {chosen === "finger" && inForce === "role" ? <p className="play-colour-note">Colours show each note's role: not sure of the fingering.</p> : null}
      </div>
    </div>
  );
}
