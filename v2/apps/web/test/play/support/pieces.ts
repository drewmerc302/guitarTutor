/**
 * Pieces for the Play screen's tests that no fixture folder has: chords with a
 * long form, a one-bar piece and a bass. Plain alphaTex, imported like any file.
 */

const HEAD = (title: string, tuning: string): string => `\\title "${title}"
\\tempo 100
\\track "${title}"
\\staff {tabs}
\\tuning (${tuning})
\\ks bminor
`;

const SIX = "E4 B3 G3 D3 A2 E2";

/** Twelve bars of a minor blues in B, with a chord on every bar and a full bend at the end of each. */
export const CHORDS = {
  name: "twelve-bars-with-chords",
  text:
    HEAD("Twelve bars with chords", SIX) +
    ["Bm", "Bm", "Bm", "Bm", "Em", "Em", "Bm", "Bm", "F#m", "Em", "Bm", "F#m"]
      .map((chord) => `7.2{ch "${chord}"}.4 9.3.4 7.3.4 9.4{be bend (0 0 30 4 60 4)}.4 |`)
      .join("\n"),
};

/** One bar, no chords. */
export const ONE_BAR = { name: "one-bar", text: `${HEAD("One bar", SIX)}7.2.4 9.3.4 7.3.4 9.4.4` };

/** A four-string bass in standard tuning. */
export const BASS = { name: "bass-line", text: `${HEAD("Bass line", "G2 D2 A1 E1")}0.4.4 2.4.4 0.3.4 2.3.4 | 0.4.1` };

/** A title that does not fit on one line. */
export const LONG_TITLE = {
  name: "long-title",
  text: `${HEAD("Variations on a minor blues theme for solo guitar, second movement, slow and with feeling, revised edition", SIX)}7.2.4 9.3.4 7.3.4 9.4.4`,
};

/**
 * Whole notes that sound on the first string and on the sixth, with a bend on
 * the first: the D chord 2-3-2-0 of the strings 1 to 4, a low G, a bent top
 * note, a high note and a low double stop. `RING` names a chord on every bar,
 * so that it has a form grid (twelve bars: the filler is a middle string); `RING_PLAIN` has none.
 */
const RING_BARS = ["(2.1 3.2 2.3 0.4).1", "3.6.1", "9.1{be bend (0 0 30 4 60 4)}.1", "3.1.1", "(3.6 2.5).1", ...Array.from({ length: 7 }, () => "5.3.1")];
const RING_TEXT = (chords: boolean): string =>
  HEAD("Rings", SIX).replace("bminor", "dmajor") +
  RING_BARS.map((bar, i) => (chords ? `${bar} {ch "${["D", "G", "A", "D", "G"][i] ?? "A"}"}` : bar)).join(" | ");
export const RING = { name: "rings", text: RING_TEXT(true) };
export const RING_PLAIN = { name: "rings-plain", text: RING_TEXT(false) };

/**
 * Twelve bars at 240 beats a minute, so that a whole piece plays in twelve
 * seconds: a bend in every bar, two at once in bar 2, chord names of two to
 * eight characters, and bars 10 to 12, which have one digit more.
 */
const BEND = "{be bend (0 0 30 4 60 4)}";
const TORTURE_BARS: readonly string[] = [
  `7.2{ch "Bm"}.4 9.3.4 7.3.4 9.4${BEND}.4`,
  `(9.2${BEND} 9.3${BEND}).2 {ch "F#m7b5/C"} 7.3.4 9.4.4`,
  `7.2{ch "Cmaj7/G"}.4 9.3.4 7.3${BEND}.4 9.4.4`,
  `7.2{ch "B"}.4 9.3${BEND}.4 7.3.4 9.4.4`,
  `7.1{ch "Em"}.4 9.2.4 7.2.4 9.3${BEND}.4`,
  `7.2{ch "Em7"}.4 9.3.4 7.3.4 9.4${BEND}.4`,
  `7.2{ch "Bm"}.4 9.3${BEND}.4 7.3.4 9.4.4`,
  `7.2{ch "Bm"}.4 9.3.4 7.3.4 9.4${BEND}.4`,
  `7.2{ch "F#m"}.4 9.3${BEND}.4 7.3.4 9.4.4`,
  `7.2{ch "Em"}.4 9.3.4 7.3${BEND}.4 9.4.4`,
  `7.2{ch "Bm"}.4 9.3.4 7.3.4 9.4${BEND}.4`,
  `7.2{ch "F#m"}.4 9.3${BEND}.4 7.3.4 9.4.4`,
];
export const TORTURE = { name: "torture", text: HEAD("Torture", SIX).replace("\\tempo 100", "\\tempo 240") + TORTURE_BARS.join("\n| ") };

