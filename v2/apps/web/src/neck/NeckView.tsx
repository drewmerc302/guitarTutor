import type { BendGaugeVM, FretEventId, MarkerColorKey, MarkerKind, MarkerRole, MarkerShape, MarkerTier, MarkerVM, NeckVM, Point, StringVM } from "@gt/contracts";
import { memo, useId, useMemo, useRef, type ReactNode } from "react";
import { color, contrastRatio, font, rule, type Color, type InkPattern } from "../design";
import { fmt, inZOrder, pointsAttr, toPx, type Box, type Size } from "../reference/geometry";
import { linkArcVisible, trackFirstSeen, type LinkVia } from "../reference/linkArc";
import { NUT_HALF, mapLabels, shapeArea, type AreaForm } from "./area";
import { cameraMove, type CameraState } from "./camera";
import { linkCue, pulseScale } from "./cues";
import { amountPlace, badgeOffset, durationRadius, FRET_NUMBER_PX, labelLeast, labelPx, markerLimit, markerRadii, nutAt, numberAt, OPEN_BREAK, openAt, openRoom, pickHead, SLIP, soundingRings, soundingRoom, SPACING_USUAL, TIGHT_RING, neckBox, nutLast, shownFretNumbers, stringPoints, stringSpacing, stringWeight, toDrawing, type Disc, type MarkerRadii, type Neighbor, type SoundingRings } from "./layout";
import type { NeckGridOptions } from "./grid";
import { Landings, ScaleDots, SoloRings, type NeckFollow } from "./Landing";
import { markerLook, type MarkerLook, type NeckMode } from "./look";
import { useReducedMotion } from "./motion";
import { bendName, neckName } from "./names";
import { NeckGrid } from "./NeckGrid";

/**
 * The neck of direction B, Overprint. Draws the view-models it is given and
 * computes no music; put it inside an element of class `op`.
 */
export interface NeckViewProps {
  neck: NeckVM;
  markers: readonly MarkerVM[];
  strings: readonly StringVM[];
  /** Size of the drawing in the pixels of a window at the UI scale 1, normally `neckSize(neck, available)`. */
  size: Size;
  /** The UI scale S (CX-09): the drawing is shown this many times larger than `size`, everything in it with it. 1 when left out. */
  scale?: number | undefined;
  /** What the drawing shows, normally the lens title. Its accessible name is this and the frets in view; the markers inside carry their own. */
  title: string;
  mode: NeckMode;
  /** The numbers in the markers are fingers. */
  fingers?: boolean | undefined;
  /** Whether the open strings have a ground of their own. Left out, they have in every mode but that of a lens. */
  openGround?: boolean | undefined;
  /**
   * Wall-clock milliseconds, supplied each frame while playing: drives the
   * note-on pulse, the 120 ms link cues and the camera move. Left out (paused,
   * static) there is no pulse, link cues are always drawn and a new fret window
   * is there at once.
   */
  nowMs?: number | undefined;
  /**
   * Any value that changes with every seek and with every other piece: a fret
   * window that changes together with it is there at once instead of sliding in.
   */
  cut?: string | number | undefined;
  /** Gauges of the bends in progress: `MarkerVM` does not carry the amount ("full"), so it comes from here. */
  bends?: readonly BendGaugeVM[] | undefined;
  /** Events with vibrato: `MarkerVM` does not say so, and with reduced motion the wobble is replaced by a badge. */
  vibrato?: readonly FretEventId[] | undefined;
  /** Overrides the `prefers-reduced-motion` setting. */
  reducedMotion?: boolean | undefined;
  /**
   * Explore: the neck is one tab stop and a grid of strings and frets. The
   * arrow keys move, Enter or Space plays, a tap plays, and a screen reader is
   * given a row for every string with each position's name; the markers are
   * only drawn. Left out (Play), the markers are read out one by one.
   */
  grid?: NeckGridOptions | undefined;
  /** Explore: the cells of the current position, in the unit box of the neck. They are shaded under the frets, from the nut on. */
  outline?: readonly (readonly Point[])[] | undefined;
  /** Explore: how `outline` is shown, as the cells with a line round them (when left out) or as one band over every string. */
  outlineForm?: AreaForm | undefined;
  /** Explore: the cells of the next position, drawn dashed and not filled over `outline`. */
  nextOutline?: readonly (readonly Point[])[] | undefined;
  /** Explore: the markers, by `MarkerVM.key`, of notes in the next position only: each a plain ring. */
  plain?: ReadonlySet<string> | undefined;
  /** Explore: the markers, by `MarkerVM.key`, of the color notes of a blues box: each a small plain ring. */
  small?: ReadonlySet<string> | undefined;
  /** Explore: the markers, by `MarkerVM.key`, of the notes that are heard just now: each in the one ink of now, no smaller than at rest. */
  lit?: ReadonlySet<string> | undefined;
  /**
   * Explore: several boxes on one neck, each outlined and numbered beside the first string. The current one is `outline`,
   * and its name stands with its number where there is room; the others are dashed and not filled.
   */
  map?: readonly { number: number; label: string; current: boolean; outline: readonly (readonly Point[])[] }[] | undefined;
  /** Explore: barres, each one ink bar from the center of its first string to that of its last, over the strings and under the markers. For sight only. */
  bars?: readonly { from: Point; to: Point }[] | undefined;
  /** Explore: the pick order, a dashed line under the markers from note to note; the step marked `last` ends in an arrowhead. For sight only. */
  path?: readonly { from: Point; to: Point; last: boolean }[] | undefined;
  /** Explore: the neck goes with a song: the rest of its scale, and where to land on the next chord. */
  follow?: NeckFollow | undefined;
}

/** Moves text down so that its capitals, 0.8 em high, are centered on its position. */
const CENTRED = "0.4em";

