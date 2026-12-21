import type { ChordDiagramVM, Finger, RibbonBar, RibbonFret, RibbonGlyph, RibbonGlyphKind, StrumGridVM, StrumSlotVM } from "@gt/contracts";
import { bendName } from "../neck";

/** What the drawings of this folder are called when they are read out. */

export const FINGER_NAMES: Readonly<Record<Exclude<Finger, 0>, string>> = { 1: "Index", 2: "Middle", 3: "Ring", 4: "Little" };

const fingerWords = (finger: Finger | undefined): string => (finger === undefined || finger === 0 ? "" : `, ${FINGER_NAMES[finger].toLowerCase()} finger`);

/** A fret number of the tab. `ghost` tells a ghost note from one held over: both are printed in brackets. */
export function fretWords({ string, text }: RibbonFret, ghost: boolean): string {
  if (text === "x") return `string ${string}, dead note`;
  const [, open, fret] = /^([(<]?)([^)>]*)/.exec(text) ?? [];
  const how = open === "<" ? ", harmonic" : open === "(" ? (ghost ? ", ghost note" : ", held") : "";
  return `string ${string}, ${fret === "0" ? "open" : `fret ${fret}`}${how}`;
}

const TECHNIQUES: Record<RibbonGlyphKind, string> = {
  bend: "bend",
  release: "bend released",
  vibrato: "vibrato",
  slur: "slur",
  slide: "slide",
  "palm-mute": "palm muted",
  "let-ring": "let ring",
  harmonic: "harmonic",
  dead: "dead note",
  ghost: "ghost note",
  tap: "tapped",
};

function techniqueWords({ kind, text = "" }: RibbonGlyph): string {
  if (kind === "bend" && text !== "") return bendName(text);
  if (kind === "slur" && text !== "") return text === "H" ? "hammer-on" : "pull-off";
  if (kind === "slide" && text !== "") return text === "/" ? "slide up" : "slide down";
  return TECHNIQUES[kind];
}

/** These say how a number is printed: `fretWords` has them already. */
const IN_NUMBER: ReadonlySet<RibbonGlyphKind> = new Set(["harmonic", "dead", "ghost"]);

const EDGE = 1e-6;

/**
 * Every note of the tab in words, with what is done to it: "string 3, fret 9,
 * full bend". A technique belongs to the note that sounds when it starts; a
 * hammer-on or pull-off to the note it leads to, and palm muting and let ring
 * to every note they run over.
 */
export function noteWords(bars: readonly RibbonBar[], glyphs: readonly RibbonGlyph[]): Map<RibbonFret, string> {
  const notes = bars.flatMap((bar) => bar.columns.flatMap((c) => c.frets.map((fret) => ({ fret, x: c.x, how: [] as string[], ghost: false }))));
  for (const g of glyphs) {
    const mine = notes.filter((n) => g.string === undefined || n.fret.string === g.string);
    const from = g.x2 === undefined ? g.x : g.kind === "slur" ? g.x2 : g.x;
    let to = mine.filter((n) => n.x <= from + EDGE).slice(-1);
    if (g.string === undefined) to = mine.filter((n) => n.x >= g.x - EDGE && n.x < (g.x2 ?? g.x) - EDGE);
    else if (g.kind === "slur") to = to.filter((n) => n.x >= from - EDGE);
    for (const n of to) {
      if (g.kind === "ghost") n.ghost = true;
      if (!IN_NUMBER.has(g.kind)) n.how.push(techniqueWords(g));
    }
  }
  return new Map(notes.map((n) => [n.fret, [fretWords(n.fret, n.ghost), ...n.how].join(", ")]));
}

/** A chord diagram in words, from the lowest string to the highest; without the chord's name where that is read beside it. */
export function chordWords(vm: ChordDiagramVM, named = true): string {
  const fretOf = (row: number): number => vm.baseFret + row - 1;
  const strings: string[] = [];
  for (let s = vm.strings; s >= 1; s--) {
    const dot = vm.dots.find((d) => d.string === s);
    const how = dot !== undefined ? `fret ${fretOf(dot.row)}${fingerWords(dot.finger)}` : vm.open.includes(s) ? "open" : vm.muted.includes(s) ? "not played" : null;
    if (how !== null) strings.push(`string ${s}${s === vm.strings ? " (lowest)" : ""} ${how}`);
  }
  const barres = vm.barres.map((b) => `barre at fret ${fretOf(b.row)} over strings ${b.toString} to ${b.fromString}${fingerWords(b.finger)}`);
  const which = vm.count > 1 ? `, ${vm.index} of ${vm.count}` : "";
  return `${named ? `${vm.name} chord` : "Shape"}${which}: ${[...strings, ...barres].join("; ")}`;
}

/** The beat a slot is on: "2", "2 and"; the letters of sixteenths stay letters. */
function countWords(vm: StrumGridVM, at: number): string {
  const label = vm.slots[at]?.countLabel ?? "";
  if (/^\d*$/.test(label)) return label;
  const beat = vm.slots.slice(0, at).reduce((last, s) => (/^\d+$/.test(s.countLabel) ? s.countLabel : last), "");
  return `${beat} ${label === "+" ? "and" : label}`.trim();
}

/** The word printed under a strum that is not a plain one. */
export function strikeWord({ mute, strike }: Pick<StrumSlotVM, "mute" | "strike">): string {
  if (mute === "chuck") return "chuck";
  if (mute === "palm") return "palm";
  return strike === "bass" || strike === "light" ? strike : strike === "staccato" ? "short" : "";
}

/** One slot of a strumming pattern. */
export function slotWords(vm: StrumGridVM, at: number): string {
  const slot = vm.slots[at];
  if (slot === undefined) return "";
  const count = countWords(vm, at);
  const what = slot.contact ? `${slot.dir} strum` : `${slot.dir}, missing the strings`;
  const word = strikeWord(slot);
  const how = word === "palm" ? "palm muted" : word === "bass" ? "bass strings" : word;
  return [count === "" ? "" : `beat ${count}`, what, slot.accent ? "accent" : "", how].filter((p) => p !== "").join(", ");
}

/** How long a message stays on the screen, in milliseconds. */
export const toastMs = (text: string): number => Math.max(1500, 60 * text.length);

/** When the next chord comes. Never a fraction. */
export function barsWords(bars: number): string {
  const whole = Math.ceil(bars - 1e-6);
  return whole <= 1 ? "within a bar" : `in ${whole} bars`;
}
