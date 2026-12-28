import type { ClockMode, CountInBars } from "@gt/contracts";
import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject, type ReactNode } from "react";
import { Button, Choice, ChoiceButton, FieldButton, Go, Select, Stepper, Toggle } from "../../design";
import { createPortal } from "react-dom";
import { Sheet } from "../../parts";
import { useCommands, usePlay, useShell } from "../../session";
import { useTell } from "./Announce";
import { BarField, BarForm, inertWhen, usePopup } from "./BarField";
import { BendGauge } from "./BendGauge";
import { BookmarkBoxes, BookmarkField, BookmarkList } from "./BookmarkField";
import { LoopField, LoopForm, LoopGhost, loopWords } from "./LoopField";
import { useDock } from "./measure";

const COUNT_IN: readonly { value: CountInBars; label: string }[] = [
  { value: 0, label: "Off" },
  { value: 1, label: "1 bar" },
  { value: 2, label: "2 bars" },
];
const CLOCK: readonly { value: ClockMode; label: string }[] = [
  { value: "metric", label: "Time" },
  { value: "step", label: "Step" },
];
/** The speeds that take one tap; the steps of 5 reach the rest. */
const PRESETS: readonly { value: number; label: string }[] = [
  { value: 50, label: "50%" },
  { value: 75, label: "75%" },
  { value: 100, label: "100%" },
];
/** What a control that waits for the pause says. */
const PAUSE_FIRST = "Pause to change this";
/** The words of the count-in on More's second line. */
const COUNT_IN_WORDS: Record<CountInBars, string> = { 0: "off", 1: "1 bar", 2: "2 bars" };

export interface TransportProps {
  /** Takes the focus when a loop is cleared while one of its ends has it. */
  loopButton: RefObject<HTMLElement | null>;
  /** On a phone: where the bend gauge stands, under the window. */
  more?: HTMLElement | null;
  /** Put away, over the neck of a phone on its side: out of sight and out of the tab order. */
  away?: boolean;
  /** On a phone on its side, while the tab is out of sight: asks for it. */
  onShowTab?: () => void;
  showTab?: RefObject<HTMLButtonElement | null>;
  /** Opens the neck options, from More. */
  onOptions?: () => void;
  /** In the layout of CX-05: one row, and the speed a field with its presets in a pop-up. Stage and a phone on its side keep their own. */
  flow?: boolean;
  /** What else More holds (DX-09): on a short window, the import notes, the shape's name and the finger legend. */
  details?: ReactNode;
  /** How many import notes wait in More (on a short window): its face says so, so that they are still seen. */
  notes?: number;
  /** More's sheet, open or not, where the screen keeps it (to close it when the import notes leave it with the focus); the transport's own otherwise. */
  moreOpen?: boolean;
  onMoreOpen?: (open: boolean) => void;
  /** The song map shows the bookmarks: More does not list them. */
  flagged?: boolean;
  /** The same for the names of the sections. */
  named?: boolean;
}

const MINUS = "\u2212";

/**
 * The speed (CX-05): a step down, the speed as a field (its caption over its value) that opens the presets, 50, 75 and
 * 100 percent, in a pop-up over the row, and a step up. The speed is said again to a screen reader when it changes, by
 * an output of its own that nobody sees. Escape, a press outside, or a choice closes the pop-up.
 */
function SpeedField({ percent }: { percent: number }): ReactNode {
  const { play } = useCommands();
  // Opened, the focus goes to the preset that is chosen (or the first), so that Tab and the arrows start there.
  const { open, setOpen, box, field, pop } = usePopup((shown) => (shown.querySelector<HTMLElement>('[aria-pressed="true"]') ?? shown.querySelector<HTMLElement>("button"))?.focus());
  const hint = useId();
  const id = useId();
  const step = (off: boolean, to: number): { "aria-disabled": true | undefined; onClick: () => void } => inertWhen(off, () => play.setSpeed(Math.min(100, Math.max(25, to)) / 100));
  return (
    <div ref={box} className="play-speed" data-flow="">
      <Button aria-label={`${MINUS} Decrease speed`} {...step(percent <= 25, percent - 5)}>
        {MINUS}
      </Button>
      <FieldButton ref={field} caption="Speed" value={`${String(percent)}%`} aria-label={`Speed ${String(percent)}%`} aria-describedby={hint} aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} />
      <Button aria-label="+ Increase speed" {...step(percent >= 100, percent + 5)}>
        +
      </Button>
      <span id={hint} className="play-hidden">Choose 50, 75 or 100 percent</span>
      <output className="play-hidden">{`${String(percent)}%`}</output>
      {/* Always drawn, out of sight until it is opened: what is in it is there to be read in the page as the presets are. */}
      <div ref={pop} id={id} className="play-speed-pop" role="group" aria-label="Speed presets" hidden={!open}>
        {PRESETS.map((p) => (
          <ChoiceButton
            key={p.value}
            pressed={p.value === percent}
            onClick={() => {
              // Choosing the speed it already has closes the pop-up too.
              if (p.value !== percent) play.setSpeed(p.value / 100);
              setOpen(false);
              field.current?.focus();
            }}
          >
            {p.label}
          </ChoiceButton>
        ))}
      </div>
    </div>
  );
}

