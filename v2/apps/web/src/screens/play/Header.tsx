import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, FieldButton } from "../../design";
import { useCommands, usePlay, useShell } from "../../session";
import { BookmarksButton } from "./BookmarkField";
import { NO_SOUND } from "./NoSound";
import { WordsOrTab } from "./WordsOrTab";

/** A title longer than this is set smaller, so that more of it shows. */
const LONG_TITLE = 40;

/**
 * The title on one line. Where there is not room for all of it, it is cut with
 * an ellipsis and becomes a button that shows the whole of it over the page, so
 * that it can be read without a mouse. The page has all of it for a screen
 * reader either way.
 */
export function Title({ text, part }: { text: string; part?: string }): ReactNode {
  const heading = useRef<HTMLHeadingElement>(null);
  const [cut, setCut] = useState(false);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const el = heading.current;
    if (el === null) return undefined;
    const read = (): void => {
      const inner = el.querySelector<HTMLElement>(".play-title-text");
      const next = inner !== null && inner.scrollWidth > inner.clientWidth + 1;
      setCut((last) => (last === next ? last : next));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [text]);
  const label = (
    <span className="play-title-text" data-part={part}>
      {text}
    </span>
  );
  const size = text.length > LONG_TITLE ? 24 : 36;
  return (
    <h1 ref={heading} className={`op-heading op-heading-${String(size)} play-title`}>
      {cut ? (
        <button
          type="button"
          className="play-title-button"
          data-control="readout"
          title={text}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key !== "Escape" || !open) return;
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }}
        >
          {label}
        </button>
      ) : (
        label
      )}
      {cut && open ? <span className="play-title-full" aria-hidden="true">{text}</span> : null}
    </h1>
  );
}

/** Why a way in waits while it plays: read with it, never seen. */
const AWAY_REASON = "Pause to change this";

/**
 * The way into the import notes, which waits while it plays: it keeps its place, disabled, and the reason is read with it. At the end of the info row,
 * or in More's sheet on a short window (`data-part="import-notes"` either way, for the focus that follows it).
 */
export function ImportNotesButton({ onReport, reason }: { onReport: () => void; reason: string }): ReactNode {
  const warnings = usePlay((s) => s.warningCount);
  const running = usePlay((s) => s.transport?.playing ?? false);
  if (warnings === 0) return null;
  return (
    <Button
      data-part="import-notes"
      aria-disabled={running ? true : undefined}
      aria-describedby={running ? reason : undefined}
      onClick={() => {
        if (!running) onReport();
      }}
    >{`Import notes (${String(warnings)})`}</Button>
  );
}

/** The import notes in More's sheet, on a short window: the same button, with a reason of its own to be read with it while it plays. */
export function MoreNotes({ onReport }: { onReport: () => void }): ReactNode {
  const warnings = usePlay((s) => s.warningCount);
  const reason = useId();
  if (warnings === 0) return null;
  return (
    <div className="play-more-notes">
      <ImportNotesButton onReport={onReport} reason={reason} />
      <span id={reason} className="play-hidden">
        {AWAY_REASON}
      </span>
    </div>
  );
}

/**
 * The ways into the track picker and the import notes. The track button is never inert: while a piece plays it opens the list and the piece goes on under
 * it (UX-13b). The import notes keep their place while it plays, disabled, and the reason is read with them. On a short window (`short`) the notes are in More instead, and the track's caption is not drawn (its name still says "Track"), so that the info row is
 * one line (DX-09).
 */
export function HeadActions({ onReport, short = false }: { onReport: () => void; short?: boolean }): ReactNode {
  const tracks = usePlay((s) => s.tracks);
  const warnings = usePlay((s) => s.warningCount);
  const { play } = useCommands();
  const track = tracks.find((t) => t.selected);
  if (tracks.length <= 1 && (warnings === 0 || short)) return null;
  return (
    <div className="play-head-actions play-away">
      {tracks.length > 1 && track !== undefined ? (
        <FieldButton
          caption={short ? undefined : "Track"}
          value={track.name}
          aria-label={`Track: ${track.name}`}
          aria-haspopup="dialog"
          onClick={() => play.openTrackPicker()}
        />
      ) : null}
      {short ? null : <ImportNotesButton onReport={onReport} reason="play-away-reason" />}
      {short || warnings === 0 ? null : (
        <span id="play-away-reason" className="play-hidden">
          {AWAY_REASON}
        </span>
      )}
    </div>
  );
}

/**
 * What is playing, where in it, the chord and the key (the tempo is on the speed's own control): one slim line
 * above the tab (CX-05); in the column beside the tab on a wide window (`column`)
 * the same facts stand one under another. The ways into the track picker and the
 * import notes are with it (`actions`) where the screen has no place of its own
 * for them; on a short window (`short`) the notes are in More. The neck options
 * are behind More in the transport. `marks`: the song's bookmarks are here too, beside the bar; elsewhere More has them.
 */
export function Header({ onReport, short = false, marks = false }: { onReport: () => void; short?: boolean; marks?: boolean }): ReactNode {
  const playing = usePlay((s) => s.nowPlaying);
  const chord = usePlay((s) => s.chordName);
  const key = usePlay((s) => s.keyLabel);
  const instrument = useShell((s) => s.instrument);
  const sheet = usePlay((s) => s.sheet !== null);
  const silent = usePlay((s) => s.silent);
  const { play } = useCommands();
  // A piece that names chords keeps the place of the chord through a bar that names none.
  const seen = useRef({ title: "", chord: false });
  if (playing !== null && seen.current.title !== playing.title) seen.current = { title: playing.title, chord: false };
  if (chord !== null) seen.current.chord = true;
  if (playing === null) return null;
  const aside = [playing.artist, playing.section].filter((t): t is string => t !== null && t !== "").join(", ");
  // The song's own strings and capo are not the ones in Settings: said on the line under the title, which is one line either way.
  const differs = instrument.locked && !instrument.ownSame;
  const said = differs ? `Tuning differs from Settings (yours: ${instrument.ownWords})` : null;
  const line = [aside, said].filter((t): t is string => t !== null && t !== "").join(". ");
  return (
    <header className="play-head">
      <div className="play-head-title">
        <Title text={playing.title} />
        <p data-part={differs ? "tuning-differs" : undefined} title={differs ? line : undefined}>
          {silent ? <strong data-part="no-sound">{line === "" ? NO_SOUND : `${NO_SOUND}. `}</strong> : null}
          {line}
        </p>
      </div>
      {sheet ? <WordsOrTab now="tab" onOther={play.showWords} /> : null}
      {marks ? <BookmarksButton short={short} /> : null}
      {/* Every fact has a place of its own that is there whatever it says, so that nothing about the header changes as the piece goes by. */}
      <ul className="play-facts">
        <li className="play-fact play-fact-bar">
          <span className="play-fact-value">{`Bar ${String(playing.bar)} of ${String(playing.barCount)}`}</span>
        </li>
        {seen.current.chord ? (
          <li className="play-fact play-fact-chord">
            <span className="play-fact-label">Chord</span>
            <span className="play-fact-value">{chord ?? ""}</span>
          </li>
        ) : null}
        {key === null ? null : (
          <li className="play-fact play-fact-key">
            <span className="play-fact-label">Key</span>
            <span className="play-fact-value">{key}</span>
          </li>
        )}
        {instrument.standard ? null : (
          <li className="play-fact play-fact-tuning">
            <span className="play-fact-label">Tuning</span>
            <span className="play-fact-value">{instrument.words}</span>
          </li>
        )}
      </ul>
      <HeadActions onReport={onReport} short={short} />
    </header>
  );
}
