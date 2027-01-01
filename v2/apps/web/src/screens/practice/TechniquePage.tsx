import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Button, Rail, useDensity } from "../../design";
import { useBent, useCommands, useTechnique, useTechniqueNow, type TechniquePage as Which, type TechniqueState } from "../../session";
import { OneOf } from "./PlayParts";
import { FoldButton, OtherGuitar, PieceNeck, PieceTab, RiffTransport, Strip, useFold, useRiffFrames, useStartKey } from "./RiffParts";
import { SaidProvider, StatusLine, useSay } from "./Status";
import { PageHead } from "./TopicHead";
import { useColumn, useThin } from "./useWidth";
import { bpmWords } from "./words";
import "../explore/explore.css";
import "./practice.css";
import "./jam.css";
import "./riff.css";

const PAGES: readonly { value: Which; label: string }[] = [
  { value: "one", label: "One exercise" },
  { value: "row", label: "Five in a row" },
];
const NAMES: readonly { value: TechniqueState["names"]; label: string }[] = [
  { value: "fingers", label: "Fingers" },
  { value: "notes", label: "Notes" },
];

const SETUP = "technique-setup";
/** The speed bar begins here, so that the first steps are seen. */
const SPEED_FROM = 40;

/** Exercises for the hands: one with its speed, or one of each kind in a row. */
export function TechniquePage(): ReactNode {
  useLayoutEffect(() => void window.scrollTo(0, 0), []);
  return (
    <SaidProvider>
      <StatusLine />
      <div className="practice-page" data-screen="practice" data-view="technique">
        <Page />
      </div>
    </SaidProvider>
  );
}

function Page(): ReactNode {
  const density = useDensity();
  const thin = useThin();
  const column = useColumn();
  const { technique } = useCommands();
  const playing = useTechnique((s) => s.playing);
  const problem = useTechnique((s) => s.problem);
  const title = useTechnique((s) => s.title);
  const tempo = useTechnique((s) => s.tempo);
  const page = useTechnique((s) => s.page);
  const heading = useTechnique((s) => s.heading);
  const neck = useTechnique((s) => s.neck);
  const tab = useTechnique((s) => s.tab);
  const strokes = useTechnique((s) => s.strokes);
  const other = useTechnique((s) => s.otherGuitar);
  const count = useTechnique((s) => s.count);
  const bend = useTechnique((s) => s.bend);
  const toggle = useStartKey(playing, title, tempo, technique);
  const [open, setOpen] = useFold(playing);
  const main = useRef<HTMLDivElement>(null);
  const bent = useBent();
  const needle = useCallback((): void => {
    const up = bent();
    const el = main.current?.querySelector('[data-part="needle"]');
    el?.setAttribute("visibility", up === null ? "hidden" : "visible");
    if (up !== null) el?.setAttribute("transform", `translate(0 ${heightOf(Math.min(2.6, up)).toFixed(1)})`);
  }, [bent]);
  useRiffFrames(main, useTechniqueNow(), playing === "yes", [neck, tab, count, bend], needle);
  // It stops on the way out, and the microphone is let go.
  useEffect(
    () => () => {
      technique.pause();
      technique.deaf();
    },
    [technique],
  );
  return (
    <div className="explore-host">
      <div className="explore" data-jam="" data-density={density} data-thin={thin ? "" : undefined}>
        <Rail label="Choose" className="explore-rail">
          <PageHead name="Technique" />
          <RiffTransport playing={playing} problem={problem} tempo={tempo} toggle={toggle} onTempo={technique.setTempo} />
          {column ? <Choices /> : null}
        </Rail>
        <div ref={main} className="explore-main jam riff" data-page={page} data-open={open && page === "one" ? "exercises" : undefined}>
          <div className="jam-head">
            <h2 className="explore-title">{`${title}, ${bpmWords(tempo)}`}</h2>
            {page === "one" ? <FoldButton open={open} what="Choose an exercise" controls={SETUP} onOpen={setOpen} /> : <Button onClick={technique.swap}>Other exercises</Button>}
          </div>
          {page === "row" ? <Row /> : open ? <Setup /> : null}
          <Now />
          {page === "one" ? <Speed /> : null}
          <Words />
          {other ? <OtherGuitar /> : null}
          <PieceNeck shown={neck} title={heading}>{bend === null ? null : <Gauge bend={bend} />}</PieceNeck>
          <PieceTab tab={tab} strokes={strokes} />
        </div>
        {column ? null : (
          <section className="op-rail jam-under" aria-label="How it is played">
            <Choices />
          </section>
        )}
      </div>
    </div>
  );
}

