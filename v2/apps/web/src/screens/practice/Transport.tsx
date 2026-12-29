import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Button, FieldButton, Go, LinkButton, Readout, Stepper, Toggle } from "../../design";
import { Sheet } from "../../parts";
import { useCommands, usePractice, usePracticeBeat } from "../../session";
import { ScaleHow } from "./HowToPlay";
import { PickUpAgain } from "./Picker";
import { useSay } from "./Status";
import { minutesWords } from "./words";

const MINUS = "\u2212";
const FASTEST = 400;
const SLOWEST = 20;

/** How long a step button is held before it goes on by itself, and how often it steps then. */
const HOLD_MS = 450;
/** How long after the last change of the tempo it is said, so that a hold or a run of presses is one announcement. */
const SAY_AFTER_MS = 400;
const REPEAT_MS = 110;

/** Laps and bars in the words of the page: "2 laps", "1 lap", "4 bars". */
const lapsWords = (n: number): string => `${String(n)} lap${n === 1 ? "" : "s"}`;

/**
 * Speed up by itself, in words: "off", or "+4 bpm every 2 laps". The trainer counts bars; a lap of a drill is its
 * bars, so a trainer that does not fit whole laps is said in bars.
 */
export function trainerWords(trainer: { step: number; everyBars: number } | null, lapBars: number, unit: "laps" | "bars"): string {
  if (trainer === null) return "off";
  if (unit === "bars" || trainer.everyBars % lapBars !== 0) return `+${String(trainer.step)} bpm every ${String(trainer.everyBars)} bar${trainer.everyBars === 1 ? "" : "s"}`;
  return `+${String(trainer.step)} bpm every ${lapsWords(trainer.everyBars / lapBars)}`;
}

const HELD_WHY = "practice-why-held";
const CLICK_WHY = "practice-why-click";
const HELD_WHY_SHEET = "practice-why-held-sheet";
const HOLD_HINT = "practice-hold-hint";
const RANGE_HINT = "practice-tempo-range";

/**
 * The transport is pinned under the page, so a control that has the focus must be scrolled clear of it: this keeps
 * the room it takes (and the bottom bar under it) in a variable the page's controls use as their scroll margin. At
 * large text it would be most of the window, so then it is let go and scrolls with the page.
 */
function useStayClear(bar: { readonly current: HTMLElement | null }): void {
  useLayoutEffect(() => {
    const el = bar.current;
    if (el === null) return;
    const host = el.parentElement;
    const read = (): void => {
      const h = el.getBoundingClientRect().height;
      const pinned = h <= window.innerHeight * 0.35;
      el.dataset.pinned = pinned ? "true" : "false";
      const below = pinned ? Number.parseFloat(getComputedStyle(el).bottom) : 0;
      host?.style.setProperty("--practice-transport-h", pinned ? `${String(Math.ceil(h + (Number.isFinite(below) ? below : 0)))}px` : "0px");
    };
    read();
    const watcher = new ResizeObserver(read);
    watcher.observe(el);
    window.addEventListener("resize", read);
    return () => {
      watcher.disconnect();
      window.removeEventListener("resize", read);
    };
  }, [bar]);
}

/**
 * The transport (UX-04a rule 2): the same for every drill and in the same place. A control that does not apply to the
 * drill is disabled where it is, never taken away. At its end are what the drill can be kept as and what was practiced:
 * the drills to pick up again, today's minutes and the history.
 */
