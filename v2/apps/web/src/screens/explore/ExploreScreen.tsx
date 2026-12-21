import type { ReactNode } from "react";
import { Button, Heading } from "../../design";
import { useExplore } from "../../session";

/** Placeholder: the lens in words, and its sound. */
export function ExploreScreen(): ReactNode {
  const { state, commands } = useExplore();
  return (
    <>
      <Heading level={1} ruled>
        Explore
      </Heading>
      {state.message === null ? null : <p>{state.message}</p>}
      <p>{state.title}</p>
      <Button onClick={commands.auditionLens}>Listen</Button>
    </>
  );
}
