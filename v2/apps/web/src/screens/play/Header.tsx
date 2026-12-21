import type { ReactNode } from "react";
import { Button, Heading } from "../../design";
import { useCommands, usePlay } from "../../session";

/** A title longer than this is set smaller, so that two lines hold it. */
const LONG_TITLE = 40;

/** What is playing, where in it, the chord and the key, and the ways into the track picker, the import notes and the neck options, which go unseen while it plays. */
export function Header({ onReport, onOptions }: { onReport: () => void; onOptions: () => void }): ReactNode {
  const playing = usePlay((s) => s.nowPlaying);
  const chord = usePlay((s) => s.chordName);
  const key = usePlay((s) => s.keyLabel);
  const tracks = usePlay((s) => s.tracks);
  const warnings = usePlay((s) => s.warningCount);
  const tempo = usePlay((s) => s.transport?.tempo ?? null);
  const running = usePlay((s) => s.transport?.playing ?? false);
  const { play } = useCommands();
  if (playing === null) return null;
  const track = tracks.find((t) => t.selected);
  return (
    <header className="play-head">
      <div className="play-head-title">
        <Heading level={1} size={playing.title.length > LONG_TITLE ? 24 : 36}>
          {playing.title}
        </Heading>
        {playing.artist === null ? null : <p>{playing.artist}</p>}
      </div>
      <ul className="play-facts">
        {playing.section === null ? null : <li className="play-fact-value">{playing.section}</li>}
        <li className="play-fact-value">{`Bar ${String(playing.bar)} of ${String(playing.barCount)}`}</li>
        {chord === null ? null : (
          <li>
            <span className="play-fact-label">Chord</span> <span className="play-fact-value play-fact-chord">{chord}</span>
          </li>
        )}
        {key === null ? null : (
          <li>
            <span className="play-fact-label">Key</span> <span className="play-fact-value">{key}</span>
          </li>
        )}
        {tempo === null ? null : (
          <li>
            <span className="play-fact-label">Tempo</span> <span className="play-fact-value">{`${String(Math.round(tempo))} bpm`}</span>
          </li>
        )}
      </ul>
      <div className="play-head-actions play-away" inert={running}>
        {tracks.length > 1 && track !== undefined ? <Button onClick={play.openTrackPicker}>{`Track: ${track.label}`}</Button> : null}
        {warnings > 0 ? <Button onClick={onReport}>{`Import notes (${String(warnings)})`}</Button> : null}
        <Button onClick={onOptions}>Neck options</Button>
      </div>
    </header>
  );
}