export function Transport({ how, onHistory }: { readonly how: boolean; readonly onHistory: () => void }): ReactNode {
  const drill = usePractice((s) => s.drill);
  const running = usePractice((s) => s.playing !== null);
  const { practice } = useCommands();
  const bar = useRef<HTMLElement>(null);
  const held = drill.problem !== null;
  const tempo = usePractice((s) => s.tempo);
  const say = useSay();
  // Starting and stopping are said once, whoever or whatever did it (a timer ends a drill too).
  const was = useRef(running);
  useEffect(() => {
    if (was.current === running) return;
    was.current = running;
    // Only a change of running is said; the title and the tempo are read as they stand then.
    say(running ? `Started ${drill.title} at ${String(Math.round(tempo))} bpm` : "Stopped");
  }, [running]);
  useStayClear(bar);
  // Where the bar has the room (`INLINE_REM` of its own, measured) the row holds everything; else what follows Tap is in More.
  // A sheet that is open is never taken away: the row changes when it is closed.
  const row = useRef<HTMLDivElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [speedOpen, setSpeedOpen] = useState(false);
  const inline = useRef(true);
  const fits = useRoomy(bar, row, inline.current);
  if (!moreOpen && !speedOpen) inline.current = fits;
  const roomy = inline.current;
  useKeepFocus(bar, roomy);
  return (
    <section ref={bar} className="practice-transport" aria-label="Transport" data-part="transport">
      <div ref={row} className="practice-transport-row">
        <div className="practice-transport-main">
          <Go
            large
            glyph={running ? "stop" : "play"}
            aria-label={running ? `Stop ${drill.title}` : `Start ${drill.title}`}
            aria-disabled={held && !running ? true : undefined}
            aria-describedby={held && !running ? HELD_WHY : undefined}
            onClick={() => {
              if (running) practice.stop();
              else if (!held) practice.start(drill.kind);
            }}
          >
            {running ? "Stop" : "Start"}
          </Go>
          <Tempo steps />
          <TapButton />
        </div>
        {roomy ? (
          <div className="practice-transport-more">
            <SpeedUp onOpen={setSpeedOpen} />
            <Switches />
            <Kept onHistory={onHistory} />
          </div>
        ) : (
          <More open={moreOpen} onOpen={setMoreOpen} how={how} onHistory={onHistory} />
        )}
      </div>
      {roomy && drill.kind === "click" ? <ClickWhy /> : null}
      {held && !running ? (
        <p className="practice-why" id={HELD_WHY} data-part="why-held">
          This drill cannot be made yet. See the note above.
        </p>
      ) : null}
    </section>
  );
}

/** How wide the bar must be, in rem, to hold Start to History in one row (1280 px at the UI scale 1 and text of 100 percent). */
const INLINE_REM = 80;

/** The width of an element in the reader's rem. */
function remWide(el: HTMLElement): number {
  const font = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  return el.getBoundingClientRect().width / (Number.isFinite(font) && font > 0 ? font : 16);
}

/**
 * Whether the bar has the room for the whole row: its own width in rem (so large text and the UI scale both count),
 * and whether the row, once shown, did not fit anyway (it wrapped or overflowed), which keeps it in More until the bar
 * is wider than it was then.
 */
function useRoomy(bar: RefObject<HTMLElement | null>, row: RefObject<HTMLElement | null>, inline: boolean): boolean {
  const [rem, setRem] = useState(Number.POSITIVE_INFINITY);
  const [cramped, setCramped] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = bar.current;
    if (el === null) return;
    const read = (): void => setRem(remWide(el));
    read();
    window.addEventListener("resize", read);
    if (typeof ResizeObserver === "undefined") return () => window.removeEventListener("resize", read);
    const watcher = new ResizeObserver(read);
    watcher.observe(el);
    if (row.current !== null) for (const child of Array.from(row.current.children)) watcher.observe(child);
    return () => {
      window.removeEventListener("resize", read);
      watcher.disconnect();
    };
  }, [bar, row, inline]);
  // Shown in the row, it must fit there: one line, nothing past the bar's edge. Measured once the page has settled (a frame after a change), not in the middle of one.
  useEffect(() => {
    const at = row.current;
    if (!inline || at === null || at.children.length < 2) return;
    const frame = requestAnimationFrame(() => {
      // The controls of the two groups (a note under them, the click drill's reason, may stand on a row of its own and does not count).
      const [first, last] = [at.querySelector("button, input"), Array.from(at.querySelectorAll(".practice-transport-more button, .practice-transport-more input")).at(-1)];
      const wrapped = first !== null && last !== undefined && last.getBoundingClientRect().top - first.getBoundingClientRect().top > 24;
      if (wrapped || at.scrollWidth > at.clientWidth + 1) setCramped(remWide(at)); // as wide as it is now: the window may have changed since the width was last read
    });
    return () => cancelAnimationFrame(frame);
  });
  return rem >= INLINE_REM && (cramped === null || rem > cramped + 1);
}

