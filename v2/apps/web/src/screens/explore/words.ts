import type { ChordDiagramVM, MarkerColorKey, MarkerRole, MarkerVM } from "@gt/contracts";
import type { DesignerState, ExploreState } from "../../session";

/** What the chord designer says about the notes put down. */
export function designerWords({ notes, name, alternatives }: Pick<DesignerState, "notes" | "name" | "alternatives">): { headline: string; detail: string | null } {
  if (notes.length === 0) return { headline: "Tap notes on the neck", detail: "One note on each string" };
  if (name !== null) return { headline: name, detail: alternatives.length === 0 ? null : `Also ${alternatives.join(", ")}` };
  // Two notes are a start, not a failure.
  if (notes.length < 3) return { headline: "Add another note", detail: null };
  return { headline: "No chord matches", detail: "Move a note or add one" };
}

/** What the position stepper says: a whole neck, no positions, one position, or one of several. */
export function positionWords({ system, current, index, count }: ExploreState["position"]): { kind: "whole" | "none" | "one" | "many"; label: string; count: string | null } {
  if (system === "whole") return { kind: "whole", label: "Whole neck", count: null };
  if (count === 0) return { kind: "none", label: "No positions to show", count: null };
  const label = current?.label ?? "Position";
  return count === 1 ? { kind: "one", label, count: null } : { kind: "many", label, count: `${index} of ${count}` };
}

/** Every item the key can show. The help sheet has a line for each (helpLines.ts), so a new one without a line does not compile. */
export type KeyItemId = "root" | "chordTone" | "scaleTone" | "outside" | `inversion:${0 | 1 | 2}` | "faint" | "pick" | "fingers" | "nextPosition" | "colorNote";

/** One line of the key under the neck: a swatch of the ink and what it means. */
export interface KeyItem {
  id: KeyItemId;
  label: string;
  /** The ink and role of its swatch; left out for a line with no marker of its own (pick order, fingers). */
  colorKey?: MarkerColorKey;
  role?: MarkerRole;
  /** The colors on the neck are those of the fingers. */
  fingers?: boolean;
  /** The swatch is a plain ring: the next position's own notes, or the color notes of a blues box. */
  ring?: boolean;
  /** The swatch is the dashed arrow of the pick order. */
  arrow?: boolean;
  /** The faint notes round the position: drawn as they are on the neck, small and dotted. */
  faint?: boolean;
}

const ROLES: readonly { role: MarkerRole & KeyItemId; label: string }[] = [
  { role: "root", label: "Root" },
  { role: "chordTone", label: "Chord tone" },
  { role: "scaleTone", label: "Scale tone" },
  { role: "outside", label: "Outside" },
];
const INVERSIONS = ["Root position", "First inversion", "Second inversion"] as const;

/** The rest of the scale or arpeggio, faint round the position (the other voicings of a chord are not in the key, as before). */
function faintItem(markers: ExploreState["markers"], type: ExploreState["type"]): KeyItem | null {
  const label = type === "scale" ? "Rest of the scale" : type === "arpeggio" ? "Rest of the arpeggio" : null;
  const faint = markers.find((m) => m.kind === "context" && m.tier === "dimmed");
  return label === null || faint === undefined ? null : { id: "faint", label, colorKey: faint.colorKey, role: faint.role, faint: true };
}

type Keyed = Pick<ExploreState, "markers" | "type" | "pickOrder" | "fingerKey"> & Partial<Pick<ExploreState, "nextPosition" | "colorNotes" | "intervals">>;

/** What the markers on the neck mean, from the ones that are there, and what their numbers and the dashed line stand for. */
export function keyItems(state: Keyed): KeyItem[] {
  const { markers, pickOrder, fingerKey, nextPosition, colorNotes = [] } = state;
  const next = nextPosition?.keys.length ? nextPosition : null;
  const ringed = next?.keys ?? colorNotes;
  // The numbered notes are the only current ones with a label while pick order is on.
  const picked = pickOrder === true && markers.some((m) => m.tier !== "dimmed" && m.label !== null);
  return [
    // The notes of the next position and the color notes are not the faint rest.
    ...inkItems(ringed.length === 0 ? state : { ...state, markers: markers.filter((m) => !ringed.includes(m.key)) }),
    ...(colorNotes.length === 0 ? [] : [{ id: "colorNote" as const, label: "Color note", ring: true }]),
    ...(next === null ? [] : [{ id: "nextPosition" as const, label: `Next ${next.word}`, ring: true }]),
    ...(picked ? [{ id: "pick" as const, label: "Pick order, low to high", arrow: true }] : []),
    // A chord in the colors of its fingers has the key of the fingers beside this one.
    ...(fingerKey && !byFinger(markers) ? [{ id: "fingers" as const, label: "0 open, 1 index, 2 middle, 3 ring, 4 little" }] : []),
  ];
}