interface TypeProps {
  part?: string;
  /** Accessible name, where the letters alone would not make sense; `null` hides them. */
  spoken?: string | null;
  px: number;
  fill: Color;
  weight?: number;
  x?: number;
  y?: number;
  /** Clears this many pixels of paper around the letters. */
  clear?: number;
  /** The color cleared round the letters, where it is not paper: a patterned ink keeps its pattern off them. */
  halo?: Color;
  children: string;
}

/** Text in the display face, centered on a point. */
function WoodType({ part, spoken, px, fill, weight = 800, x, y, clear, halo, children }: TypeProps): ReactNode {
  return (
    <text
      data-part={part}
      {...(spoken === undefined ? {} : spoken === null ? { "aria-hidden": true } : { role: "img", "aria-label": spoken })}
      x={x}
      y={y}
      dy={CENTRED}
      textAnchor="middle"
      fontFamily={font.display}
      fontSize={px}
      fontWeight={weight}
      fill={fill}
      {...(clear === undefined ? {} : { stroke: halo ?? color.paper, strokeWidth: 2 * clear, strokeLinejoin: "round", paintOrder: "stroke" })}
    >
      {children}
    </text>
  );
}

// ---------------------------------------------------------------------------
// Markers
// ---------------------------------------------------------------------------

/** The outline of a marker: a disc, or a diamond for a natural harmonic. */
function Body({ shape, r, ...rest }: { shape: MarkerShape; r: number; fill: string; [attr: string]: unknown }): ReactNode {
  if (shape !== "diamond") return <circle r={fmt(r)} {...rest} />;
  const d = fmt(r * 1.22);
  return <polygon points={`0,${-d} ${d},0 0,${d} ${-d},0`} strokeLinejoin="miter" {...rest} />;
}

/** Dash pattern of an outline. */
const dashOf = (dash: MarkerLook["dash"]): Record<string, string> =>
  dash === "dashed" ? { strokeDasharray: "7 4" } : dash === "dotted" ? { strokeDasharray: "0.1 5", strokeLinecap: "round" } : {};

const patternId = (prefix: string, pattern: InkPattern): string => `${prefix}-${pattern}`;

/** The patterns an ink can be printed in besides solid. */
const Patterns = memo(function Patterns({ prefix }: { prefix: string }) {
  const tile = (pattern: InkPattern, size: number, body: ReactNode): ReactNode => (
    <pattern id={patternId(prefix, pattern)} width={size} height={size} patternUnits="userSpaceOnUse">
      {body}
    </pattern>
  );
  return (
    <defs>
      {tile("halftone", 5, <circle cx={2.5} cy={2.5} r={1.3} fill={color.ink} />)}
      {tile("stripes", 5, <rect width={5} height={2} fill={color.ink} />)}
      {tile("grid", 6, <path d="M0,0.75 H6 M0.75,0 V6" stroke={color.ink} strokeWidth={1.5} fill="none" />)}
      {tile("half", 100, <rect y={0} width={100} height={50} fill={color.ink} />)}
    </defs>
  );
});

type Technique = "vibrato" | "hammer" | "pull" | "slide";
const TECHNIQUE_TEXT: Record<Exclude<Technique, "vibrato">, string> = { hammer: "H", pull: "P", slide: "S" };

/**
 * Primitive props only, so `memo` skips a marker whose view-model did not
 * change even though the view-model objects are new every frame: while a note
 * sounds only its own glyph is drawn again, not the context layer.
 */
interface GlyphProps {
  /** The number in the marker is the finger. */
  fingers: boolean;
  markerKey: string;
  kind: MarkerKind;
  tier: MarkerTier | undefined;
  shape: MarkerShape;
  role: MarkerRole;
  colorKey: MarkerColorKey;
  mode: NeckMode;
  plain: boolean | "small" | "lit" | "quiet";
  label: string | null;
  trill: boolean;
  technique: Technique | null;
  a11yLabel: string;
  string: number;
  fret: number;
  x: number;
  y: number;
  contextRadius: number;
  activeRadius: number;
  /** The most a marker and its rings may reach, in radius: half the space between the strings for most, the room it has for a sounding note; left out, no limit. */
  limit?: number | undefined;
  /** Drawn as where the strings are close (J78): thin edges, the print in register, the ring at the edge of the room. */
  tight: boolean;
  /** Where the finger badge stands from the marker; left out, under it and to the left. */
  badgeX?: number | undefined;
  badgeY?: number | undefined;
  /** The note-on pulse, 1 when over. */
  scale: number;
  patterns: string;
}

/** Space between a marker's outline and its second ring, and the ground cleared round a label printed over a pattern. */
const RING_GAP = 3;
const LABEL_HALO = 3;
/** Paper round dark letters on a dark ink (green), so that they read at a distance: the letters are ink, the edge of each is paper. */
const DARK_HALO = 1.6;
/** Radius of a small disc (dimmed, bend origin) when the context disc has radius `r`. */
const smallRadius = (r: number): number => Math.max(14, r - 3);

interface GlyphSize {
  /** The disc's radius. */
  r: number;
  edgeW: number;
  ringGap: number;
  /** How far from its center anything round the disc reaches: its print, edge, second ring and landing ring. */
  reach: number;
  landing: number;
}

