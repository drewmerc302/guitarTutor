import type { ReactNode } from "react";
import { Button, Heading, Stepper } from "../../design";
import { usePractice } from "../../session";

/** Placeholder: the metronome's tempo, start and stop. */
export function PracticeScreen(): ReactNode {
  const { state, commands } = usePractice();
  const { running } = state.metronome;
  return (
    <>
      <Heading level={1} ruled>
        Practice
      </Heading>
      {state.message === null ? null : <p>{state.message}</p>}
      <Stepper label="Tempo" value={state.tempo} min={20} max={400} format={(bpm) => `${String(bpm)} bpm`} onChange={commands.setTempo} />
      <p>
        <Button kind="solid" large onClick={running ? commands.stop : commands.start}>
          {running ? "Stop" : "Start"}
        </Button>
      </p>
    </>
  );
}
