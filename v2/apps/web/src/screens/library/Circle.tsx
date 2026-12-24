import { useId, useRef, useState, useSyncExternalStore, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { Disclosure } from "../../design";
import type { CircleWedge } from "../../session";

/** A window lower than this keeps the circle folded away: it would push the progression out of sight. */
const SHORT_QUERY = "(max-height: 499px)";

const subscribe = (listener: () => void): (() => void) => {
  const query = window.matchMedia(SHORT_QUERY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};
const useShort = (): boolean => useSyncExternalStore(subscribe, () => window.matchMedia(SHORT_QUERY).matches, () => false);

// The drawing, in its own units (one is a pixel at its size with a mouse). Every ring is at least 40 deep, and the
// narrowest wedge still holds a circle of 24 across.
const SIZE = 320;
const MIDDLE = SIZE / 2;
const RADII = { major: [118, 158], minor: [78, 118], dim: [36, 78] } as const;
const LABEL_AT = { major: 138, minor: 98, dim: 60 } as const;
const RINGS = ["major", "minor", "dim"] as const;

const point = (radius: number, degrees: number): string => {
  const a = (degrees * Math.PI) / 180;
  return `${(MIDDLE + radius * Math.sin(a)).toFixed(2)} ${(MIDDLE - radius * Math.cos(a)).toFixed(2)}`;
};

/** One wedge, `inset` units inside its own edges. */
function wedgePath(ring: CircleWedge["ring"], at: number, inset = 0): string {
  const inner = RADII[ring][0] + inset;
  const outer = RADII[ring][1] - inset;
  // The same distance in from the straight edges, as an angle at the inner and at the outer arc.
  const [inBy, outBy] = [inner, outer].map((r) => (inset / r) * (180 / Math.PI)) as [number, number];
  const from = at * 30 - 15;
  const to = at * 30 + 15;
  return `M ${point(outer, from + outBy)} A ${String(outer)} ${String(outer)} 0 0 1 ${point(outer, to - outBy)} L ${point(inner, to - inBy)} A ${String(inner)} ${String(inner)} 0 0 0 ${point(inner, from + inBy)} Z`;
}

const isControl = (w: CircleWedge): boolean => w.chord !== null || w.moveTo !== null;

const nameOf = (w: CircleWedge): string => (w.chord === null ? `${w.words}, move to this key` : `${w.words}, ${w.chord.numeral}, add to the progression`);

/**
 * Where an arrow key or Home leads from the wedge `from` (an index into `wedges`), or `from` when it leads nowhere.
 * Left and right go round a ring, up (outward) and down (inward) between rings. A wedge that is not a control is
 * passed over: going between rings lands on the nearest one that is.
 */
export function circleStep(wedges: readonly CircleWedge[], from: number, key: string): number {
  const here = wedges[from];
  if (here === undefined) return from;
  if (key === "Home") {
    const home = wedges.findIndex((w) => w.home);
    return home < 0 ? from : home;
  }
  const find = (ring: CircleWedge["ring"], at: number): number => wedges.findIndex((w) => w.ring === ring && w.at === (at + 12) % 12 && isControl(w));
  if (key === "ArrowLeft" || key === "ArrowRight") {
    const by = key === "ArrowRight" ? 1 : -1;
    for (let n = 1; n < 12; n++) {
      const next = find(here.ring, here.at + by * n);
      if (next >= 0) return next;
    }
    return from;
  }
  if (key !== "ArrowUp" && key !== "ArrowDown") return from;
  const ring = RINGS[RINGS.indexOf(here.ring) + (key === "ArrowUp" ? -1 : 1)];
  if (ring === undefined) return from;
  for (let n = 0; n <= 6; n++) {
    for (const at of [here.at + n, here.at - n]) {
      const next = find(ring, at);
      if (next >= 0) return next;
    }
  }
  return from;
}

export interface CircleProps {
  wedges: readonly CircleWedge[];
  /** The key in words: "A minor". */
  keyLabel: string;
  /** A chord of the key was pressed. */
  onAdd(chord: string): void;
  /** Another major or minor was pressed; `words` is the key it names. */
  onMove(to: NonNullable<CircleWedge["moveTo"]>, words: string): void;
}

/** The circle of fifths with the chords of the key lit, and what a press on it does. */
export function Circle({ wedges, keyLabel, onAdd, onMove }: CircleProps): ReactNode {
  const short = useShort();
  const heading = useId();
  const items = useRef<(SVGGElement | null)[]>([]);
  // The wedge the focus was last on while it is in the circle: the one stop for Tab. Outside, the key's own chord is.
  const [at, setAt] = useState<number | null>(null);
  const held = at === null ? undefined : wedges[at];
  const home = wedges.findIndex((w) => w.home);
  const stop = held !== undefined && isControl(held) ? at : home >= 0 ? home : wedges.findIndex(isControl);

  const press = (w: CircleWedge): void => {
    if (w.chord !== null) onAdd(w.chord.name);
    else if (w.moveTo !== null) onMove(w.moveTo, w.words);
  };
  const keys = (e: KeyboardEvent, i: number, w: CircleWedge): void => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      press(w);
      return;
    }
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home"].includes(e.key)) return;
    e.preventDefault();
    items.current[circleStep(wedges, i, e.key)]?.focus();
  };
  const left = (e: FocusEvent<SVGSVGElement>): void => {
    if (!e.currentTarget.contains(e.relatedTarget)) setAt(null);
  };

  const body = (
    <div className="lib-circle">
      <svg className="lib-circle-drawing" viewBox={`0 0 ${String(SIZE)} ${String(SIZE)}`} role="group" aria-label="Circle of fifths" onBlur={left}>
        {wedges.map((w, i) => {
          const control = isControl(w);
          return (
            <g
              key={`${w.ring}-${String(w.at)}`}
              ref={(el) => {
                items.current[i] = el;
              }}
              className="lib-wedge"
              data-ring={w.ring}
              data-lit={w.home ? "home" : w.chord !== null ? "key" : undefined}
              {...(control
                ? {
                    role: "button",
                    tabIndex: i === stop ? 0 : -1,
                    "aria-label": nameOf(w),
                    onFocus: () => setAt(i),
                    onKeyDown: (e: KeyboardEvent) => keys(e, i, w),
                    onClick: () => {
                      // Not every browser focuses a drawing on a click.
                      items.current[i]?.focus({ preventScroll: true });
                      press(w);
                    },
                  }
                : { "aria-hidden": true })}
            >
              <path className="lib-wedge-face" d={wedgePath(w.ring, w.at)} />
              {control ? <path className="lib-wedge-ring" d={wedgePath(w.ring, w.at, 3.5)} /> : null}
              <text x={point(LABEL_AT[w.ring], w.at * 30).split(" ")[0]} y={point(LABEL_AT[w.ring], w.at * 30).split(" ")[1]} textAnchor="middle" dominantBaseline="central" aria-hidden="true">
                {w.text}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="lib-circle-words">
        {short ? null : (
          <h2 id={heading} className="lib-sub">
            Circle of fifths
          </h2>
        )}
        <p>Majors on the outside, their relative minors inside them, the diminished chord in the middle.</p>
        <p>
          <span className="lib-circle-swatch" aria-hidden="true" />
          {`The lit chords belong to ${keyLabel}, its own chord in black. Press one to add it.`}
        </p>
        <p>Press any other major or minor to move the key there; the chords above follow.</p>
        <p>{"Capital numerals are major, small ones minor, °\u00a0diminished."}</p>
      </div>
    </div>
  );

  return short ? <Disclosure summary="Circle of fifths">{body}</Disclosure> : <section aria-labelledby={heading}>{body}</section>;
}