/** The size of a marker of `look`: everything drawn of it (its edge, its ring, the second print that slips) inside `limit`, so that 2 px of paper stay between neighbors. */
function glyphSize(look: MarkerLook, p: { contextRadius: number; activeRadius: number; limit?: number | undefined; tight: boolean }): GlyphSize {
  const active = look.size === "active";
  const tight = p.tight;
  const whole = active ? p.activeRadius : look.size === "dot" ? 5 : look.size === "small" ? smallRadius(p.contextRadius) : p.contextRadius;
  // A held root whose second ring would take the room of its number has both its rings thin and close.
  const thin = !tight && !active && look.double && p.limit !== undefined && p.limit - look.edgeWidth / 2 - RING_GAP - 0.75 < 0.7 * whole;
  const ringGap = tight ? 1 : thin ? 2 : RING_GAP;
  // A sounding note's heavy edge goes thin where it is tight: its duration ring is the outer edge, and the print is not slipped.
  const edgeW = (tight && active) || thin ? Math.min(look.edgeWidth, 1.5) : look.edgeWidth;
  const outside = edgeW / 2 + (look.double ? ringGap + 0.75 : 0);
  // A sounding note has its duration ring round it, inside the same room.
  const room = p.limit === undefined ? 0 : active ? p.limit - TIGHT_RING - 0.5 : p.limit;
  const slipped = look.plate !== null && !(tight && active);
  const r = p.limit === undefined ? whole : Math.min(whole, (room - outside) / (slipped ? 1 + SLIP : 1));
  const landing = !look.landing ? 0 : p.limit === undefined ? p.activeRadius : Math.min(p.activeRadius, p.limit - rule.plain / 2);
  const reach = Math.max(r * (slipped ? 1 + SLIP : 1) + edgeW / 2, look.double ? r + edgeW / 2 + ringGap + 0.75 : 0, look.landing ? landing + rule.plain / 2 : 0);
  return { r, edgeW, ringGap, reach, landing };
}

/** How far from its marker a finger badge (or a trill or technique tab) stands with nothing near. */
const tabReach = (look: MarkerLook, r: number, activeRadius: number, tight: boolean): number => (look.landing || look.size === "active" ? (tight ? r : activeRadius) + 8 : r + 8);

/** Where a finger badge stands with nothing near: just under the string, clear of a ring on the next one; where the frets are too narrow for that, on the diagonal. */
function fingerAt(look: MarkerLook, r: number, activeRadius: number, tight: boolean): Point {
  const reach = tabReach(look, r, activeRadius, tight);
  const angle = activeRadius >= 26 ? Math.PI / 9 : Math.PI / 4;
  return { x: -reach * Math.cos(angle), y: reach * Math.sin(angle) };
}

const Glyph = memo(function Glyph(p: GlyphProps) {
  const look = markerLook(p, p.mode);
  const active = look.size === "active";
  const tight = p.tight;
  const { r, edgeW, ringGap, landing } = glyphSize(look, p);
  // A spot ink is printed out of register with its own outline. Ink and paper stay in register over a second print that slips.
  const slip = tight && active ? undefined : `translate(${fmt(r * SLIP)} ${fmt(r * SLIP)})`;
  const slips = look.plate !== null && look.plate === look.ground;
  const edge = { stroke: look.edge, strokeWidth: edgeW, ...dashOf(look.dash) };
  const chars = p.label === null ? 1 : [...p.label].length;
  const plainPx = labelPx(r, chars, tight ? labelLeast(0) : undefined);
  // Ink on the poster look's third or fourth finger is 4.4:1, which needs 24 px (where the strings are close, the label goes with its marker).
  const dark = contrastRatio(look.label, look.ground) < 4.5;
  const px = dark && !tight ? Math.max(24, plainPx) : plainPx;
  // Notes are round; everything square beside one says something about it.
  const corner = fmt(tabReach(look, r, p.activeRadius, tight) * Math.SQRT1_2);
  const finger = p.badgeX === undefined || p.badgeY === undefined ? fingerAt(look, r, p.activeRadius, tight) : { x: p.badgeX, y: p.badgeY };

  return (
    <g
      role="img"
      aria-label={p.a11yLabel}
      data-marker=""
      data-key={p.markerKey}
      data-kind={p.kind}
      data-tier={p.tier}
      data-next={p.plain === true ? "" : undefined}
      data-small={p.plain === "small" ? "" : undefined}
      data-lit={p.plain === "lit" ? "" : undefined}
      data-color-key={p.colorKey}
      data-string={p.string}
      data-fret={p.fret}
      data-cx={p.x}
      data-cy={p.y}
      transform={`translate(${p.x} ${p.y})`}
    >
      {look.landing ? <circle r={fmt(landing)} fill={color.paper} stroke={color.ink} strokeWidth={rule.plain} /> : null}
      <g data-part={active ? "pulse" : undefined} transform={p.scale === 1 ? undefined : `scale(${fmt(p.scale)})`}>
        {p.shape === "cross" ? <Cross r={r} /> : null}
        {look.plate === null ? null : slips ? (
          <Body shape={p.shape} r={r} fill={color.paper} />
        ) : (
          <g transform={slip}>
            <Body data-part="plate" shape={p.shape} r={r} fill={look.plate} />
          </g>
        )}
        <g transform={slips ? slip : undefined}>
          <Body data-part="disc" shape={p.shape} r={r} fill={look.ground} {...(slips ? {} : edge)} />
          {look.pattern === "solid" ? null : (
            <>
              <circle r={fmt(r - edgeW / 2)} fill={`url(#${patternId(p.patterns, look.pattern)})`} />
              <circle r={fmt(r * 0.68)} fill={look.ground} />
            </>
          )}
        </g>
        {slips ? <Body data-part="outline" shape={p.shape} r={r} fill="none" {...edge} /> : null}
        {look.double ? <circle data-part="ring" r={fmt(r + edgeW / 2 + ringGap)} fill="none" stroke={look.edge} strokeWidth={1.5} /> : null}
        {p.label === null ? null : (
          <WoodType part="label" px={px} fill={look.label} weight={dark ? 900 : 800} {...(look.pattern !== "solid" ? { clear: LABEL_HALO, halo: look.ground } : dark ? { clear: DARK_HALO } : {})}>
            {p.label}
          </WoodType>
        )}
      </g>
      {p.shape === "bracket" ? <Brackets x={fmt(durationRadius(r) + 6)} h={fmt(r * 0.8)} /> : null}
      {look.numeral === null ? null : (
        <g data-part="finger" transform={`translate(${fmt(finger.x)} ${fmt(finger.y)})`}>
          <Tab text={look.numeral} />
        </g>
      )}
      {p.trill ? (
        <g data-part="trill" transform={`translate(${corner} ${-corner})`}>
          <Tab text="tr" />
        </g>
      ) : null}
      {p.technique === null ? null : (
        <g data-part="technique" data-technique={p.technique} transform={`translate(${-corner} ${-corner})`}>
          <Tab text={p.technique === "vibrato" ? null : TECHNIQUE_TEXT[p.technique]} />
        </g>
      )}
    </g>
  );
});