/**
 * What has a place in the row: the bar field and Bookmark, the row staying one line with them; Bookmark goes to More
 * first. Worked out from the widths of the row's parts, theirs among them also while they are put away (they are laid
 * out for the moment of the reading only), so that the answer does not turn on itself.
 */
function useRoomInRow(row: RefObject<HTMLDivElement | null>, on: boolean, watch: string): { bar: boolean; mark: boolean } {
  const [bar, setBar] = useState(true);
  const [mark, setMark] = useState(true);
  useLayoutEffect(() => {
    const el = row.current;
    if (!on || el === null) return undefined;
    const read = (): void => {
      const field = el.querySelector<HTMLElement>(":scope > .play-bar-field");
      if (field === null) return;
      const bookmark = el.querySelector<HTMLElement>(":scope > .play-mark-field");
      const away = [field, bookmark].filter((f): f is HTMLElement => f?.hasAttribute("data-out") === true);
      for (const f of away) f.removeAttribute("data-out");
      const style = getComputedStyle(el);
      const gap = parseFloat(style.columnGap) || 0;
      const parts = [...el.children].filter((c) => getComputedStyle(c).display !== "none");
      // The room for the bend gauges takes what is left: it asks for none.
      const need = parts.reduce((sum, c) => sum + (c.classList.contains("play-middle") ? 0 : c.getBoundingClientRect().width), (parts.length - 1) * gap);
      const room = el.getBoundingClientRect().width - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
      const spare = bookmark === null ? 0 : bookmark.getBoundingClientRect().width + gap;
      for (const f of away) f.setAttribute("data-out", "");
      // A hair over wraps: the slack is for the arithmetic only.
      setMark(need <= room + 0.01);
      setBar(need - spare <= room + 0.01);
    };
    read();
    // Read in the next frame: read within the observer's own delivery, the browser reports a loop as the window narrows on touch.
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(read);
    });
    observer.observe(el);
    for (const part of el.children) observer.observe(part);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [row, on, watch]);
  // What goes to More takes the focus with it: More has it.
  useLayoutEffect(() => {
    const el = row.current;
    if (el === null || ![...el.querySelectorAll(":scope > [data-out]")].some((f) => f.contains(document.activeElement))) return;
    el.querySelector<HTMLElement>('[data-part="more"]')?.focus();
  }, [row, bar, mark]);
  return { bar, mark };
}

/**
 * What is set once and not touched while playing: count-in, Time or Step, the
 * bar (where the row has no room for it), and the way into the neck options. It is a sheet, so that it can be
 * opened while the piece plays (the neck options stay within reach, UX-12l);
 * what only makes sense paused is put out of reach while it plays.
 */
