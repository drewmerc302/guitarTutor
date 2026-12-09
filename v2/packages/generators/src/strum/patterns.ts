import type { TimeSignature, TripletHand } from "@gt/contracts";

/**
 * One bundled, graded strum pattern. All patterns were written for this
 * project in the grammar of `parsePattern`; no outside pattern list was used.
 * @public
 */
export interface StrumPreset {
  id: string;
  name: string;
  /** 1 (all downstrokes) to 9 (syncopated sixteenths); the set is ordered by level. */
  level: number;
  meter: TimeSignature;
  slotsPerBeat: 2 | 3 | 4;
  swing: number;
  tripletHand: TripletHand;
  /** Pattern text for `parsePattern` (bars separated by `|`). */
  text: string;
  /** True when `hand` reports a pendulum warning on purpose. No bundled pattern does. */
  warns: boolean;
}

function p(
  id: string,
  level: number,
  name: string,
  text: string,
  o: {
    meter?: TimeSignature;
    spb?: 2 | 3 | 4;
    swing?: number;
    hand?: TripletHand;
  } = {},
): StrumPreset {
  return Object.freeze({
    id,
    name,
    level,
    meter: Object.freeze(o.meter ?? [4, 4]) as unknown as TimeSignature,
    slotsPerBeat: o.spb ?? 2,
    swing: o.swing ?? 50,
    tripletHand: o.hand ?? "alternate",
    text,
    warns: false,
  });
}

/**
 * The graded strum set, easiest first. Every pattern parses and none warns:
 * each written direction agrees with the pendulum.
 * @public
 */
export const STRUM_PATTERNS: readonly StrumPreset[] = Object.freeze([
  // Level 1: downstrokes only.
  p("S01", 1, "Whole-bar anchor", "D......."),
  p("S02", 1, "Half-note downs", "D...D..."),
  p("S03", 1, "Quarter-note downs", "D.D.D.D."),
  p("S04", 1, "Waltz downs", "D.D.D.", { meter: [3, 4] }),
  // Level 2: first upstrokes.
  p("S05", 2, "Steady eighths", "DUDUDUDU"),
  p("S06", 2, "Downs with a closing up", "D.D.D.DU"),
  p("S07", 2, "Waltz eighths", "DUDUDU", { meter: [3, 4] }),
  // Level 3: the pendulum with gaps.
  p("S08", 3, "Down, down-up", "D.DU.UDU"),
  p("S09", 3, "Two-and-four lift", "D.DUD.DU"),
  p("S10", 3, "Late first up", "D..UD..U"),
  p("S11", 3, "Waltz lift", "D.DU.U", { meter: [3, 4] }),
  // Level 4: dynamics and muting.
  p("S12", 4, "Light ups", "DudUDudU"),
  p("S13", 4, "Backbeat chuck", "D.x.D.x."),
  p("S14", 4, "Chuck-and-strum", "DxDUDxDU"),
  p("S15", 4, "Palm-muted eighths", "pppppppp"),
  p("S16", 4, "Palm-muted pulse", "p.p.p.p."),
  // Level 5: bass and staccato colour.
  p("S17", 5, "Bass-and-strum", "b.DUb.DU"),
  p("S18", 5, "Staccato stabs", "s.s.s.s."),
  p("S19", 5, "Down, stab", "D.s.D.s."),
  // Level 6: swing eighths and triplets.
  p("S20", 6, "Swung eighths", "DUDUDUDU", { swing: 66.7 }),
  p("S21", 6, "Swung down-down-up", "D.DU.UDU", { swing: 66.7 }),
  p("S22", 6, "Triplet pulse", "D..D..D..D..", { spb: 3, hand: "reset" }),
  p("S23", 6, "Triplet roll", "DUDDUDDUDDUD", { spb: 3, hand: "reset" }),
  p("S24", 6, "Triplet alternate", "DUDUDUDUDUDU", { spb: 3 }),
  p("S25", 6, "Triplet alternate, gapped", "D.DU.UD.DU.U", { spb: 3 }),
  // Level 7: compound time.
  p("S26", 7, "Six-eight rock", "D.DU.U", { meter: [6, 8], spb: 3 }),
  p("S27", 7, "Six-eight lilt", "DUDDUD", { meter: [6, 8], spb: 3, hand: "reset" }),
  // Level 8: sixteenths.
  p("S28", 8, "Sixteenth eighths", "D.D.D.D.D.D.D.D.", { spb: 4 }),
  p("S29", 8, "Sixteenth push", "D.DUD.DUD.DUD.DU", { spb: 4 }),
  p("S30", 8, "Swung sixteenths", "D.DUD.DUD.DUD.DU", { spb: 4, swing: 66.7 }),
  // Level 9: syncopated sixteenths.
  p("S31", 9, "Late sixteenth", "D..UD..UD..UD..U", { spb: 4 }),
  p("S32", 9, "Syncopated drive", "D..U.UD..U.UD.DU", { spb: 4 }),
  p("S33", 9, "Offbeat sixteenths", "..DU.U.U..DU.U.U", { spb: 4 }),
]);
