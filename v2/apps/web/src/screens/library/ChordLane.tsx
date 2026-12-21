import { memo, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Button, Checkbox } from "../../design";
import { ChordDiagram } from "../../parts";
import type { LibraryCommands, ProgressionChordState } from "../../session";
import { dropIndex, keyMove, movedWords, type Cell } from "./reorder";

export type LaneCommands = Pick<LibraryCommands, "setBars" | "reorder" | "cycleVoicing" | "lockVoicing" | "removeChord">;

const MIN_BARS = 1;
const MAX_BARS = 16;
/** Scales listed under a chord, best first: the rest would make every chord as tall as a page. */
const SCALES_SHOWN = 3;
/** A press that moves less than this is a click, not the start of a drag, pixels. */
const DRAG_FROM = 4;
const barsWords = (n: number): string => `${String(n)} bar${n === 1 ? "" : "s"}`;

/** What a drag keeps between its events: nothing of it is in React's state, so that a move draws no chord but the one dragged. */
interface Drag {
  id: string;
  pointer: number;
  index: number;
  startX: number;
  startY: number;
  /** Where every chord was when the press began. */
  cells: Cell[];
  lane: DOMRect;
  active: boolean;
  to: number;
}

interface CellProps {
  chord: ProgressionChordState;
  index: number;
  hintId: string;
  dragging: boolean;
  commands: LaneCommands;
  grip: {
    down(e: PointerEvent<HTMLButtonElement>, id: string, index: number): void;
    move(e: PointerEvent<HTMLButtonElement>): void;
    up(e: PointerEvent<HTMLButtonElement>): void;
    cancel(): void;
    key(e: KeyboardEvent<HTMLButtonElement>, id: string, name: string, index: number): void;
  };
}

const ChordCell = memo(function ChordCell({ chord, index, hintId, dragging, commands, grip }: CellProps): ReactNode {
  const { id, name, diagram } = chord;
  return (
    <li className="lib-cell" data-cell={id} data-dragging={dragging ? "" : undefined}>
      <div className="lib-cell-head">
        <span className="lib-numeral" data-part="numeral">
          {chord.numeral}
        </span>
        <Button
          aria-label={`Move ${name}`}
          aria-describedby={hintId}
          data-grip={id}
          onPointerDown={(e) => grip.down(e, id, index)}
          onPointerMove={grip.move}
          onPointerUp={grip.up}
          onPointerCancel={grip.cancel}
          onKeyDown={(e) => grip.key(e, id, name, index)}
        >
          Move
        </Button>
      </div>
      <h3 className={diagram === null ? "lib-chord-name" : "op-hidden"} data-part="chord-name">
        {name}
      </h3>
      {diagram === null ? <p className="lib-line">No voicing in this tuning.</p> : <ChordDiagram vm={diagram} />}
      <div className="lib-bars" role="group" aria-label={`Bars for ${name}`}>
        <Button aria-label={`Fewer bars for ${name}`} aria-disabled={chord.bars <= MIN_BARS ? true : undefined} onClick={() => chord.bars > MIN_BARS && commands.setBars(id, chord.bars - 1)}>
          {"\u2212"}
        </Button>
        <output aria-live="off">{barsWords(chord.bars)}</output>
        <Button aria-label={`More bars for ${name}`} aria-disabled={chord.bars >= MAX_BARS ? true : undefined} onClick={() => chord.bars < MAX_BARS && commands.setBars(id, chord.bars + 1)}>
          +
        </Button>
      </div>
      <div className="lib-voicing">
        <Button aria-label={`Next voicing for ${name}`} disabled={diagram === null} onClick={() => commands.cycleVoicing(id)}>
          Next voicing
        </Button>
        <Checkbox label="Lock" aria-label={`Lock voicing for ${name}`} checked={chord.locked} disabled={diagram === null} onChange={(on) => commands.lockVoicing(id, on)} />
      </div>
      <div className="lib-remove">
        <Button aria-label={`Remove ${name}`} onClick={() => commands.removeChord(id)}>
          {"\u00d7"}
        </Button>
      </div>
      {chord.scales.length === 0 ? null : (
        <p className="lib-scales">
          <span className="lib-fact-label">Scales </span>
          {chord.scales.slice(0, SCALES_SHOWN).map((s) => (
            <span key={s} data-part="scale">
              {s}
            </span>
          ))}
        </p>
      )}
    </li>
  );
});

export interface ChordLaneProps {
  chords: readonly ProgressionChordState[];
  commands: LaneCommands;
  /** Said to the player after a chord has moved. */
  onMoved(words: string): void;
}