/** Four tracks of two bars, for a sheet that has to be gone through. */
export const FOUR_TRACKS = {
  name: "four-tracks",
  text:
    `\\title "Four tracks"\n\\tempo 100\n` +
    ["Lead", "Rhythm", "Bass line", "Keys"].map((name) => `\\track "${name}"\n\\staff {tabs}\n\\tuning (${SIX})\n7.2.4 9.3.4 7.3.4 9.4.4 | 7.2.4 9.3.4 7.3.4 9.4.4\n`).join(""),
};

/**
 * Twelve bars at 240 beats a minute that go from the open strings to the 15th
 * fret and back, so that the camera moves between a window with the nut in view
 * and one without it.
 */
const SWEEP_BARS: readonly string[] = [
  "0.1.4 3.2.4 0.3.4 2.4.4",
  "0.1.4 3.2.4 0.3.4 2.4.4",
  "12.2.4 14.3.4 15.1.4 12.4.4",
  "12.2.4 14.3.4 15.1.4 12.4.4",
  "0.1.4 3.2.4 0.3.4 2.4.4",
  "15.1.4 14.2.4 12.3.4 14.4.4",
  "0.1.4 3.2.4 0.3.4 2.4.4",
  "12.2.4 14.3.4 15.1.4 12.4.4",
  "0.1.4 3.2.4 0.3.4 2.4.4",
  "15.1.4 14.2.4 12.3.4 14.4.4",
  "0.1.4 3.2.4 0.3.4 2.4.4",
  "12.2.4 14.3.4 15.1.4 12.4.4",
];
export const SWEEP = { name: "sweep", text: HEAD("Sweep", SIX).replace("\\tempo 100", "\\tempo 240") + SWEEP_BARS.join("\n| ") };

/**
 * A song as the sizes are judged by: chords on most bars, fast sixteenths,
 * bends, chord stacks, a long title and two tracks (a lead of 24 bars and a
 * rhythm part of whole-note chords).
 */
const SONG_BEND = "{be bend (0 0 30 4 60 4)}";
const SONG_BARS = [
  `7.2{ch "Bm"}.4 9.3.4 7.3.4 9.4${SONG_BEND}.4`,
  `7.1{ch "Bm"}.16 10.1.16 7.1.16 10.2.16 7.2.16 9.3.16 7.3.16 9.3.16 7.2.16 10.2.16 7.1.16 10.1.16 12.1.16 10.1.16 7.1.16 10.2.16`,
  `10.2${SONG_BEND}.4{ch "A"} 10.2.8 7.2.8 9.3${SONG_BEND}.4 7.3.8 9.4.8`,
  `(7.4 7.3 7.2).2{ch "G"} (5.4 5.3 5.2).2`,
  `14.1${SONG_BEND}.8{ch "Em"} 14.1.8 12.1.8 15.2.8 14.2.16 12.2.16 14.3.16 12.3.16 14.3${SONG_BEND}.4`,
  `12.1{ch "Bm"}.16 15.1.16 12.1.16 15.2.16 12.2.16 15.2.16 12.2.16 14.3.16 12.3.16 14.3.16 12.3.16 14.4.16 12.4.16 14.4.16 12.5.16 14.5.16`,
  `(2.6 4.5 4.4 3.3 2.2 2.1).2{ch "F#m7b5"} 7.2.4 9.3.4`,
  `7.3{ch "Bm"}.4 9.4.4 7.4.4 9.5.4`,
];
const SONG_CHORDS = ["Bm", "A", "G", "Em", "Bm", "A", "G", "F#m7b5"];
const songTrack = (name: string, bars: readonly string[]): string => `\\track "${name}"\n\\staff {tabs}\n\\tuning (${SIX})\n\\ks bminor\n${bars.join("\n| ")}\n`;
export const SONG = {
  name: "slow-river",
  text:
    `\\title "Slow river at the edge of town, live at the Harbour Hall, second night"\n\\artist "The Long Weekend Band"\n\\tempo 92\n` +
    songTrack("Lead guitar", [...SONG_BARS, ...SONG_BARS, ...SONG_BARS]) +
    songTrack(
      "Rhythm guitar",
      Array.from({ length: 24 }, (_, i) => `(2.6 4.5 4.4 4.3 3.2 2.1).1{ch "${SONG_CHORDS[i % 8] ?? "Bm"}"}`),
    ),
};
