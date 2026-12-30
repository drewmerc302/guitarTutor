import { useEffect, useRef, type ReactNode } from "react";
import { Go } from "../../design";
import { useCommands, type ExploreCommands, type ExploreState } from "../../session";
import { heard } from "../explore/say";
import { useSay } from "../explore/Status";

/**
 * Hear it and Stop, where the other pages have the transport: Intervals is a page to listen on and has no drill, so no
 * tempo and no click either. Space does the same, as it starts and stops every drill.
 */
export function HearIt({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  const { shell } = useCommands();
  const toggle = state.hearing ? commands.stopLens : commands.auditionLens;
  useEffect(() => {
    shell.setDrillKey(toggle);
    return () => shell.setDrillKey(null);
  }, [shell, toggle]);
  // A change of the button's name is not said where the focus stays on it: the status region says it (a11y gate finding 2), the end of a run on its own too.
  const say = useSay();
  const was = useRef(state.hearing);
  useEffect(() => {
    if (was.current === state.hearing) return;
    was.current = state.hearing;
    say(state.hearing ? (s) => heard(`Playing ${s.title}`) : () => heard("Stopped"));
  }, [state.hearing, say]);
  return (
    <section className="practice-transport" aria-label="Transport" data-part="transport">
      <Go large glyph={state.hearing ? "stop" : "play"} data-hear="" onClick={toggle}>
        {state.hearing ? "Stop" : "Hear it"}
      </Go>
    </section>
  );
}
