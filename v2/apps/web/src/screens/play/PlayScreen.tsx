import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Heading } from "../../design";
import { NowNext } from "../../parts";
import { useCommands, usePlay, useShell } from "../../session";
import { Announcer } from "./Announce";
import { FormGrid } from "./FormGrid";
import { Header } from "./Header";
import { Inspector } from "./Inspector";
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
  // A piece that would not open: the way out that is offered has the focus, not the page.
  const way = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (status === "failed") way.current?.focus();
  }, [status]);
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
            <Button kind="solid" large ref={way} onClick={() => shell.openScreen("library")}>
              Open the Library
            </Button>
          </p>
        </>
      )}
    </div>
  );
}

/** Stage: the chords large beside one bar of tab. The bend gauge is in the transport. */
function StageTop(): ReactNode {
  const nowNext = usePlay((s) => s.nowNext);
  const title = usePlay((s) => s.nowPlaying?.title ?? "");
  // A piece that names chords keeps the place of the cards through a bar that names none, so that the tab does not change size.
  const seen = useRef({ title: "", chords: false });
  if (seen.current.title !== title) seen.current = { title, chords: false };
  if (nowNext !== null) seen.current.chords = true;
  return (
    <div className="play-stage-top">
      {/* The screen keeps its heading in Stage, though nothing of the header is shown. */}
      <h1 className="play-hidden">{title}</h1>
      {seen.current.chords ? <div className="play-stage-cards">{nowNext === null ? null : <NowNext vm={nowNext} />}</div> : null}
      <div className="play-stage-ribbon">
        <RibbonRegion form="compact" />
      </div>
    </div>
  );
}

/** Upright the tab keeps one bar of sixteenths across at the least, not a bar and a half, so that it can be drawn larger. */
const UPRIGHT_ACROSS = 384;

function Player({ stage }: { stage: boolean }): ReactNode {
  const [root, fit, bar] = useRestOfWindow<HTMLDivElement>();
  const layout = useShell((s) => s.layout);
  const desk = layout === "desk";
  const upright = layout === "hand" && !stage;
  const [more, setMore] = useState<HTMLElement | null>(null);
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
    <div ref={root} className="play" data-stage={stage ? "" : undefined} data-upright={upright ? "" : undefined} style={fit === undefined || upright ? undefined : { minHeight: fit }}>
      {upright ? (
        <>
          <Header onReport={() => setReport(true)} onOptions={() => setOptions(true)} />
          {/* The window holds what a hand needs while it plays: the tab takes what the neck and the transport leave. The rest is under it. */}
          <div className="play-window" style={fit === undefined ? undefined : { height: fit - bar }}>
            <RibbonRegion form="full" least={0.5} across={UPRIGHT_ACROSS} />
            <NeckRegion />
            <Transport loopButton={loopButton} more={more} />
          </div>
          <div ref={setMore} className="play-transport-more" role="group" aria-label="More of the transport" />
          <FormGrid />
          <LensRow />
        </>
      ) : stage ? (
        <StageTop />
      ) : (
        <>
          <Header onReport={() => setReport(true)} onOptions={() => setOptions(true)} />
          {/* What a tall window has to spare goes here, to the tab first. On a desk the pattern and the import notes stand beside it. */}
          <div className="play-top">
            <div className="play-top-main">
              <RibbonRegion form="full" />
              <FormGrid />
              {desk ? null : <LensRow />}
            </div>
            {desk ? <Inspector /> : null}
          </div>
        </>
      )}
      {upright ? null : (
        <>
          <NeckRegion />
          <Transport loopButton={loopButton} />
        </>
      )}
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
