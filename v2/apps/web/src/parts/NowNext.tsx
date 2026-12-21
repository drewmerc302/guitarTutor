import type { ChordCardVM, NowNextVM } from "@gt/contracts";
import type { ReactNode } from "react";
import { ChordDiagram } from "./ChordDiagram";
import { barsWords } from "./words";

export interface NowNextProps {
  vm: NowNextVM;
}

/** A chord's name and shape: the one being played, or the smaller one to come. */
function Card({ kind, chord, when }: { kind: "now" | "next"; chord: ChordCardVM; when: string }): ReactNode {
  return (
    <div className={`op-card op-card-${kind}`} role="group" aria-label={kind === "now" ? "Chord now" : "Next chord"}>
      <div>
        <p className="op-card-when">{when}</p>
        <p className="op-card-name">{chord.name}</p>
      </div>
      {chord.diagram === undefined ? null : <ChordDiagram vm={chord.diagram} size={kind === "now" ? "large" : "small"} mode="play" bare nameBeside />}
    </div>
  );
}

/** The chord to play now, large enough for a music stand, and the next one beside it. */
export function NowNext({ vm: { now, next, barsRemaining } }: NowNextProps): ReactNode {
  if (now === null && next === null) return null;
  return (
    <div className="op-now-next">
      {now === null ? null : <Card kind="now" chord={now} when="Now" />}
      {next === null ? null : <Card kind="next" chord={next} when={`Next, ${barsWords(barsRemaining)}`} />}
    </div>
  );
}
