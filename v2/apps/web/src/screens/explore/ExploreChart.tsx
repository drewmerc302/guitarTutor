import { useState, type ReactNode } from "react";
import { Button } from "../../design";
import { ChordDiagram } from "../../parts";
import type { ChartChord, ExploreCommands, ExploreState } from "../../session";
import { heard, placeWords } from "./say";
import { useSay } from "./Status";
import { chartWords, shapeWords } from "./words";
import "./chart.css";

/**
 * The chord chart (04 section 6, Explore): for the root of the chord lens, one
 * upright box for each chord type, a guitarist's chords first. A box is a button:
 * it sounds the shape and makes it the one the neck shows. The other shapes of a
 * chord are stepped through on its own card, so that the chart stays one box for
 * each chord and reads at a glance, as a printed poster does.
 */
export function ExploreChart({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  return (
    <div className="explore-chart-area">
      <div className="explore-chart-head">
        <p className="explore-chart-lead">Press a box to hear the chord. The box you press is the shape the neck shows.</p>
        <Button onClick={() => commands.setChordView("neck")}>Show on the neck</Button>
      </div>
      <ul className="explore-chart" aria-label="Chord chart">
        {state.chart.map((chord) => (
          <Card key={chord.symbol} chord={chord} commands={commands} />
        ))}
      </ul>
    </div>
  );
}

/** One chord type: its name, the box of the shape in view, and a step through the other shapes. */
function Card({ chord, commands }: { chord: ChartChord; commands: ExploreCommands }): ReactNode {
  const say = useSay();
  // Which shape is in view is the card's own; it starts at the one on the neck, or the open shape.
  const [looked, setLooked] = useState<number | null>(null);
  const n = chord.shapes.length;
  const at = Math.min(Math.max(looked ?? chord.current ?? 0, 0), n - 1);
  const shape = chord.shapes[at];
  if (shape === undefined) return null;
  const on = chord.current === at;
  const step = (by: -1 | 1): void => {
    const to = at + by;
    if (to < 0 || to >= n) return;
    setLooked(to);
    const next = chord.shapes[to];
    say(() => heard(placeWords(`${chord.words}, ${next === undefined ? "" : shapeWords(next.diagram)}`, to + 1, n)));
  };
  const press = (): void => {
    commands.showVoicing(chord.quality, shape.place);
    say(() => heard(`${chord.words}, shape ${at + 1} of ${n}, on the neck`));
  };
  return (
    <li className="explore-chart-card" data-chord-type={chord.quality}>
      <h3 className="explore-chart-name">{chord.symbol}</h3>
      <p className="explore-chart-words">
        {chord.words}
        {on ? <strong>{" · on the neck"}</strong> : null}
      </p>
      <button type="button" className="explore-chart-box" aria-pressed={on} aria-label={chartWords(chord.words, shape.diagram)} onClick={press}>
        <ChordDiagram vm={shape.diagram} size="large" bare />
      </button>
      <p className="explore-chart-shape">
        <strong>{shapeWords(shape.diagram)}</strong>
        {n > 1 ? <span>{`${at + 1} of ${n}`}</span> : null}
      </p>
      {n < 2 ? null : (
        <div className="explore-chart-step">
          <Button aria-label={`Previous shape of ${chord.words}`} aria-disabled={at <= 0 ? true : undefined} onClick={() => step(-1)}>
            Previous
          </Button>
          <Button aria-label={`Next shape of ${chord.words}`} aria-disabled={at >= n - 1 ? true : undefined} onClick={() => step(1)}>
            Next
          </Button>
        </div>
      )}
    </li>
  );
}
