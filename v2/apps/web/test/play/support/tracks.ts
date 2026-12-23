/**
 * Files of several tracks, for the tests of which track a piece opens on and of changing it while it plays (UX-13).
 * Plain alphaTex, imported like any file.
 */

const SIX = "E4 B3 G3 D3 A2 E2";
const BASS_TUNING = "G2 D2 A1 E1";
const SIX_BAR = "7.2.4 9.3.4 7.3.4 9.4.4";
const BASS_BAR = "0.4.4 2.4.4 0.3.4 2.3.4";

interface Part {
  name: string;
  tuning: string;
  bars: number;
  /** Only rests: a track with no notes. */
  rest?: boolean;
}

const tracksOf = (title: string, parts: readonly Part[]): string =>
  `\\title "${title}"\n\\tempo 120\n` +
  parts
    .map((p) => {
      const bar = p.rest === true ? "r.1" : p.tuning === SIX ? SIX_BAR : BASS_BAR;
      return `\\track "${p.name}"\n\\staff {tabs}\n\\tuning (${p.tuning})\n${Array.from({ length: p.bars }, () => bar).join("\n| ")}\n`;
    })
    .join("");

/** A lead and a bass of eight bars each: two playable tracks, the lead first. */
export const LEAD_AND_BASS = {
  name: "lead-and-bass",
  text: tracksOf("Lead and bass", [
    { name: "Lead guitar", tuning: SIX, bars: 8 },
    { name: "Bass", tuning: BASS_TUNING, bars: 8 },
  ]),
};

/**
 * The importer's default and the one a player wants are far apart: an empty six-string track first (the one that played silence), then a vocal line,
 * a bass, the guitar and a second guitar. The guitar is the one to open on.
 */
export const MIXED_TRACKS = {
  name: "mixed-tracks",
  text: tracksOf("Mixed tracks", [
    { name: "Click", tuning: SIX, bars: 8, rest: true },
    { name: "Lead Vocal", tuning: SIX, bars: 8 },
    { name: "Bass", tuning: BASS_TUNING, bars: 8 },
    { name: "Guitar", tuning: SIX, bars: 8 },
    { name: "Rhythm", tuning: SIX, bars: 8 },
  ]),
};

/** One track with notes and one without: the file has a list of tracks, and one thing to play. */
export const ONE_AND_EMPTY = {
  name: "one-and-empty",
  text: tracksOf("One and empty", [
    { name: "Silent", tuning: SIX, bars: 4, rest: true },
    { name: "Guitar", tuning: SIX, bars: 4 },
  ]),
};
