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
