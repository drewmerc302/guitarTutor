import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Button, ChoiceButton, Go, inertWhen, Rail, useDensity } from "../../design";
import { LANDING_LINE, landingDash, SOLO_RING, useReducedMotion } from "../../neck";
import { FASTEST_JAM, SLOWEST_JAM, useCommands, useJam, useJamNow, type JamLand, type JamNames, type JamPart, type JamShow } from "../../session";
import { Chip, RadioChips } from "../explore";
import { JamNeck } from "./JamNeck";
import { SaidProvider, StatusLine, useSay } from "./Status";
import { PageHead } from "./TopicHead";
import { useColumn, useThin } from "./useWidth";
import { bpmWords } from "./words";
import "../explore/explore.css";
import "./practice.css";
import "./jam.css";

const MINUS = "\u2212";
const STEP = 5;
const BEATS = [0, 1, 2, 3] as const;
/** The line round a landing closes over the last bar before the change. */
const CLOSES_OVER = 4;
/** With more chords than this in a round each has only its name and its beats. */
const MANY = 6;

const SHOWS: readonly { value: JamShow; label: string }[] = [
  { value: "scale", label: "Scale" },
  { value: "triads", label: "Triads" },
];
const PLAYS: readonly { value: "song" | "solos"; label: string }[] = [
  { value: "song", label: "Whole song" },
  { value: "solos", label: "Trade solos" },
];
const LANDS: readonly { value: JamLand; label: string }[] = [
  { value: "root", label: "Root" },
  { value: "third", label: "3rd" },
  { value: "closest", label: "Closest" },
];
const NAMES: readonly { value: JamNames; label: string }[] = [
  { value: "notes", label: "Notes" },
  { value: "steps", label: "R 3 5" },
];
const PARTS: readonly { part: JamPart; label: string }[] = [
  { part: "drums", label: "Drums" },
  { part: "bass", label: "Bass" },
  { part: "keys", label: "Keys" },
  { part: "guitars", label: "Guitars" },
];

/** A band to play over: its style, key, chords and tempo, and the neck that goes with it and shows where to land on the next chord. */
export function JamPage(): ReactNode {
  useLayoutEffect(() => void window.scrollTo(0, 0), []);
  return (
    <SaidProvider>
      <StatusLine />
      <div className="practice-page" data-screen="practice" data-view="jam">
        <Page />
      </div>
    </SaidProvider>
  );
}

function Page(): ReactNode {
  const density = useDensity();
  const thin = useThin();
  const column = useColumn();
  const { jam } = useCommands();
  const playing = useJam((s) => s.playing);
  const toggle = useToggle();
  /** The style, the key and the chords fold away when the band starts: the neck has the room. */
  const [open, setOpen] = useState(playing === "no");
  const was = useRef(playing);
  if (was.current !== playing) {
    if (was.current === "no") setOpen(false);
    was.current = playing;
  }
  const main = useRef<HTMLDivElement>(null);
  // Where the page is longer than the window, the chords and the neck come into view with the band.
  const sounds = playing === "yes";
  useEffect(() => {
    const chords = main.current?.querySelector(".jam-turn") ?? main.current?.querySelector(".jam-chords");
    const neck = main.current?.querySelector(".jam-neck");
    if (sounds && neck !== undefined && neck !== null && neck.getBoundingClientRect().bottom > window.innerHeight) chords?.scrollIntoView({ block: "start" });
  }, [sounds]);
  useMovingLines(main);
  // The band stops on the way out.
  useEffect(() => () => jam.pause(), [jam]);
  return (
    <div className="explore-host">
      <div className="explore" data-jam="" data-density={density} data-thin={thin ? "" : undefined}>
        <Rail label="Choose" className="explore-rail">
          <PageHead name="Jam" />
          <Transport toggle={toggle} />
          {column ? <Choices /> : null}
        </Rail>
        <div ref={main} className="explore-main jam">
          <Head open={open} onOpen={setOpen} />
          {open ? <Setup /> : null}
          <Turn />
          <Chords />
          <Build />
          <Words />
          <JamNeck />
        </div>
        {/* With no room for a column the choices are under the neck, in the order they are read. */}
        {column ? null : (
          <section className="op-rail jam-under" aria-label="What the neck shows">
            <Choices />
          </section>
        )}
      </div>
    </div>
  );
}