/** Where a control that moves between the bar and More has the focus, it keeps it: it goes to the control's new place. */
function useKeepFocus(bar: RefObject<HTMLElement | null>, roomy: boolean): void {
  const moved = useRef(false);
  useEffect(() => {
    const el = bar.current;
    if (el === null) return;
    const inMoved = (t: EventTarget | null): boolean => t instanceof Element && t.closest('.practice-transport-more, [data-part="more"]') !== null;
    const into = (e: FocusEvent): void => {
      moved.current = inMoved(e.target);
    };
    const out = (e: FocusEvent): void => {
      if (e.relatedTarget !== null) moved.current = inMoved(e.relatedTarget);
    };
    el.addEventListener("focusin", into);
    el.addEventListener("focusout", out);
    return () => {
      el.removeEventListener("focusin", into);
      el.removeEventListener("focusout", out);
    };
  }, [bar]);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (moved.current && (document.activeElement === null || document.activeElement === document.body)) bar.current?.querySelector<HTMLElement>(roomy ? '[data-part="speed-up"]' : '[data-part="more"]')?.focus();
  }, [roomy, bar]);
}

function TapButton(): ReactNode {
  const { practice } = useCommands();
  return <Button onClick={(e) => practice.tap(e.timeStamp)}>Tap</Button>;
}

/** Everything after Tap, in a sheet, where the bar has not the room for it. */
function More({ open, onOpen, how, onHistory }: { readonly open: boolean; readonly onOpen: (open: boolean) => void; readonly how: boolean; readonly onHistory: () => void }): ReactNode {
  const countIn = usePractice((s) => s.countIn);
  const click = usePractice((s) => s.click);
  const trainer = usePractice((s) => s.metronome.trainer);
  const isClick = usePractice((s) => s.drill.kind === "click");
  const words = isClick ? "the click drill" : `click ${click ? "on" : "off"}, count-in ${countIn ? "on" : "off"}`;
  return (
    <>
      <FieldButton caption={how ? "How to play it" : "More"} value={how ? "and more" : words} aria-haspopup="dialog" aria-label={`${how ? "How to play it, and more" : "More"}: speed up by itself ${trainer === null ? "off" : "on"}, ${words}`} data-part="more" onClick={() => onOpen(true)} />
      <Sheet open={open} onClose={() => onOpen(false)} title={how ? "How to play it, and more" : "More"} from="bottom">
        <div className="practice-more">
          {how ? <ScaleHow /> : null}
          <SpeedUp />
          <Switches sheet />
          <Kept sheet onHistory={onHistory} />
        </div>
      </Sheet>
    </>
  );
}

/** What the drill can be kept as, and what was practiced. */
function Kept({ sheet = false, onHistory }: { readonly sheet?: boolean; readonly onHistory: () => void }): ReactNode {
  const minutes = usePractice((s) => s.log.todayMinutes);
  return (
    <div className="practice-kept">
      <SaveDrill />
      <OpenInPlay sheet={sheet} />
      <PickUpAgain />
      <Readout caption="Today" className="practice-today">
        <span data-part="today">{minutesWords(minutes)}</span>
      </Readout>
      <LinkButton data-part="history-link" onClick={onHistory}>
        History
      </LinkButton>
    </div>
  );
}

