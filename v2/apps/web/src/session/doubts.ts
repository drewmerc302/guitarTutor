/**
 * What an import found that the player should know, of the track that is played: which songs get a mark in the list, and which
 * files have a rhythm that is broken. A problem on a track nobody opens is not one of the song.
 */

import type { ImportIssue, ImportReport } from "@gt/contracts";
import { isPlayable } from "./trackChoice";

/** From this many bars on a row says that the import had warnings: one odd bar in a song is no news. */
const MARKED_FROM = 5;
/** A bar with more in it than this many times its length is far too full. */
const FAR_TOO_FULL = 1.5;

/** Said of a file that is refused, or found among the songs added before such files were. */
export const BROKEN_RHYTHM = "The rhythm in this file is broken: its bars hold far more notes than fit in them.";

/** The warnings and problems on one track and on the whole file. */
export const trackIssues = ({ issues }: Pick<ImportReport, "issues">, trackId: string | null): ImportIssue[] =>
  issues.filter((i) => i.severity !== "info" && (i.where?.track === undefined || i.where.track === trackId));

/** The bars of a track that are far too full. The report has how full a bar is in its sentence only (`validate` of @gt/score: a test holds the two together). */
function overfull({ issues }: ImportReport, trackId: string): Set<number> {
  const bars = new Set<number>();
  for (const { code, message, where } of issues) {
    if (code !== "bar-overfilled" || where?.track !== trackId || where.bar === undefined) continue;
    const [, filled, length] = /beats fill ([\d.]+) of ([\d.]+) ticks/u.exec(message) ?? [];
    if (Number(filled) > Number(length) * FAR_TOO_FULL) bars.add(where.bar);
  }
  return bars;
}

interface Doubts {
  /** How many bars something was found in. */
  readonly bars: number;
  /** How many are far too full, and 0 when the file has another track to play that has none of those, or is a PDF, whose rhythm is the reader's own. */
  readonly overfull: number;
}

/** The same for as long as the report is: the list asks for every song each time one is added. */
const known = new WeakMap<ImportReport, Map<string | null, Doubts>>();

function doubtsOf(report: ImportReport, trackId: string | null): Doubts {
  const tracks = known.get(report) ?? new Map<string | null, Doubts>();
  known.set(report, tracks);
  const had = tracks.get(trackId);
  if (had !== undefined) return had;
  const count = trackId === null || report.format === "pdf" ? 0 : overfull(report, trackId).size;
  const everywhere = count > 0 && report.tracks.filter(isPlayable).every((t) => overfull(report, t.id).size > 0);
  const doubts = { bars: new Set(trackIssues(report, trackId).flatMap((i) => i.where?.bar ?? [])).size, overfull: everywhere ? count : 0 };
  tracks.set(trackId, doubts);
  return doubts;
}

/** Whether enough bars of the track are in doubt to say so in the list. */
export const isDoubtful = (report: ImportReport, trackId: string | null): boolean => doubtsOf(report, trackId).bars >= MARKED_FROM;

/** Whether the rhythm may be broken, so that it is worth asking how many bars there are. */
export const mayBeBroken = (report: ImportReport, trackId: string | null): boolean => doubtsOf(report, trackId).overfull > 0;

/** Whether the rhythm is broken: half of the `bars` of the track, or more, are far too full. Such a file loses most of its notes when it is played. */
export const isBroken = (report: ImportReport, trackId: string | null, bars: number): boolean => mayBeBroken(report, trackId) && doubtsOf(report, trackId).overfull * 2 >= bars;

/** How many bars the file has, by the bars that are played: one that is repeated counts once. */
export const barCount = (bars: readonly { readonly sourceBar: number }[]): number => new Set(bars.map((b) => b.sourceBar)).size;
