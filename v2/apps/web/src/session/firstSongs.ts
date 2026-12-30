/**
 * The songs of the first lessons: traditional, with two, three or four open chords, a chord a bar. They are not in the
 * Library, and what is done with them leaves it alone.
 */

import type { SongOpening } from "./demoSheet";
import type { SheetSong } from "./song";

interface FirstSong {
  id: string;
  title: string;
  /** A pattern of downstrokes in the meter of the song. */
  pattern: "S03" | "S04";
  bpm: number;
  parts: readonly { name: string; lines: readonly string[] }[];
}

const FOUR = "S03";
const THREE = "S04";

/** Two chords back and forth, which is what a change is practiced with. */
export const WARM_UP = "em-am";

const SONGS: readonly FirstSong[] = [
  { id: WARM_UP, title: "Em and Am, back and forth", pattern: FOUR, bpm: 60, parts: [{ name: "", lines: ["Em Am Em Am", "Em Am Em Am"] }] },
  { id: "clementine", title: "Clementine", pattern: THREE, bpm: 80, parts: [{ name: "Verse", lines: ["G G G D", "D G D G"] }, { name: "Chorus", lines: ["G G G D", "D G D G"] }] },
  { id: "down-in-the-valley", title: "Down in the Valley", pattern: THREE, bpm: 80, parts: [{ name: "Verse 1", lines: ["G G G G D D", "D D D D G G"] }, { name: "Verse 2", lines: ["G G G G D D", "D D D D G G"] }] },
  { id: "oh-susanna", title: "Oh! Susanna", pattern: FOUR, bpm: 80, parts: [{ name: "Verse", lines: ["G G G D", "G G D G", "G G G D", "G G D G"] }, { name: "Chorus", lines: ["C C G D", "G G D G"] }] },
  { id: "saints", title: "When the Saints Go Marching In", pattern: FOUR, bpm: 80, parts: [{ name: "Verse", lines: ["G G G G", "G G D D", "G G C C", "G D G G"] }] },
  { id: "amazing-grace", title: "Amazing Grace", pattern: THREE, bpm: 80, parts: [{ name: "Verse", lines: ["G G C G", "G Em D D", "G G C G", "Em D G G"] }] },
  { id: "scarborough-fair", title: "Scarborough Fair", pattern: THREE, bpm: 80, parts: [{ name: "Verse", lines: ["Am Am G Am Am", "C C D Am Am", "Am C C G G", "Am G G Am Am"] }] },
];

/** The chords of a line, one after the other, with room between them. */
const lineOf = (text: string): SheetSong["sheet"]["sections"][number]["lines"][number] => {
  const names = text.split(" ");
  return { words: " ".repeat(names.length), chords: names.map((name, at) => ({ name, at })) };
};

export const FIRST_SONGS: readonly (SheetSong & { opening: SongOpening })[] = SONGS.map(({ id, title, pattern, bpm, parts }) => ({
  id,
  title,
  artist: null,
  sheet: { title, artist: "", capo: 0, sections: parts.map(({ name, lines }) => ({ name, lines: lines.map(lineOf) })) },
  timing: null,
  opening: { pattern, bpm },
}));

/** What the list of them says: each with its chords, once each, in the order they come. */
export const firstSongs: readonly { id: string; title: string; chords: readonly string[] }[] = FIRST_SONGS.map(({ id, title, sheet }) => ({
  id,
  title,
  chords: [...new Set(sheet.sections.flatMap((s) => s.lines.flatMap((l) => l.chords.map((c) => c.name))))],
}));