/** Keeps the drill in the Library: the exercise, the keys or the progression. One chord strummed, and a click, are nothing to keep. */
function SaveDrill(): ReactNode {
  const { practice } = useCommands();
  // A song is in the Library already.
  const progression = usePractice((s) => s.strumming.progression !== null && s.strumming.progression.song === null);
  const { kind, problem } = usePractice((s) => s.drill);
  if (kind === "click" || (kind === "strumming" && !progression)) return null;
  return (
    <Button disabled={problem !== null} onClick={() => (kind === "strumming" ? practice.saveStrumProgression() : practice.saveExercise())}>
      Save this drill
    </Button>
  );
}

/** Count-in and Click. */
function Switches({ sheet = false }: { readonly sheet?: boolean }): ReactNode {
  const { practice } = useCommands();
  const kind = usePractice((s) => s.drill.kind);
  const countIn = usePractice((s) => s.countIn);
  const click = usePractice((s) => s.click);
  const problem = usePractice((s) => s.drill.problem);
  const isClick = kind === "click";
  return (
    <>
      <div className="practice-switches">
        <Toggle label="Count-in" checked={countIn} disabled={isClick} aria-describedby={isClick ? CLICK_WHY : undefined} onChange={practice.setCountIn} />
        <Toggle
          label="Click"
          checked={isClick ? false : click}
          state={isClick ? "the drill" : undefined}
          disabled={isClick}
          aria-describedby={isClick ? CLICK_WHY : undefined}
          onChange={practice.setClick}
        />
      </div>
      {sheet && problem !== null ? (
        <p className="practice-why" id={HELD_WHY_SHEET} data-part="why-held-sheet">
          This drill cannot be made yet. See the note above.
        </p>
      ) : null}
      {isClick && sheet ? <ClickWhy /> : null}
    </>
  );
}

/**
 * Open in Play: the drill as a piece in the player. It says why where it does not apply (the click drill, a drill that
 * cannot be made); the reasons are the transport's, which is on the page with it.
 */
function OpenInPlay({ sheet = false }: { readonly sheet?: boolean }): ReactNode {
  const { practice } = useCommands();
  const isClick = usePractice((s) => s.drill.kind === "click");
  const problem = usePractice((s) => s.drill.problem);
  return (
    <Button
      data-part="open-in-play"
      aria-disabled={isClick || problem !== null ? true : undefined}
      aria-describedby={isClick ? CLICK_WHY : problem !== null ? (sheet ? HELD_WHY_SHEET : HELD_WHY) : undefined}
      onClick={() => (isClick || problem !== null ? undefined : practice.openInPlayer())}
    >
      Open in Play
    </Button>
  );
}

/** Why Count-in, Click and Open in Play do not apply to the click drill: under the row of the bar, or in the sheet. */
function ClickWhy(): ReactNode {
  return (
    <p className="practice-why" id={CLICK_WHY} data-part="why-click">
      Count-in and Click do not apply to the click drill, and the click drill has nothing to open in Play.
    </p>
  );
}

