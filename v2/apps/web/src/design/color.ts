/** Colour arithmetic for the ink set: overprint, screen tints and WCAG contrast. */

/** `#rrggbb`. */
export type Hex = `#${string}`;

type Rgb = readonly [number, number, number];

const rgb = (hex: Hex): Rgb => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const hex = (c: Rgb): Hex => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const zip = (a: Rgb, b: Rgb, f: (x: number, y: number) => number): Rgb => [f(a[0], b[0]), f(a[1], b[1]), f(a[2], b[2])];

/** What two inks give where one is printed over the other: the multiply product, channel by channel. */
export function multiply(a: Hex, b: Hex): Hex {
  return hex(zip(rgb(a), rgb(b), (x, y) => (x * y) / 255));
}

/** An ink printed as a screen of `coverage` (0 to 1) on `paper`, as the flat colour the eye mixes. */
export function screenTint(ink: Hex, paper: Hex, coverage: number): Hex {
  return hex(zip(rgb(ink), rgb(paper), (i, p) => i * coverage + p * (1 - coverage)));
}

/** WCAG relative luminance. */
function luminance(h: Hex): number {
  const [r, g, b] = rgb(h).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21, in either order. */
export function contrastRatio(a: Hex, b: Hex): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** The WCAG AA minimum for text of `px` pixels: 3 at 24 px and above, else 4.5. */
export function minimumTextContrast(px: number): 3 | 4.5 {
  return px >= 24 ? 3 : 4.5;
}
