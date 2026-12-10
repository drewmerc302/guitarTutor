import type { ChordDiagramVM, RibbonGlyph, StrumSlotVM } from "@gt/contracts";

// Stub: replaced by the real text helpers in the feature commit.
const todo = (): never => {
  throw new Error("not implemented");
};

export const glyphText: (glyph: RibbonGlyph) => string = todo;
export const glyphDescription: (glyph: RibbonGlyph) => string = todo;
export const slotDescription: (slot: StrumSlotVM, current: boolean) => string = todo;
export const chordDotDescription: (dot: ChordDiagramVM["dots"][number]) => string = todo;
