import type { ReactNode } from "react";
import { Button, Heading } from "../../design";
import { usePlay, usePlayFrame } from "../../session";

function Place(): ReactNode {
  return <p>{usePlayFrame((frame) => frame?.place)}</p>;
}

/** What the browser lets the page do with sound: `locked` until the first tap or key press. */
export type SoundState = "ready" | "locked" | "failed";

export interface PlayScreenProps {
  /** Left out, the screen works it out itself. */
  sound?: SoundState | undefined;
}

/** Placeholder: what is open, where it is, and play or pause. */
export function PlayScreen({ sound }: PlayScreenProps): ReactNode {
  const { state, commands } = usePlay();
  const playing = state.transport?.playing === true;
  return (
    <>
      <Heading level={1} ruled>
        {state.nowPlaying?.title ?? "Play"}
      </Heading>
      {state.message === null ? null : <p>{state.message}</p>}
      {state.status === "ready" ? (
        <>
          <Place />
          {sound === "failed" ? <p>Sound failed.</p> : null}
          <Button kind="solid" large onClick={playing ? commands.pause : commands.play}>
            {playing ? "Pause" : "Play"}
          </Button>
        </>
      ) : (
        <p>{state.status === "loading" ? "Opening." : "Nothing is open. Choose something in the Library."}</p>
      )}
    </>
  );
}
