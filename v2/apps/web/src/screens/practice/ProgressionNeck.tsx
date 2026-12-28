import type { ChordDiagramVM, MarkerVM, NeckVM, Point } from "@gt/contracts";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useScale } from "../../design";
import { leastHeight, mostHeight, NeckView } from "../../neck";
import type { PracticeState } from "../../session";
import { useWidth } from "./useWidth";

type StrumProgression = NonNullable<PracticeState["strumming"]["progression"]>;
type StrumChordState = StrumProgression["chords"][number];

/** The least the two chords keep of the height before the neck gets any, and the gap between them, in pixels of the window: the cards do not grow with the UI scale. */
const CARDS_LEAST = 300;
const GAP = 16;
/** Narrower than this the 15 frets are too close for their markers. */
const LEAST_WIDTH = 720;
/** From this height on the neck is drawn larger, up to the UI scale, rather than its strings further apart. */
const USUAL_HEIGHT = 260;

/** How high the neck under the chords is, in pixels of the window: what they leave of the room, and 0 where that is too little for one. */
export function useNeckHeight(strings: number): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const scale = useScale();
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const read = (): void => {
      const { width, height: room } = el.getBoundingClientRect();
      const left = Math.floor(room) - CARDS_LEAST - GAP;
      const least = leastHeight(strings);
      // The chords get as much as the neck does of what is over.
      const own = Math.min(mostHeight(strings) * scale, Math.floor(least + (left - least) / 2));
      setHeight(left < least || width < LEAST_WIDTH ? 0 : own);
    };
    read();
    const watcher = new ResizeObserver(read);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [strings, scale]);
  return [ref, height];
}

interface Held {
  string: number;
  fret: number;
  root: boolean;
  finger: string | null;
}

/** The notes of a diagram by string and fret. */
function heldIn(diagram: ChordDiagramVM | null): Held[] {
  if (diagram === null) return [];
  return [
    ...diagram.dots.map((d) => ({ string: d.string, fret: Math.max(1, diagram.baseFret) + d.row - 1, root: d.isRoot, finger: d.finger === undefined ? null : String(d.finger) })),
    ...diagram.open.map((string) => ({ string, fret: 0, root: false, finger: null })),
  ];
}

/** Where a string is held at a fret, in the unit box of the neck. */
function placeOn(neck: NeckVM, string: number, fret: number): Point | null {
  const y = neck.stringLines.find((s) => s.string === string)?.line.from.y;
  const open = neck.openColumn;
  const x = fret === 0 ? (open === null ? undefined : open.x + open.w / 2) : neck.fretNumbers.find((n) => n.fret === fret)?.at.x;
  return x === undefined || y === undefined ? null : { x, y };
}

function markersOf(neck: NeckVM, notes: readonly Held[], kind: MarkerVM["kind"], z: number): MarkerVM[] {
  return notes.flatMap(({ string, fret, root, finger }) => {
    const at = placeOn(neck, string, fret);
    if (at === null) return [];
    return [
      {
        key: `${kind}:${String(string)}:${String(fret)}`,
        kind,
        string,
        fret,
        rest: at,
        displacement: { along: 0, across: 0 },
        at,
        role: root ? "root" : "chordTone",
        colorKey: root ? "role:root" : "role:chordTone",
        shape: "circle",
        label: finger,
        a11yLabel: "",
        z,
      },
    ];
  });
}

/** The frets of the chosen part of the neck, over every string, from the nut or the wire before its first fret. */
function areaOf(neck: NeckVM, { from, to }: { from: number; to: number }): Point[][] {
  const wire = (fret: number): number | undefined => (fret === 0 ? neck.nut?.line.from.x : neck.fretWires.find((w) => w.fret === fret)?.line.from.x);
  const [a, b] = [wire(from - 1), wire(to)];
  if (a === undefined || b === undefined) return [];
  return [[{ x: a, y: 0 }, { x: b, y: 0 }, { x: b, y: 1 }, { x: a, y: 1 }]];
}

/**
 * The chord to play now on the neck, by its fingers, and the one that comes next, dashed; a note they share is drawn
 * once. For sight only: the diagrams over it say the same shapes in words.
 */
export function ProgressionNeck({
  progression,
  now,
  next,
  sounding,
  height,
}: {
  readonly progression: StrumProgression;
  readonly now: StrumChordState;
  readonly next: StrumChordState | null;
  readonly sounding: boolean;
  /** In pixels of the window. */
  readonly height: number;
}): ReactNode {
  const { neck, area } = progression;
  const scale = Math.max(1, Math.min(useScale(), height / USUAL_HEIGHT));
  const [host, width] = useWidth<HTMLDivElement>();
  const markers = useMemo(() => {
    const here = heldIn(now.diagram);
    const then = heldIn(next?.diagram ?? null).filter((n) => !here.some((h) => h.string === n.string && h.fret === n.fret));
    return [...markersOf(neck, then, "visiting", 1), ...markersOf(neck, here, "context", 2)];
  }, [neck, now, next]);
  const outline = useMemo(() => areaOf(neck, area), [neck, area]);
  return (
    <div ref={host} className="practice-turn-neck" data-part="progression-neck" aria-hidden="true">
      <NeckView
        neck={neck}
        markers={markers}
        strings={neck.stringLines}
        size={{ width: Math.floor(width / scale), height: height / scale }}
        scale={scale}
        title={`${now.name} on the neck`}
        // In color while it sounds, as everywhere; all of its notes in one size, for they are one shape.
        mode={sounding ? "explore" : "play"}
        openGround={false}
        outline={outline}
        outlineForm="band"
      />
    </div>
  );
}
