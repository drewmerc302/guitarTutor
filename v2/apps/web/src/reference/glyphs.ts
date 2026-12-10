import type {
  ChordDiagramVM,
  RibbonBar,
  RibbonFret,
  RibbonGlyph,
  RibbonGlyphKind,
  StrumSlotVM,
  TabRibbonVM,
} from "@gt/contracts";

/** Spoken description of a ribbon fret number, for example "string 3, fret 5". */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- commit A stub
export function fretDescription(_fret: RibbonFret): string {
  throw new Error("not implemented");
}

/** Spoken description of the loop span, for example "loop from bar 2 to bar 4". */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- commit A stub
export function loopDescription(_loop: NonNullable<TabRibbonVM["loop"]>, _bars: readonly RibbonBar[]): string {
  throw new Error("not implemented");
}

/** Text drawn next to a ribbon glyph; empty for glyphs that are icon only. */
export function glyphText(glyph: RibbonGlyph): string {
  switch (glyph.kind) {
    case "bend":
    case "slur":
    case "slide":
      return glyph.text ?? "";
    case "release":
      return "rel";
    case "palm-mute":
      return "P.M.";
    case "let-ring":
      return "let ring";
    case "tap":
      return "T";
    case "vibrato":
    case "harmonic":
    case "dead":
    case "ghost":
      return "";
  }
}

const NAMES: Record<RibbonGlyphKind, string> = {
  bend: "bend",
  release: "release",
  vibrato: "vibrato",
  slur: "slur",
  slide: "slide",
  "palm-mute": "palm mute",
  "let-ring": "let ring",
  harmonic: "harmonic",
  dead: "dead note",
  ghost: "ghost note",
  tap: "tap",
};

/** Spoken description of a ribbon glyph, for its accessible name. */
export function glyphDescription(glyph: RibbonGlyph): string {
  let name = NAMES[glyph.kind];
  if (glyph.kind === "slur") name = glyph.text === "H" ? "hammer-on" : glyph.text === "P" ? "pull-off" : "slur";
  else if (glyph.kind === "slide") name = glyph.text === "/" ? "slide up" : glyph.text === "\\" ? "slide down" : "slide";
  else if (glyph.kind === "bend" && glyph.text !== undefined && glyph.text !== "") name = `bend ${glyph.text}`;
  return glyph.string === undefined ? name : `${name} on string ${glyph.string}`;
}

/** Spoken description of a strum slot, for its accessible name. */
export function slotDescription(slot: StrumSlotVM, current: boolean): string {
  const parts = [`slot ${slot.index + 1}`];
  if (slot.countLabel !== "") parts.push(`count ${slot.countLabel}`);
  if (!slot.contact) {
    parts.push(`${slot.dir} air swing`);
  } else {
    const manner = slot.strike === "light" || slot.strike === "bass" || slot.strike === "staccato" ? `${slot.strike} ` : "";
    parts.push(`${manner}${slot.dir} strum`);
  }
  if (slot.accent) parts.push("accent");
  if (slot.mute === "chuck") parts.push("chuck mute");
  else if (slot.mute === "palm") parts.push("palm mute");
  if (current) parts.push("current");
  return parts.join(", ");
}

/** Spoken description of a chord-diagram dot. */
export function chordDotDescription(dot: ChordDiagramVM["dots"][number]): string {
  const parts = [`string ${dot.string}`, `row ${dot.row}`, dot.role];
  if (dot.finger !== undefined) parts.push(`finger ${dot.finger}`);
  return parts.join(", ");
}
