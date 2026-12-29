/** A chord sheet that ships with the app, from its text: the few marks of ChordPro it uses, and how it is strummed. */

import type { ChordSheet, SheetChord, SheetSection } from "@gt/pdftab";

/** What a song is strummed in the first time it is opened. */
export interface SongOpening {
  /** The id of a strumming pattern, whose meter is that of the song. */
  pattern: string;
  bpm: number;
}

export interface DemoSheet {
  sheet: ChordSheet;
  opening: SongOpening | null;
}

/**
 * `[G]words` puts a chord over the word it stands before, for a bar; chords with no words are a line as well.
 * `{comment: Verse 1}` begins a part, `{x_pattern: S26}` and `{tempo: 76}` say how it is strummed, and a line with `#`
 * is a note to who reads the file.
 */
export function demoSheetOf(text: string): DemoSheet {
  const about: Record<string, string> = {};
  const sections: SheetSection[] = [];
  for (const line of text.split(/\r?\n/)) {
    const [, name, value = ""] = /^\{(\w+):\s*(.*?)\s*\}$/.exec(line) ?? [];
    if (name === "comment") sections.push({ name: value, lines: [] });
    else if (name !== undefined) about[name] = value;
    else if (line.trim() !== "" && !line.startsWith("#")) {
      let words = "";
      const chords: SheetChord[] = [];
      for (const [i, part] of line.split(/\[([^\]]+)\]/).entries()) {
        if (i % 2 === 1) chords.push({ name: part, at: words.length });
        else words += part;
      }
      if (sections.length === 0) sections.push({ name: "", lines: [] });
      sections.at(-1)?.lines.push({ words, chords });
    }
  }
  const bpm = Number(about.tempo);
  return {
    sheet: { title: about.title ?? "", artist: about.artist ?? "", capo: 0, sections },
    opening: about.x_pattern === undefined || !(bpm > 0) ? null : { pattern: about.x_pattern, bpm },
  };
}
