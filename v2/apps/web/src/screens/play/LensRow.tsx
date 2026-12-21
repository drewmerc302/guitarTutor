import type { ReactNode } from "react";
import { Button } from "../../design";
import { FingerLegend } from "../../parts";
import { useCommands, usePlay } from "../../session";
import { useTell } from "./Announce";
import { BendGauge } from "./BendGauge";

/**
 * What the neck is showing in words, with the choice to keep it for the whole
 * piece or let it follow the music; what the colours mean; and the bend gauge.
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
        <p>{lens?.title ?? ""}</p>
        {lens === null ? null : lens.pinned ? <Button onClick={play.unpinLens}>Follow the music</Button> : <Button
            onClick={() => {
              if (!play.pinLens().ok) tell();
            }}
          >
            Keep this pattern
          </Button>}
      </div>
      <div className="play-lens-aside">
        {fingers ? <FingerLegend suggested={fingering === "suggested"} /> : null}
        {chosen === "finger" && inForce === "role" ? <p className="play-colour-note">Colours show each note's role: not sure of the fingering.</p> : null}
        <BendGauge />
      </div>
    </div>
  );
}
