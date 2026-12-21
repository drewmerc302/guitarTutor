import type { ReactNode } from "react";
import { Button, Heading } from "../../design";
import { usePlay, usePlayFrame } from "../../session";

function Place(): ReactNode {
  return <p>{usePlayFrame((frame) => frame?.place)}</p>;
}

/** Placeholder: what is open, where it is, and play or pause. */
export function PlayScreen(): ReactNode {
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