/** What is left of a note: an arc that empties clockwise from the top over a hairline track. Without `left` it is a full ring that stays. */
function Duration({ at, r, stroke, left }: { at: Point; r: number; stroke: number; left: number | undefined }): ReactNode {
  return (
    <g transform={`translate(${at.x} ${at.y})`}>
      <circle r={fmt(r)} fill="none" stroke={color.faded} strokeWidth={1} />
      {left !== undefined && left <= 0 ? null : (
        <circle
          data-part="duration"
          r={fmt(r)}
          fill="none"
          stroke={color.ink}
          strokeWidth={stroke}
          {...(left === undefined ? {} : { pathLength: 1, strokeDasharray: `${fmt(left)} 2` })}
          transform="rotate(-90)"
        />
      )}
    </g>
  );
}

/** A dead note: the arms of an X sticking out from behind the disc. */
function Cross({ r }: { r: number }): ReactNode {
  const d = fmt(r * 1.12);
  return <path data-part="cross" d={`M${-d},${-d} L${d},${d} M${-d},${d} L${d},${-d}`} stroke={color.ink} strokeWidth={8} fill="none" />;
}

/** A ghost note: square brackets round the marker. */
function Brackets({ x, h }: { x: number; h: number }): ReactNode {
  return (
    <path
      data-part="brackets"
      d={`M${-x + 7},${-h} H${-x} V${h} H${-x + 7} M${x - 7},${-h} H${x} V${h} H${x - 7}`}
      stroke={color.ink}
      strokeWidth={rule.plain}
      fill="none"
    />
  );
}

