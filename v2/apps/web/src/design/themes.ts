import type { Hex } from "./color";

/**
 * Every look of the app. This file is the only place a color, a font, a corner or a line weight of the look is written:
 * the stylesheets and the drawings read what theme.ts makes of it, and a test fails on a color written anywhere else.
 *
 * To add a look, copy one, give it an id and a name, and change what you like. Nothing else has to change. The tests
 * then say if a text would be hard to read on its background.
 */
export interface Theme {
  /** What the look is called where it is chosen. */
  readonly name: string;
  /** The page behind everything. */
  readonly background: Hex;
  /** Text, lines, borders and strings. The greys are mixed from it and the background. */
  readonly ink: Hex;
  /** What is playing now: the chord box, the bar, the beat. Ink is printed on it. */
  readonly highlight: Hex;
  /** Section titles on the page. */
  readonly heading: Hex;
  /** Start and Play, and the picking line on the neck. */
  readonly go: Hex;
  readonly goText: Hex;
  /** An option that is chosen. */
  readonly chosen: Hex;
  readonly chosenText: Hex;
  /** The bar at the top. The mark is the line under the page you are on. */
  readonly bar: Hex;
  readonly barText: Hex;
  readonly barMark: Hex;
  /** The column at the side. The accent is for its titles, its lines and the edge of a chosen option. */
  readonly side: Hex;
  readonly sideText: Hex;
  readonly sideFaded: Hex;
  readonly sideAccent: Hex;
  /** The notes on the neck, by finger. Ink is printed on them. */
  readonly finger1: Hex;
  readonly finger2: Hex;
  readonly finger3: Hex;
  /** Left out, it is the second printed over the first. */
  readonly finger4?: Hex | undefined;
  /** Chord notes, scale notes, and the third of a set of shapes. Left out, they are the first, second and fourth finger. */
  readonly chordNote?: Hex | undefined;
  readonly scaleNote?: Hex | undefined;
  readonly thirdShape?: Hex | undefined;
  /** Rounded corners of buttons, fields and boxes, in pixels. */
  readonly corners: number;
  /** Weight of the lines and borders: 1 is the poster's, 0.5 half of it. The neck's own lines stay. */
  readonly lines: number;
  /** The hard shadow under a button, in pixels. */
  readonly shadow: number;
  /** Titles, buttons and the labels on the neck. */
  readonly titleFont: string;
  readonly textFont: string;
}

const POSTER_TITLES = '"Big Shoulders Display Variable", "Arial Narrow", sans-serif';
const POSTER_TEXT = '"Zilla Slab", Georgia, serif';

