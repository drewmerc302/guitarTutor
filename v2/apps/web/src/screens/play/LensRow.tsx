import type { ReactNode } from "react";
import { Readout, Toggle } from "../../design";
import { FingerLegend } from "../../parts";
import { useCommands, usePlay } from "../../session";
import { useTell } from "./Announce";

/** Stay on this shape: keep what the neck shows for the whole piece, or let it follow the music. */
export function StayToggle(): ReactNode {
  const lens = usePlay((s) => s.lens);
  const { play } = useCommands();
  const tell = useTell();
  if (lens === null) return null;
  return (
    <Toggle
      data-part="stay"
      label="Stay on this shape"
      checked={lens.pinned}
      onChange={(on) => {
        if (!on) play.unpinLens();
        else if (!play.pinLens().ok) tell();
      }}
    />
  );
}

/** What the colors mean: the fingers, or why the colors show each note's role instead. */
export function ColorKey({ compact = false }: { compact?: boolean }): ReactNode {
  const fingering = usePlay((s) => s.fingering);
  const inForce = usePlay((s) => s.colorByInForce);
  const chosen = usePlay((s) => s.neck.colorBy);
  const fingers = inForce === "finger" && fingering !== "none";
  return (
    <>
      {fingers ? <FingerLegend compact={compact} suggested={fingering === "suggested"} /> : null}
      {chosen === "finger" && inForce === "role" ? <p className="play-colour-note">Colors show each note's role: not sure of the fingering.</p> : null}
    </>
  );
}

/**
 * What the neck is showing in words, with the choice to keep it for the whole
 * piece or let it follow the music; and what the colors mean. Each has a place
 * of its own that is there whatever it says (a longer title is cut short, the
 * legend and the note about the colors are one place), so that the row is as
 * tall as it was at every moment of the piece. The bend gauge is in the transport.
 * `compact` is Play's info row (DX-09), and More's sheet on a short window.
 * `part` splits it on a short window: Stay on this shape in the info row
 * (`stay`), the shape's name and the legend in More (`shape`). Each part keeps
 * its place in the tree, so that Stay is the same control in the row either way
 * and keeps the focus as the window crosses the line.
 */
export function LensRow({ compact = false, part = "all" }: { compact?: boolean; part?: "all" | "stay" | "shape" } = {}): ReactNode {
  const lens = usePlay((s) => s.lens);
  const shape = part !== "stay";
  return (
    <div className="play-lens" data-compact={compact ? "" : undefined} data-part={part === "all" ? undefined : `lens-${part}`}>
      <div className="play-lens-title">
        {!shape ? null : compact ? (
          // In the info row the caption stands beside the name, as the song's facts do: a line of text, not a readout (whose caption is over its value).
          <div className="play-lens-name">
            <span className="play-lens-caption">Shape on the neck</span>
            <span className="play-lens-value">
              <span className="play-lens-text" title={lens?.title ?? undefined}>
                {lens?.title ?? ""}
              </span>
            </span>
          </div>
        ) : (
          <Readout caption="Shape on the neck" className="play-lens-name">
            <span className="play-lens-text" title={lens?.title ?? undefined}>
              {lens?.title ?? ""}
            </span>
          </Readout>
        )}
        {part === "shape" ? null : <StayToggle />}
      </div>
      {shape ? (
        <div className="play-lens-aside">
          <ColorKey compact={compact} />
        </div>
      ) : null}
    </div>
  );
}
