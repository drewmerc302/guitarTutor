import { memo, useLayoutEffect, useRef, type ReactNode } from "react";
import { useCommands, usePracticeBeat, type SongSheetState } from "../../session";
import { Turn, placeAt, type StrumProgression } from "./Progression";

type Section = SongSheetState["sections"][number];
type Line = Section["lines"][number];

/** What a part without a heading is called on its button. */
const sectionName = (section: Section): string => (section.name === "" ? "Start" : section.name);

/** Whether the chord at `at` is one of these. */
const holds = ({ from, to }: { from: number; to: number }, at: number): boolean => from <= at && at < to;

/**
 * A song from its chord sheet: its parts, each a button that plays from there; the words with the chords over them,
 * where the chord to play is on yellow, the next one in a dashed box and the lines already played are faded; and beside
 * them the chord to play now, large, with the one that comes next under it. The words follow the music by themselves.
 * A press on a chord plays from it, and Start comes back to it until another is pressed.
 */
export function Song({ progression, song }: { readonly progression: StrumProgression; readonly song: SongSheetState }): ReactNode {
  const { practice } = useCommands();
  const sounding = usePracticeBeat((b) => b.strumChord);
  const { chords, startAt } = progression;
  const at = sounding ?? startAt;
  const next = chords.length > 1 ? (at + 1) % chords.length : null;
  const words = useRef<HTMLDivElement>(null);
  useFollow(words, at);
  return (
    <div className="practice-song" data-part="song">
      <div className="practice-song-sheet">
        <div className="practice-song-parts" role="group" aria-label="Play from a part of the song" data-part="song-parts">
          {song.sections.map((s, i) =>
            s.from === s.to ? null : (
              <button key={i} type="button" className="practice-song-part" aria-current={holds(s, at) ? "step" : undefined} onClick={() => practice.startProgressionAt(s.from)}>
                <bdi>{sectionName(s)}</bdi>
              </button>
            ),
          )}
        </div>
        {/* The words have a scroll of their own: the keyboard must reach it. */}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
        <div ref={words} className="practice-song-words" role="region" aria-label="Words and chords" tabIndex={0} data-part="song-words">
          {song.sections.map((s, i) => (
            <section key={i} className="practice-song-section" aria-label={sectionName(s)}>
              {s.name === "" ? null : (
                <h3 className="practice-song-name">
                  <bdi>{s.name}</bdi>
                </h3>
              )}
              {s.lines.map((line, j) => (
                <SongLine
                  key={j}
                  line={line}
                  chords={chords}
                  now={holds(line, at) ? at : null}
                  next={next !== null && holds(line, next) ? next : null}
                  played={sounding !== null && sounding >= line.to}
                  onPlay={practice.startProgressionAt}
                />
              ))}
            </section>
          ))}
        </div>
      </div>
      <Turn chords={chords} place={placeAt(chords, at)} sounding={sounding} />
    </div>
  );
}

interface SongLineProps {
  readonly line: Line;
  readonly chords: StrumProgression["chords"];
  /** The chord to play, and the one after it, where they stand on this line. */
  readonly now: number | null;
  readonly next: number | null;
  readonly played: boolean;
  readonly onPlay: (chord: number) => void;
}

/** One line: every word a block of its own, so that a long line breaks between words and a chord stays over its word. */
const SongLine = memo(function SongLine({ line, chords, now, next, played, onPlay }: SongLineProps): ReactNode {
  return (
    <p className="practice-song-line" data-chords={line.from === line.to ? undefined : ""} data-played={played ? "" : undefined}>
      {line.pieces.flatMap((piece, i) => {
        const texts = piece.text.match(/\s*\S+\s*/g) ?? [piece.text];
        return texts.map((text, j) => {
          const chord = j === 0 ? piece.chord : null;
          return (
            <span key={`${String(i)}.${String(j)}`} className="practice-song-bit" data-over={chord !== null && texts.length > 1 && piece.text.trim().length > 2 * (chords[chord]?.name.length ?? 0) + 2 ? "" : undefined}>
              {chord === null ? null : (
                <button
                  type="button"
                  className="practice-song-chord"
                  // The parts above are the way in for the keyboard: a stop at each of a hundred chords is none.
                  tabIndex={-1}
                  aria-label={`Play from ${chords[chord]?.name ?? ""}`}
                  aria-current={chord === now ? "step" : undefined}
                  data-next={chord === next ? "" : undefined}
                  onClick={() => onPlay(chord)}
                >
                  {chords[chord]?.name ?? ""}
                </button>
              )}
              <bdi className="practice-song-text">{text}</bdi>
            </span>
          );
        });
      })}
    </p>
  );
});

/** How far down the words the line that is played stands: what comes is under it. */
const EYE = 0.28;

/** Keeps the line of the chord at `at` in view, without moving the page round the words. On one line they stay where the player may have moved them. */
function useFollow(ref: { readonly current: HTMLDivElement | null }, at: number): void {
  const shown = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    const line = box?.querySelector('.practice-song-chord[aria-current="step"]')?.closest(".practice-song-line") ?? null;
    if (box === null || line === null || line === shown.current) return;
    const still = shown.current === null || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    shown.current = line;
    const top = line.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - box.clientHeight * EYE;
    box.scrollTo({ top: Math.max(0, Math.round(top)), behavior: still ? "auto" : "smooth" });
  }, [ref, at]);
}