export const themes = {
  /** Overprint with palette D, amp tolex: the look the app was designed in. */
  poster: {
    name: "Poster",
    background: "#e5e2da",
    ink: "#121212",
    highlight: "#ffd800",
    heading: "#8e1c16",
    go: "#b3261e",
    goText: "#ffffff",
    chosen: "#121212",
    chosenText: "#efe4cc",
    bar: "#1e1c1a",
    barText: "#efe4cc",
    barMark: "#d8c49a",
    side: "#2e2b28",
    sideText: "#efe4cc",
    sideFaded: "#bdb3a0",
    sideAccent: "#d8c49a",
    finger1: "#ffd800",
    finger2: "#22a7e0",
    finger3: "#e0338a",
    corners: 0,
    lines: 1,
    shadow: 2,
    titleFont: POSTER_TITLES,
    textFont: POSTER_TEXT,
  },
  /** Dark: the inks are deep, so that light lettering reads on them. */
  night: {
    name: "Night",
    background: "#20242b",
    ink: "#eee9dd",
    highlight: "#8a5a00",
    heading: "#f0a58f",
    go: "#c8402f",
    goText: "#ffffff",
    chosen: "#eee9dd",
    chosenText: "#20242b",
    bar: "#14171c",
    barText: "#eee9dd",
    barMark: "#e0a83c",
    side: "#191c22",
    sideText: "#eee9dd",
    sideFaded: "#a9adb5",
    sideAccent: "#e0a83c",
    finger1: "#8a5a00",
    finger2: "#17699b",
    finger3: "#a82a6b",
    finger4: "#2b7444",
    corners: 0,
    lines: 1,
    shadow: 2,
    titleFont: POSTER_TITLES,
    textFont: POSTER_TEXT,
  },
  /** Cool paper, navy ink, orange for now. */
  bluebird: {
    name: "Bluebird",
    background: "#e3eaef",
    ink: "#10243d",
    highlight: "#ffa630",
    heading: "#0f5c8c",
    go: "#c2410c",
    goText: "#ffffff",
    chosen: "#10243d",
    chosenText: "#f3f7fa",
    bar: "#10243d",
    barText: "#f3f7fa",
    barMark: "#ffa630",
    side: "#1b3555",
    sideText: "#f3f7fa",
    sideFaded: "#b4c4d6",
    sideAccent: "#ffc46b",
    finger1: "#ffa630",
    finger2: "#5cc0e8",
    finger3: "#f07a9a",
    finger4: "#6cc08b",
    corners: 4,
    lines: 1,
    shadow: 2,
    titleFont: POSTER_TITLES,
    textFont: POSTER_TEXT,
  },
  /** White and quiet: thin lines, round corners, no shadows. */
  clean: {
    name: "Clean",
    background: "#fafafa",
    ink: "#1f2328",
    highlight: "#a8e6b4",
    heading: "#1a6b3c",
    go: "#1a7f42",
    goText: "#ffffff",
    chosen: "#1f2328",
    chosenText: "#ffffff",
    bar: "#ffffff",
    barText: "#1f2328",
    barMark: "#1a7f42",
    side: "#eef1f3",
    sideText: "#1f2328",
    sideFaded: "#56606a",
    sideAccent: "#1a6b3c",
    finger1: "#ffd166",
    finger2: "#7cc4f0",
    finger3: "#f291b5",
    finger4: "#8fd694",
    corners: 8,
    lines: 0.6,
    shadow: 0,
    titleFont: POSTER_TITLES,
    textFont: POSTER_TEXT,
  },
  /** Clean in blue. */
  sky: {
    name: "Clear sky",
    background: "#fbfcfd",
    ink: "#1c2733",
    highlight: "#ffe08a",
    heading: "#1d5fa8",
    go: "#1d64b4",
    goText: "#ffffff",
    chosen: "#1c2733",
    chosenText: "#ffffff",
    bar: "#ffffff",
    barText: "#1c2733",
    barMark: "#1d64b4",
    side: "#eaf1f8",
    sideText: "#1c2733",
    sideFaded: "#52606e",
    sideAccent: "#1d5fa8",
    finger1: "#ff9d5c",
    finger2: "#4fbfa8",
    finger3: "#ab8ff2",
    finger4: "#ffc4e4",
    chordNote: "#ffd166",
    scaleNote: "#7cc4f0",
    thirdShape: "#93d7a0",
    corners: 8,
    lines: 0.6,
    shadow: 0,
    titleFont: POSTER_TITLES,
    textFont: POSTER_TEXT,
  },
  /** Clean at night: thin lines, round corners, no shadows. */
  dusk: {
    name: "After dark",
    background: "#1b1e23",
    ink: "#e8eaed",
    highlight: "#2a6b45",
    heading: "#7fd8a0",
    go: "#26804b",
    goText: "#ffffff",
    chosen: "#e8eaed",
    chosenText: "#1b1e23",
    bar: "#14161a",
    barText: "#e8eaed",
    barMark: "#7fd8a0",
    side: "#15181c",
    sideText: "#e8eaed",
    sideFaded: "#a3aab2",
    sideAccent: "#7fd8a0",
    finger1: "#8a6410",
    finger2: "#1f6690",
    finger3: "#9c3a66",
    finger4: "#35744a",
    corners: 8,
    lines: 0.6,
    shadow: 0,
    titleFont: POSTER_TITLES,
    textFont: POSTER_TEXT,
  },
  /** Clean with a plainer lettering, the Mac's and the iPad's own. */
  modern: {
    name: "Modern",
    background: "#ffffff",
    ink: "#1d1d1f",
    highlight: "#ffe9a8",
    heading: "#3a4a5c",
    go: "#c8372d",
    goText: "#ffffff",
    chosen: "#1d1d1f",
    chosenText: "#ffffff",
    bar: "#f5f5f7",
    barText: "#1d1d1f",
    barMark: "#c8372d",
    side: "#f5f5f7",
    sideText: "#1d1d1f",
    sideFaded: "#5c5c62",
    sideAccent: "#3a4a5c",
    finger1: "#ffcf5c",
    finger2: "#86c5ee",
    finger3: "#f39ab6",
    finger4: "#97d59c",
    corners: 10,
    lines: 0.6,
    shadow: 0,
    titleFont: '"Avenir Next Condensed", "Arial Narrow", sans-serif',
    textFont: '"Avenir Next", system-ui, sans-serif',
  },
  /** An old amp: straw, brown and oxblood. */
  tweed: {
    name: "Tweed",
    background: "#f3e6c8",
    ink: "#33200f",
    highlight: "#f5b93f",
    heading: "#7a2216",
    go: "#8f2a1c",
    goText: "#ffffff",
    chosen: "#4a2c14",
    chosenText: "#f8edd6",
    bar: "#4a2c14",
    barText: "#f8edd6",
    barMark: "#f5b93f",
    side: "#e4cf9f",
    sideText: "#33200f",
    sideFaded: "#644a30",
    sideAccent: "#7a2216",
    finger1: "#f5b93f",
    finger2: "#7fb3b0",
    finger3: "#dd7f63",
    finger4: "#a3b765",
    corners: 5,
    lines: 0.8,
    shadow: 1,
    titleFont: POSTER_TITLES,
    textFont: POSTER_TEXT,
  },
  /** Seafoam and coral. */
  surf: {
    name: "Surf",
    background: "#e6f3ee",
    ink: "#15363a",
    highlight: "#ffb39c",
    heading: "#0b6469",
    go: "#c23f2c",
    goText: "#ffffff",
    chosen: "#15363a",
    chosenText: "#f0faf6",
    bar: "#0f5257",
    barText: "#f0faf6",
    barMark: "#ffb39c",
    side: "#cfe8df",
    sideText: "#15363a",
    sideFaded: "#3d5a5c",
    sideAccent: "#0b6469",
    finger1: "#ffc46b",
    finger2: "#6cc5cf",
    finger3: "#f58f86",
    finger4: "#8fcf9b",
    corners: 8,
    lines: 0.7,
    shadow: 0,
    titleFont: POSTER_TITLES,
    textFont: POSTER_TEXT,
  },
  /** Dark brown wood and maple. */
  rosewood: {
    name: "Rosewood",
    background: "#2b1d18",
    ink: "#f3e3c8",
    highlight: "#8f5312",
    heading: "#f0b56a",
    go: "#b8452b",
    goText: "#ffffff",
    chosen: "#f3e3c8",
    chosenText: "#2b1d18",
    bar: "#1d130f",
    barText: "#f3e3c8",
    barMark: "#e0a350",
    side: "#221612",
    sideText: "#f3e3c8",
    sideFaded: "#bda88f",
    sideAccent: "#e8b063",
    finger1: "#8f5312",
    finger2: "#2f6b73",
    finger3: "#9a3a4a",
    finger4: "#55702f",
    corners: 5,
    lines: 0.8,
    shadow: 0,
    titleFont: POSTER_TITLES,
    textFont: POSTER_TEXT,
  },
  /** Grey but for the notes, what is playing and Start. */
  mono: {
    name: "Black and white",
    background: "#ffffff",
    ink: "#111111",
    highlight: "#e2e2e2",
    heading: "#111111",
    go: "#111111",
    goText: "#ffffff",
    chosen: "#111111",
    chosenText: "#ffffff",
    bar: "#111111",
    barText: "#ffffff",
    barMark: "#ffffff",
    side: "#f0f0f0",
    sideText: "#111111",
    sideFaded: "#575757",
    sideAccent: "#111111",
    finger1: "#ffd23f",
    finger2: "#72bdf0",
    finger3: "#f08ab0",
    finger4: "#86d08c",
    corners: 0,
    lines: 0.7,
    shadow: 0,
    titleFont: POSTER_TITLES,
    textFont: POSTER_TEXT,
  },
} as const satisfies Record<string, Theme>;

export type ThemeId = keyof typeof themes;

/** The look of a first visit. index.html and manifest.webmanifest hold its bar and background, for the time before the app is there. */
export const DEFAULT_THEME: ThemeId = "sky";
