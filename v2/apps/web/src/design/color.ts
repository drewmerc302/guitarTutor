/** Colour arithmetic for the ink set: overprint, screen tints and WCAG contrast. */

/** `#rrggbb`. */
export type Hex = `#${string}`;

/** What two inks give where one is printed over the other: the multiply product, channel by channel. */
export function multiply(a: Hex, b: Hex): Hex {
  throw new Error(`not implemented: ${a} ${b}`);
}

/** An ink printed as a screen of `coverage` (0 to 1) on `paper`, as the flat colour the eye mixes. */
export function screenTint(ink: Hex, paper: Hex, coverage: number): Hex {
  throw new Error(`not implemented: ${ink} ${paper} ${coverage}`);
}

/** WCAG contrast ratio, 1 to 21, in either order. */
export function contrastRatio(a: Hex, b: Hex): number {
  throw new Error(`not implemented: ${a} ${b}`);
}

/** The WCAG AA minimum for text of `px` pixels: 3 at 24 px and above, else 4.5. */
export function minimumTextContrast(px: number): 3 | 4.5 {
  throw new Error(`not implemented: ${px}`);
}
