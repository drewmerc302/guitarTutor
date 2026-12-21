import type { ChordDiagramVM, Finger, RibbonFret, RibbonGlyph, RibbonGlyphKind, StrumGridVM, StrumSlotVM } from "@gt/contracts";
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

const GLYPHS: Record<RibbonGlyphKind, string> = {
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

/** A technique on the tab. */
export function glyphWords({ kind, string, text = "" }: RibbonGlyph): string {
  let name = GLYPHS[kind];
  if (kind === "bend" && text !== "") name = bendName(text);
  else if (kind === "slur" && text !== "") name = text === "H" ? "hammer-on" : "pull-off";
  else if (kind === "slide" && text !== "") name = text === "/" ? "slide up" : "slide down";
  return string === undefined ? name : `string ${string}, ${name}`;
}

/** A chord diagram in words, from the lowest string to the highest. */
export function chordWords(vm: ChordDiagramVM): string {
  const fretOf = (row: number): number => vm.baseFret + row - 1;
  const strings: string[] = [];
  for (let s = vm.strings; s >= 1; s--) {
    const dot = vm.dots.find((d) => d.string === s);
    const how = dot !== undefined ? `fret ${fretOf(dot.row)}${fingerWords(dot.finger)}` : vm.open.includes(s) ? "open" : vm.muted.includes(s) ? "not played" : null;
    if (how !== null) strings.push(`string ${s} ${how}`);
  }
  const barres = vm.barres.map((b) => `barre at fret ${fretOf(b.row)} over strings ${b.toString} to ${b.fromString}${fingerWords(b.finger)}`);
  const which = vm.count > 1 ? `, ${vm.index} of ${vm.count}` : "";
  return `${vm.name} chord${which}: ${[...strings, ...barres].join("; ")}`;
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
export const toastMs: (text: string) => number = () => 1500;

/** When the next chord comes. Never a fraction. */
export function barsWords(bars: number): string {
  const whole = Math.ceil(bars - 1e-6);
  return whole <= 1 ? "within a bar" : `in ${whole} bars`;
}
