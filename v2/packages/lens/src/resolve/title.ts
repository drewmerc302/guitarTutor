import type { Instrument, Lens, LensBase } from "@gt/contracts";
import { TUNINGS, positions } from "@gt/fretboard";
import { chordText, noteText, scaleName } from "./shared.js";

/** Six-string standard tuning: what a title assumes when no instrument is given. */
const STANDARD: Instrument = { tuning: [...TUNINGS.standard.tuning], capo: 0, frets: 24 };

/**
 * The position part of a title, or `undefined` when the lens has none or the
 * position does not exist for its scale (a title never claims a pattern that
 * `resolveLens` would refuse). A box carries its CAGED letter as the
 * instrument's `positions()` computes it, so a 7-string reads correctly. The
 * position's `octave` is deliberately not mentioned: the title names the
 * pattern (its shape is the same one octave up), and neither the contract nor
 * the spec asks for the shift to be spoken.
 */
function positionText(l: LensBase, inst: Instrument): string | undefined {
  const pos = l.position;
  if (pos === undefined) return undefined;
  if (pos.system === "window") {
    if (pos.loFret === undefined && pos.hiFret === undefined) return undefined;
    return `frets ${pos.loFret ?? 0} to ${pos.hiFret ?? inst.frets}`;
  }
  const found = positions(inst, l.key.tonic, l.scale ?? l.key.mode, pos.system);
  const p = found.ok ? found.value.find((x) => x.id === pos.id) : undefined;
  if (p === undefined) return undefined;
  if (pos.system !== "box") return p.label;
  const shape = p.shape === undefined ? "" : ` (${p.shape} shape)`;
  return `box ${p.id.slice("box-".length)}${shape}`;
}

function baseTitle(l: LensBase, inst: Instrument): string {
  let head: string;
  if (l.chord !== undefined && l.scale === undefined) {
    head = `${chordText(l.chord)} chord`;
  } else {
    // The blues boxes mix two scales, so they are named for neither.
    head = `${noteText(l.key.tonic)} ${l.position?.system === "blues" ? "blues" : scaleName(l.scale ?? l.key.mode)}`;
    if (l.chord !== undefined) head += ` over ${chordText(l.chord)}`;
  }
  const position = positionText(l, inst);
  return position === undefined ? head : `${head}, ${position}`;
}

/**
 * Title of a lens: the scale (or chord), then the position, for example
 * "B minor pentatonic, box 1 (E shape)", "A aeolian, G shape", "Am7 chord".
 * A scale lens with a chord reads "A minor pentatonic over Am7"; an overlay is
 * joined with " + ". The tonic is spelled as the key spells it. `inst`
 * (default six-string standard) decides the CAGED letter of a box.
 * @public
 */
export function lensTitle(lens: Lens, inst: Instrument = STANDARD): string {
  const main = baseTitle(lens, inst);
  return lens.overlay === undefined ? main : `${main} + ${baseTitle(lens.overlay, inst)}`;
}
