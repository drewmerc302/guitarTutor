/**
 * What happens to a file once it has been read (UX-10a). This is the one place that decides it, so that every kind of file
 * (a PDF score is one) joins the add flow here: it is read into an `ImportReport` by the session, and these two
 * answers say whether the player is asked before it is added and what adding it does.
 */

import type { ImportReport } from "@gt/contracts";
import { playableCount } from "../../session";

/** A report holds something the player should know: anything above `info`. The same test the list uses to mark a row. */
export const hasWarnings = (report: ImportReport): boolean => report.issues.some((i) => i.severity !== "info");

/**
 * A file with something to warn about stops at the confirm panel. One with nothing to warn about is added at once. A PDF
 * always stops there: it is a reading of a drawing, and the player is shown what the reader was unsure of (or told that
 * it was sure) before the notes go on the neck. So does one file added on its own (`alone`) with more than one track to play,
 * whose list of tracks is the panel's (UX-13a). A chord sheet has no track and no notes to be unsure of: it is added at once. Files added together take the pick, and the list opens when each is first played.
 */
export const needsConfirm = (report: ImportReport, alone = false): boolean => hasWarnings(report) || (report.format === "pdf" && report.tracks.length > 0) || (alone && playableCount(report) > 1);

/** What adding does. One file on its own opens in Play (a chord sheet in Practice); files that came together are added and the Library stays (nothing opens, one note counts them). */
export const howToAdd = (alone: boolean): "open" | "quiet" => (alone ? "open" : "quiet");
