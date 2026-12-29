import { useState, type ReactNode } from "react";
import { Button, Go } from "../../design";
import { safeText } from "../../design/text";
import { tour, useCommands, useLibrary } from "../../session";
import { SongPicture } from "./SongPicture";

/** Opens the demo song at its first bar, as it was written, with the tour beside it. */
function useShowMe(): { show(): void; problem: string | null } {
  const demo = useLibrary((s) => s.demo);
  const { library, play } = useCommands();
  const [problem, setProblem] = useState<string | null>(null);
  const show = async (): Promise<void> => {
    if (!demo.here) {
      const back = await library.bringBackDemo();
      if (!back.ok) return setProblem(back.message);
    }
    const opened = await library.openItem(demo.id);
    if (!opened.ok) return setProblem(opened.reason === "replaced" ? null : opened.message);
    play.clearLoop();
    play.setSpeed(1);
    play.backToStart();
    tour.show(0);
  };
  return { show: () => void show(), problem };
}

const STEPS = ["Add a Guitar Pro or PDF tab", "Slow it down, loop the hard bars", "Bring it up to speed"] as const;

/**
 * What the app is best at, over the drills: a song that shows itself on the neck as it plays. Until the player has a
 * song of their own it says how that goes; after that it is lower, and offers the songs played last.
 */
export function SongBand(): ReactNode {
  const ready = useLibrary((s) => s.status === "ready");
  const songs = useLibrary((s) => s.shelves.songs.last);
  const { library } = useCommands();
  const { show, problem } = useShowMe();
  const own = songs.length > 0;
  return (
    <section className="song-band" data-part="song-band" data-own={own ? "" : undefined} aria-labelledby="song-band-name">
      <div className="song-band-words">
        <h2 id="song-band-name">Play along with your Guitar Pro and PDF song files</h2>
        <p>Open a tab and watch every note light up on the neck as the song plays, with the finger to use. As slow as you need.</p>
        {own ? (
          <div className="song-band-row" role="group" aria-label="Songs played last">
            {songs.map((song) => (
              <Button key={song.id} aria-label={`Open ${safeText(song.title, 60)}`} onClick={() => void library.openItem(song.id)}>
                <bdi className="hub-again-name">{safeText(song.title, 60)}</bdi>
                {song.stoppedAt === undefined ? null : <span className="hub-again-tempo">{`bar ${String(song.stoppedAt)}`}</span>}
              </Button>
            ))}
          </div>
        ) : (
          <ol className="song-band-steps">
            {STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        )}
        <div className="song-band-row">
          <Go aria-disabled={ready ? undefined : true} onClick={() => (ready ? show() : undefined)}>
            Show me, with a demo song
          </Go>
          <a className="op-button op-command" data-control="command" href="#/library">
            {own ? "All my songs" : "Add a song"}
          </a>
        </div>
        {problem === null ? null : (
          <p role="alert" className="op-field-error">
            {problem}
          </p>
        )}
      </div>
      <SongPicture />
    </section>
  );
}