/** Start and Pause, on the page and on the space bar. */
function useToggle(): () => void {
  const playing = useJam((s) => s.playing);
  const title = useJam((s) => s.title);
  const tempo = useJam((s) => s.tempo);
  const { jam, shell } = useCommands();
  const say = useSay();
  const toggle = useCallback((): void => {
    if (playing === "no") void jam.start();
    else jam.pause();
  }, [jam, playing]);
  useEffect(() => {
    shell.setDrillKey(toggle);
    return () => shell.setDrillKey(null);
  }, [shell, toggle]);
  const was = useRef(playing);
  useEffect(() => {
    if (was.current === playing) return;
    was.current = playing;
    // Only a change of playing is said; what is played and the tempo are read as they stand then.
    say(playing === "yes" ? `Started a ${title.slice(0, 1).toLowerCase()}${title.slice(1)} at ${bpmWords(tempo)}` : playing === "loading" ? "Loading the band" : "Paused");
  }, [playing]);
  return toggle;
}

function Transport({ toggle }: { readonly toggle: () => void }): ReactNode {
  const playing = useJam((s) => s.playing);
  const problem = useJam((s) => s.problem);
  const top = useJam((s) => s.at.round === 0 && s.at.chord === 0 && s.at.beat === 0);
  const { jam } = useCommands();
  const words = playing === "no" ? "Start" : playing === "yes" ? "Pause" : "Loading";
  return (
    <section className="practice-transport" aria-label="Transport" data-part="transport">
      <Go large glyph={playing === "no" ? "play" : "pause"} aria-label={playing === "loading" ? "Loading the band, press to stop" : `${words} the band`} onClick={toggle}>
        {words}
      </Go>
      {problem === null ? null : (
        <p className="practice-why" role="alert" data-part="why-held">
          {problem}
        </p>
      )}
      <Button data-part="back" {...inertWhen(top && playing === "no", jam.backToStart)}>
        Back to start
      </Button>
      <Tempo />
    </section>
  );
}

function Tempo(): ReactNode {
  const tempo = useJam((s) => s.tempo);
  const { jam } = useCommands();
  const say = useSay();
  const range = useId();
  const [draft, setDraft] = useState<string | null>(null);
  /** Escape leaves the box without what was typed. */
  const dropped = useRef(false);
  const set = (bpm: number): void => {
    const next = Math.min(FASTEST_JAM, Math.max(SLOWEST_JAM, bpm));
    jam.setTempo(next);
    say(`${next === bpm ? "" : `${String(bpm)} is too ${bpm > next ? "fast" : "slow"}. `}Tempo ${bpmWords(next)}`);
  };
  const commit = (): void => {
    const typed = draft === null || dropped.current ? "" : draft.trim();
    dropped.current = false;
    setDraft(null);
    if (typed !== "" && Number(typed) !== tempo) set(Number(typed));
  };
  return (
    <div className="practice-tempo-control" role="group" aria-label="Tempo">
      <Button aria-label={`${MINUS}5 bpm slower`} {...inertWhen(tempo <= SLOWEST_JAM, () => jam.setTempo(tempo - STEP))}>{`${MINUS}5`}</Button>
      <label className="practice-tempo-field">
        <input
          className="op-input practice-tempo-input"
          data-control="field"
          data-part="tempo"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          aria-label="Tempo in beats per minute"
          aria-describedby={range}
          value={draft ?? String(tempo)}
          onFocus={(e) => {
            e.currentTarget.select();
            setDraft(String(tempo));
          }}
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, "").slice(0, 3))}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== "Escape") return;
            e.preventDefault();
            dropped.current = e.key === "Escape";
            e.currentTarget.blur();
          }}
        />
        <span className="practice-bpm">bpm</span>
      </label>
      <Button aria-label="+5 bpm faster" {...inertWhen(tempo >= FASTEST_JAM, () => jam.setTempo(tempo + STEP))}>
        +5
      </Button>
      <span className="op-hidden" id={range}>
        {`${String(SLOWEST_JAM)} to ${String(FASTEST_JAM)} beats per minute`}
      </span>
    </div>
  );
}

/** Whose turn it is where solos are traded, and how long until the other's. */
function Turn(): ReactNode {
  const turn = useJam((s) => s.turn);
  if (turn === null) return null;
  const yours = turn.who === "you";
  return (
    <p className="jam-turn" data-part="turn" data-who={turn.who}>
      <strong>{yours ? "Your turn" : "Listen"}</strong>
      <span className="jam-turn-line">{yours ? "Answer with a solo of your own." : "The ring on the neck is the note that sounds."}</span>
      <span className="jam-turn-count" aria-hidden="true">{`${yours ? "Listen" : "Your turn"} in ${String(turn.beats)}`}</span>
    </p>
  );
}