/** A small ink block with reversed text, or with a wave for vibrato (`null`). */
function Tab({ text }: { text: string | null }): ReactNode {
  const w = text !== null && text.length === 1 ? 18 : 26;
  return (
    <>
      <rect x={-w / 2} y={-11} width={w} height={22} fill={color.ink} stroke={color.paper} strokeWidth={2} />
      {text === null ? (
        <path d="M-9,0 q3,-9 6,0 t6,0 t6,0" stroke={color.paper} strokeWidth={2.5} fill="none" />
      ) : (
        <WoodType px={18} fill={color.paper}>
          {text}
        </WoodType>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------------

interface BoardProps {
  neck: NeckVM;
  box: Box;
  size: Size;
  /** Where a point of `neck` is drawn while the camera moves; left out, where the box puts it. */
  place?: ((p: Point) => Point) | undefined;
  /** The position's cells are shaded on this board (Explore): nothing else is, so the open strings have no ground, and an inlay shows on the shade. */
  shaded?: boolean | undefined;
}

/** The open strings' part of the drawing: everything behind the nut or capo. */
function openColumn(neck: NeckVM, box: Box, size: Size, nut: Point): { x: number; y: number; width: number; height: number } {
  // Negative when a camera move has taken the nut out of the drawing.
  const deep = (d: number): number => Math.max(0, d);
  if (neck.orientation === "vertical") return { x: box.x, y: 0, width: box.w, height: deep(nut.y) };
  const last = nutLast(neck);
  return { x: last ? nut.x : 0, y: box.y, width: deep(last ? size.width - nut.x : nut.x), height: box.h };
}

/** Open column, inlays, frets and the nut or capo: static while the neck and size are. */
const Board = memo(function Board({ neck, box, size, place = (p) => toPx(p, box), shaded = false }: BoardProps) {
  const horizontal = neck.orientation === "horizontal";
  const wire = (line: NeckVM["fretWires"][number]["line"]): { x1: number; y1: number; x2: number; y2: number } => {
    const [a, b] = [place(line.from), place(line.to)];
    return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  };
  return (
    <>
      {neck.nut === null || shaded ? null : <rect data-part="open-column" {...openColumn(neck, box, size, place(neck.nut.line.from))} fill={color.quiet} />}
      {neck.inlays.flatMap((inlay) =>
        inlay.at.map((at, i) => {
          const c = place(at);
          return <circle key={`${inlay.fret}:${i}`} data-part="inlay" cx={c.x} cy={c.y} r={9} {...(shaded ? { fill: color.ink, fillOpacity: 0.14 } : { fill: color.quiet })} />;
        }),
      )}
      {neck.fretWires.map((w) => (
        <line key={w.fret} data-fret-wire={w.fret} {...wire(w.line)} stroke={color.ink} strokeWidth={rule.plain} />
      ))}
      {neck.nut === null ? null : <Nut kind={neck.nut.kind} at={wire(neck.nut.line)} horizontal={horizontal} />}
    </>
  );
});

/** The nut is a solid block; a capo is a clamp: wider, longer than the board is deep, with a line of paper down it. */
function Nut({ kind, at, horizontal }: { kind: "nut" | "capo"; at: { x1: number; y1: number; x2: number; y2: number }; horizontal: boolean }): ReactNode {
  if (kind === "nut") return <line data-part="nut" {...at} stroke={color.ink} strokeWidth={2 * NUT_HALF.nut} />;
  const over = 8;
  const long = horizontal ? { ...at, y1: at.y1 - over, y2: at.y2 + over } : { ...at, x1: at.x1 - over, x2: at.x2 + over };
  return (
    <g data-part="capo">
      <line {...long} stroke={color.ink} strokeWidth={2 * NUT_HALF.capo} />
      <line {...at} stroke={color.paper} strokeWidth={rule.fine} />
    </g>
  );
}

/**
 * The open strings where the board starts higher up: the ground and the nut they have at the first fret, in the same
 * place, and a break after them, since the frets between are left out. While the camera moves the frets go under it.
 */
const OpenEnd = memo(function OpenEnd({ neck, box, size }: Pick<BoardProps, "neck" | "box" | "size">) {
  const horizontal = neck.orientation === "horizontal";
  const nut = nutAt(neck, size.height);
  const [from, to] = [nut, nut + OPEN_BREAK - rule.plain];
  // `a` to `b` along the neck, over the board and a little past it.
  const strip = (a: number, b: number, past = 0): { x: number; y: number; width: number; height: number } => {
    if (!horizontal) return { x: box.x - past, y: a, width: box.w + 2 * past, height: b - a };
    return { x: nutLast(neck) ? size.width - b : a, y: box.y - past, width: b - a, height: box.h + 2 * past };
  };
  return (
    <g data-part="open-end" aria-hidden="true">
      <rect {...strip(0, to, 2)} fill={color.paper} />
      <rect data-part="open-column" {...strip(0, from)} fill={color.quiet} />
      <rect data-part="nut" {...strip(from - NUT_HALF.nut, from + NUT_HALF.nut)} fill={color.ink} />
    </g>
  );
});

/** The paper over the strings between the nut of the open strings and the first fret in view. */
function openBreak(neck: NeckVM, box: Box, size: Size): { x: number; y: number; width: number; height: number } {
  const from = nutAt(neck, size.height) + NUT_HALF.nut + 3;
  const wide = OPEN_BREAK - NUT_HALF.nut - 3 - 5;
  if (neck.orientation === "vertical") return { x: box.x - 2, y: from, width: box.w + 4, height: wide };
  return { x: nutLast(neck) ? size.width - from - wide : from, y: box.y - 2, width: wide, height: box.h + 4 };
}

/** What the ground of the open strings is called, in the row of the fret numbers; beside an upright neck there is room for the figure the tab writes. */
function OpenLabel({ neck, box, size }: Pick<BoardProps, "neck" | "box" | "size">): ReactNode {
  const along = openAt(neck, size.height);
  const horizontal = neck.orientation === "horizontal";
  const at = numberAt(neck, horizontal ? { x: nutLast(neck) ? size.width - along : along, y: box.y + box.h } : { x: numbersEdge(neck, box), y: along });
  return (
    <WoodType part="open-label" spoken={null} px={horizontal ? 18 : FRET_NUMBER_PX} fill={color.faded} weight={700} {...at}>
      {horizontal ? "Open" : "0"}
    </WoodType>
  );
}

/** The side of an upright neck that its numbers stand on. */
const numbersEdge = (neck: NeckVM, box: Box): number => toPx(neck.fretNumbers[0]?.at ?? { x: 1, y: 0 }, box).x;

/** Fret numbers; the frets with an inlay are set heavier, as the dots are what a player counts by. Where the frets are too narrow for every number, only the inlay frets are numbered (DX-07). */
const FretNumbers = memo(function FretNumbers({ neck, box, place = (p) => toPx(p, box) }: Omit<BoardProps, "size">) {
  const marked = new Set<number>(neck.inlays.map((i) => i.fret));
  return (
    <>
      {shownFretNumbers(neck, box, place).map((n) => {
        const heavy = marked.has(n.fret);
        return (
          <WoodType key={n.fret} part="fret-number" spoken={null} px={FRET_NUMBER_PX} fill={heavy ? color.ink : color.faded} weight={heavy ? 900 : 700} {...n.at}>
            {n.label}
          </WoodType>
        );
      })}
    </>
  );
});

const StringLine = memo(function StringLine({ string, points, weight }: { string: number; points: string; weight: number }) {
  return <polyline data-string-line={string} points={points} fill="none" stroke={color.ink} strokeWidth={fmt(weight)} strokeLinejoin="round" />;
});

// ---------------------------------------------------------------------------
// Cues
// ---------------------------------------------------------------------------

/** From the previous note to this one; decorative, the marker's own name says what it is. */
function Link({ from, to, via, radii, spacing }: { from: Point; to: Point; via: LinkVia; radii: MarkerRadii; spacing: number }): ReactNode {
  const cue = linkCue(from, to, via, radii, spacing);
  return (
    <g data-via={via} aria-hidden="true" pointerEvents="none">
      <path d={cue.path} fill="none" stroke={color.paper} strokeWidth={10} />
      <path d={cue.path} fill="none" stroke={color.ink} strokeWidth={rule.heavy} {...(via === "pull" ? { strokeDasharray: "9 5" } : {})} />
      {cue.head === null ? null : <polygon points={cue.head} fill={color.ink} stroke={color.ink} strokeWidth={9} strokeLinejoin="miter" />}
      {cue.label === null ? null : (
        <WoodType px={28} fill={color.ink} weight={900} clear={5} x={cue.labelAt.x} y={cue.labelAt.y}>
          {cue.label}
        </WoodType>
      )}
    </g>
  );
}

/**
 * The heavy arrow from the fretted position to the bent marker. It is drawn
 * over the ring and under the disc, so it is seen from the edge of the origin
 * (`from.r`) to the edge of the marker (`to.r`).
 */
function BendStem({ from, to }: { from: Point & { r: number }; to: Point & { r: number } }): ReactNode {
  const len = Math.hypot(to.x - from.x, to.y - from.y);
  if (len < 1) return null;
  const u = { x: (to.x - from.x) / len, y: (to.y - from.y) / len };
  const on = (d: number, side = 0): string => `${fmt(from.x + u.x * d - u.y * side)},${fmt(from.y + u.y * d + u.x * side)}`;
  const start = Math.min(from.r, len);
  const tip = len - to.r;
  const head = 13;
  return (
    <g data-part="bend-stem" aria-hidden="true">
      <path d={`M${on(start)} L${on(Math.max(start, tip - head + 1))}`} stroke={color.ink} strokeWidth={rule.block} />
      {tip - start < head ? null : <polygon points={`${on(tip)} ${on(tip - head, 13)} ${on(tip - head, -13)}`} fill={color.ink} />}
    </g>
  );
}

/** The arrowhead of the pick order, where it fits between the markers. */
function PickHead({ from, to, discs }: { from: Point; to: Point; discs: readonly Disc[] }): ReactNode {
  const head = pickHead(from, to, discs);
  return head === null ? null : <polygon data-part="pick-head" points={pointsAttr(head)} fill={color.go} stroke={color.paper} strokeWidth={1.5} strokeLinejoin="round" aria-hidden="true" pointerEvents="none" />;
}

const LINK_TECHNIQUE: Record<LinkVia, Technique | null> = { hammer: "hammer", pull: "pull", slide: "slide" };
/** The layers, back to front, by marker kind; what is drawn between them is decoration. */
const LENS: ReadonlySet<MarkerKind> = new Set(["context", "visiting", "upcoming"]);
const BEND: ReadonlySet<MarkerKind> = new Set(["bend-origin", "bend-ghost"]);

export function NeckView({ neck, markers, strings, size: { width, height }, scale = 1, title, mode, fingers = false, openGround = mode !== "explore", nowMs, cut, bends, vibrato, reducedMotion, grid, outline, outlineForm = "outline", nextOutline, plain, small, lit, map, bars, path, follow }: NeckViewProps): ReactNode {
  const still = useReducedMotion(reducedMotion);
  const patterns = useId();
  const clip = useId();
  const size = useMemo(() => ({ width, height }), [width, height]);
  const box = useMemo(() => neckBox(neck, size), [neck, size]);
  const restRadii = useMemo(() => markerRadii(neck, box), [neck, box]);
  const spacing = stringSpacing(neck, box);
  const ordered = useMemo(() => inZOrder(markers), [markers]);
  const camera = useRef<CameraState>({});
  const move = cameraMove(camera.current, { neck, size, markers, title, nowMs, cut }, still);
  const radii = move?.radii ?? restRadii;
  /** Where a point of `neck` is drawn; while the camera moves, everything on the board goes through the same mapping. */
  const px = (p: Point): Point => move?.place(neck, p) ?? toDrawing(neck, box, size, p);

  const active = ordered.filter((m) => m.kind === "active");
  // First wall-clock time each sounding note was seen: the pulse and the link cue both run from it.
  const firstSeen = useRef(new Map<string, number>());
  trackFirstSeen(firstSeen.current, active.map((m) => m.key), nowMs);

  /** Where a marker is drawn: with reduced motion it does not travel. */
  const place = (m: MarkerVM): Point => px(still ? m.rest : m.at);
  // Where notes sound, every marker keeps to half the space between the strings, so 2 px of paper stay between neighbors at any spacing.
  // Explore, where nothing sounds, keeps its markers and their second rings at full size unless the strings are closer than the usual least.
  // Where the strings are closer than the usual least (J78, a short window) they are drawn tight, and a finger badge steps aside for a neighbor.
  const limit = markerLimit(spacing);
  const tight = neck.orientation === "horizontal" && spacing < SPACING_USUAL;
  const capped = mode === "explore" && !tight ? undefined : limit;
  const discs = ordered.map((o) => ({ ...place(o), r: Math.min(limit, o.kind === "active" ? radii.active : radii.context) }));
  const markOf = (m: MarkerVM): GlyphProps["plain"] => (lit?.has(m.key) === true ? "lit" : follow?.quiet.has(m.key) === true ? "quiet" : plain?.has(m.key) === true || (small?.has(m.key) === true && "small"));
  const lookOf = (m: MarkerVM): MarkerLook => markerLook({ kind: m.kind, tier: m.tier, shape: m.shape, role: m.role, colorKey: m.colorKey, plain: markOf(m), fingers }, mode);
  // A sounding note has the room its neighbors leave it: its rings and the paper round them reach into nothing on the next string.
  // A bent note is measured where it rests, so that it keeps its size while it bends over to the next string, and with reduced motion; a vibrato is where it is drawn.
  const bending = new Set(ordered.filter((o) => o.kind === "bend-origin").map((o) => o.eventId));
  const measured = (o: MarkerVM): Point => (o.eventId !== undefined && bending.has(o.eventId) ? px(o.rest) : place(o));
  const near: (Neighbor & { key: string; eventId: FretEventId | undefined })[] = ordered.map((o) => ({
    ...measured(o),
    key: o.key,
    eventId: o.eventId,
    sounding: o.kind === "active",
    reach: o.kind === "active" ? 0 : glyphSize(lookOf(o), { contextRadius: radii.context, activeRadius: radii.active, limit: capped, tight }).reach,
  }));
  const roomOf = (m: MarkerVM): number => {
    // The bend's origin and target are this note's own.
    const others = near.filter((o) => o.key !== m.key && (m.eventId === undefined || o.eventId !== m.eventId));
    const at = measured(m);
    const fromNut = neck.orientation === "vertical" ? at.y : nutLast(neck) ? width - at.x : at.x;
    // An open string's ring stays between the end of the drawing and the nut.
    const most = Math.abs(fromNut - openAt(neck, height)) < 1 ? openRoom(neck, height) : Number.POSITIVE_INFINITY;
    return Math.min(most, soundingRoom(at, radii.active, spacing, others));
  };
  // The notes of a chord struck as one have one size, the most that all of them have room for: an open string with nothing beside it is no larger than the rest.
  const rooms = active.map((m) => ({ m, room: roomOf(m) }));
  const roomWith = (m: MarkerVM, own: number): number => (fingers ? Math.min(own, ...rooms.filter((o) => o.m.progress === m.progress).map((o) => o.room)) : own);
  const rings = new Map(rooms.map(({ m, room }): [string, SoundingRings] => [m.key, soundingRings(radii.active, roomWith(m, room), spacing, lookOf(m).double)]));
  // A finger badge stands just under its marker and to the left, unless it would cover a marker or a ring there: then on the side away from its neighbors, or in a free corner.
  const fingerBadge = (m: MarkerVM, look: MarkerLook, activeRadius: number, limit: number | undefined): Point => {
    const { r } = glyphSize(look, { contextRadius: radii.context, activeRadius, limit, tight: false });
    const at = place(m);
    const others = ordered
      .filter((o) => o.key !== m.key && (m.eventId === undefined || o.eventId !== m.eventId))
      .map((o) => ({ ...place(o), r: o.kind === "active" ? (rings.get(o.key)?.paper ?? durationRadius(radii.active) + 4) : (near.find((n) => n.key === o.key)?.reach ?? radii.context) }));
    return badgeOffset(at, 0, others, tabReach(look, r, activeRadius, false), [...(look.numeral ?? "")].length === 1 ? 18 : 26, fingerAt(look, r, activeRadius, false));
  };
  const glyph = (m: MarkerVM, at?: Point): ReactNode => {
    const sounding = m.kind === "active";
    const own = sounding ? rings.get(m.key) : undefined;
    const activeRadius = own === undefined || own.tight ? radii.active : own.disc;
    const limitOf = own === undefined ? capped : own.tight ? own.paper : undefined;
    const technique = !still || !sounding ? null : m.eventId !== undefined && vibrato?.includes(m.eventId) === true ? "vibrato" : m.link === undefined ? null : LINK_TECHNIQUE[m.link.via];
    // Where its finger badge stands: worked out only for a marker that has one, and handed on as two numbers so that the memo holds.
    const look = lookOf(m);
    const badge =
      look.numeral === null
        ? undefined
        : tight || own?.tight === true
          ? badgeOffset(at ?? place(m), tight || own === undefined ? Math.min(limit, sounding ? radii.active : radii.context) : own.paper, discs, 14, 26)
          : at === undefined
            ? fingerBadge(m, look, activeRadius, limitOf)
            : undefined;
    return (
      <Glyph
        key={m.key}
        markerKey={m.key}
        kind={m.kind}
        tier={m.tier}
        shape={m.shape}
        role={m.role}
        colorKey={m.colorKey}
        mode={mode}
        plain={markOf(m)}
        fingers={fingers}
        label={m.label}
        trill={m.badge === "tr"}
        technique={technique}
        a11yLabel={m.a11yLabel}
        string={m.string}
        fret={m.fret}
        x={(at ?? place(m)).x}
        y={(at ?? place(m)).y}
        contextRadius={!tight && markOf(m) === "lit" ? radii.active : radii.context}
        activeRadius={activeRadius}
        limit={limitOf}
        tight={own === undefined ? tight : own.tight}
        badgeX={badge?.x}
        badgeY={badge?.y}
        scale={sounding && !still ? pulseScale(firstSeen.current.get(m.key), nowMs) : 1}
        patterns={patterns}
      />
    );
  };

  const lens = ordered.filter((m) => LENS.has(m.kind));
  // During a camera move the frets are cut off where the board ends; open strings, which stand outside it, are not.
  const cropped = move === null ? undefined : `url(#${clip})`;
  const board = move?.board ?? neck;
  const onBoard = move === null ? undefined : (p: Point): Point => move.place(board, p);
  const nutOn = board.nut === null || onBoard === undefined ? null : onBoard(board.nut.line.from);
  const moving = move === null ? undefined : { nut: nutOn !== null && nutOn.x > 0 && nutOn.y > 0 && nutOn.x < width && nutOn.y < height ? nutOn : null, place: px };

  const origins = ordered.filter((m) => m.kind === "bend-origin");
  const ghosts = ordered.filter((m) => m.kind === "bend-ghost");

  // The open strings keep their nut where the window is higher up, and until a move from or to there is over.
  const openEnd = openGround && (neck.nut === null || move !== null);
  const nut = neck.nut === null ? null : px(neck.nut.line.from);
  const areaOf = (cells: NeckViewProps["outline"], form: AreaForm): Point[][] => (cells === undefined ? [] : shapeArea(cells.map((poly) => poly.map(px)), form, neck, box, nut));
  const area = areaOf(outline, outlineForm);
  const nextArea = areaOf(nextOutline, "outline");
  const mapAreas = map?.map((b) => areaOf(b.outline, "outline")) ?? [];
  const mapNames = map === undefined || map.length === 0 ? [] : mapLabels(map, mapAreas, neck, box, width);

  const layers = (
    <>
      {move === null ? null : (
        <clipPath id={clip}>
          <rect {...move.shown} />
        </clipPath>
      )}
      {area.length === 0 ? null : (
        <g data-layer="area" aria-hidden="true">
          {area.map((poly, i) => (
            <polygon key={i} data-part="position-area" points={pointsAttr(poly)} fill={color.quiet} />
          ))}
        </g>
      )}
      <g clipPath={cropped}>
        <Board neck={board} box={box} size={size} place={onBoard} shaded={!openGround} />
      </g>
      {area.length === 0 || outlineForm === "band" ? null : (
        <g data-layer="outline" aria-hidden="true">
          {area.map((poly, i) => (
            <polygon key={i} data-part="position-outline" points={pointsAttr(poly)} fill="none" stroke={color.ink} strokeWidth={rule.heavy} strokeLinejoin="round" />
          ))}
        </g>
      )}
      {map === undefined || map.length === 0 ? null : (
        <g data-layer="box-map" aria-hidden="true">
          <clipPath id={`${clip}-map`}>
            {/* As wide as the frets in view, and past the outer strings by the line of a box. */}
            <rect {...(neck.orientation === "horizontal" ? { x: box.x - 3, y: 0, width: box.w + 6, height } : { x: 0, y: box.y - 3, width, height: box.h + 6 })} />
          </clipPath>
          <g clipPath={`url(#${clip}-map)`}>
            {map.map((b, i) =>
              b.current
                ? null
                : mapAreas[i]?.map((poly, j) => (
                    <polygon key={`${String(b.number)}:${String(j)}`} data-part="map-outline" points={pointsAttr(poly)} fill="none" stroke={color.ink} strokeWidth={rule.plain} strokeDasharray="8 5" strokeLinejoin="round" />
                  )),
            )}
          </g>
          {mapNames.map((name, i) =>
            name === null ? null : (
              <WoodType key={i} part="map-label" px={name.px} fill={color.ink} weight={map[i]?.current === true ? 900 : 700} x={name.at.x} y={name.at.y}>
                {name.text}
              </WoodType>
            ),
          )}
        </g>
      )}
      {nextArea.length === 0 ? null : (
        <g data-layer="next-outline" aria-hidden="true">
          {nextArea.map((poly, i) => (
            <polygon key={i} data-part="next-outline" points={pointsAttr(poly)} fill="none" stroke={color.ink} strokeWidth={rule.plain} strokeDasharray="8 5" strokeLinejoin="round" />
          ))}
        </g>
      )}
      {openEnd ? <OpenEnd neck={neck} box={box} size={size} /> : null}
      {strings.map((s) => (
        <StringLine
          key={s.string}
          string={s.string}
          weight={stringWeight(s.string, neck.strings)}
          points={pointsAttr(stringPoints(neck, s.line, still ? undefined : s.deflection, box, size, moving))}
        />
      ))}
      {openEnd ? <rect data-part="open-break" {...openBreak(neck, box, size)} fill={color.paper} /> : null}
      {openGround ? <OpenLabel neck={neck} box={box} size={size} /> : null}
      <g clipPath={cropped}>
        <FretNumbers neck={board} box={box} place={onBoard} />
        {bars?.map((bar, i) => {
          const [a, b] = [px(bar.from), px(bar.to)];
          return <line key={i} data-part="barre" x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color.ink} strokeWidth={fmt(Math.min(limit, radii.context) * 0.75)} aria-hidden="true" />;
        })}
        {path === undefined || path.length === 0 ? null : (
          <g data-layer="pick-order" aria-hidden="true">
            {path.map((step, i) => {
              const [a, b] = [px(step.from), px(step.to)];
              const at = { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
              return (
                <g key={i}>
                  <line {...at} stroke={color.paper} strokeWidth={6} />
                  <line data-part="pick-step" {...at} stroke={color.go} strokeWidth={3} strokeDasharray="6 4" />
                </g>
              );
            })}
          </g>
        )}
        {move === null ? null : (
          <g data-part="leaving" aria-hidden="true">
            {move.leaving.markers.map((m) => glyph(m, move.place(move.leaving.neck, m.rest)))}
          </g>
        )}
        {follow === undefined ? null : <ScaleDots dots={follow.dots} px={px} />}
        {lens.filter((m) => move === null || m.fret > 0).map((m) => glyph(m))}
        {follow === undefined ? null : <Landings follow={follow} px={px} radius={Math.min(limit, radii.context)} limit={limit} />}
        {follow?.solo === undefined ? null : <SoloRings places={follow.solo} px={px} radius={Math.min(limit, radii.context)} next={follow.next} />}
        {path?.map((step, i) => (step.last ? <PickHead key={i} from={px(step.from)} to={px(step.to)} discs={near.map((o) => ({ x: o.x, y: o.y, r: o.reach }))} /> : null))}
      </g>
      {move === null ? null : lens.filter((m) => m.fret === 0).map((m) => glyph(m))}
      {active.map((m) => {
        const at = place(m);
        // Clears the paper round a sounding note, so strings and frets stop short of its ring.
        return <circle key={m.key} data-part="clear" cx={at.x} cy={at.y} r={fmt(rings.get(m.key)?.paper ?? limit)} fill={color.paper} />;
      })}
      {ghosts.map((g) => {
        const gauge = bends?.find((b) => b.eventId === g.eventId);
        const origin = origins.find((o) => o.eventId === g.eventId);
        if (gauge === undefined || origin === undefined) return null;
        const text = gauge.label.toUpperCase();
        const amount = amountPlace(neck, box, px(g.at), px(origin.at), text);
        return (
          <WoodType key={g.key} part="bend-amount" spoken={bendName(gauge.label)} px={amount.px} fill={color.ink} weight={900} clear={amount.clear} x={amount.at.x} y={amount.at.y}>
            {text}
          </WoodType>
        );
      })}
      {ordered.filter((m) => BEND.has(m.kind)).map((m) => glyph(m))}
      {active.map((m) => {
        const own = rings.get(m.key);
        return m.progress === undefined || own === undefined ? null : <Duration key={m.key} at={place(m)} r={own.ring} stroke={own.stroke} left={still ? undefined : 1 - m.progress} />;
      })}
      {origins.map((o) => {
        const bent = active.find((m) => m.eventId === o.eventId);
        if (bent === undefined) return null;
        return <BendStem key={o.key} from={{ ...px(o.at), r: smallRadius(radii.context) }} to={{ ...place(bent), r: radii.active }} />;
      })}
      {active.map((m) => glyph(m))}
      {still
        ? null
        : active.map((m) =>
            m.link !== undefined && linkArcVisible(firstSeen.current.get(m.key), nowMs) ? (
              <Link
                key={m.key}
                from={px(m.link.from)}
                to={place(m)}
                via={m.link.via}
                radii={{ context: radii.context, active: durationRadius(radii.active) }}
                spacing={spacing}
              />
            ) : null,
          )}
    </>
  );

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      role="group"
      aria-label={neckName(title, neck)}
      data-neck="overprint"
      data-mode={mode}
      width={fmt(width * scale)}
      height={fmt(height * scale)}
      viewBox={`0 0 ${width} ${height}`}
      style={{ display: "block", background: color.paper, ...(grid?.pan !== undefined && neck.orientation === "horizontal" ? { touchAction: "pan-y" } : {}) }}
    >
      <Patterns prefix={patterns} />
      {grid === undefined ? (
        layers
      ) : (
        <>
          <g aria-hidden="true" data-layer="board">
            {layers}
          </g>
          <NeckGrid neck={neck} box={box} size={size} markers={markers} grid={grid} />
        </>
      )}
    </svg>
  );
}
