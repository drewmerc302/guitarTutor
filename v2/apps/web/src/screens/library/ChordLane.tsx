import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { ChordDiagramVM } from "@gt/contracts";
import { Button, Toggle } from "../../design";
import { ChordDiagram } from "../../parts";
import type { LibraryCommands, ProgressionChordState } from "../../session";
import { dropIndex, edgeWords, keyEdge, keyMove, movedWords, type Cell } from "./reorder";

export type LaneCommands = Pick<LibraryCommands, "setBars" | "reorder" | "cycleVoicing" | "lockVoicing" | "removeChord">;

const MIN_BARS = 1;
const MAX_BARS = 16;
/** Scales listed under a chord, best first: the rest would make every chord as tall as a page. */
const SCALES_SHOWN = 3;
/** A press that moves less than this is a click, not the start of a drag, pixels. */
const DRAG_FROM = 4;
const barsWords = (n: number): string => `${String(n)} bar${n === 1 ? "" : "s"}`;
const leftWords = (n: number): string => (n === 0 ? "No chords left." : `${String(n)} chord${n === 1 ? "" : "s"} left.`);
/** How long a chord takes to glide to its new place, milliseconds (04 section 7). */
const GLIDE_MS = 200;
/** Which of a chord's controls takes the focus when the chord has moved. */
type Part = "grip" | "earlier" | "later";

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

/** Where each chord is drawn, from the corner of the lane, so that a scroll in between counts for nothing. */
type Places = ReadonlyMap<string, { x: number; y: number }>;

const cellsOf = (lane: HTMLElement | null): HTMLElement[] => (lane === null ? [] : [...lane.querySelectorAll<HTMLElement>("[data-cell]")]);

/** The places as they are on the screen now, with a glide or a drag that is under way. */
function placesOf(lane: HTMLElement | null): Places {
  const corner = lane?.getBoundingClientRect();
  return new Map(
    cellsOf(lane).map((el) => {
      const r = el.getBoundingClientRect();
      return [el.dataset.cell ?? "", { x: r.left - (corner?.left ?? 0), y: r.top - (corner?.top ?? 0) }];
    }),
  );
}

const stopGlides = (lane: HTMLElement | null): void => {
  for (const el of cellsOf(lane)) for (const a of el.getAnimations()) a.cancel();
};

