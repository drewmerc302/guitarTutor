import { themeColors, type ColorName } from "../../src/design/theme";
import { DEFAULT_THEME, themes } from "../../src/design/themes";

/** The look the tests see: the one of a first visit. */
export const look = themes[DEFAULT_THEME];
const colors = themeColors(look);

/** A color of the look as a browser gives it back. */
export const rgb = (name: ColorName): string => `rgb(${[1, 3, 5].map((i) => String(parseInt(colors[name].slice(i, i + 2), 16))).join(", ")})`;
