import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Heading } from "../../design";
import { NowNext } from "../../parts";
import { useCommands, usePlay } from "../../session";
import { Announcer } from "./Announce";
import { BendGauge } from "./BendGauge";
import { FormGrid } from "./FormGrid";
import { Header } from "./Header";
import { LensRow } from "./LensRow";
import { useRestOfWindow } from "./measure";
import { NeckRegion } from "./NeckRegion";
import { RibbonRegion } from "./RibbonRegion";
import { NeckOptions, ReportSheet, TrackSheet } from "./Sheets";
import { Transport } from "./Transport";
import "./play.css";

/** Nothing open, opening, or not opened: one line of what to do, and the way to do it. A failure is an alert; opening is said in the status region above. */
function Idle({ status }: { status: "empty" | "loading" | "failed" }): ReactNode {
  const message = usePlay((s) => s.message);
  const { shell } = useCommands();
  return (
    <div className="play play-idle">
      <Heading level={1} ruled>
        Play
      </Heading>
      {status === "loading" ? null : (
        <>
          {status === "failed" && message !== null ? (
            <p role="alert" className="play-idle-line">
              {message}
            </p>
          ) : (
            <p className="play-idle-line">Nothing is open. Choose a song in the Library.</p>
          )}
          <p>
            <Button kind="solid" large onClick={() => shell.openScreen("library")}>
              Open the Library
            </Button>
          </p>
        </>
      )}
    </div>
  );
}

/** Stage: the chords large beside one bar of tab; the bend gauge keeps its place under the tab. */
function StageTop(): ReactNode {
  const nowNext = usePlay((s) => s.nowNext);
  const title = usePlay((s) => s.nowPlaying?.title ?? "");
  return (
    <div className="play-stage-top">
      {/* The screen keeps its heading in Stage, though nothing of the header is shown. */}
      <h1 className="play-hidden">{title}</h1>
      {nowNext === null ? null : <NowNext vm={nowNext} />}
      <div className="play-stage-ribbon">
        <RibbonRegion form="compact" />
        <BendGauge />
      </div>
    </div>
  );
}

function Player({ stage }: { stage: boolean }): ReactNode {
  const [root, fit] = useRestOfWindow<HTMLDivElement>();
  const looped = usePlay((s) => s.transport?.loop != null);
  const playing = usePlay((s) => s.transport?.playing ?? false);
  const loopButton = useRef<HTMLButtonElement>(null);
  const [options, setOptions] = useState(false);
  const [report, setReport] = useState(false);

  // Where the focus is, outside of React: a control that goes unseen or goes away takes it with it.
  const onHandle = useRef(false);
  const onAway = useRef(false);
  useEffect(() => {
    const seen = (e: FocusEvent): void => {
      const target = e.target instanceof Element ? e.target : null;
      onHandle.current = target?.closest(".op-ribbon-handle") != null;
      onAway.current = target?.closest(".play-away") != null;
    };
    document.addEventListener("focusin", seen);
    return () => document.removeEventListener("focusin", seen);
  }, []);
  // The ends of a loop go with the loop. If one of them had the focus, it is given to the button that made the loop.
  useLayoutEffect(() => {
    if (looped || !onHandle.current) return;
    onHandle.current = false;
    loopButton.current?.focus();
  }, [looped]);
  // Count-in, Time or Step and the bar are put away while it plays: the focus goes to Pause, not to nowhere.
  useLayoutEffect(() => {
    if (!playing || !onAway.current) return;
    onAway.current = false;
    root.current?.querySelector<HTMLElement>('[data-part="play"]')?.focus();
  }, [playing, root]);
  // Entering Stage or leaving it, by button or by key: the focus is on the button that reverses it.
  const was = useRef(stage);
  useLayoutEffect(() => {
    if (was.current === stage) return;
    was.current = stage;
    root.current?.querySelector<HTMLElement>('[data-part="stage-toggle"]')?.focus();
  }, [stage, root]);

  return (
    <div ref={root} className="play" data-stage={stage ? "" : undefined} style={fit === undefined ? undefined : { minHeight: fit }}>
      {stage ? (
        <StageTop />
      ) : (
        <>
          <Header onReport={() => setReport(true)} onOptions={() => setOptions(true)} />
          <RibbonRegion form="full" />
          <FormGrid />
          <LensRow />
        </>
      )}
      <NeckRegion />
      <Transport loopButton={loopButton} />
      {stage ? null : (
        <>
          <NeckOptions open={options} onClose={() => setOptions(false)} />
          <ReportSheet open={report} onClose={() => setReport(false)} />
          <TrackSheet />
        </>
      )}
    </div>
  );
}

/**
 * Play: the tab and the neck of the piece that is open, its transport and, in
 * Stage, little else. This component reads only what changes now and then;
 * the parts that follow every frame are the ribbon, the neck and the bend
 * gauge, each of which reads the frame itself. Sound is the shell's.
 */
export function PlayScreen(): ReactNode {
  const status = usePlay((s) => s.status);
  const stage = usePlay((s) => s.stage);
  return <Announcer>{status === "ready" ? <Player stage={stage} /> : <Idle status={status} />}</Announcer>;
}