/** Each chord goes from where it was to where it is now; at once for a player who asks for less motion. */
function glide(lane: HTMLElement | null, from: Places): void {
  stopGlides(lane);
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const to = placesOf(lane);
  for (const el of cellsOf(lane)) {
    const [a, b] = [from.get(el.dataset.cell ?? ""), to.get(el.dataset.cell ?? "")];
    if (a === undefined || b === undefined || Math.hypot(a.x - b.x, a.y - b.y) < 1) continue;
    el.animate([{ translate: `${String(a.x - b.x)}px ${String(a.y - b.y)}px` }, { translate: "0 0" }], { duration: GLIDE_MS, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
  }
}

/** What the controls of a chord do. The same object for as long as the lane lives. */
interface Act {
  bars(id: string, name: string, bars: number): void;
  cycle(id: string): void;
  lock(id: string, name: string, diagram: ChordDiagramVM | null, on: boolean): void;
  remove(id: string, name: string, index: number): void;
  shift(id: string, name: string, index: number, by: -1 | 1): void;
}

interface CellProps {
  chord: ProgressionChordState;
  index: number;
  count: number;
  hintId: string;
  dragging: boolean;
  act: Act;
  grip: {
    down(e: PointerEvent<HTMLButtonElement>, id: string, index: number): void;
    move(e: PointerEvent<HTMLButtonElement>): void;
    up(e: PointerEvent<HTMLButtonElement>): void;
    cancel(): void;
    key(e: KeyboardEvent<HTMLButtonElement>, id: string, name: string, index: number): void;
  };
}

const ChordCell = memo(function ChordCell({ chord, index, count, hintId, dragging, act, grip }: CellProps): ReactNode {
  const { id, name, diagram } = chord;
  // The place is in every name, so that five buttons "Remove C" are not five of the same.
  const at = `${name}, chord ${String(index + 1)} of ${String(count)}`;
  return (
    <li className="lib-cell" data-cell={id} data-dragging={dragging ? "" : undefined}>
      <span className="lib-numeral" data-part="numeral">
        {chord.numeral}
      </span>
      <div className="lib-cell-actions">
        <Button
          aria-label={`Move ${at}`}
          aria-describedby={hintId}
          data-grip={id}
          data-focus="grip"
          onPointerDown={(e) => grip.down(e, id, index)}
          onPointerMove={grip.move}
          onPointerUp={grip.up}
          onPointerCancel={grip.cancel}
          onKeyDown={(e) => grip.key(e, id, name, index)}
        >
          Move
        </Button>
        <Button aria-label={`Remove ${at}`} onClick={() => act.remove(id, name, index)}>
          Remove
        </Button>
      </div>
      <div className="lib-shift">
        <Button aria-label={`Earlier: ${at}`} data-focus="earlier" aria-disabled={index === 0 ? true : undefined} onClick={() => act.shift(id, name, index, -1)}>
          Earlier
        </Button>
        <Button aria-label={`Later: ${at}`} data-focus="later" aria-disabled={index === count - 1 ? true : undefined} onClick={() => act.shift(id, name, index, 1)}>
          Later
        </Button>
      </div>
      <h3 className={diagram === null ? "lib-chord-name" : "op-hidden"} data-part="chord-name">
        {name}
      </h3>
      {diagram === null ? <p className="lib-line">No voicing in this tuning.</p> : <ChordDiagram vm={diagram} />}
      <div className="lib-bars" role="group" aria-label={`Bars for ${at}`}>
        <Button aria-label={`Minus, fewer bars for ${at}`} aria-disabled={chord.bars <= MIN_BARS ? true : undefined} onClick={() => chord.bars > MIN_BARS && act.bars(id, name, chord.bars - 1)}>
          {"\u2212"}
        </Button>
        <span data-part="bars">{barsWords(chord.bars)}</span>
        <Button aria-label={`Plus, more bars for ${at}`} aria-disabled={chord.bars >= MAX_BARS ? true : undefined} onClick={() => chord.bars < MAX_BARS && act.bars(id, name, chord.bars + 1)}>
          +
        </Button>
      </div>
      <div className="lib-voicing">
        <Button aria-label={`Next voicing for ${at}`} disabled={diagram === null} onClick={() => act.cycle(id)}>
          Next voicing
        </Button>
        <Toggle label="Lock" aria-label={`Lock voicing for ${at}, ${chord.locked ? "on" : "off"}`} checked={chord.locked} disabled={diagram === null} onChange={(on) => act.lock(id, name, diagram, on)} />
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
  /** Said to the player: a chord has moved, lasts longer, has another voicing, or is gone. */
  say(words: string): void;
  /** The last chord was removed: the lane is gone, and the focus has to go somewhere. */
  onEmptied(): void;
}

/**
 * The chords in order. A chord moves by dragging its Move button, by the arrow keys
 * (Home and End go to the ends) while that button has the focus, or by its Earlier and
 * Later buttons.
 */
export function ChordLane({ chords, commands, say, onEmptied }: ChordLaneProps): ReactNode {
  const hint = useId();
  const list = useRef<HTMLOListElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const focusAfter = useRef<{ id: string; part: Part } | null>(null);
  /** Where the chords were before a move, for the glide to their new places once they are drawn there. */
  const before = useRef<Places | null>(null);
  /** The chord whose voicing was just changed: what it is now is said when the new state arrives. */
  const cycled = useRef<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const latest = useRef({ chords, commands, say, onEmptied });
  useLayoutEffect(() => {
    latest.current = { chords, commands, say, onEmptied };
  });

  // A moved chord is a node that was taken out and put back, which drops the focus.
  useLayoutEffect(() => {
    const want = focusAfter.current;
    if (want === null) return;
    focusAfter.current = null;
    list.current?.querySelector<HTMLElement>(`[data-cell="${CSS.escape(want.id)}"] [data-focus="${want.part}"]`)?.focus();
  }, [chords]);

  useLayoutEffect(() => {
    const from = before.current;
    before.current = null;
    if (from !== null) glide(list.current, from);
  }, [chords]);

  useEffect(() => {
    const id = cycled.current;
    if (id === null) return;
    cycled.current = null;
    const chord = chords.find((c) => c.id === id);
    if (chord?.diagram) latest.current.say(`${chord.name}, voicing ${String(chord.diagram.index)} of ${String(chord.diagram.count)}${chord.locked ? ", locked" : ""}.`);
  }, [chords]);

  const act = useMemo<Act>(
    () => ({
      bars(id, name, bars) {
        latest.current.commands.setBars(id, bars);
        latest.current.say(`${name}, ${barsWords(bars)}.`);
      },
      cycle(id) {
        cycled.current = id;
        latest.current.commands.cycleVoicing(id);
      },
      lock(id, name, diagram, on) {
        latest.current.commands.lockVoicing(id, on);
        latest.current.say(on && diagram !== null ? `${name}, voicing ${String(diagram.index)} of ${String(diagram.count)}, locked.` : `${name}, voicing unlocked.`);
      },
      remove(id, name, index) {
        const { chords: now, commands: c, say: tell, onEmptied: emptied } = latest.current;
        const next = now[index + 1] ?? now[index - 1];
        focusAfter.current = next === undefined ? null : { id: next.id, part: "grip" };
        c.removeChord(id);
        tell(`Removed ${name}. ${leftWords(now.length - 1)}`);
        if (next === undefined) emptied();
      },
      shift(id, name, index, by) {
        const { chords: now, commands: c, say: tell } = latest.current;
        const to = index + by;
        if (to < 0 || to >= now.length) {
          tell(edgeWords(name, by < 0 ? "first" : "last"));
          return;
        }
        focusAfter.current = { id, part: by < 0 ? "earlier" : "later" };
        before.current = placesOf(list.current);
        c.reorder(id, to);
        tell(movedWords(name, to, now.length));
      },
    }),
    [],
  );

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
    /** The press ends with the order as it was: a chord that was dragged goes back to its place. */
    const giveUp = (): void => {
      const from = placesOf(list.current);
      if (finish()?.active === true) glide(list.current, from);
    };
    return {
      down(e, id, index) {
        const ol = list.current;
        if (e.button !== 0 || ol === null) return;
        // The places a drag is measured by are those the chords rest in.
        stopGlides(ol);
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
        const now = drag.current;
        if (now?.pointer !== e.pointerId) return;
        if (!now.active || now.to === now.index) {
          giveUp();
          return;
        }
        const from = placesOf(list.current);
        const d = finish();
        if (d === null) return;
        before.current = from;
        const { chords: all, commands: c, say: tell } = latest.current;
        focusAfter.current = { id: d.id, part: "grip" };
        c.reorder(d.id, d.to);
        const name = all.find((x) => x.id === d.id)?.name ?? "";
        tell(movedWords(name, d.to, all.length));
      },
      cancel() {
        giveUp();
      },
      key(e, id, name, index) {
        if (e.key === "Escape" && drag.current !== null) {
          giveUp();
          return;
        }
        const { chords: now, commands: c, say: tell } = latest.current;
        const to = keyMove(e.key, index, now.length);
        if (to === null) {
          // At an end, the keys that push past it say so instead of staying silent.
          const edge = keyEdge(e.key, index, now.length);
          if (edge === null) return;
          e.preventDefault();
          tell(edgeWords(name, edge));
          return;
        }
        e.preventDefault();
        focusAfter.current = { id, part: "grip" };
        c.reorder(id, to);
        tell(movedWords(name, to, now.length));
      },
    };
  }, []);

  return (
    <div className="lib-lane-wrap">
      <p id={hint} className="op-hidden">
        Drag it, or press the left and right arrow keys, Home or End, to move this chord.
      </p>
      <ol ref={list} className="lib-lane" aria-label="Chords in order">
        {chords.map((chord, i) => (
          <ChordCell key={chord.id} chord={chord} index={i} count={chords.length} hintId={hint} dragging={dragging === chord.id} act={act} grip={grip} />
        ))}
      </ol>
      <div ref={mark} className="lib-drop-mark" aria-hidden="true" hidden />
    </div>
  );
}