/** One choice of a few, as chips under its name. */
function OneOf<T extends string>({ name, options, value, onChange, children }: { readonly name: string; readonly options: readonly { value: T; label: string }[]; readonly value: T; onChange(value: T): void; readonly children?: ReactNode }): ReactNode {
  return (
    <div className="jam-choice">
      <p className="explore-legend" aria-hidden="true">
        {name}
      </p>
      <RadioChips label={name} className="jam-chips">
        {options.map((o) => (
          <Chip key={o.value} on={o.value === value} onClick={() => onChange(o.value)}>
            {o.label}
          </Chip>
        ))}
      </RadioChips>
      {children}
    </div>
  );
}

/** What the neck shows. */
function Choices(): ReactNode {
  const show = useJam((s) => s.show);
  const land = useJam((s) => s.land);
  const names = useJam((s) => s.names);
  const box = useJam((s) => s.box);
  const boxes = useJam((s) => s.boxes);
  const moves = useJam((s) => s.boxMoves);
  const { jam } = useCommands();
  return (
    <>
      <OneOf name="Show" options={SHOWS} value={show} onChange={jam.setShow} />
      <OneOf name="Land on the next chord's" options={LANDS} value={land} onChange={jam.setLand} />
      {boxes === 0 ? null : (
        <OneOf name="Where on the neck" options={Array.from({ length: boxes }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))} value={String(box)} onChange={(n) => jam.setBox(Number(n))}>
          <ChoiceButton pressed={moves} onClick={() => jam.setBoxMoves(!moves)}>
            Move each round
          </ChoiceButton>
        </OneOf>
      )}
      <OneOf name="Names" options={NAMES} value={names} onChange={jam.setNames} />
    </>
  );
}

const SETUP = "jam-setup";

/** What the band plays, the way to change it, and who of the band plays. */
function Head({ open, onOpen }: { readonly open: boolean; onOpen(open: boolean): void }): ReactNode {
  const title = useJam((s) => s.title);
  const tempo = useJam((s) => s.tempo);
  const parts = useJam((s) => s.parts);
  const { jam } = useCommands();
  return (
    <div className="jam-head">
      <h2 className="explore-title">{`${title}, ${bpmWords(tempo)}`}</h2>
      <Button aria-expanded={open} aria-controls={open ? SETUP : undefined} aria-label={open ? "Done with the style, the key and the chords" : "Change the style, the key and the chords"} onClick={() => onOpen(!open)}>
        {open ? "Done" : "Change"}
      </Button>
      <div className="jam-chips jam-band" role="group" aria-label="Band" data-part="band">
        {PARTS.map(({ part, label }) => (
          <ChoiceButton key={part} pressed={parts[part]} onClick={() => jam.setPart(part, !parts[part])}>
            {label}
          </ChoiceButton>
        ))}
      </div>
    </div>
  );
}

/** The style, the key and the chords. */
function Setup(): ReactNode {
  const style = useJam((s) => s.style);
  const styles = useJam((s) => s.styles);
  const tonic = useJam((s) => s.tonic);
  const tonics = useJam((s) => s.tonics);
  const minor = useJam((s) => s.minor);
  const progressions = useJam((s) => s.progressions);
  const progression = useJam((s) => s.progression);
  const solos = useJam((s) => s.solos);
  const { jam } = useCommands();
  return (
    <div className="jam-setup" id={SETUP} role="group" aria-label="The style, the key and the chords">
      <OneOf name="Style" options={styles} value={style} onChange={jam.setStyle}>
        <RadioChips label="Song or solos" className="jam-chips">
          {PLAYS.map(({ value, label }) => (
            <Chip key={value} on={(value === "solos") === solos} onClick={() => jam.setSolos(value === "solos")}>
              {label}
            </Chip>
          ))}
        </RadioChips>
      </OneOf>
      <div className="jam-choice">
        <p className="explore-legend" aria-hidden="true">
          Key
        </p>
        <RadioChips label="Key" className="jam-chips">
          {tonics.map(({ note, label, on }) => (
            <Chip key={label} on={on} onClick={() => jam.setKey(note, minor)}>
              {label}
            </Chip>
          ))}
        </RadioChips>
        <RadioChips label="Minor or major" className="jam-chips">
          <Chip on={minor} onClick={() => jam.setKey(tonic, true)}>
            Minor
          </Chip>
          <Chip on={!minor} onClick={() => jam.setKey(tonic, false)}>
            Major
          </Chip>
        </RadioChips>
      </div>
      <OneOf name="Chords" options={progressions} value={progression} onChange={jam.setProgression} />
    </div>
  );
}

