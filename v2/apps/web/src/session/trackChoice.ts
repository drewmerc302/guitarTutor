/**
 * Which track of a file is played, and how the list of tracks reads (UX-13a, UX-13b). The importer's own default (the first six-string
 * track that is not percussion) is not used as it is: it picked an empty first track and played silence. The web session picks here, in one place.
 */

import type { ImportReport, ImportTrackSummary, Timeline } from "@gt/contracts";

type Tracks = Pick<ImportReport, "tracks" | "defaultTrackId">;

/** Names that read as another part than the guitar, in any case and in the languages files come in. */
const OTHER_PART = /vocal|vokal|voice|vox|voix|voce|\bvoc\b|sing(?:er|ing)|choir|lyric|parole|bass|drum|perc|keys|keyb|piano|organ|synth|violin|viola\b|cello|flute|sax|harmonica/i;
/** Played much as a guitar is: nearer to one than a voice or a piano. */
const PLUCKED = /ukulele|\buke\b|mandolin|banjo/i;
const GUITAR = /guit|gitar|chitar|\bgtr|\bgt\b/i;

/** Sounds of the General MIDI list: the guitars, and from the sitar to the koto what is plucked too. */
const soundsAs = (t: ImportTrackSummary, from: number, to: number): boolean => t.program !== undefined && t.program >= from && t.program <= to;

const isOther = (t: ImportTrackSummary): boolean => OTHER_PART.test(t.name);
const isPlucked = (t: ImportTrackSummary): boolean => !isOther(t) && (PLUCKED.test(t.name) || soundsAs(t, 104, 107));
/** By its name or, where that says nothing ("Track 2", the name of who plays it), by its sound. */
const isGuitar = (t: ImportTrackSummary): boolean => !isOther(t) && !PLUCKED.test(t.name) && (GUITAR.test(t.name) || soundsAs(t, 24, 31));

/** Something to play: not percussion, and with at least one note. */
export const isPlayable = (t: ImportTrackSummary): boolean => !t.isPercussion && t.noteCount > 0;

/** How many tracks of the file can be played. */
export const playableCount = (report: Pick<ImportReport, "tracks">): number => report.tracks.filter(isPlayable).length;

/**
 * The track a file opens on: a guitar whenever there is one. The first of these, among the tracks that are not percussion and have notes:
 * 1. a guitar with at least six strings, then any guitar;
 * 2. a ukulele, a banjo or the like;
 * 3. a track with at least six strings that is not named as another part (the file may not say what it sounds as);
 * 4. any of them;
 * and else the importer's default, or the first track.
 * `null` for a file with no tracks.
 */
export function pickTrack(report: Tracks): string | null {
  const { tracks } = report;
  const playable = tracks.filter(isPlayable);
  const guitars = playable.filter(isGuitar);
  const picked = guitars.find((t) => t.strings >= 6) ?? guitars[0] ?? playable.find(isPlucked) ?? playable.find((t) => t.strings >= 6 && !isOther(t)) ?? playable[0];
  return picked?.id ?? report.defaultTrackId ?? tracks[0]?.id ?? null;
}

/** One track in the list the player chooses from. */
export interface TrackRow {
  id: string;
  /** The track's name alone, as the track button shows it. */
  name: string;
  strings: number;
  noteCount: number;
  /** What a reader hears of it: "Lead guitar, 6 strings, 1,204 notes", or "No notes". */
  label: string;
  isDefault: boolean;
  selected: boolean;
  /** False for a track with no notes, unless no track has any. */
  choosable: boolean;
}

const plural = (n: number, one: string, many: string): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/**
 * The tracks to choose from: percussion left out, a track with no notes last and not to be chosen (unless none has notes, when all can be, in the file's order).
 */
export function trackRows(report: Tracks, selectedId: string | null): TrackRow[] {
  const listed = report.tracks.filter((t) => !t.isPercussion);
  const anyNotes = listed.some((t) => t.noteCount > 0);
  const picked = pickTrack(report);
  const row = (t: ImportTrackSummary): TrackRow => ({
    id: t.id,
    name: t.name,
    strings: t.strings,
    noteCount: t.noteCount,
    label: `${t.name}, ${plural(t.strings, "string", "strings")}, ${t.noteCount > 0 ? plural(t.noteCount, "note", "notes") : "No notes"}`,
    isDefault: t.id === picked,
    selected: t.id === selectedId,
    choosable: t.noteCount > 0 || !anyNotes,
  });
  const rows = listed.map(row);
  return [...rows.filter((r) => r.choosable), ...rows.filter((r) => !r.choosable)];
}

/**
 * Where a piece starts: the first tick of the bar that holds its first note, so that a track that comes in late does not
 * open on bars of silence. Tick 0 when it has no notes. Every event of a timeline is a note that sounds.
 */
export function startOf({ bars, events }: Pick<Timeline, "bars" | "events">): number {
  const first = events.reduce((tick, e) => Math.min(tick, e.tick), Number.POSITIVE_INFINITY);
  return bars.find((b) => b.startTick <= first && first < b.endTick)?.startTick ?? 0;
}

/**
 * Where a piece goes on from when its track is changed: the point it was at; the start of the last bar when that is past the end of the new track;
 * the start in a count-in, which is before the first tick. Never before `from`, where the new track starts (0 to allow any place, as with a loop).
 */
export function switchPoint(bars: readonly { startTick: number }[], endTick: number, tick: number, from = 0): number {
  const at = tick < endTick ? tick : (bars[bars.length - 1]?.startTick ?? 0);
  return Math.max(from, at);
}
