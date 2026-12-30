/** A song from its chord sheet, as Practice plays it: its chords one after the other, and where each stands over the words. */

import type { ChordSymbol, Instrument, Key } from "@gt/contracts";
import { voicings } from "@gt/fretboard";
import type { ChordSheet } from "@gt/pdftab";
import { detectKey } from "@gt/theory";
import { FIRST_KEY } from "./keys";
import { chordOf, chordText } from "./music";
import type { SongOpening } from "./demoSheet";
import type { SongTiming } from "./timing";
import type { SongSheetState } from "./types";

/** A song of the Library that has a chord sheet. */
export interface SheetSong {
  id: string;
  title: string;
  artist: string | null;
  sheet: ChordSheet;
  /** How long its chords last, `null` until they were tapped. */
  timing: SongTiming | null;
  /** How it is strummed the first time, where that is known. */
  opening?: SongOpening | null;
}

/** What a chord can be played as, the nearest to its name first: without its bass note, then without what its name ends in. */
function* near(name: string): Generator<ChordSymbol> {
  const [, root = "", rest = ""] = /^([A-G][#b♯♭]?)(.*)$/.exec(name) ?? [];
  const slash = rest.lastIndexOf("/");
  const bass = slash >= 0 && /^[A-G]/.test(rest.slice(slash + 1)) ? rest.slice(slash) : "";
  const quality = bass === "" ? rest : rest.slice(0, slash);
  for (let length = quality.length; length >= 0; length--) {
    for (const end of bass === "" ? [""] : [bass, ""]) {
      const chord = chordOf(`${root}${quality.slice(0, length)}${end}`);
      if (chord !== undefined) yield chord;
    }
  }
}

/** The chord that is played for a name on a sheet: itself where the app knows it and this tuning has it, else the nearest one that can be played. */
function playedAs(name: string, instrument: Instrument): ChordSymbol {
  let first: ChordSymbol | undefined;
  for (const chord of near(name)) {
    first ??= chord;
    const r = voicings(instrument, chord, { maxResults: 1 });
    if (r.ok && r.value.length > 0) return chord;
  }
  return first ?? { root: { letter: "C", accidental: 0 }, quality: "maj" };
}

export interface SongChord {
  /** As the sheet writes it. */
  name: string;
  chord: ChordSymbol;
  /** The chord played in its place, by name, when it is another; else `null`. */
  instead: string | null;
}

/** The chords of a song in order, and the key they are most likely in. */
export function songChords(sheet: ChordSheet, instrument: Instrument): { chords: SongChord[]; key: Key } {
  const known = new Map<string, SongChord>();
  const chords = sheet.sections.flatMap((s) =>
    s.lines.flatMap((l) =>
      l.chords.map(({ name }) => {
        const found = known.get(name);
        if (found !== undefined) return found;
        const chord = playedAs(name, instrument);
        const written = chordOf(name);
        const text = chordText(chord);
        const made: SongChord = { name, chord, instead: written !== undefined && chordText(written) === text ? null : text };
        known.set(name, made);
        return made;
      }),
    ),
  );
  const keys = detectKey({ kind: "chords", chords: chords.map((c) => c.chord) });
  return { chords, key: (keys.ok ? keys.value[0]?.key : undefined) ?? FIRST_KEY };
}

/** The song as it is drawn: each line in pieces that begin where a chord stands. Chords go by their place in the song. */
export function songState({ id, title, artist, sheet, timing, opening }: SheetSong): SongSheetState {
  let next = 0;
  const sections = sheet.sections.map((s) => {
    const from = next;
    const lines = s.lines.map((l) => {
      const start = next;
      const first = l.chords[0]?.at ?? l.words.length;
      const pieces = [
        ...(first > 0 ? [{ text: l.words.slice(0, first), chord: null }] : []),
        ...l.chords.map((c, i) => ({ text: l.words.slice(c.at, l.chords[i + 1]?.at ?? l.words.length), chord: next++ })),
      ];
      return { from: start, to: next, pieces };
    });
    return { name: s.name, from, to: next, lines };
  });
  return { id, title, artist, capo: sheet.capo, bpm: timing === null ? null : Math.round(timing.bpm), fullBpm: Math.round(timing?.bpm ?? opening?.bpm ?? 0) || null, sections };
}
