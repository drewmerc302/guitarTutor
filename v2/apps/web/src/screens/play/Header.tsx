import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, FieldButton } from "../../design";
import { useCommands, usePlay, useShell } from "../../session";

/** A title longer than this is set smaller, so that more of it shows. */
const LONG_TITLE = 40;

/**
 * The title on one line. Where there is not room for all of it, it is cut with
 * an ellipsis and becomes a button that shows the whole of it over the page, so
 * that it can be read without a mouse. The page has all of it for a screen
 * reader either way.
 */
function Title({ text }: { text: string }): ReactNode {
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
  const label = <span className="play-title-text">{text}</span>;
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
      {cut && open ? <span className="play-title-full">{text}</span> : null}
    </h1>
  );
}

/** What is playing, where in it, the chord and the key, and the ways into the track picker and the import notes, which go unseen while it plays. The neck options are behind More in the transport. */
export function Header({ onReport }: { onReport: () => void }): ReactNode {
  const playing = usePlay((s) => s.nowPlaying);
  const chord = usePlay((s) => s.chordName);
  const key = usePlay((s) => s.keyLabel);
  const instrument = useShell((s) => s.instrument);
  const tracks = usePlay((s) => s.tracks);
  const warnings = usePlay((s) => s.warningCount);
  const tempo = usePlay((s) => s.transport?.tempo ?? null);
  const running = usePlay((s) => s.transport?.playing ?? false);
  const { play } = useCommands();
  // A piece that names chords keeps the place of the chord through a bar that names none.
  const seen = useRef({ title: "", chord: false });
  if (playing !== null && seen.current.title !== playing.title) seen.current = { title: playing.title, chord: false };
  if (chord !== null) seen.current.chord = true;
  if (playing === null) return null;
  const track = tracks.find((t) => t.selected);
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
          {line}
        </p>
      </div>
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
        {tempo === null ? null : (
          <li className="play-fact play-fact-tempo">
            <span className="play-fact-label">Tempo</span>
            <span className="play-fact-value">{`${String(Math.round(tempo))} bpm`}</span>
          </li>
        )}
      </ul>
      {tracks.length > 1 || warnings > 0 ? (
        <div className="play-head-actions play-away">
          {/* They stay in place while it plays, disabled, and the reason is read with them. */}
          {tracks.length > 1 && track !== undefined ? (
            <FieldButton
              caption="Track"
              value={track.label}
              aria-label={`Track: ${track.label}`}
              aria-haspopup="dialog"
              aria-disabled={running ? true : undefined}
              aria-describedby={running ? "play-away-reason" : undefined}
              onClick={() => {
                if (!running) play.openTrackPicker();
              }}
            />
          ) : null}
          {warnings > 0 ? (
            <Button
              aria-disabled={running ? true : undefined}
              aria-describedby={running ? "play-away-reason" : undefined}
              onClick={() => {
                if (!running) onReport();
              }}
            >{`Import notes (${String(warnings)})`}</Button>
          ) : null}
          <span id="play-away-reason" className="play-hidden">
            Pause to change this
          </span>
        </div>
      ) : null}
    </header>
  );
}
