import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Heading } from "../../design";
import { NowNext } from "../../parts";
import { useCommands, usePlay } from "../../session";
import { BendGauge } from "./BendGauge";
import { FormGrid } from "./FormGrid";
import { Header } from "./Header";
import { LensRow } from "./LensRow";
import { useRestOfWindow } from "./measure";
import { NeckRegion } from "./NeckRegion";
import { Notice, useSound, type SoundState } from "./Notice";
import { RibbonRegion } from "./RibbonRegion";
import { NeckOptions, ReportSheet, TrackSheet } from "./Sheets";
import { Transport } from "./Transport";
import "./play.css";

export interface PlayScreenProps {
  /** Left out, the screen works it out itself from what the browser says about sound. */
  sound?: SoundState | undefined;
}

/** Nothing open, opening, or not opened: one line of what to do, and the way to do it. */
function Idle({ status }: { status: "empty" | "loading" | "failed" }): ReactNode {
  const message = usePlay((s) => s.message);
  const { shell } = useCommands();
  return (
    <div className="play play-idle">
      <Heading level={1} ruled>
        Play
      </Heading>
      {status === "loading" ? (
        <p className="play-idle-line">Opening.</p>
      ) : (
        <>
          <p className="play-idle-line">{status === "failed" && message !== null ? message : "Nothing is open. Choose a song in the Library."}</p>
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
  return (
    <div className="play-stage-top">
      {nowNext === null ? null : <NowNext vm={nowNext} />}
      <div className="play-stage-ribbon">
        <RibbonRegion form="compact" />
        <BendGauge />
      </div>
    </div>
  );
}

function Player({ stage, sound }: { stage: boolean; sound: SoundState }): ReactNode {
  const [root, fit] = useRestOfWindow<HTMLDivElement>();
  const looped = usePlay((s) => s.transport?.loop != null);
  const { play } = useCommands();
  const loopButton = useRef<HTMLButtonElement>(null);
  const [options, setOptions] = useState(false);
  const [report, setReport] = useState(false);

  // The ends of a loop go with the loop. If one of them had the focus, it is given to the button that made the loop.
  const onHandle = useRef(false);
  useEffect(() => {
    const seen = (e: FocusEvent): void => {
      onHandle.current = e.target instanceof Element && e.target.closest(".op-ribbon-handle") !== null;
    };
    document.addEventListener("focusin", seen);
    return () => document.removeEventListener("focusin", seen);
  }, []);
  useLayoutEffect(() => {
    if (looped || !onHandle.current) return;
    onHandle.current = false;
    loopButton.current?.focus();
  }, [looped]);

  return (
    <div ref={root} className="play" data-stage={stage ? "" : undefined} style={fit === undefined ? undefined : { minHeight: fit }}>
      <Notice sound={sound} />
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
      <Transport loopButton={loopButton} onLeaveStage={stage ? play.toggleStage : undefined} />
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

function Ready({ stage, sound }: { stage: boolean; sound: SoundState | undefined }): ReactNode {
  return <Player stage={stage} sound={useSound(sound)} />;
}

/**
 * Play: the tab and the neck of the piece that is open, its transport and, in
 * Stage, little else. This component reads only what changes now and then;
 * the parts that follow every frame are the ribbon, the neck and the bend
 * gauge, each of which reads the frame itself.
 */
export function PlayScreen({ sound }: PlayScreenProps): ReactNode {
  const status = usePlay((s) => s.status);
  const stage = usePlay((s) => s.stage);
  return status === "ready" ? <Ready stage={stage} sound={sound} /> : <Idle status={status} />;
}