const byFinger = (markers: Keyed["markers"]): boolean => markers.some((m) => m.tier === "current" && m.colorKey.startsWith("finger:"));

/** The inks on the neck. */
function inkItems({ markers, type, intervals }: Keyed): KeyItem[] {
  // The notes of the pattern just left are dimmed and are not in the key.
  // Triads are all in it, also while one is shown alone: the key keeps its length, and what is under it its place.
  const shown = markers.filter((m) => m.kind === "context" && (m.tier !== "dimmed" || type === "triads"));
  const inversions = shown.filter((m) => m.colorKey.startsWith("inversion:"));
  if (inversions.length > 0) {
    return INVERSIONS.flatMap((label, i): KeyItem[] => {
      const m = inversions.find((x) => x.colorKey === `inversion:${i}`);
      return m === undefined ? [] : [{ id: `inversion:${i as 0 | 1 | 2}`, label, colorKey: m.colorKey, role: m.role }];
    });
  }
  const roles = byFinger(shown) ? [{ id: "root" as const, label: "Root", colorKey: "role:root" as const, role: "root" as const, fingers: true }] : ROLES.flatMap(({ role, label }): KeyItem[] => {
    const m: MarkerVM | undefined = shown.find((x) => x.role === role);
    return m === undefined ? [] : [{ id: role, label: role === "scaleTone" && type === "intervals" ? (intervals?.picked?.name ?? "Interval") : label, colorKey: m.colorKey, role }];
  });
  const rest = faintItem(markers, type);
  return rest === null ? roles : [...roles, rest];
}

/** Where a shape lies: a barre, an open shape, or fretted at its lowest fret. */
type Place = { kind: "open" } | { kind: "barre"; fret: number } | { kind: "up"; fret: number };

function placeOf(d: ChordDiagramVM): Place {
  const fretOf = (row: number): number => d.baseFret + row - 1;
  const barre = d.barres[0];
  if (barre !== undefined) return { kind: "barre", fret: fretOf(barre.row) };
  if (d.baseFret <= 1 && d.open.length > 0) return { kind: "open" };
  return { kind: "up", fret: fretOf(Math.min(...d.dots.map((x) => x.row), d.rows)) };
}

/** What the chart says of the place of a shape: "Open shape", "Barre at fret 5". */
export function shapeWords(diagram: ChordDiagramVM): string {
  const place = placeOf(diagram);
  return place.kind === "open" ? "Open shape" : place.kind === "barre" ? `Barre at fret ${place.fret}` : `At fret ${place.fret}`;
}

/** The name of a box on the chart: the chord, the shape, the frets from the lowest string (x for a string not played) and the fingers. */
export function chartWords(chord: string, d: ChordDiagramVM): string {
  const place = placeOf(d);
  const where = place.kind === "open" ? "open" : place.kind === "barre" ? `barre at fret ${place.fret}` : `at fret ${place.fret}`;
  const frets: string[] = [];
  const fingers: number[] = [];
  for (let string = d.strings; string >= 1; string--) {
    const dot = d.dots.find((x) => x.string === string);
    const barre = d.barres.find((b) => string >= b.fromString && string <= b.toString);
    if (dot !== undefined) frets.push(String(d.baseFret + dot.row - 1));
    else if (barre !== undefined) frets.push(String(d.baseFret + barre.row - 1));
    else frets.push(d.open.includes(string) ? "0" : "x");
    const finger = dot?.finger ?? (barre !== undefined && barre.toString === string ? barre.finger : undefined);
    if (finger !== undefined) fingers.push(finger);
  }
  return `${chord}, ${where}, frets ${frets.join(" ")}${fingers.length === 0 ? "" : `, fingers ${fingers.join(" ")}`}`;
}
