import type { MarkerColorKey, MarkerVM, NeckVM } from "@gt/contracts";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useScale } from "../../design";
import { leastHeight, mostHeight, NeckView, type NeckFollow } from "../../neck";
import { useJam, type JamNeckState, type JamNote } from "../../session";
import { areaOf, placeOn, USUAL_HEIGHT } from "./ProgressionNeck";

/** The root of now stands out, the rest of its chord is in the one color of a chord, and the next chord's triad waits beside it. */
const COLOR_OF: Readonly<Record<JamNote["is"], MarkerColorKey>> = { root: "role:root", chord: "inversion:0", scale: "role:scaleTone", coming: "role:chordTone" };

const keyOf = (note: JamNote): string => `${note.is}:${String(note.string)}:${String(note.fret)}`;

function markersOf(neck: NeckVM, notes: readonly JamNote[]): MarkerVM[] {
  return notes.flatMap((note, z) => {
    const at = placeOn(neck, note.string, note.fret);
    if (at === null) return [];
    const coming = note.is === "coming";
    return [
      {
        key: keyOf(note),
        kind: coming ? "visiting" : "context",
        ...(coming ? { tier: "dimmed" as const } : {}),
        string: note.string,
        fret: note.fret,
        rest: at,
        displacement: { along: 0, across: 0 },
        at,
        role: note.is === "root" ? "root" : note.is === "scale" ? "scaleTone" : "chordTone",
        colorKey: COLOR_OF[note.is],
        shape: "circle",
        label: note.label,
        a11yLabel: "",
        z,
      } satisfies MarkerVM,
    ];
  });
}

function followOf(neck: NeckVM, { notes, elsewhere, goals, moves, solo }: JamNeckState): NeckFollow {
  return {
    quiet: new Set(notes.filter((n) => n.is === "scale").map(keyOf)),
    solo: solo.flatMap(({ string, fret }) => placeOn(neck, string, fret) ?? []),
    dots: elsewhere.flatMap(({ string, fret }) => placeOn(neck, string, fret) ?? []),
    landings: goals.flatMap(({ string, fret, label, held }) => {
      const at = placeOn(neck, string, fret);
      return at === null ? [] : [{ at, label, held }];
    }),
    moves: moves.flatMap((move) => {
      const [from, to] = [placeOn(neck, move.from.string, move.from.fret), placeOn(neck, move.to.string, move.to.fret)];
      return from === null || to === null ? [] : [{ from, to }];
    }),
  };
}

/**
 * The neck that goes with the band: the notes of the chord that sounds, the scale round them, and where to land on the
 * next chord. It is drawn once for a chord; the lines that close round the landings are moved by the page. For sight
 * only: the same is under it in words.
 */
export function JamNeck(): ReactNode {
  const shown = useJam((s) => s.neck);
  const title = useJam((s) => s.heading);
  const scaleOf = useScale();
  const host = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 640, height: 0 });
  useLayoutEffect(() => {
    const el = host.current;
    if (el === null) return;
    const read = (): void => {
      const { width, height } = el.getBoundingClientRect();
      const next = { width: Math.floor(width), height: Math.floor(height) };
      setRoom((was) => (was.width === next.width && was.height === next.height ? was : next));
    };
    read();
    const watcher = new ResizeObserver(read);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);
  const neck = shown?.neck ?? null;
  const markers = useMemo(() => (neck === null || shown === null ? [] : markersOf(neck, shown.notes)), [neck, shown]);
  const follow = useMemo(() => (neck === null || shown === null ? undefined : followOf(neck, shown)), [neck, shown]);
  const [from, to] = [shown?.from ?? 0, shown?.to ?? 0];
  const outline = useMemo(() => (neck === null ? [] : areaOf(neck, { from, to })), [neck, from, to]);
  const least = neck === null ? 0 : leastHeight(neck.strings);
  const height = neck === null ? 0 : Math.max(least, Math.min(mostHeight(neck.strings) * scaleOf, room.height));
  const scale = Math.max(1, Math.min(scaleOf, height / USUAL_HEIGHT));
  return (
    <>
      <div ref={host} className="jam-neck" data-part="jam-neck" aria-hidden="true" style={{ minHeight: least }}>
        {neck === null || room.height === 0 ? null : (
          <NeckView
            neck={neck}
            markers={markers}
            strings={neck.stringLines}
            size={{ width: Math.floor(room.width / scale), height: height / scale }}
            scale={scale}
            title={title}
            mode="explore"
            openGround={false}
            outline={outline}
            outlineForm="band"
            follow={follow}
          />
        )}
      </div>
      {shown === null ? (
        <p data-part="no-box">The scale has no boxes in this tuning. The chords are above, and the band plays on.</p>
      ) : (
        <p className="op-hidden" data-part="neck-words">
          {shown.words}
        </p>
      )}
    </>
  );
}
