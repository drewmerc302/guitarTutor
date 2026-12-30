import type { NeckInput, NeckVM } from "@gt/contracts";
import { DOUBLE_INLAYS, OPEN_COLUMN_WIDTH, SINGLE_INLAYS } from "./constants.js";
import { fretCentre, layoutOf, nutVisible, rect, segment, transform, wireAlong } from "./geometry.js";
import { deepFreeze } from "./util.js";

/**
 * The neck: static geometry of the board in view, in the unit box.
 *
 * Fret wires are spaced by the equal-temperament rule (wire `n` at
 * `1 - 2^(-n/12)` of the scale length, the exact value the rule of 18
 * approximates) when 12 or more frets are visible, and uniformly otherwise;
 * either way the visible window is normalised to fill the box. A horizontal neck
 * has string 1 on top, and handedness `left` puts the nut on the right. A
 * vertical one has the nut on top and string 1 on the right, or on the left for
 * handedness `left`. The nut (or the capo, when one is set) and
 * the open-string column exist only when the window starts at fret 0; a window
 * starting at fret 1 shows the nut position as a plain wire on its edge.
 * Frets are numbered from the capo, as tab counts them; the inlays are part of
 * the neck and stay on its own frets, so a capo on 2 leaves a dot on 1, 3, 5, 7 and 10.
 * @public
 */
export function neckVM(input: NeckInput): NeckVM {
  const { instrument, orientation, handedness } = input;
  const strings = instrument.tuning.length;
  const l = layoutOf({ strings, frets: input.viewport, orientation, handedness });
  const lo = l.loFret;
  const hi = l.hiFret;

  const fretWires = [];
  for (let w = lo === 0 ? 1 : lo - 1; w <= hi; w++) {
    fretWires.push({ fret: w, line: segment(l, wireAlong(l, w), 0, wireAlong(l, w), 1) });
  }

  const stringLines = [];
  for (let s = 1; s <= strings; s++) {
    const c = (s - 0.5) / strings;
    stringLines.push({ string: s, line: segment(l, 0, c, 1, c) });
  }

  const inlays = [];
  const fretNumbers = [];
  for (let f = Math.max(lo, 1); f <= hi; f++) {
    const centre = fretCentre(l, f);
    const onNeck = f + instrument.capo;
    if (DOUBLE_INLAYS.includes(onNeck)) {
      inlays.push({ fret: f, double: true, at: [transform(l, centre, 1 / 3), transform(l, centre, 2 / 3)] });
    } else if (SINGLE_INLAYS.includes(onNeck)) {
      inlays.push({ fret: f, double: false, at: [transform(l, centre, 0.5)] });
    }
    fretNumbers.push({ fret: f, label: String(f), at: transform(l, centre, 1) });
  }

  const visible = nutVisible(l);
  const nutAlong = wireAlong(l, 0);
  return deepFreeze({
    orientation,
    handedness,
    strings,
    frets: { loFret: lo, hiFret: hi },
    capo: instrument.capo,
    fretWires,
    stringLines,
    inlays,
    fretNumbers,
    nut: visible
      ? { kind: instrument.capo > 0 ? ("capo" as const) : ("nut" as const), line: segment(l, nutAlong, 0, nutAlong, 1) }
      : null,
    openColumn: visible ? rect(l, 0, OPEN_COLUMN_WIDTH, 0, 1) : null,
  });
}