/** The chords of a round, each a bar; a press goes on from there. */
function Chords(): ReactNode {
  const chords = useJam((s) => s.chords);
  const at = useJam((s) => s.at);
  const next = useJam((s) => s.next.chord);
  const { jam } = useCommands();
  return (
    <ol className="jam-chords" data-many={chords.length > MANY ? "" : undefined} data-bars={chords.length} aria-label="Chords" data-part="chords">
      {chords.map(({ name, numeral, notes }, i) => {
        const where = i === at.chord ? "now" : i === next ? "next" : undefined;
        return (
          <li key={i}>
            <button type="button" className="jam-chord" data-control="command" data-at={where} aria-current={where === "now" ? true : undefined} onClick={() => jam.toChord(i)}>
              <span className="jam-chord-head">
                <strong>{name}</strong> <span className="jam-chord-numeral">{numeral}</span>
              </span>
              <span className="jam-chord-notes">{notes}</span>
              <span className="jam-beats" aria-hidden="true">
                {BEATS.map((beat) => (
                  <span key={beat} data-done={where === "now" && beat <= at.beat ? "" : undefined} />
                ))}
              </span>
              {where === undefined ? null : <span className="jam-tag">{where === "now" ? "Now" : "Next"}</span>}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** How the song builds, round by round; a press goes to one. */
function Build(): ReactNode {
  const form = useJam((s) => s.form);
  const round = useJam((s) => s.at.round);
  const { jam } = useCommands();
  return (
    <div className="jam-build">
      <p className="explore-legend" aria-hidden="true">
        Build
      </p>
      <ol aria-label="Build" data-part="build">
        {form.map(({ name, full }, i) => (
          <li key={i}>
            <button type="button" data-control="command" aria-label={`${name}, round ${String(i + 1)} of ${String(form.length)}`} aria-current={i === round ? true : undefined} onClick={() => jam.toRound(i)}>
              <span className="jam-full" style={{ height: `${String(full)}%` }} />
              <span className="jam-round">{name}</span>
              {i === round ? <span className="jam-line" data-part="round-line" /> : null}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** What the neck shows, the key to it, and how long until the next chord. */
function Words(): ReactNode {
  const heading = useJam((s) => s.heading);
  const triads = useJam((s) => s.show === "triads");
  const next = useJam((s) => s.next.name);
  const soon = useJam((s) => s.soon);
  const beats = useJam((s) => s.next.beats);
  return (
    <div className="jam-words">
      <h3>{heading}</h3>
      <div className="jam-key-place" data-soon={soon === null ? undefined : ""}>
        <ul className="jam-key" aria-hidden="true">
          <li data-is="root">root of now</li>
          <li data-is="chord">in the chord</li>
          {triads ? null : <li data-is="scale">in the scale</li>}
          <li data-is="next">next: land here as the line closes</li>
        </ul>
        {/* Over the key, so that nothing moves: the next round has another scale. */}
        {soon === null ? null : <p className="jam-soon" data-part="soon">{`Next: ${soon}`}</p>}
      </div>
      <p className="jam-count" aria-hidden="true">{`${next} in ${String(beats)}`}</p>
    </div>
  );
}

/** Moves what goes with every frame, past React: the lines that close round the landings, and how far this round is. */
function useMovingLines(main: RefObject<HTMLDivElement | null>): void {
  const now = useJamNow();
  const still = useReducedMotion();
  const going = useJam((s) => s.playing === "yes");
  const beats = useJam((s) => s.chords.length * BEATS.length);
  const draw = useCallback((): void => {
    const { round, left, solo } = now();
    // With less motion it goes on beat by beat.
    const [done, togo] = still ? [Math.floor(round + 1e-6), Math.ceil(left - 1e-6)] : [round, left];
    const dash = landingDash(((CLOSES_OVER - togo) / CLOSES_OVER) * 100);
    main.current?.querySelectorAll(`[data-part="${LANDING_LINE}"]`).forEach((line) => line.setAttribute("stroke-dasharray", dash));
    main.current?.querySelector<HTMLElement>('[data-part="round-line"]')?.style.setProperty("width", `${String(Math.min(100, (100 * done) / beats))}%`);
    main.current?.querySelectorAll(`[data-part="${SOLO_RING}"]`).forEach((ring, i) => ring.setAttribute("visibility", i === solo ? "visible" : "hidden"));
  }, [now, still, beats, main]);
  useEffect(() => {
    if (!going) return undefined;
    let frame = requestAnimationFrame(function step() {
      draw();
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [going, draw]);
  // A page that stands still is drawn with each change, and a new chord has new lines.
  const at = useJam((s) => s.at);
  const neck = useJam((s) => s.neck);
  useLayoutEffect(draw, [draw, at, neck, going]);
}
