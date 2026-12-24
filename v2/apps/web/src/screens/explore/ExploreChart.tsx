import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button } from "../../design";
import { ChordDiagram } from "../../parts";
import type { ChartChord, ExploreCommands, ExploreState } from "../../session";
import { CHORD_LINES } from "../../session";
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
  // One Tab stop for the whole chart: the card that last had the focus. The arrow keys move between the boxes.
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const last = state.chart.length - 1;
  const move = (e: KeyboardEvent<HTMLButtonElement>): void => {
    const boxes = [...(list.current?.querySelectorAll<HTMLElement>("[data-box]") ?? [])];
    const from = boxes.indexOf(e.target as HTMLElement);
    if (from < 0 || e.altKey || e.ctrlKey || e.metaKey) return;
    // The columns of the grid are the cards that share the first card's top edge.
    const top = boxes[0]?.getBoundingClientRect().top;
    const across = Math.max(1, boxes.filter((b) => Math.abs(b.getBoundingClientRect().top - (top ?? 0)) < 4).length);
    const by: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: across, ArrowUp: -across, Home: -from, End: last - from };
    const step = by[e.key];
    if (step === undefined) return;
    e.preventDefault();
    const to = Math.min(Math.max(from + step, 0), last);
    setActive(to);
    boxes[to]?.focus();
  };
  return (
    <div className="explore-chart-area">
      <p className="explore-chart-lead">Press a box to hear the chord and put it on the neck.</p>
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- a list drawn without bullets loses its role in Safari (a11y gate finding 8) */}
      <ul ref={list} className="explore-chart" role="list" aria-label="Chord chart">
        {state.chart.map((chord, i) => (
          <Card key={chord.symbol} chord={chord} commands={commands} stop={i === Math.min(active, last)} onKey={move} onFocus={() => setActive(i)} />
        ))}
      </ul>
    </div>
  );
}

/** One chord type: its name, the box of the shape in view, and a step through the other shapes. */
function Card({ chord, commands, stop, onKey, onFocus }: { chord: ChartChord; commands: ExploreCommands; stop: boolean; onKey(e: KeyboardEvent<HTMLButtonElement>): void; onFocus(): void }): ReactNode {
  const say = useSay();
  // Which shape is in view is the card's own; it starts at the one on the neck, or the open shape.
  const [looked, setLooked] = useState<number | null>(null);
  const lineId = useId();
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
    // eslint-disable-next-line jsx-a11y/no-redundant-roles -- a list drawn without bullets loses its role in Safari (a11y gate finding 8)
    <li className="explore-chart-card" role="listitem" data-chord-type={chord.quality} onFocus={onFocus}>
      <h3 className="explore-chart-name">{chord.symbol}</h3>
      <p className="explore-chart-words">
        {chord.words}
        {on ? <strong>{" · on the neck"}</strong> : null}
      </p>
      <p className="explore-chart-line" id={lineId}>
        {CHORD_LINES[chord.quality]}
      </p>
      <button type="button" className="explore-chart-box" aria-describedby={lineId} data-box="" onKeyDown={onKey} tabIndex={stop ? 0 : -1} aria-pressed={on} aria-label={chartWords(chord.words, shape.diagram)} onClick={press}>
        <ChordDiagram vm={shape.diagram} size="large" bare />
      </button>
      <p className="explore-chart-shape">
        <strong>{shapeWords(shape.diagram)}</strong>
        {n > 1 ? <span>{`${at + 1} of ${n}`}</span> : null}
      </p>
      {n < 2 ? null : (
        <div className="explore-chart-step">
          <Button tabIndex={stop ? 0 : -1} aria-label={`Previous shape of ${chord.words}`} aria-disabled={at <= 0 ? true : undefined} onClick={() => step(-1)}>
            Previous
          </Button>
          <Button tabIndex={stop ? 0 : -1} aria-label={`Next shape of ${chord.words}`} aria-disabled={at >= n - 1 ? true : undefined} onClick={() => step(1)}>
            Next
          </Button>
        </div>
      )}
    </li>
  );
}