/** The step buttons and the number: steps of 5, held for steps of 1, and the number can be typed. */
function Tempo({ steps }: { readonly steps: boolean }): ReactNode {
  const tempo = usePractice((s) => s.tempo);
  const running = usePractice((s) => s.playing !== null);
  const inForce = usePracticeBeat((b) => b.tempo);
  const { practice } = useCommands();
  const say = useSay();
  const shown = Math.round(running ? inForce : tempo);
  const [draft, setDraft] = useState<string | null>(null);
  /** Escape leaves the box, and leaving it must not count what was typed. */
  const cancelled = useRef(false);
  const was = useRef(tempo);
  const drillId = usePractice((s) => s.drill.id);
  const drillWas = useRef(drillId);
  /** Set when the words about a typed tempo already told what it became. */
  const told = useRef(false);
  // The tempo is said once, a moment after the last change, so that a hold or a run of presses is one announcement;
  // it is said while a drill sounds too. Another drill brings its own tempo, which is said with the drill.
  useEffect(() => {
    const same = drillWas.current === drillId;
    drillWas.current = drillId;
    if (was.current === tempo) return;
    was.current = tempo;
    if (!same) return;
    if (told.current) {
      told.current = false;
      return;
    }
    const timer = window.setTimeout(() => say(`Tempo ${String(tempo)} bpm`), SAY_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [tempo, drillId, say]);
  const latest = useRef(tempo);
  latest.current = tempo;
  const commit = (): void => {
    if (draft === null) return;
    if (cancelled.current) {
      cancelled.current = false;
      setDraft(null);
      return;
    }
    const n = Math.round(Number(draft.replace(",", ".")));
    setDraft(null);
    if (!Number.isFinite(n) || draft.trim() === "") {
      say(`That is not a tempo. Tempo stays ${String(Math.round(latest.current))} bpm.`);
      return;
    }
    const next = Math.min(FASTEST, Math.max(SLOWEST, n));
    if (next !== n) {
      // Said here, with what it became, and not again by the announcement of the change.
      say(`${String(n)} is too ${n > FASTEST ? "fast" : "slow"}. Tempo set to ${String(next)} bpm.`);
      told.current = next !== latest.current;
    }
    practice.setTempo(next);
  };
  const nudge = (by: number): void => {
    const next = Math.min(FASTEST, Math.max(SLOWEST, Math.round(latest.current) + by));
    practice.setTempo(next);
    setDraft(String(next));
  };
  return (
    <div className="practice-tempo-control" role="group" aria-label="Tempo">
      {steps ? <Step direction={-1} /> : null}
      <label className="practice-tempo-field">
        <input
          className="op-input practice-tempo-input"
          data-control="field"
          data-part="tempo"
          data-live=""
          type="text"
          inputMode="numeric"
          autoComplete="off"
          aria-label="Tempo in beats per minute"
          aria-describedby={RANGE_HINT}
          value={draft ?? String(shown)}
          onFocus={(e) => {
            e.currentTarget.select();
            setDraft(String(Math.round(tempo)));
          }}
          onChange={(e) => setDraft(e.target.value.replace(/[^\d.,]/g, "").slice(0, 3))}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
              e.currentTarget.blur();
            } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              nudge((e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 5 : 1));
            } else if (e.key === "Escape") {
              e.preventDefault();
              cancelled.current = true;
              e.currentTarget.blur();
            }
          }}
        />
        <span className="practice-bpm">bpm</span>
      </label>
      {steps ? <Step direction={1} /> : null}
      <span className="op-hidden" id={RANGE_HINT}>
        20 to 400 beats per minute
      </span>
      {steps ? (
        <span className="op-hidden" id={HOLD_HINT}>
          Hold for steps of 1 bpm.
        </span>
      ) : null}
    </div>
  );
}

