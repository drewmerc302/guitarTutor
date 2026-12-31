import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Glyph } from "../../design";
import { dateWords } from "../../design/dates";
import { safeText } from "../../design/text";
import { loopBarsWords } from "../../parts/ribbonLayout";
import type { LibraryRow, RowBookmark, SongPlace, SongSection } from "../../session";

/**
 * What a row says of its item, the same whether the row is there to be opened or to be chosen among others. All of it is
 * drawn in spans: a row that can be chosen is one label, which holds nothing else.
 */

/** How many chords a row names, of a chord sheet or a progression. */
const CHORDS_SHOWN = 8;
const TITLE_CHARS = 120;

const NO_MARKS: readonly RowBookmark[] = [];
const NO_SECTIONS: readonly SongSection[] = [];

/** The first line: the title, and the artist after it; for a version among those of its song, the name of its file. */
export function RowName({ row, version = false }: { row: LibraryRow; version?: boolean }): ReactNode {
  const silent = row.silent === true ? <span className="lib-silent">No sound</span> : null;
  if (version)
    return (
      <span className="lib-line-first">
        <bdi className="lib-file-name">{safeText(row.file ?? row.title, TITLE_CHARS)}</bdi>
        {silent}
      </span>
    );
  const artist = row.artist === null ? "" : safeText(row.artist, TITLE_CHARS);
  return (
    <span className="lib-line-first">
      <bdi className="lib-title">{safeText(row.title, TITLE_CHARS)}</bdi>
      {artist === "" ? null : <bdi className="lib-artist">{artist}</bdi>}
      {silent}
    </span>
  );
}

/** When it was played and added, in a column of its own. */
export function RowWhen({ row }: { row: LibraryRow }): ReactNode {
  const played = dateWords(row.lastPlayed);
  // The demo songs came with the app: the day of that says nothing.
  const added = row.demo === true ? "" : dateWords(row.added ?? null);
  return (
    <span className="lib-when">
      <span className={played === "" ? "lib-played lib-quiet" : "lib-played"}>{played === "" ? "Not played yet" : `Played ${played}`}</span>
      {added === "" ? null : <span className="lib-added">{`Added ${added}`}</span>}
    </span>
  );
}

const fretWords = ({ from, to }: { from: number; to: number }): string => (from === to ? `Fret ${String(from)}` : `Frets ${String(from)} to ${String(to)}`);

/** How many of the bookmarks have room on the one line, with what else is on it; never fewer than one. */
function roomFor(line: HTMLElement, count: number): number {
  const gap = parseFloat(getComputedStyle(line).columnGap) || 0;
  let used = 0;
  let more = 0;
  const marks: number[] = [];
  for (const el of line.children) {
    const width = el.getBoundingClientRect().width + gap;
    if (el.matches("[data-mark]")) marks.push(width);
    else if (el.matches("[data-more]")) more = width;
    else used += width;
  }
  const room = line.clientWidth + gap - used;
  let sum = 0;
  let fit = 0;
  for (const [i, width] of marks.entries()) {
    sum += width;
    if (sum + (i === count - 1 ? 0 : more) > room) break;
    fit = i + 1;
  }
  return Math.max(1, fit);
}

/**
 * The second line: of something saved what tells it from its neighbors (its frets or its chords, and its tempo), how it went, the player's own bookmarks as many as there is room for, and how many sections the file
 * has. With `openAt` a bookmark opens the song there, and the sections unfold under the line, each a button too. `first` stands
 * before all of it, and `lists` names the player's lists the song is in.
 */