function Choices(): ReactNode {
  const page = useTechnique((s) => s.page);
  const fret = useTechnique((s) => s.fret);
  const frets = useTechnique((s) => s.frets);
  const names = useTechnique((s) => s.names);
  const minutes = useTechnique((s) => s.row.minutes);
  const lengths = useTechnique((s) => s.row.lengths);
  const { technique } = useCommands();
  const numbers = (list: readonly number[]): { value: string; label: string }[] => list.map((n) => ({ value: String(n), label: String(n) }));
  return (
    <>
      <OneOf name="Play" options={PAGES} value={page} onChange={technique.setPage} />
      {page === "row" ? <OneOf name="Minutes" options={numbers(lengths)} value={String(minutes)} onChange={(n) => technique.setMinutes(Number(n))} /> : null}
      <OneOf name="Start at fret" options={numbers(frets)} value={String(fret)} onChange={(n) => technique.setFret(Number(n))} />
      <OneOf name="On the neck" options={NAMES} value={names} onChange={technique.setNames} />
    </>
  );
}

/** The exercises by their kinds. */
function Setup(): ReactNode {
  const kinds = useTechnique((s) => s.kinds);
  const { technique } = useCommands();
  return (
    <div className="jam-setup" id={SETUP} role="group" aria-label="Exercises">
      <ul className="riff-cards riff-exercises" aria-label="Exercises" data-part="exercises">
        {kinds.flatMap(({ kind, exercises }) =>
          exercises.map(({ id, name, best, on }) => (
            <li key={id}>
              <button type="button" className="riff-card" data-control="command" aria-pressed={on} onClick={() => technique.setExercise(id)}>
                <span className="riff-card-kind">{kind}</span>
                <span className="riff-card-name">{name}</span>
                <span className="riff-card-best">{best === null ? "" : `Clean at ${String(best)}`}</span>
              </button>
            </li>
          )),
        )}
      </ul>
    </div>
  );
}

const clock = (seconds: number): string => `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, "0")}`;