/**
 * The chords in order. A chord moves by dragging its Move button, or by the arrow keys
 * (Home and End go to the ends) while that button has the focus.
 */
export function ChordLane({ chords, commands, onMoved }: ChordLaneProps): ReactNode {
  const hint = useId();
  const list = useRef<HTMLOListElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const focusAfter = useRef<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const latest = useRef({ chords, commands, onMoved });
  useLayoutEffect(() => {
    latest.current = { chords, commands, onMoved };
  });

  // A moved chord is a node that was taken out and put back, which drops the focus.
  useLayoutEffect(() => {
    const id = focusAfter.current;
    if (id === null) return;
    focusAfter.current = null;
    list.current?.querySelector<HTMLElement>(`[data-grip="${CSS.escape(id)}"]`)?.focus();
  }, [chords]);

  const grip = useMemo<CellProps["grip"]>(() => {
    const element = (id: string): HTMLElement | null => list.current?.querySelector<HTMLElement>(`[data-cell="${CSS.escape(id)}"]`) ?? null;
    const finish = (): Drag | null => {
      const d = drag.current;
      drag.current = null;
      if (d === null) return null;
      const el = element(d.id);
      if (el !== null) el.style.transform = "";
      if (mark.current !== null) mark.current.hidden = true;
      setDragging(null);
      return d;
    };
    return {
      down(e, id, index) {
        const ol = list.current;
        if (e.button !== 0 || ol === null) return;
        const cells = [...ol.querySelectorAll<HTMLElement>("[data-cell]")].map((el): Cell => {
          const r = el.getBoundingClientRect();
          return { id: el.dataset.cell ?? "", x: r.left, y: r.top, width: r.width, height: r.height };
        });
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { id, pointer: e.pointerId, index, startX: e.clientX, startY: e.clientY, cells, lane: ol.getBoundingClientRect(), active: false, to: index };
      },
      move(e) {
        const d = drag.current;
        if (d === null || e.pointerId !== d.pointer) return;
        const [dx, dy] = [e.clientX - d.startX, e.clientY - d.startY];
        if (!d.active) {
          if (Math.hypot(dx, dy) < DRAG_FROM) return;
          d.active = true;
          setDragging(d.id);
        }
        const el = element(d.id);
        if (el !== null) el.style.transform = `translate(${String(dx)}px, ${String(dy)}px)`;
        d.to = dropIndex({ x: e.clientX, y: e.clientY }, d.cells, d.id);
        // A bar in the gap the chord will land in.
        const others = d.cells.filter((c) => c.id !== d.id);
        const at = others[Math.min(d.to, others.length - 1)];
        const m = mark.current;
        if (m === null || at === undefined) return;
        const left = (d.to < others.length ? at.x - 8 : at.x + at.width + 8) - d.lane.left;
        m.hidden = false;
        m.style.left = `${String(left)}px`;
        m.style.top = `${String(at.y - d.lane.top)}px`;
        m.style.height = `${String(at.height)}px`;
      },
      up(e) {
        if (drag.current?.pointer !== e.pointerId) return;
        const d = finish();
        if (d === null || !d.active || d.to === d.index) return;
        const { chords: now, commands: c, onMoved: say } = latest.current;
        focusAfter.current = d.id;
        c.reorder(d.id, d.to);
        const name = now.find((x) => x.id === d.id)?.name ?? "";
        say(movedWords(name, d.to, now.length));
      },
      cancel() {
        finish();
      },
      key(e, id, name, index) {
        if (e.key === "Escape" && drag.current !== null) {
          finish();
          return;
        }
        const { chords: now, commands: c, onMoved: say } = latest.current;
        const to = keyMove(e.key, index, now.length);
        if (to === null) return;
        e.preventDefault();
        focusAfter.current = id;
        c.reorder(id, to);
        say(movedWords(name, to, now.length));
      },
    };
  }, []);

  return (
    <div className="lib-lane-wrap">
      <p id={hint} className="op-hidden">
        Drag it, or press the left and right arrow keys, to move this chord.
      </p>
      <ol ref={list} className="lib-lane" aria-label="Chords in order">
        {chords.map((chord, i) => (
          <ChordCell key={chord.id} chord={chord} index={i} hintId={hint} dragging={dragging === chord.id} commands={commands} grip={grip} />
        ))}
      </ol>
      <div ref={mark} className="lib-drop-mark" aria-hidden="true" hidden />
    </div>
  );
}
