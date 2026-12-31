import { useState, type ReactNode } from "react";
import { Button, Go } from "../../design";
import { safeText } from "../../design/text";
import { tour, useCommands, useLibrary } from "../../session";
import { SheetPicture } from "./SheetPicture";
import { SongPicture } from "./SongPicture";

/** Opens the demo songs, put back first where they were deleted: the tab at its first bar, as it was written, with the tour beside it, and the chord sheet. */
function useShowMe(): { show(): void; showSheet: (() => void) | undefined; problem: string | null } {
  const demo = useLibrary((s) => s.demo);
  const { library, play } = useCommands();
  const [problem, setProblem] = useState<string | null>(null);
  const open = async ({ id, here }: { id: string; here: boolean }): Promise<boolean> => {
    const back = here ? undefined : await library.bringBackDemo();
    const opened = back?.ok === false ? back : await library.openItem(id);
    setProblem(opened.ok || opened.reason === "replaced" ? null : opened.message);
    return opened.ok;
  };
  const show = async (): Promise<void> => {
    if (!(await open(demo))) return;
    play.clearLoop();
    play.setSpeed(1);
    play.backToStart();
    tour.show(0);
  };
  const { sheet } = demo;
  return { show: () => void show(), showSheet: sheet === undefined ? undefined : () => void open(sheet), problem };
}

const STEPS = ["Add a Guitar Pro or PDF tab", "Slow it down, loop the hard bars", "Bring it up to speed"] as const;

/**
 * What the app is best at, over the drills: a song that shows itself on the neck as it plays. Until the player has a
 * song of their own it says how that goes; after that it is lower, and offers all of
 * them and the ones played last, with the demo songs on a line of their own.
 */
export function SongBand(): ReactNode {
  const songs = useLibrary((s) => s.front.songs);
  const { library } = useCommands();
  const { show, showSheet, problem } = useShowMe();
  const own = songs.length > 0;
  return (
    <section className="song-band" data-part="song-band" aria-labelledby="song-band-name">
      <div className="song-band-words">
        <h2 id="song-band-name">Play along with your Guitar Pro and PDF song files</h2>
        <p>Open a tab and watch every note light up on the neck as the song plays, with the finger to use. As slow as you need.</p>
        {own ? (
          <div className="song-band-row" role="group" aria-label="Your songs, those played last first">
            <a className="op-button op-command song-band-all" data-control="command" href="#/library">
              All my songs
            </a>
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
          <Go onClick={show}>
            Show me, with a demo song
          </Go>
          {showSheet === undefined ? null : <Button onClick={showSheet}>Show me a chord sheet</Button>}
          {own ? null : (
            <a className="op-button op-command" data-control="command" href="#/library">
              Add a song
            </a>
          )}
        </div>
        {problem === null ? null : (
          <p role="alert" className="op-field-error">
            {problem}
          </p>
        )}
      </div>
      <div className="song-box">
        <SongPicture />
      </div>
      <div className="song-box" data-box="sheet">
        <SheetPicture />
      </div>
    </section>
  );
}