function MoreSheet({
  open,
  onClose,
  onOptions,
  details,
  goToBar,
  loopBoxes,
  markBoxes,
  markList,
  sectionList,
}: {
  open: boolean;
  onClose: () => void;
  onOptions: (() => void) | undefined;
  details: ReactNode;
  goToBar: boolean;
  loopBoxes: boolean;
  markBoxes: boolean;
  markList: boolean;
  sectionList: boolean;
}): ReactNode {
  const t = usePlay((s) => s.transport);
  const { play } = useCommands();
  const tell = useTell();
  if (t === null) return null;
  const stepping = t.clockMode === "step";
  return (
    <Sheet open={open} onClose={onClose} title="More">
      <div className="play-more">
        {details}
        {stepping ? null : <Choice<CountInBars> legend="Count-in" options={COUNT_IN} value={t.countIn} onChange={play.setCountIn} />}
        {t.enabled["clock-metric"] ? (
          <div className="play-more-clock">
            {/* While it plays it stays here, disabled in place, and says why. */}
            <Select<ClockMode>
              label="Play by"
              options={CLOCK}
              value={t.clockMode}
              disabled={t.playing}
              hint={t.playing ? PAUSE_FIRST : undefined}
              onChange={(mode) => {
                if (!play.setClockMode(mode).ok) tell();
              }}
            />
          </div>
        ) : (
          <p className="play-reason">The timing in this file is unclear, so it plays one note at a time.</p>
        )}
        {/* Where the row has no loop panel (a phone): the same boxes and lengths here. */}
        {loopBoxes ? <LoopForm onDone={onClose} /> : null}
        {goToBar ? <BarForm onGone={onClose} /> : null}
        {markBoxes ? <BookmarkBoxes onDone={onClose} /> : null}
        <BookmarkList marks={markList} sections={sectionList} onGone={onClose} />
        {onOptions === undefined ? null : <Button onClick={onOptions}>Neck options</Button>}
        {/* On a phone the row has no room for it: it is here instead, and the row's own is out of sight. */}
        <div className="play-more-stand">
          <Button
            data-part="stage-toggle"
            onClick={() => {
              // The sheet goes with it: leaving stand view must not bring it back.
              onClose();
              play.toggleStage();
            }}
          >
            Stand view
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

/**
 * Everything that moves the piece, in three groups (UX-08a): Play, with Back to
 * start (or to the loop's start); Speed, three presets and steps of 5; and
 * Loop, which names the bars (a field that opens the loop panel, or a toggle), with Clear. Then More (count-in, Time or
 * Step, the bar, the neck options) and Stand view. Nothing is put away while it
 * plays: a hand reaches all of it, and nothing moves. In Step there is no clock
 * to set, so Play and the speed give way to two large buttons to step with.
 */
export function Transport({ loopButton, more = null, away = false, onShowTab, showTab, onOptions, flow = false, details, notes = 0, moreOpen: keptOpen, onMoreOpen, flagged = false, named = false }: TransportProps): ReactNode {
  const t = usePlay((s) => s.transport);
  const stage = usePlay((s) => s.stage);
  const { play } = useCommands();
  const bar = useRef<HTMLDivElement>(null);
  const [ownOpen, setOwnOpen] = useState(false);
  const moreOpen = keptOpen ?? ownOpen;
  const setMoreOpen = onMoreOpen ?? setOwnOpen;
  // On a phone held upright the transport is one block of what a hand reaches; the gauge stands under it.
  const upright = more !== null;
  const windowHeight = useShell((s) => s.window.height);
  useDock(bar, t !== null, windowHeight, upright);
  // Bookmarks are kept for a song of the Library.
  const song = usePlay((s) => s.bookmarks !== null);
  const fits = useRoomInRow(bar, flow, t === null ? "" : `${t.clockMode} ${String(t.barCount)} ${String(stage)} ${String(song)}`);
  // The arrow keys change the speed and the shell says so; the output of the speed is for its own buttons, so it is told to keep quiet while a key is down.
  useEffect(() => {
    let timer: number | undefined;
    const quiet = (e: KeyboardEvent): void => {
      if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || e.ctrlKey || e.metaKey || e.altKey) return;
      const out = bar.current?.querySelector(".play-speed output");
      if (out === null || out === undefined || (e.target instanceof Element && out.parentElement?.contains(e.target) === true)) return;
      out.setAttribute("aria-live", "off");
      window.clearTimeout(timer);
      timer = window.setTimeout(() => out.removeAttribute("aria-live"), 300);
    };
    document.addEventListener("keydown", quiet, true);
    return () => {
      document.removeEventListener("keydown", quiet, true);
      window.clearTimeout(timer);
    };
  }, []);
  if (t === null) return null;
  const stepping = t.clockMode === "step";
  const looped = t.loop !== null;
  const percent = Math.round(t.speed * 100);
  // The controls of the play area are the density's (DX-02); Stage and a phone keep the large ones of a hand off the strings.
  const big = !flow;

  // As wide for its longer words as for its shorter ones (J66): the other label is laid in the same place by the stylesheet, unseen and unread.
  const back = (
    <Button key="back" large={big} data-part="back" onClick={play.backToStart}>
      <span className="play-stack" data-other={looped ? "Back to start" : "To loop start"}>
        <span>{looped ? "To loop start" : "Back to start"}</span>
      </span>
    </Button>
  );
  // The bar field, where the row has room for it; More has it where not (and on a phone).
  const barField = flow ? <BarField key="bar" out={!fits.bar} /> : null;
  const markField = flow && song ? <BookmarkField key="bookmark" out={!fits.mark} /> : null;
  // On a phone the transport is two rows: Play and back, then the speed, Loop and More. This is where the first ends.
  const rows = <span key="rows" className="play-rows" aria-hidden="true" />;
  // The speed shows when it is not full: the preset that was chosen is filled, or, between presets, the number stands alone between the steps.
  const speed = flow ? (
    <SpeedField key="speed" percent={percent} />
  ) : (
    <div key="speed" className="play-speed">
      <div className="play-presets">
        <Choice<number> legend="Speed" options={PRESETS} value={percent} onChange={(v) => play.setSpeed(v / 100)} />
      </div>
      <Stepper label="Speed" value={percent} min={25} max={100} step={5} format={(v) => `${String(v)}%`} onChange={(v) => play.setSpeed(v / 100)} />
    </div>
  );
  // On or off, and which bars it holds, said in words: in the row a field that opens the loop panel, elsewhere a toggle. Clear keeps its place when there is nothing to clear.
  const loopState = loopWords(t.loop);
  // It is as wide as its longest state, on, with as many figures as the piece has bars (J66): an unseen copy of that face holds its place.
  const digits = "8".repeat(String(Math.max(1, t.barCount)).length);
  const most = `bars ${digits} to ${digits}`;
  const loop = (
    <div key="loop" className="play-loop">
      {flow ? (
        <LoopField state={loopState} looped={looped} most={most} button={loopButton} />
      ) : (
        <div className="play-loop-toggle">
          <LoopGhost most={most} />
          <Toggle
            ref={(el: HTMLInputElement | null) => {
              loopButton.current = el;
            }}
            label="Loop"
            state={loopState}
            checked={looped}
            onChange={(on) => (on ? play.loopCurrentBar() : play.clearLoop())}
          />
        </div>
      )}
      <Button large={big} aria-label="Clear loop" {...inertWhen(!looped, play.clearLoop)}>
        Clear
      </Button>
    </div>
  );
  const moreState = stepping ? "play by: step" : `count-in: ${COUNT_IN_WORDS[t.countIn]}`;
  // The import notes waiting in More are what its face says, before the count-in, which is still read after them.
  const waiting = notes > 0 ? `${String(notes)} import note${notes === 1 ? "" : "s"}` : null;
  const moreButton = stage ? null : (
    <FieldButton
      key="more"
      data-part="more"
      caption="More"
      value={waiting ?? moreState}
      aria-label={waiting === null ? `More, ${moreState}` : `More, ${waiting}, ${moreState}`}
      aria-haspopup="dialog"
      onClick={() => setMoreOpen(true)}
    />
  );
  const toggle = (
    <Button key="toggle" large={big} data-part="stage-toggle" onClick={play.toggleStage}>
      {stage ? "Leave stand view" : "Stand view"}
    </Button>
  );
  const tab =
    onShowTab === undefined ? null : (
      <Button key="tab" large={big} ref={showTab} aria-label="Show the tab" onClick={onShowTab}>
        Tab
      </Button>
    );
  // The bend gauges are drawn in the room that is left in the row, which is the same whether or not one is shown: nothing is laid out round them.
  const middle = (
    <div key="middle" className="play-middle" data-stage={stage ? "" : undefined}>
      {stage || t.playing ? <BendGauge /> : null}
    </div>
  );

  // One list with a key on every part, so that going from Time to Step keeps what both have.
  const parts = stepping
    ? [
        <Button key="step-back" large={big} {...inertWhen(!t.enabled["step-back"], play.stepBack)}>
          Back one note
        </Button>,
        <Go key="step-forward" large={big} {...inertWhen(!t.enabled["step-forward"], play.stepForward)}>
          Next note
        </Go>,
        back,
        barField,
        rows,
        loop,
        markField,
        moreButton,
        upright ? null : middle,
        tab,
        toggle,
      ]
    : [
        <Go key="play" large={big} glyph={t.playing ? "pause" : "play"} data-part="play" onClick={t.playing ? play.pause : play.play}>
          {/* As wide for Pause as for Play (J66): the other word is laid in the same place by the stylesheet, unseen and unread. */}
          <span className="play-stack" data-other={t.playing ? "Play" : "Pause"}>
            <span>{t.playing ? "Pause" : "Play"}</span>
          </span>
        </Go>,
        back,
        barField,
        rows,
        speed,
        loop,
        markField,
        moreButton,
        upright ? null : middle,
        tab,
        toggle,
      ];
  return (
    <>
      <div ref={bar} className="play-transport" role="group" aria-label="Transport" data-mode={stepping ? "step" : "time"} data-flow={flow ? "" : undefined} data-away={away ? "" : undefined} inert={away}>
        {parts}
      </div>
      {more === null ? null : createPortal(middle, more)}
      {stage ? null : <MoreSheet open={moreOpen} onClose={() => setMoreOpen(false)} onOptions={onOptions} details={details} goToBar={!flow || !fits.bar} loopBoxes={!flow} markBoxes={song && (!flow || !fits.mark)} markList={!flagged} sectionList={!named} />}
    </>
  );
}