/** A step of 5 for a press, and steps of 1 for as long as it is held. */
function Step({ direction }: { readonly direction: 1 | -1 }): ReactNode {
  const tempo = usePractice((s) => s.tempo);
  const { practice } = useCommands();
  const at = useRef(tempo);
  at.current = tempo;
  const timers = useRef<{ wait?: number; every?: number; held: boolean; down: boolean }>({ held: false, down: false });
  const clear = (): void => {
    window.clearTimeout(timers.current.wait);
    window.clearInterval(timers.current.every);
  };
  useEffect(() => clear, []);
  const release = (): void => {
    clear();
    if (timers.current.down) {
      timers.current.down = false;
      timers.current.held = false;
    }
  };
  const limit = direction === 1 ? FASTEST : SLOWEST;
  const off = direction === 1 ? tempo >= limit : tempo <= limit;
  const move = (by: number): void => {
    const next = Math.min(FASTEST, Math.max(SLOWEST, at.current + direction * by));
    at.current = next;
    practice.setTempo(next);
  };
  return (
    <Button
      aria-label={direction === 1 ? "+5 bpm faster" : `${MINUS}5 bpm slower`}
      aria-describedby={HOLD_HINT}
      aria-disabled={off ? true : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        timers.current.held = false;
        timers.current.down = true;
        clear();
        timers.current.wait = window.setTimeout(() => {
          timers.current.held = true;
          move(1);
          timers.current.every = window.setInterval(() => move(1), REPEAT_MS);
        }, HOLD_MS);
      }}
      onPointerUp={() => {
        timers.current.down = false;
        clear();
      }}
      // A press that ends outside the button, or is taken over (a scroll), sends no click: its hold must not make the next press count as the end of one.
      onPointerLeave={release}
      onPointerCancel={release}
      onClick={() => {
        // The press that ended a hold has stepped already.
        if (timers.current.held) {
          timers.current.held = false;
          return;
        }
        if (!off) move(5);
      }}
    >
      {direction === 1 ? "+5" : `${MINUS}5`}
    </Button>
  );
}

/** Speed up by itself: its setting in words, and its numbers when it is pressed. */
function SpeedUp({ onOpen }: { readonly onOpen?: (open: boolean) => void }): ReactNode {
  const trainer = usePractice((s) => s.metronome.trainer);
  const drill = usePractice((s) => s.drill);
  const tempo = usePractice((s) => s.tempo);
  const { practice } = useCommands();
  const [open, setOpen] = useState(false);
  useEffect(() => onOpen?.(open), [open, onOpen]);
  const unit = drill.kind === "click" ? "bars" : "laps";
  const lap = drill.kind === "click" ? 1 : Math.max(1, drill.lapBars);
  const per = unit === "bars" ? 1 : lap;
  const everyLaps = trainer === null ? 2 : Math.max(1, Math.round(trainer.everyBars / per));
  const set = (next: { step: number; laps: number; target: number } | null): void => {
    practice.setTrainer(next === null ? null : { step: next.step, everyBars: next.laps * per, target: next.target });
  };
  const words = trainerWords(trainer, per, unit);
  return (
    <>
      <FieldButton
        caption="Speed up by itself"
        value={words}
        aria-haspopup="dialog"
        aria-label={`Speed up by itself: ${words}`}
        data-part="speed-up"
        onClick={() => setOpen(true)}
      />
      <Sheet open={open} onClose={() => setOpen(false)} title="Speed up by itself" from="bottom">
        <div className="practice-speed">
          <Toggle
            label="Speed up by itself"
            checked={trainer !== null}
            onChange={(on) => set(on ? { step: 5, laps: 2, target: Math.min(FASTEST, tempo + 30) } : null)}
          />
          {trainer === null ? null : (
            <>
              <Stepper label="Add" value={trainer.step} min={1} max={20} format={(n) => `${String(n)} bpm`} onChange={(step) => set({ step, laps: everyLaps, target: trainer.target })} />
              <Stepper
                label={unit === "bars" ? "Every" : "Every, in laps"}
                value={everyLaps}
                min={1}
                max={16}
                format={(n) => (unit === "bars" ? `${String(n)} bar${n === 1 ? "" : "s"}` : lapsWords(n))}
                onChange={(laps) => set({ step: trainer.step, laps, target: trainer.target })}
              />
              <Stepper label="Up to" value={trainer.target} min={SLOWEST} max={FASTEST} format={(n) => `${String(n)} bpm`} onChange={(target) => set({ step: trainer.step, laps: everyLaps, target })} />
              {unit === "laps" ? <p className="practice-hint">{`A lap of this drill is ${String(lap)} bar${lap === 1 ? "" : "s"}.`}</p> : null}
            </>
          )}
        </div>
      </Sheet>
    </>
  );
}