export function RowFacts({ row, song, openAt, first, lists = "" }: { row: LibraryRow; song: string; openAt?: (place: SongPlace) => void; first?: ReactNode; lists?: string | undefined }): ReactNode {
  const marks = row.bookmarks ?? NO_MARKS;
  const chords = row.chords ?? row.changes;
  const sections = row.sections ?? NO_SECTIONS;
  const line = useRef<HTMLSpanElement>(null);
  const [all, setAll] = useState(false);
  const [unfolded, setUnfolded] = useState(false);
  /** How many fit, for these bookmarks at this width; until it is known all of them are drawn, to be measured. */
  const [measured, setMeasured] = useState<{ marks: readonly RowBookmark[]; width: number; fit: number } | null>(null);
  const fit = all || measured?.marks !== marks ? null : measured.fit;
  const several = marks.length > 1 && !all;

  useLayoutEffect(() => {
    const el = line.current;
    if (!several || fit !== null || el === null || el.clientWidth === 0) return;
    setMeasured({ marks, width: el.clientWidth, fit: roomFor(el, marks.length) });
  }, [several, fit, marks]);
  useLayoutEffect(() => {
    const el = line.current;
    if (!several || el === null) return undefined;
    const watch = new ResizeObserver(() => setMeasured((m) => (m?.width === el.clientWidth ? m : null)));
    watch.observe(el);
    return () => watch.disconnect();
  }, [several]);

  /** "More" goes with its press: the first of those it showed has the focus. */
  const next = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (next.current === null) return;
    line.current?.querySelectorAll<HTMLElement>("[data-mark]")[next.current]?.focus();
    next.current = null;
  }, [all]);

  if (row.bestBpm === null && row.stoppedAt === undefined && row.tempo === undefined && row.frets === undefined && chords === undefined && !row.warning && marks.length === 0 && sections.length === 0 && first === undefined && lists === "") return null;
  const shown = fit === null ? marks : marks.slice(0, fit);
  const rest = marks.length - shown.length;
  /** While they are measured, before anything is painted, the button is there unseen: its room counts too. */
  const probe = several && fit === null;
  const more = `${String(probe ? marks.length : rest)} more`;
  const many = `${String(sections.length)} section${sections.length === 1 ? "" : "s"}`;
  const chordLine =
    chords === undefined ? null : (
      <span className="lib-chords">
        <span className="lib-fact-label">Chords</span> <bdi>{chords.slice(0, CHORDS_SHOWN).map((c) => safeText(c, 12)).join(" ")}</bdi>
        {chords.length > CHORDS_SHOWN ? ` and ${String(chords.length - CHORDS_SHOWN)} more` : null}
      </span>
    );
  return (
    <>
      <span ref={line} className="lib-line-under">
        {first}
        {row.frets === undefined ? null : <span>{fretWords(row.frets)}</span>}
        {row.changes === undefined ? null : chordLine}
        {row.tempo === undefined ? null : (
          <span>
            <span className="lib-num">{row.tempo}</span> bpm
          </span>
        )}
        {row.bestBpm === null ? null : (
          <span className="lib-best">
            <span className="lib-fact-label">Played up to</span> <span className="lib-num">{row.bestBpm}</span> bpm
          </span>
        )}
        {row.stoppedAt === undefined ? null : <span className="lib-stopped">{`Stopped at bar ${String(row.stoppedAt)}`}</span>}
        {row.chords === undefined ? null : chordLine}
        {row.warning ? (
          <span className="lib-warn" data-warning="">
            <span className="lib-warn-mark" aria-hidden="true">
              !
            </span>
            {row.broken === true ? "The rhythm in this file is broken" : "Import had warnings"}
          </span>
        ) : null}
        {shown.map((m) => {
          const name = safeText(m.name, 60);
          const bars = loopBarsWords(m.bar, Math.max(m.bar, m.loop?.to ?? m.bar));
          const words = (
            <>
              <Glyph name="bookmark" className="lib-mark-flag" />
              <bdi>{name}</bdi>
              <span className="lib-mark-where">{bars}</span>
            </>
          );
          if (openAt === undefined)
            return (
              <span key={m.id} className="lib-mark" data-mark="">
                {words}
              </span>
            );
          return (
            <Button key={m.id} data-row="" data-mark="" aria-label={`Open ${song} at ${name}, ${bars}`} title={m.track === null ? undefined : safeText(m.track, 60)} onClick={() => openAt(m)}>
              {words}
            </Button>
          );
        })}
        {rest === 0 && !probe ? null : openAt === undefined ? (
          <span data-more="" inert={probe}>
            {more}
          </span>
        ) : (
          <Button
            data-row=""
            data-more=""
            inert={probe}
            aria-label={`${String(rest)} more bookmarks of ${song}`}
            onClick={() => {
              next.current = shown.length;
              setAll(true);
            }}
          >
            {more}
          </Button>
        )}
        {sections.length === 0 ? null : openAt === undefined ? (
          <span className="lib-quiet">{many}</span>
        ) : (
          <button type="button" className="op-link lib-fold" data-control="link" data-row="" aria-label={`${many} of ${song}`} aria-expanded={unfolded} onClick={() => setUnfolded((u) => !u)}>
            <span className="op-link-text">{many}</span>
            <Glyph name="arrow-down" />
          </button>
        )}
        {lists === "" ? null : (
          <span className="lib-in">
            <span className="lib-fact-label">In</span> <bdi>{lists}</bdi>
          </span>
        )}
      </span>
      {unfolded && openAt !== undefined ? (
        <ul className="lib-sections" aria-label={`Sections of ${song}`}>
          {sections.map((s) => {
            const name = safeText(s.name, 60);
            return (
              <li key={s.bar}>
                <Button data-row="" aria-label={`Open ${song} at ${name}, bar ${String(s.bar)}`} onClick={() => openAt({ bar: s.bar })}>
                  <bdi>{name}</bdi>
                  <span className="lib-mark-where">{`bar ${String(s.bar)}`}</span>
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </>
  );
}