/** The exercises in a row, in the order they are played. */
function Row(): ReactNode {
  const items = useTechnique((s) => s.row.items);
  const { technique } = useCommands();
  return (
    <ol className="riff-parts" data-five="" aria-label="Exercises in a row" data-part="row">
      {items.map(({ id, name, kind, tempo, on, done }) => (
        <li key={id}>
          <button type="button" className="riff-part" data-control="command" data-now={on ? "" : undefined} data-done={done ? "" : undefined} aria-current={on ? true : undefined} onClick={() => technique.setExercise(id)}>
            <span className="riff-part-head">
              <span>{kind}</span> <span>{done ? "done" : tempo}</span>
            </span>
            <strong>{name}</strong>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** What to do now. */
function Now(): ReactNode {
  const playing = useTechnique((s) => s.playing);
  const count = useTechnique((s) => s.count);
  const exercise = useTechnique((s) => s.exercise);
  const page = useTechnique((s) => s.page);
  const row = useTechnique((s) => s.row);
  if (count !== null) return <Strip head={`${exercise.name} in ${String(count)}`} line={exercise.why} />;
  if (page === "one") return <Strip head={playing === "yes" ? "Play along" : exercise.name} line={exercise.why} />;
  if (row.done) return <Strip head="Done" line="All five are played. Press Start for another time through, or take other exercises." />;
  if (playing === "yes") return <Strip head={exercise.name} line={exercise.why} count={`${clock(row.left)} left`} />;
  return <Strip head={`About ${String(row.minutes)} minutes`} line="One exercise of each kind, at the fastest you had it clean. They follow each other by themselves." />;
}

/** How fast it goes, and how far it is to a good speed; the player says whether it was clean. */
function Speed(): ReactNode {
  const tempo = useTechnique((s) => s.tempo);
  const best = useTechnique((s) => s.best);
  const goal = useTechnique((s) => s.goal);
  const { technique } = useCommands();
  const say = useSay();
  const top = Math.max(goal, best ?? 0, tempo);
  const share = (bpm: number): string => `${String(Math.max(0, Math.min(100, ((bpm - SPEED_FROM) / (top - SPEED_FROM)) * 100)))}%`;
  return (
    <div className="riff-speed" role="group" aria-label="Speed" data-part="speed">
      <p>
        <strong>{best === null ? "Clean so far: not yet" : `Clean so far: ${bpmWords(best)}`}</strong> <span>{best !== null && best >= goal ? `Past ${String(goal)}, well done` : `Aim for ${String(goal)}`}</span>
      </p>
      <div className="riff-track" aria-hidden="true">
        <span className="riff-track-best" style={{ width: best === null ? 0 : share(best) }} />
        <span className="riff-track-goal" style={{ left: share(goal) }} />
        <span className="riff-track-now" style={{ left: share(tempo) }} />
      </div>
      <Button
        onClick={() => {
          technique.clean();
          say(`Clean at ${bpmWords(tempo)}. Now a little faster`);
        }}
      >
        Clean: 4 faster
      </Button>
      <Button
        onClick={() => {
          technique.messy();
          say("Slower now");
        }}
      >
        Messy: 8 slower
      </Button>
    </div>
  );
}

/** What the neck shows, and the key to it. */
function Words(): ReactNode {
  const heading = useTechnique((s) => s.heading);
  const fingers = useTechnique((s) => s.names === "fingers");
  const strokes = useTechnique((s) => s.strokes !== null);
  return (
    <div className="jam-words">
      <h3>{heading}</h3>
      <ul className="jam-key" aria-hidden="true">
        {fingers ? <li data-is="word">1 is the first finger, 4 the little one</li> : null}
        <li data-is="next">next</li>
        {strokes ? (
          <li data-is="word">
            <svg className="riff-strokes" width={12} height={12} viewBox="0 0 12 12">
              <path d="M1 11 V2 H11 V11" />
            </svg>{" "}
            pick down{" "}
            <svg className="riff-strokes" width={12} height={12} viewBox="0 0 12 12">
              <path d="M1 1 L6 11 L11 1" />
            </svg>{" "}
            pick up
          </li>
        ) : null}
      </ul>
    </div>
  );
}

const SAYS = { low: "A little low", right: "Right there", high: "A little high" } as const;
const WHY = {
  insecure: "The microphone needs a secure address (https).",
  refused: "The browser did not allow the microphone. Allow it for this page, then press again.",
  none: "No microphone was found.",
} as const;

const GAUGE = { wide: 120, high: 176, foot: 150, step: 58 } as const;
/** Where so many half steps are on the gauge. */
const heightOf = (steps: number): number => GAUGE.foot - steps * GAUGE.step;
const STEPS = ["Not bent", "Half step", "Whole step"] as const;

/** How high the bend has to go, and how high it is as the microphone hears it. */
function Gauge({ bend: { mic, steps, says } }: { readonly bend: NonNullable<TechniqueState["bend"]> }): ReactNode {
  const { technique } = useCommands();
  const on = mic === "on";
  return (
    <section className="riff-gauge" aria-label="Your bend" data-part="gauge">
      <svg viewBox={`0 0 ${String(GAUGE.wide)} ${String(GAUGE.high)}`} role="img" aria-label={`Bend up a ${steps === 1 ? "half" : "whole"} step`}>
        <rect className="riff-gauge-goal" x={8} y={heightOf(steps) - 13} width={104} height={26} />
        <line x1={22} x2={22} y1={heightOf(2.3)} y2={heightOf(0)} />
        {STEPS.map((name, i) => (
          <g key={name} data-goal={i === steps ? "" : undefined}>
            <line x1={15} x2={29} y1={heightOf(i)} y2={heightOf(i)} />
            <text x={38} y={heightOf(i) + 5}>
              {name}
            </text>
          </g>
        ))}
        <g data-part="needle" visibility="hidden">
          <path d="M22 0 L6 -9 V9 Z" />
        </g>
      </svg>
      <p role="status">{on ? (says === null ? "The guitar plays the note to reach. Then bend to it." : SAYS[says]) : mic === "insecure" || mic === "refused" || mic === "none" ? WHY[mic] : "Let the page hear your guitar, and it tells how high your bend is."}</p>
      <Button aria-disabled={mic === "asking" ? true : undefined} onClick={() => (on ? technique.deaf() : void technique.listen())}>
        {on ? "Stop listening" : mic === "asking" ? "Allow the microphone" : "Listen to me"}
      </Button>
    </section>
  );
}
